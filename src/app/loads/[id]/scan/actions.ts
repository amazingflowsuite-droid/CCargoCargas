"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedOperator, recordLoadAudit } from "@/lib/audit";
import {
  canScanStage,
  computeFinalLoadStatus,
  isSupervisorRole,
  STAGE_LABELS,
} from "@/lib/load-state-machine";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import { validateBarcode, validatePositiveIntegerQty } from "@/lib/validations";
import type { BarcodeType, LoadStatus, ScanStage } from "@/lib/types";

async function getLoadForScan(
  supabase: Awaited<ReturnType<typeof createClient>>,
  loadId: string,
  stage: ScanStage
) {
  const { data: load } = await supabase
    .from("loads")
    .select("id, status, client_id, pallet_seals")
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { load: null, error: "Carga não encontrada." };
  }

  const check = canScanStage(load.status as LoadStatus, stage);
  if (!check.allowed) {
    return { load: null, error: check.reason ?? "Operação não permitida nesta etapa." };
  }

  return { load };
}

export async function recordBarcodeScanAction(payload: {
  load_id: string;
  client_id: string;
  stage: ScanStage;
  raw_barcode: string;
  pallet_code?: string | null;
}) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    payload.stage
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para bipagem." };
  }

  const barcode = payload.raw_barcode.trim();
  if (!barcode) {
    return { error: "Código vazio." };
  }

  const cleanPallet = payload.pallet_code?.trim() || null;

  const { data: barcodeRow } = await supabase
    .from("product_barcodes")
    .select("product_id, products(id, client_sku, name, active)")
    .eq("client_id", payload.client_id)
    .eq("barcode", barcode)
    .eq("pending_approval", false)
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
        scanned_by: operator.id,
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

  if (payload.stage === "origin" && load.status === "draft") {
    await supabase
      .from("loads")
      .update({ status: "origin_checking" })
      .eq("id", payload.load_id)
      .eq("status", "draft");

    await recordLoadAudit(supabase, {
      load_id: payload.load_id,
      actor_id: operator.id,
      actor_name: operator.full_name,
      event_type: "scan_started",
      description: "Bipagem na Origem iniciada",
    });
  }

  if (payload.stage === "destination" && load.status === "in_transit") {
    await supabase
      .from("loads")
      .update({ status: "dest_checking" })
      .eq("id", payload.load_id)
      .eq("status", "in_transit");

    await recordLoadAudit(supabase, {
      load_id: payload.load_id,
      actor_id: operator.id,
      actor_name: operator.full_name,
      event_type: "dest_started",
      description: "Conferência de descarga no Destino iniciada",
    });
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
      scanned_by: operator.id,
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
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    "origin"
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para lançamento na origem." };
  }

  const qtyCheck = validatePositiveIntegerQty(payload.qty);
  if (!payload.product_id || !payload.pallet_code.trim() || !qtyCheck.valid) {
    return {
      error: qtyCheck.valid
        ? "Informe o palete e o produto."
        : qtyCheck.error ?? "Quantidade inválida.",
    };
  }

  const cleanPallet = payload.pallet_code.trim();

  if (load.status === "draft") {
    await supabase
      .from("loads")
      .update({ status: "origin_checking" })
      .eq("id", payload.load_id)
      .eq("status", "draft");
  }

  const { error } = await supabase.from("scan_events").insert({
    load_id: payload.load_id,
    stage: "origin",
    product_id: payload.product_id,
    raw_barcode: `PALLET_LOTE:${cleanPallet}`,
    pallet_code: cleanPallet,
    qty: qtyCheck.value,
    scan_mode: "pallet_bulk",
    status: "matched",
    scanned_by: operator.id,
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
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  if (!isSupervisorRole(operator.role)) {
    return {
      error:
        "Apenas supervisores podem vincular códigos desconhecidos ao catálogo. Separe a caixa e chame o supervisor.",
    };
  }

  const { data: evtRow } = await supabase
    .from("scan_events")
    .select("stage")
    .eq("id", payload.event_id)
    .maybeSingle();

  if (!evtRow) {
    return { error: "Evento de bipagem não encontrado." };
  }

  const { error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    evtRow.stage as ScanStage
  );
  if (stateErr) {
    return { error: stateErr };
  }

  const barcode = payload.raw_barcode.trim();
  const inferredType: BarcodeType = /^\d{14}$/.test(barcode)
    ? "dun14"
    : /^\d{13}$/.test(barcode)
    ? "ean13"
    : "other";

  const bcValidation = validateBarcode(barcode, inferredType);
  if (!bcValidation.valid) {
    return { error: bcValidation.error ?? "Código de barras inválido." };
  }

  const { error: linkError } = await supabase.from("product_barcodes").insert({
    product_id: payload.product_id,
    client_id: payload.client_id,
    barcode,
    barcode_type: inferredType,
    is_primary: false,
    pending_approval: true,
    linked_by: operator.id,
    linked_load_id: payload.load_id,
    linked_scan_event_id: payload.event_id,
  });

  if (linkError && linkError.code !== "23505") {
    return { error: linkError.message };
  }

  // 3.2 (v4): Keep scan_event as unknown_barcode (does NOT count) until supervisor approves the pending link
  const { data: product } = await supabase
    .from("products")
    .select("id, client_sku, name")
    .eq("id", payload.product_id)
    .single();

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "barcode_link_pending",
    description: `Vínculo pendente criado: código ${barcode} → [${product?.client_sku ?? "-"}] ${product?.name ?? "Produto"} (aguardando aprovação do supervisor, sem somar)`,
  });

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/catalog");

  return {
    status: "pending_approval" as const,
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
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    payload.stage
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para esta ação." };
  }

  const rows = payload.items
    .filter((i) => i.remaining_qty > 0)
    .map((item) => ({
      load_id: payload.load_id,
      stage: payload.stage,
      product_id: item.product_id,
      raw_barcode: `PALLET:${payload.pallet_code}`,
      pallet_code: payload.pallet_code,
      qty: Math.round(item.remaining_qty),
      scan_mode: "pallet_bulk" as const,
      status: "matched" as const,
      scanned_by: operator.id,
    }));

  if (rows.length === 0) {
    return { success: true };
  }

  if (payload.stage === "destination" && load.status === "in_transit") {
    await supabase
      .from("loads")
      .update({ status: "dest_checking" })
      .eq("id", payload.load_id)
      .eq("status", "in_transit");
  }

  const { error } = await supabase.from("scan_events").insert(rows);
  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "pallet_bulk_confirmed",
    description: `Palete ${payload.pallet_code} confirmado na etapa ${
      STAGE_LABELS[payload.stage] ?? payload.stage
    } (${rows.reduce((a, r) => a + r.qty, 0)} cx)`,
  });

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
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    "destination"
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para conferência no destino." };
  }

  if (payload.remaining_qty <= 0) {
    return { success: true };
  }

  if (load.status === "in_transit") {
    await supabase
      .from("loads")
      .update({ status: "dest_checking" })
      .eq("id", payload.load_id)
      .eq("status", "in_transit");
  }

  const { error } = await supabase.from("scan_events").insert({
    load_id: payload.load_id,
    stage: "destination",
    product_id: payload.product_id,
    raw_barcode: "VISUAL_OK_ITEM",
    pallet_code: payload.pallet_code,
    qty: Math.round(payload.remaining_qty),
    scan_mode: "visual_ok",
    status: "matched",
    scanned_by: operator.id,
  });

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "visual_ok_checked",
    description: `OK Visual registrado no destino (+${Math.round(payload.remaining_qty)} cx${payload.pallet_code ? ` no palete ${payload.pallet_code}` : ""})`,
  });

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
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    payload.load_id,
    "destination"
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para conclusão no destino." };
  }

  const rows = payload.items
    .filter((i) => i.remaining_qty > 0)
    .map((item) => ({
      load_id: payload.load_id,
      stage: "destination" as const,
      product_id: item.product_id,
      raw_barcode: "VISUAL_OK_CARGA_COMPLETA",
      pallet_code: item.pallet_code,
      qty: Math.round(item.remaining_qty),
      scan_mode: "visual_ok" as const,
      status: "matched" as const,
      scanned_by: operator.id,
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

  // 3.1 (v4): Reconcile full load before computing final status
  const [{ data: expAll }, { data: scanAll }, { count: openDivCount }] =
    await Promise.all([
      supabase
        .from("load_expected_items")
        .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
        .eq("load_id", payload.load_id),
      supabase
        .from("scan_events")
        .select("product_id, stage, pallet_code, qty, scan_mode, status, products(client_sku, name)")
        .eq("load_id", payload.load_id)
        .eq("status", "matched"),
      supabase
        .from("divergences")
        .select("id", { count: "exact", head: true })
        .eq("load_id", payload.load_id)
        .eq("resolved", false),
    ]);

  const expRecords: ExpectedItemRecord[] = (expAll ?? []).map((item) => {
    const prod = Array.isArray(item.products) ? item.products[0] : item.products;
    return {
      product_id: item.product_id,
      client_sku: prod?.client_sku ?? "",
      product_name: prod?.name ?? "Produto",
      pallet_code: item.pallet_code,
      expected_qty: item.expected_qty,
    };
  });
  const scanRecords: ScanEventRecord[] = (scanAll ?? []).map((s) => {
    const prod = Array.isArray(s.products) ? s.products[0] : s.products;
    return {
      product_id: s.product_id,
      client_sku: prod?.client_sku ?? null,
      product_name: prod?.name ?? null,
      stage: s.stage as ScanStage,
      pallet_code: s.pallet_code,
      qty: s.qty,
      scan_mode: (s.scan_mode as "box" | "pallet_bulk" | "visual_ok") ?? "box",
      status: s.status,
    };
  });
  const rec = reconcileLoad(expRecords, scanRecords);

  const finalStatus = computeFinalLoadStatus({
    originDivergencesCount: rec.originDivergences.length,
    destinationDivergencesCount: rec.destinationDivergences.length,
    openDivergencesCount: openDivCount ?? 0,
  });

  const { error: loadErr } = await supabase
    .from("loads")
    .update({
      status: finalStatus,
      received_at: new Date().toISOString(),
    })
    .eq("id", payload.load_id);

  if (loadErr) {
    return { error: loadErr.message };
  }

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: finalStatus === "divergent" ? "dest_divergence" : "dest_completed",
    description:
      finalStatus === "divergent"
        ? `Descarga concluída via OK Visual (${rows.reduce((a, r) => a + r.qty, 0)} cx), mantendo status Com Divergência por pendência aberta na coleta`
        : `Carga concluída no Destino via OK Visual (${rows.reduce((a, r) => a + r.qty, 0)} cx confirmadas visualmente)`,
  });

  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  redirect(`/loads/${payload.load_id}`);
}

