"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedOperator, recordLoadAudit } from "@/lib/audit";
import { isSupervisorRole } from "@/lib/load-state-machine";
import { validateBarcode } from "@/lib/validations";
import type { BarcodeType } from "@/lib/types";

export async function createClientAction(formData: FormData) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const name = String(formData.get("name") || "").trim();
  const code = String(formData.get("code") || "").trim().toUpperCase();

  if (!name || !code) {
    return { error: "Nome e sigla do cliente são obrigatórios." };
  }

  const { error } = await supabase.from("clients").insert({ name, code });
  if (error) {
    if (error.code === "23505") {
      return {
        error: `A sigla "${code}" já está cadastrada para outro cliente.`,
      };
    }
    if (error.code === "42501") {
      return {
        error: "Apenas supervisores ou administradores podem cadastrar clientes.",
      };
    }
    return { error: error.message };
  }

  revalidatePath("/catalog");
  revalidatePath("/loads/new");
  return { success: `Cliente ${code} cadastrado com sucesso!` };
}

export async function createProductWithBarcodeAction(formData: FormData) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const clientId = String(formData.get("client_id") || "");
  const clientSku = String(formData.get("client_sku") || "").trim();
  const name = String(formData.get("name") || "").trim();
  const unitMeasure = String(formData.get("unit_measure") || "CX").trim();
  const barcode = String(formData.get("barcode") || "").trim();
  const barcodeType = String(
    formData.get("barcode_type") || "dun14"
  ) as BarcodeType;

  if (!clientId || !clientSku || !name) {
    return { error: "Cliente, SKU e nome do produto são obrigatórios." };
  }

  if (barcode) {
    const bcValidation = validateBarcode(barcode, barcodeType);
    if (!bcValidation.valid) {
      return { error: bcValidation.error ?? "Código de barras inválido." };
    }
  }

  const { data: product, error: prodError } = await supabase
    .from("products")
    .insert({
      client_id: clientId,
      client_sku: clientSku,
      name,
      unit_measure: unitMeasure || "CX",
      active: true,
      pending_review: false,
    })
    .select("id")
    .single();

  if (prodError || !product) {
    if (prodError?.code === "23505") {
      return {
        error: `O SKU "${clientSku}" já está cadastrado para este cliente.`,
      };
    }
    return { error: prodError?.message ?? "Erro ao criar produto." };
  }

  const barcodesToInsert: Array<{
    product_id: string;
    client_id: string;
    barcode: string;
    barcode_type: BarcodeType;
    is_primary: boolean;
  }> = [];

  if (barcode) {
    barcodesToInsert.push({
      product_id: product.id,
      client_id: clientId,
      barcode,
      barcode_type: barcodeType,
      is_primary: true,
    });
  }

  if (clientSku && clientSku !== barcode) {
    barcodesToInsert.push({
      product_id: product.id,
      client_id: clientId,
      barcode: clientSku,
      barcode_type: "internal",
      is_primary: !barcode,
    });
  }

  if (barcodesToInsert.length > 0) {
    const { error: bcError } = await supabase
      .from("product_barcodes")
      .insert(barcodesToInsert);

    if (bcError) {
      if (bcError.code === "23505") {
        return {
          error:
            "Produto criado, mas o código de barras informado já estava vinculado a outro item deste cliente.",
        };
      }
      return { error: bcError.message };
    }
  }

  revalidatePath("/catalog");
  revalidatePath("/loads/new");
  return { success: `Produto "${name}" salvo no catálogo!` };
}

export async function addBarcodeAliasAction(formData: FormData) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const productId = String(formData.get("product_id") || "");
  const clientId = String(formData.get("client_id") || "");
  const barcode = String(formData.get("barcode") || "").trim();
  const barcodeType = String(
    formData.get("barcode_type") || "dun14"
  ) as BarcodeType;

  if (!productId || !clientId || !barcode) {
    return { error: "Informe o código de barras." };
  }

  const bcValidation = validateBarcode(barcode, barcodeType);
  if (!bcValidation.valid) {
    return { error: bcValidation.error ?? "Código de barras inválido." };
  }

  const { error } = await supabase.from("product_barcodes").insert({
    product_id: productId,
    client_id: clientId,
    barcode: bcValidation.normalized,
    barcode_type: barcodeType,
    is_primary: false,
  });

  if (error) {
    if (error.code === "23505") {
      return {
        error: `O código "${barcode}" já está vinculado a um produto deste cliente.`,
      };
    }
    return { error: error.message };
  }

  revalidatePath("/catalog");
  return { success: `Código "${barcode}" vinculado!` };
}

export async function toggleClientActiveAction(
  clientId: string,
  nextActive: boolean
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return { error: "Apenas supervisores podem ativar ou desativar clientes." };
  }

  const { error } = await supabase
    .from("clients")
    .update({ active: nextActive })
    .eq("id", clientId);

  if (error) return { error: error.message };
  revalidatePath("/catalog");
  revalidatePath("/loads/new");
  return { success: true };
}

