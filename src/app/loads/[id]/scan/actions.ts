"use server";

import { redirect } from "next/navigation";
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

  const cleanPallet = payload.pallet_code?.trim() || null;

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
        pallet_code: cleanPallet,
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
      palletCode: cleanPallet,
      product: null,
    };
  }

  const product = Array.isArray(barcodeRow.products)
    ? barcodeRow.products[0]
    : barcodeRow.products;

  // Determine whether this product was expected
  let isExpected = true;
  if (payload.stage === "destination") {
    const [{ data: origRows }, { data: expRows }] = await Promise.all([
      supabase
        .from("scan_events")
        .select("product_id")
        .eq("load_id", payload.load_id)
        .eq("stage", "origin")
        .neq("status", "reverted"),
      supabase
        .from("load_expected_items")
        .select("product_id")
        .eq("load_id", payload.load_id),
    ]);

    if ((origRows?.length ?? 0) > 0) {
      isExpected = (origRows ?? []).some(
        (r) => r.product_id === barcodeRow.product_id
      );
    } else if ((expRows?.length ?? 0) > 0) {
      isExpected = (expRows ?? []).some(
        (r) => r.product_id === barcodeRow.product_id
      );
    }
  } else {
    const { data: expectedRows } = await supabase
      .from("load_expected_items")
      .select("product_id")
      .eq("load_id", payload.load_id);

    if ((expectedRows?.length ?? 0) > 0) {
      isExpected = (expectedRows ?? []).some(
        (r) => r.product_id === barcodeRow.product_id
      );
    }
  }

  const scanStatus = isExpected ? "matched" : "unexpected";

  // Ensure load status transitions cleanly when scanning starts
  if (payload.stage === "destination") {
    await supabase
      .from("loads")
      .update({ status: "dest_checking" })
      .eq("id", payload.load_id)
      .eq("status", "in_transit");
  }

  const { data: evt, error: insertError } = await supabase
    .from("scan_events")
    .insert({
      load_id: payload.load_id,
      stage: payload.stage,
      product_id: barcodeRow.product_id,
      raw_barcode: barcode,
      pallet_code: cleanPallet,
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
  revalidatePath("/dashboard");

  return {
    status: scanStatus as "matched" | "unexpected",
    eventId: evt?.id ?? null,
    rawBarcode: barcode,
    palletCode: cleanPallet,
    product: product
      ? { id: product.id, client_sku: product.client_sku, name: product.name }
      : null,
  };
}

export async function recordOriginBatchAction(payload: {
  load_id: string;
  product_id: string;
  pallet_code: string;
  qty: number;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  if (!payload.product_id || payload.qty <= 0 || !payload.pallet_code.trim()) {
    return { error: "Informe o palete, o produto e uma quantidade válida." };
  }

  const cleanPallet = payload.pallet_code.trim();

  const { error } = await supabase.from("scan_events").insert({
    load_id: payload.load_id,
    stage: "origin",
    product_id: payload.product_id,
    raw_barcode: `PALLET_LOTE:${cleanPallet}`,
    pallet_code: cleanPallet,
    qty: Math.round(payload.qty),
    scan_mode: "pallet_bulk",
    status: "matched",
    scanned_by: user.id,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  return { success: true };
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

  const inferredType: BarcodeType = /^\d{14}$/.test(barcode)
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

  const { error: updateErr } = await supabase
    .from("scan_events")
    .update({
      product_id: payload.product_id,
      status: "matched",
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
    status: "matched" as const,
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
      scan_mode: "pallet_bulk" as const,
      status: "matched" as const,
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
  revalidatePath("/dashboard");
  return { success: true };
}

export async function approveDestinationItemVisuallyAction(payload: {
  load_id: string;
  product_id: string;
  pallet_code: string | null;
  remaining_qty: number;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  if (payload.remaining_qty <= 0) {
    return { success: true };
  }

  const { error } = await supabase.from("scan_events").insert({
    load_id: payload.load_id,
    stage: "destination",
    product_id: payload.product_id,
    raw_barcode: "VISUAL_OK_ITEM",
    pallet_code: payload.pallet_code,
    qty: payload.remaining_qty,
    scan_mode: "visual_ok",
    status: "matched",
    scanned_by: user.id,
  });

  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function approveEntireLoadVisuallyAction(payload: {
  load_id: string;
  items: Array<{
    product_id: string;
    pallet_code: string | null;
    remaining_qty: number;
  }>;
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
      stage: "destination" as const,
      product_id: item.product_id,
      raw_barcode: "VISUAL_OK_CARGA_COMPLETA",
      pallet_code: item.pallet_code,
      qty: item.remaining_qty,
      scan_mode: "visual_ok" as const,
      status: "matched" as const,
      scanned_by: user.id,
    }));

  if (rows.length > 0) {
    const { error: scanErr } = await supabase.from("scan_events").insert(rows);
    if (scanErr) {
      return { error: scanErr.message };
    }
  }

  await supabase
    .from("divergences")
    .delete()
    .eq("load_id", payload.load_id)
    .eq("stage", "destination")
    .eq("resolved", false);

  const { error: loadErr } = await supabase
    .from("loads")
    .update({
      status: "completed",
      received_at: new Date().toISOString(),
    })
    .eq("id", payload.load_id);

  if (loadErr) {
    return { error: loadErr.message };
  }

  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  redirect(`/loads/${payload.load_id}`);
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
  revalidatePath("/dashboard");
  return { success: true };
}
