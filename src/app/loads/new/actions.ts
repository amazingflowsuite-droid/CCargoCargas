"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedOperator, recordLoadAudit } from "@/lib/audit";
import {
  validatePositiveIntegerQty,
  validateVehiclePlate,
} from "@/lib/validations";

export interface ExpectedItemInput {
  product_id: string;
  pallet_code: string | null;
  expected_qty: number;
  source: "ocr" | "manual" | "free_scan";
}

export async function quickCreateOcrProductsAction(
  clientId: string,
  unmatched: Array<{ client_sku: string; description: string }>
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const uniqueMap = new Map<string, string>();
  for (const item of unmatched) {
    const sku = item.client_sku.trim();
    if (sku && !uniqueMap.has(sku.toLowerCase())) {
      uniqueMap.set(
        sku.toLowerCase(),
        item.description.trim() || `Produto ${sku}`
      );
    }
  }

  const createdProducts: Array<{
    id: string;
    client_id: string;
    client_sku: string;
    name: string;
  }> = [];

  for (const item of unmatched) {
    const sku = item.client_sku.trim();
    const key = sku.toLowerCase();
    if (!uniqueMap.has(key)) continue;
    const name = uniqueMap.get(key)!;
    uniqueMap.delete(key);

    const { data: prod, error: prodErr } = await supabase
      .from("products")
      .insert({
        client_id: clientId,
        client_sku: sku,
        name,
        unit_measure: "CX",
        pending_review: true,
      })
      .select("id, client_id, client_sku, name")
      .single();

    if (!prodErr && prod) {
      createdProducts.push(prod);
      await supabase.from("product_barcodes").insert({
        product_id: prod.id,
        client_id: clientId,
        barcode: sku,
        barcode_type: "internal",
        is_primary: true,
      });
    }
  }

  revalidatePath("/catalog");
  revalidatePath("/loads/new");
  return { products: createdProducts };
}

export async function createLoadAction(payload: {
  client_id: string;
  load_code: string;
  origin_name: string;
  destination_name: string;
  vehicle_plate: string;
  driver_name: string;
  manifest_photo_url: string | null;
  items: ExpectedItemInput[];
  start_scanning_immediately: boolean;
  confirm_duplicate?: boolean;
  duplicate_reason?: string;
  no_paper_confirmed?: boolean;
  no_paper_reason?: string;
}) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  // US-V2-08: Origin operator bound to a client can only create loads for that client
  const effectiveClientId =
    operator.role === "conferente_origem" && operator.client_id
      ? operator.client_id
      : payload.client_id;

  const loadCode = payload.load_code.trim();
  const originName = payload.origin_name.trim();
  const destinationName = payload.destination_name.trim();

  if (!effectiveClientId || !loadCode || !originName || !destinationName) {
    return {
      error: "Preencha cliente, número da carga, origem e destino.",
    };
  }

  const plateCheck = validateVehiclePlate(payload.vehicle_plate);
  if (!plateCheck.valid) {
    return { error: plateCheck.error ?? "Placa inválida." };
  }

  if (payload.items.length === 0) {
    if (
      !payload.no_paper_confirmed ||
      !payload.no_paper_reason?.trim() ||
      payload.no_paper_reason.trim().length < 5
    ) {
      return {
        error:
          "Informe pelo menos um produto com a quantidade do papel/nota (ou marque 'Sem papel no momento' com justificativa de no mínimo 5 caracteres).",
      };
    }
  }

  for (const item of payload.items) {
    const qtyCheck = validatePositiveIntegerQty(item.expected_qty);
    if (!qtyCheck.valid) {
      return {
        error: `Quantidade esperada inválida: ${qtyCheck.error}`,
      };
    }
  }

  // Check duplicate load_code for same client among non-cancelled loads (3.7 & 3.4 v3)
  if (payload.confirm_duplicate) {
    if (
      !payload.duplicate_reason?.trim() ||
      payload.duplicate_reason.trim().length < 5
    ) {
      return {
        error:
          "Informe o motivo obrigatório (mínimo 5 caracteres) para criar carga com número duplicado.",
      };
    }
  } else {
    const { data: existing } = await supabase
      .from("loads")
      .select("id, load_code, status, created_at")
      .eq("client_id", effectiveClientId)
      .ilike("load_code", loadCode)
      .neq("status", "cancelled")
      .limit(1)
      .maybeSingle();

    if (existing) {
      return {
        duplicateWarning: true,
        existingLoadId: existing.id,
        error: `Já existe uma carga ativa com o número "${existing.load_code}" para este cliente. Confirme apenas se for uma nova viagem legítima.`,
      };
    }
  }

  const initialStatus = payload.start_scanning_immediately
    ? "origin_checking"
    : "draft";

  const { data: load, error: loadError } = await supabase
    .from("loads")
    .insert({
      client_id: effectiveClientId,
      load_code: loadCode,
      origin_name: originName,
      destination_name: destinationName,
      vehicle_plate: plateCheck.normalized,
      driver_name: payload.driver_name.trim() || null,
      manifest_photo_url: payload.manifest_photo_url,
      status: initialStatus,
      created_by: operator.id,
      no_paper_exception: Boolean(payload.no_paper_confirmed),
      no_paper_authorized_by: payload.no_paper_confirmed ? operator.id : null,
      no_paper_authorized_name: payload.no_paper_confirmed
        ? operator.full_name
        : null,
      no_paper_reason: payload.no_paper_confirmed
        ? payload.no_paper_reason?.trim() || null
        : null,
    })
    .select("id")
    .single();

  if (loadError || !load) {
    return { error: loadError?.message ?? "Erro ao criar carga." };
  }

  if (payload.items.length > 0) {
    const rows = payload.items.map((item) => ({
      load_id: load.id,
      product_id: item.product_id,
      pallet_code: item.pallet_code?.trim() || null,
      expected_qty: Math.round(item.expected_qty),
      source: item.source,
    }));

    const { error: itemsError } = await supabase
      .from("load_expected_items")
      .insert(rows);

    if (itemsError) {
      return { error: itemsError.message };
    }
  }

  await recordLoadAudit(supabase, {
    load_id: load.id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "load_created",
    description: `Carga ${loadCode} criada (${originName} → ${destinationName})${
      payload.confirm_duplicate ? " [exceção: número duplicado]" : ""
    }${
      payload.no_paper_confirmed
        ? ` [exceção: sem papel no momento — autorizada por ${operator.full_name}]`
        : ""
    }`,
    reason:
      payload.duplicate_reason?.trim() ||
      payload.no_paper_reason?.trim() ||
      null,
    metadata: {
      expected_items_count: payload.items.length,
      duplicate_confirmed: Boolean(payload.confirm_duplicate),
      no_paper_confirmed: Boolean(payload.no_paper_confirmed),
    },
  });

  revalidatePath("/dashboard");
  if (payload.start_scanning_immediately) {
    redirect(`/loads/${load.id}/scan?stage=origin`);
  }
  redirect(`/loads/${load.id}`);
}