export async function revertScanEventAction(loadId: string, eventId: string) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: evt } = await supabase
    .from("scan_events")
    .select("id, stage, raw_barcode, qty, status")
    .eq("id", eventId)
    .eq("load_id", loadId)
    .maybeSingle();

  if (!evt) {
    return { error: "Leitura não encontrada para desfazer." };
  }

  if (evt.status === "reverted") {
    return { error: "Esta leitura já foi desfeita." };
  }

  const { error: stateErr } = await getLoadForScan(
    supabase,
    loadId,
    evt.stage as ScanStage
  );
  if (stateErr) {
    return { error: stateErr };
  }

  const { error } = await supabase
    .from("scan_events")
    .update({ status: "reverted" })
    .eq("id", eventId);

  if (error) {
    return { error: error.message };
  }

  // 3.2 (v4): Remove any pending barcode link associated with this scan event (no catalog residue)
  await supabase
    .from("product_barcodes")
    .delete()
    .eq("linked_scan_event_id", eventId)
    .eq("pending_approval", true);

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "scan_reverted",
    description: `Leitura desfeita (${evt.raw_barcode}, ${evt.qty} cx na etapa ${
      STAGE_LABELS[evt.stage] ?? evt.stage
    })`,
  });

  revalidatePath(`/loads/${loadId}/scan`);
  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function savePalletSealAction(
  loadId: string,
  palletCode: string,
  sealNumber: string
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { load, error: stateErr } = await getLoadForScan(
    supabase,
    loadId,
    "origin"
  );
  if (!load) {
    return { error: stateErr ?? "Carga bloqueada para alterar lacre." };
  }

  const currentSeals =
    (load.pallet_seals as Record<string, string> | null) ?? {};
  const updatedSeals = { ...currentSeals };
  const cleanSeal = sealNumber.trim();
  if (cleanSeal) {
    updatedSeals[palletCode] = cleanSeal;
  } else {
    delete updatedSeals[palletCode];
  }

  const { error } = await supabase
    .from("loads")
    .update({ pallet_seals: updatedSeals })
    .eq("id", loadId);

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "pallet_seal_updated",
    description: cleanSeal
      ? `Lacre ${cleanSeal} registrado no palete ${palletCode}`
      : `Lacre removido do palete ${palletCode}`,
  });

  revalidatePath(`/loads/${loadId}/scan`);
  revalidatePath(`/loads/${loadId}`);
  return { success: true };
}

