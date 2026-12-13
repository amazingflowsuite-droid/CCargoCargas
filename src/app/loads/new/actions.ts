"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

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
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  // Deduplicate by SKU
  const uniqueMap = new Map<string, string>();
  for (const item of unmatched) {
    const sku = item.client_sku.trim();
    if (sku && !uniqueMap.has(sku.toLowerCase())) {
      uniqueMap.set(sku.toLowerCase(), item.description.trim() || `Produto ${sku}`);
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
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  const { data: load, error: loadError } = await supabase
    .from("loads")
    .insert({
      client_id: payload.client_id,
      load_code: payload.load_code.trim(),
      origin_name: payload.origin_name.trim(),
      destination_name: payload.destination_name.trim(),
      vehicle_plate: payload.vehicle_plate.trim() || null,
      driver_name: payload.driver_name.trim() || null,
      manifest_photo_url: payload.manifest_photo_url,
      status: payload.start_scanning_immediately ? "origin_checking" : "draft",
      created_by: user.id,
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
      expected_qty: item.expected_qty,
      source: item.source,
    }));

    const { error: itemsError } = await supabase
      .from("load_expected_items")
      .insert(rows);

    if (itemsError) {
      return { error: itemsError.message };
    }
  }

  revalidatePath("/dashboard");
  if (payload.start_scanning_immediately) {
    redirect(`/loads/${load.id}/scan?stage=origin`);
  }
  redirect(`/loads/${load.id}`);
}