export async function toggleProductActiveAction(
  productId: string,
  nextActive: boolean
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return { error: "Apenas supervisores podem ativar ou desativar produtos." };
  }

  const { error } = await supabase
    .from("products")
    .update({ active: nextActive })
    .eq("id", productId);

  if (error) return { error: error.message };
  revalidatePath("/catalog");
  revalidatePath("/loads/new");
  return { success: true };
}

export async function approveProductReviewAction(productId: string) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return { error: "Apenas supervisores podem aprovar revisão de produtos." };
  }

  const { error } = await supabase
    .from("products")
    .update({ pending_review: false })
    .eq("id", productId);

  if (error) return { error: error.message };
  revalidatePath("/catalog");
  return { success: true };
}

export async function updateOperatorApprovalAction(
  profileId: string,
  decision:
    | "approve"
    | "reject"
    | "promote_supervisor"
    | "set_operator_origin"
    | "set_operator_dest"
    | "set_operator",
  clientId?: string | null
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return {
      error: "Apenas supervisores ou administradores podem gerenciar acessos.",
    };
  }

  const patch: Record<string, unknown> =
    decision === "approve"
      ? { active: true, approval_status: "approved" }
      : decision === "reject"
      ? { active: false, approval_status: "rejected" }
      : decision === "promote_supervisor"
      ? { role: "supervisor", client_id: null }
      : decision === "set_operator_dest"
      ? { role: "conferente_destino", client_id: null }
      : { role: "conferente_origem" };

  if (clientId !== undefined) {
    patch.client_id = clientId || null;
  }

  const { error } = await supabase
    .from("profiles")
    .update(patch)
    .eq("id", profileId);

  if (error) return { error: error.message };
  revalidatePath("/catalog");
  return { success: true };
}

export async function approvePendingBarcodeAction(barcodeId: string) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return {
      error: "Apenas supervisores ou administradores podem aprovar vínculos.",
    };
  }

  const { data: bc } = await supabase
    .from("product_barcodes")
    .select("id, product_id, barcode, linked_load_id, linked_scan_event_id")
    .eq("id", barcodeId)
    .eq("pending_approval", true)
    .maybeSingle();

  if (!bc) {
    return { error: "Vínculo pendente não encontrado." };
  }

  const { error } = await supabase
    .from("product_barcodes")
    .update({ pending_approval: false })
    .eq("id", barcodeId);

  if (error) return { error: error.message };

  if (bc.linked_scan_event_id) {
    await supabase
      .from("scan_events")
      .update({
        product_id: bc.product_id,
        status: "matched",
      })
      .eq("id", bc.linked_scan_event_id)
      .neq("status", "reverted");
  }

  if (bc.linked_load_id) {
    await recordLoadAudit(supabase, {
      load_id: bc.linked_load_id,
      actor_id: operator.id,
      actor_name: operator.full_name,
      event_type: "barcode_link_approved",
      description: `Vínculo do código ${bc.barcode} aprovado pela supervisão (caixa contabilizada)`,
    });
    revalidatePath(`/loads/${bc.linked_load_id}`);
    revalidatePath(`/loads/${bc.linked_load_id}/scan`);
  }

  revalidatePath("/catalog");
  revalidatePath("/lookup");
  revalidatePath("/dashboard");
  return { success: true };
}

export async function rejectPendingBarcodeAction(barcodeId: string) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) return { error: authErr ?? "Usuário não autenticado." };
  if (!isSupervisorRole(operator.role)) {
    return {
      error: "Apenas supervisores ou administradores podem rejeitar vínculos.",
    };
  }

  const { data: bc } = await supabase
    .from("product_barcodes")
    .select("id, barcode, linked_load_id, linked_scan_event_id")
    .eq("id", barcodeId)
    .eq("pending_approval", true)
    .maybeSingle();

  if (!bc) {
    return { error: "Vínculo pendente não encontrado." };
  }

  const { error } = await supabase
    .from("product_barcodes")
    .delete()
    .eq("id", barcodeId)
    .eq("pending_approval", true);

  if (error) return { error: error.message };

  if (bc.linked_scan_event_id) {
    await supabase
      .from("scan_events")
      .update({ status: "reverted", product_id: null })
      .eq("id", bc.linked_scan_event_id);
  }

  if (bc.linked_load_id) {
    await recordLoadAudit(supabase, {
      load_id: bc.linked_load_id,
      actor_id: operator.id,
      actor_name: operator.full_name,
      event_type: "barcode_link_rejected",
      description: `Vínculo pendente do código ${bc.barcode} rejeitado e removido do catálogo`,
    });
    revalidatePath(`/loads/${bc.linked_load_id}`);
    revalidatePath(`/loads/${bc.linked_load_id}/scan`);
  }

  revalidatePath("/catalog");
  revalidatePath("/lookup");
  return { success: true };
}