export async function recordUnexpectedBoxDecisionAction(payload: {
  load_id: string;
  event_id: string | null;
  raw_barcode: string;
  decision: "separate" | "call_supervisor";
  stage?: ScanStage;
}) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  if (payload.event_id) {
    await supabase
      .from("scan_events")
      .update({ status: "reverted" })
      .eq("id", payload.event_id)
      .eq("load_id", payload.load_id);

    if (payload.decision === "separate") {
      await supabase
        .from("product_barcodes")
        .delete()
        .eq("linked_scan_event_id", payload.event_id)
        .eq("pending_approval", true);
    }
  }

  const now = new Date();
  const calledAt = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    hour: "2-digit",
    minute: "2-digit",
  }).format(now);

  if (payload.decision === "call_supervisor") {
    await supabase.from("supervisor_calls").insert({
      load_id: payload.load_id,
      scan_event_id: payload.event_id,
      raw_barcode: payload.raw_barcode,
      stage: payload.stage ?? "destination",
      called_by: operator.id,
      called_by_name: operator.full_name,
    });
  }

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type:
      payload.decision === "separate"
        ? "unexpected_box_separated"
        : "supervisor_called_for_box",
    description:
      payload.decision === "separate"
        ? `Caixa fora da lista (${payload.raw_barcode}) separada sem somar`
        : `Supervisor chamado às ${calledAt} para caixa fora da lista (${payload.raw_barcode})`,
  });

  revalidatePath(`/loads/${payload.load_id}/scan`);
  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  return { success: true, calledAt };
}
