"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { BarcodeType, ScanStage } from "@/lib/types";

export async function recordBarcodeScanAction(payload: {
  load_id: string;
  client_id: string;
  stage: ScanStage;
  raw_barcode: string;
  pallet_code?: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  const barcode = payload.raw_barcode.trim();
  if (!barcode) {
    return { error: "Código vazio." };
  }

  const { data: barcodeRow } = await supabase
    .from("product_barcodes")
    .select("product_id, products(id, client_sku, name)")
    .eq("client_id", payload.client_id)
    .eq("barcode", barcode)
    .maybeSingle();

  if (!barcodeRow) {
    const { data: evt } = await supabase
      .from("scan_events")
      .insert({
        load_id: payload.load_id,
        stage: payload.stage,
        product_id: null,
        raw_barcode: barcode,
        pallet_code: payload.pallet_code ?? null,
        qty: 1,
        scan_mode: "box",
        status: "unknown_barcode",
        scanned_by: user.id,
      })
      .select("id")
      .single();

    revalidatePath(`/loads/${payload.load_id}/scan`);
    return {
      status: "unknown_barcode" as const,
      eventId: evt?.id ?? null,
      rawBarcode: barcode,
      product: null,
    };
  }

  const product = Array.isArray(barcodeRow.products)
    ? barcodeRow.products[0]
    : barcodeRow.products;

  const { data: expectedRows } = await supabase
    .from("load_expected_items")
    .select("id")
    .eq("load_id", payload.load_id)
    .limit(1);

  const hasExpectedList = (expectedRows?.length ?? 0) > 0;
  let isExpected = !hasExpectedList;

  if (hasExpectedList) {
    const { data: matchRows } = await supabase
      .from("load_expected_items")
      .select("id")
      .eq("load_id", payload.load_id)
      .eq("product_id", barcodeRow.product_id)
      .limit(1);
    isExpected = (matchRows?.length ?? 0) > 0;
  }

  const scanStatus = isExpected ? "matched" : "unexpected";

  const { data: evt, error: insertError } = await supabase
    .from("scan_events")
    .insert({
      load_id: payload.load_id,
      stage: payload.stage,
      product_id: barcodeRow.product_id,
      raw_barcode: barcode,
      pallet_code: payload.pallet_code ?? null,
      qty: 1,
      scan_mode: "box",
      status: scanStatus,
      scanned_by: user.id,
    })
    .select("id")
    .single();

  if (insertError) {
    return { error: insertError.message };
  }

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);

  return {
    status: scanStatus as "matched" | "unexpected",
    eventId: evt?.id ?? null,
    rawBarcode: barcode,
    product: product
      ? { id: product.id, client_sku: product.client_sku, name: product.name }
      : null,
  };
}

export async function linkUnknownBarcodeAndCountAction(payload: {
  load_id: string;
  client_id: string;
  event_id: string;
  product_id: string;
  raw_barcode: string;
}) {
  const supabase = await createClient();
  const barcode = payload.raw_barcode.trim();

  const inferredType: BarcodeType =
    /^\d{14}$/.test(barcode)
      ? "dun14"
      : /^\d{13}$/.test(barcode)
      ? "ean13"
      : "other";

  const { error: linkError } = await supabase.from("product_barcodes").insert({
    product_id: payload.product_id,
    client_id: payload.client_id,
    barcode,
    barcode_type: inferredType,
    is_primary: false,
  });

  if (linkError && linkError.code !== "23505") {
    return { error: linkError.message };
  }

  const { data: expectedRows } = await supabase
    .from("load_expected_items")
    .select("id")
    .eq("load_id", payload.load_id)
    .limit(1);

  const hasExpectedList = (expectedRows?.length ?? 0) > 0;
  let isExpected = !hasExpectedList;

  if (hasExpectedList) {
    const { data: matchRows } = await supabase
      .from("load_expected_items")
      .select("id")
      .eq("load_id", payload.load_id)
      .eq("product_id", payload.product_id)
      .limit(1);
    isExpected = (matchRows?.length ?? 0) > 0;
  }

  const newStatus = isExpected ? "matched" : "unexpected";

  const { error: updateErr } = await supabase
    .from("scan_events")
    .update({
      product_id: payload.product_id,
      status: newStatus,
    })
    .eq("id", payload.event_id);

  if (updateErr) {
    return { error: updateErr.message };
  }

  const { data: product } = await supabase
    .from("products")
    .select("id, client_sku, name")
    .eq("id", payload.product_id)
    .single();

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/catalog");

  return {
    status: newStatus as "matched" | "unexpected",
    product,
  };
}

export async function confirmBulkPalletAction(payload: {
  load_id: string;
  stage: ScanStage;
  pallet_code: string;
  items: Array<{ product_id: string; remaining_qty: number }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  const rows = payload.items
    .filter((i) => i.remaining_qty > 0)
    .map((item) => ({
      load_id: payload.load_id,
      stage: payload.stage,
      product_id: item.product_id,
      raw_barcode: `PALLET:${payload.pallet_code}`,
      pallet_code: payload.pallet_code,
      qty: item.remaining_qty,
      scan_mode: "pallet_bulk",
      status: "matched",
      scanned_by: user.id,
    }));

  if (rows.length === 0) {
    return { success: true };
  }

  const { error } = await supabase.from("scan_events").insert(rows);
  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  return { success: true };
}

export async function revertScanEventAction(loadId: string, eventId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("scan_events")
    .update({ status: "reverted" })
    .eq("id", eventId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${loadId}/scan`);
  revalidatePath(`/loads/${loadId}`);
  return { success: true };
}
