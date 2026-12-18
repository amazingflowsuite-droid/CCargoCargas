"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getAuthenticatedOperator, recordLoadAudit } from "@/lib/audit";
import {
  canCancelLoad,
  canEditLoadMetadata,
  canFinalizeDestination,
  canReleaseOrigin,
  canReopenLoad,
  computeFinalLoadStatus,
  isSupervisorRole,
  TRIAGE_STATUS_LABELS,
} from "@/lib/load-state-machine";
import {
  validateNonNegativeIntegerQty,
  validateVehiclePlate,
} from "@/lib/validations";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type {
  DivergenceTriageStatus,
  LoadStatus,
  ScanMode,
  ScanStage,
} from "@/lib/types";

async function loadReconciliationInputs(loadId: string) {
  const supabase = await createClient();
  const [{ data: expected }, { data: scans }] = await Promise.all([
    supabase
      .from("load_expected_items")
      .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
      .eq("load_id", loadId),
    supabase
      .from("scan_events")
      .select(
        "product_id, stage, pallet_code, qty, scan_mode, status, products(client_sku, name)"
      )
      .eq("load_id", loadId)
      .neq("status", "reverted"),
  ]);

  const expectedRecords: ExpectedItemRecord[] = (expected ?? []).map((item) => {
    const prod = Array.isArray(item.products) ? item.products[0] : item.products;
    return {
      product_id: item.product_id,
      client_sku: prod?.client_sku ?? "",
      product_name: prod?.name ?? "Produto",
      pallet_code: item.pallet_code,
      expected_qty: item.expected_qty,
    };
  });

  const scanRecords: ScanEventRecord[] = (scans ?? []).map((s) => {
    const prod = Array.isArray(s.products) ? s.products[0] : s.products;
    return {
      product_id: s.product_id,
      client_sku: prod?.client_sku ?? null,
      product_name: prod?.name ?? null,
      stage: s.stage as ScanStage,
      pallet_code: s.pallet_code,
      qty: s.qty,
      scan_mode: (s.scan_mode as ScanMode) ?? "box",
      status: s.status,
    };
  });

  return reconcileLoad(expectedRecords, scanRecords);
}

/**
 * US-15 & 3.1/3.2: Finalizes Origin collection after operator enters/confirms
 * the client's physical paper manifest independently from scanned boxes.
 */
export async function submitOriginPaperComparisonAction(payload: {
  load_id: string;
  paper_matched_100: boolean;
  paper_items: Array<{ product_id: string; paper_qty: number }>;
  reason: string;
  photo_url: string | null;
  used_shortcut?: boolean;
  allow_empty_confirmed?: boolean;
  empty_reason?: string;
}) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: load } = await supabase
    .from("loads")
    .select("id, status, load_code, no_paper_exception, no_paper_authorized_by, no_paper_authorized_name, no_paper_reason")
    .eq("id", payload.load_id)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  const preRec = await loadReconciliationInputs(payload.load_id);
  const stateCheck = canReleaseOrigin(
    load.status as LoadStatus,
    preRec.totalOriginBoxes,
    Boolean(payload.allow_empty_confirmed),
    payload.empty_reason
  );

  if (!stateCheck.allowed) {
    return { error: stateCheck.reason ?? "Transição não permitida." };
  }

  const isNoPaperRelease = Boolean(payload.used_shortcut);

  if (!isNoPaperRelease) {
    for (const item of payload.paper_items) {
      const qtyCheck = validateNonNegativeIntegerQty(item.paper_qty);
      if (!qtyCheck.valid) {
        return { error: `Quantidade no papel inválida: ${qtyCheck.error}` };
      }
    }
  }

  if (payload.photo_url) {
    await supabase
      .from("loads")
      .update({ manifest_photo_url: payload.photo_url })
      .eq("id", payload.load_id);
  }

  const validPaperItems = isNoPaperRelease
    ? []
    : payload.paper_items.filter(
        (i) => Boolean(i.product_id) && i.paper_qty >= 0
      );

  // US-V2-01: Expected quantities (paper/manifest) are IMMUTABLE once registered.
  // Never delete or overwrite existing load_expected_items during origin release.
  // 3.1 (v4): Never fabricate paper quantities when releasing without paper.
  const { count: existingExpectedCount } = await supabase
    .from("load_expected_items")
    .select("id", { count: "exact", head: true })
    .eq("load_id", payload.load_id);

  if (!isNoPaperRelease && (existingExpectedCount ?? 0) === 0 && validPaperItems.length > 0) {
    const rowsToInsert = validPaperItems
      .filter((i) => i.paper_qty > 0)
      .map((item) => ({
        load_id: payload.load_id,
        product_id: item.product_id,
        pallet_code: null,
        expected_qty: Math.round(item.paper_qty),
        source: "paper_check" as const,
      }));

    if (rowsToInsert.length > 0) {
      const { error: expErr } = await supabase
        .from("load_expected_items")
        .insert(rowsToInsert);
      if (expErr) {
        return { error: expErr.message };
      }
    }
  }

  const reconciliation = await loadReconciliationInputs(payload.load_id);
  if (
    !isNoPaperRelease &&
    !reconciliation.hasExpectedList &&
    reconciliation.totalOriginBoxes > 0
  ) {
    return {
      error:
        "Informe a quantidade esperada do papel/nota (ou escolha 'Concluir sem papel') antes de liberar a carga.",
    };
  }
  const hasOriginDiffs =
    reconciliation.hasExpectedList &&
    reconciliation.originDivergences.length > 0;

  if (payload.paper_matched_100 && hasOriginDiffs) {
    return {
      error:
        "A quantidade informada do papel difere do que foi bipado na origem. Use a opção de registrar diferença com justificativa.",
    };
  }

  await supabase
    .from("divergences")
    .delete()
    .eq("load_id", payload.load_id)
    .eq("stage", "origin")
    .eq("resolved", false);

  if (hasOriginDiffs) {
    const finalReason =
      payload.reason.trim() ||
      payload.empty_reason?.trim() ||
      "Diferença identificada contra o papel do cliente na Origem";

    const divRows = reconciliation.originDivergences.map((d) => ({
      load_id: payload.load_id,
      stage: "origin" as const,
      product_id: d.product_id,
      divergence_type: d.divergence_type,
      expected_qty: d.expected_qty,
      scanned_qty: d.scanned_qty,
      diff_qty: d.diff_qty,
      reason: finalReason,
      photo_url: payload.photo_url,
      reported_by: operator.id,
      triage_status: "open" as const,
    }));

    const { error: divErr } = await supabase.from("divergences").insert(divRows);
    if (divErr) {
      return { error: divErr.message };
    }
  }

  const now = new Date().toISOString();
  const isNoPaperLoad = Boolean(isNoPaperRelease || load.no_paper_exception);
  const { error } = await supabase
    .from("loads")
    .update({
      status: "in_transit",
      dispatched_at: now,
      paper_checked_at: isNoPaperLoad ? null : now,
      paper_checked_by: isNoPaperLoad ? null : operator.id,
      paper_shortcut_used: isNoPaperRelease,
      no_paper_exception: isNoPaperLoad,
      no_paper_authorized_by:
        load.no_paper_authorized_by ?? (isNoPaperLoad ? operator.id : null),
      no_paper_authorized_name:
        load.no_paper_authorized_name ??
        (isNoPaperLoad ? operator.full_name : null),
      no_paper_reason:
        load.no_paper_reason ??
        (isNoPaperLoad
          ? payload.reason.trim() || "Ausência de papel registrada na liberação"
          : null),
      origin_notes: isNoPaperLoad
        ? payload.reason.trim() ||
          load.no_paper_reason ||
          "Coleta liberada sem papel (exceção)"
        : payload.reason.trim() || null,
    })
    .eq("id", payload.load_id);

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: payload.load_id,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: hasOriginDiffs
      ? "origin_divergence"
      : isNoPaperLoad
      ? "paper_shortcut_used"
      : "origin_released",
    description: hasOriginDiffs
      ? `Carga liberada na Origem com ${reconciliation.originDivergences.length} divergência(s) contra o papel`
      : isNoPaperLoad
      ? `Carga liberada na Origem sem papel (exceção autorizada por ${
          load.no_paper_authorized_name ?? operator.full_name
        })`
      : "Carga conferida com papel (100% OK) e liberada para o Destino",
    reason:
      payload.empty_reason?.trim() ||
      (hasOriginDiffs || isNoPaperLoad ? payload.reason.trim() || load.no_paper_reason : null),
    metadata: {
      total_origin_boxes: reconciliation.totalOriginBoxes,
      divergences_count: reconciliation.originDivergences.length,
      used_shortcut: isNoPaperRelease,
      no_paper_exception: isNoPaperLoad,
      allow_empty_confirmed: Boolean(payload.allow_empty_confirmed),
    },
  });

  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  return {
    success: true,
    divergencesCount: reconciliation.originDivergences.length,
  };
}

export async function finalizeReceivingAction(
  loadId: string,
  reason: string,
  photoUrl: string | null,
  options?: { allow_empty_confirmed?: boolean; empty_reason?: string }
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: load } = await supabase
    .from("loads")
    .select("id, status, no_paper_exception, paper_shortcut_used")
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  const reconciliation = await loadReconciliationInputs(loadId);
  const stateCheck = canFinalizeDestination(
    load.status as LoadStatus,
    reconciliation.totalDestinationBoxes,
    Boolean(options?.allow_empty_confirmed),
    options?.empty_reason || reason
  );

  if (!stateCheck.allowed) {
    return { error: stateCheck.reason ?? "Transição não permitida." };
  }

  await supabase
    .from("divergences")
    .delete()
    .eq("load_id", loadId)
    .eq("stage", "destination")
    .eq("resolved", false);

  const hasDestDiffs = reconciliation.destinationDivergences.length > 0;
  const finalReason =
    reason.trim() ||
    options?.empty_reason?.trim() ||
    "Divergência identificada na descarga";

  if (hasDestDiffs) {
    const rows = reconciliation.destinationDivergences.map((d) => ({
      load_id: loadId,
      stage: "destination" as const,
      product_id: d.product_id,
      divergence_type: d.divergence_type,
      expected_qty: d.expected_qty,
      scanned_qty: d.scanned_qty,
      diff_qty: d.diff_qty,
      reason: finalReason,
      photo_url: photoUrl,
      reported_by: operator.id,
      triage_status: "open" as const,
    }));

    const { error: divErr } = await supabase.from("divergences").insert(rows);
    if (divErr) {
      return { error: divErr.message };
    }
  }

  const { count: openOriginOrOtherCount } = await supabase
    .from("divergences")
    .select("id", { count: "exact", head: true })
    .eq("load_id", loadId)
    .eq("resolved", false);

  const finalStatus = computeFinalLoadStatus({
    originDivergencesCount: reconciliation.originDivergences.length,
    destinationDivergencesCount: reconciliation.destinationDivergences.length,
    openDivergencesCount: openOriginOrOtherCount ?? 0,
  });

  const { error: loadErr } = await supabase
    .from("loads")
    .update({
      status: finalStatus,
      received_at: new Date().toISOString(),
      receiving_notes: reason.trim() || options?.empty_reason?.trim() || null,
    })
    .eq("id", loadId);

  if (loadErr) {
    return { error: loadErr.message };
  }

  const isNoPaper = Boolean(
    load.no_paper_exception ||
      load.paper_shortcut_used ||
      !reconciliation.hasExpectedList
  );

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: finalStatus === "divergent" ? "dest_divergence" : "dest_completed",
    description:
      finalStatus === "divergent"
        ? `Descarga encerrada com divergência em aberto (${
            reconciliation.destinationDivergences.length +
            reconciliation.originDivergences.length
          } ocorrência(s))`
        : isNoPaper
        ? "Descarga concluída sem papel (exceção)"
        : "Descarga concluída 100% OK no Destino",
    reason: reason.trim() || options?.empty_reason?.trim() || null,
    metadata: {
      total_dest_boxes: reconciliation.totalDestinationBoxes,
      divergences_count: reconciliation.destinationDivergences.length,
      origin_divergences_count: reconciliation.originDivergences.length,
      open_divergences_count: openOriginOrOtherCount ?? 0,
    },
  });

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true, status: finalStatus };
}

export async function reopenLoadAction(
  loadId: string,
  targetStage: "origin" | "destination",
  reason: string
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: load } = await supabase
    .from("loads")
    .select("id, status, no_paper_exception, paper_shortcut_used")
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  const check = canReopenLoad(
    load.status as LoadStatus,
    operator.role,
    reason
  );
  if (!check.allowed) {
    return { error: check.reason ?? "Reabertura não permitida." };
  }

  const nextStatus: LoadStatus =
    targetStage === "origin" ? "origin_checking" : "dest_checking";

  const { error } = await supabase
    .from("loads")
    .update({
      status: nextStatus,
      reopened_at: new Date().toISOString(),
      reopened_by: operator.id,
      reopen_reason: reason.trim(),
    })
    .eq("id", loadId);

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "load_reopened",
    description: `Carga reaberta pela supervisão para a etapa de ${
      targetStage === "origin" ? "Origem" : "Destino"
    }`,
    reason: reason.trim(),
  });

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function editLoadMetadataAction(
  loadId: string,
  payload: {
    load_code: string;
    origin_name: string;
    destination_name: string;
    vehicle_plate: string;
    driver_name: string;
    reason?: string;
  }
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: load } = await supabase
    .from("loads")
    .select(
      "id, status, load_code, origin_name, destination_name, vehicle_plate, driver_name"
    )
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  const editCheck = canEditLoadMetadata(
    load.status as LoadStatus,
    operator.role,
    payload.reason
  );
  if (!editCheck.allowed) {
    return { error: editCheck.reason ?? "Edição não permitida." };
  }

  const loadCode = payload.load_code.trim();
  const originName = payload.origin_name.trim();
  const destinationName = payload.destination_name.trim();
  if (!loadCode || !originName || !destinationName) {
    return { error: "Número da carga, origem e destino são obrigatórios." };
  }

  const plateCheck = validateVehiclePlate(payload.vehicle_plate);
  if (!plateCheck.valid) {
    return { error: plateCheck.error ?? "Placa inválida." };
  }

  const changes: string[] = [];
  if (load.load_code !== loadCode)
    changes.push(`Nº Carga: "${load.load_code}" → "${loadCode}"`);
  if (load.origin_name !== originName)
    changes.push(`Origem: "${load.origin_name}" → "${originName}"`);
  if (load.destination_name !== destinationName)
    changes.push(`Destino: "${load.destination_name}" → "${destinationName}"`);
  if ((load.vehicle_plate ?? "") !== (plateCheck.normalized ?? ""))
    changes.push(
      `Placa: "${load.vehicle_plate ?? "—"}" → "${plateCheck.normalized ?? "—"}"`
    );
  const newDriver = payload.driver_name.trim() || null;
  if ((load.driver_name ?? "") !== (newDriver ?? ""))
    changes.push(
      `Motorista: "${load.driver_name ?? "—"}" → "${newDriver ?? "—"}"`
    );

  const { error } = await supabase
    .from("loads")
    .update({
      load_code: loadCode,
      origin_name: originName,
      destination_name: destinationName,
      vehicle_plate: plateCheck.normalized,
      driver_name: newDriver,
    })
    .eq("id", loadId);

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "load_edited",
    description:
      changes.length > 0
        ? `Dados da carga editados: ${changes.join(" | ")}`
        : `Dados da carga salvos sem alteração de campos`,
    reason: payload.reason?.trim() || null,
  });

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function cancelLoadAction(loadId: string, reason: string) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  const { data: load } = await supabase
    .from("loads")
    .select("id, status, load_code")
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  const check = canCancelLoad(load.status as LoadStatus, reason);
  if (!check.allowed) {
    return { error: check.reason ?? "Cancelamento não permitido." };
  }

  const { error } = await supabase
    .from("loads")
    .update({
      status: "cancelled",
      cancelled_at: new Date().toISOString(),
      cancelled_by: operator.id,
      cancel_reason: reason.trim(),
    })
    .eq("id", loadId);

  if (error) {
    return { error: error.message };
  }

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "load_cancelled",
    description: `Carga ${load.load_code} cancelada`,
    reason: reason.trim(),
  });

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}

export async function deleteLoadPermanentlyAction(
  loadId: string,
  confirmCode: string
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  if (!isSupervisorRole(operator.role)) {
    return {
      error: "Apenas supervisores ou administradores podem excluir cargas definitivamente.",
    };
  }

  const { data: load } = await supabase
    .from("loads")
    .select("id, load_code")
    .eq("id", loadId)
    .maybeSingle();

  if (!load) {
    return { error: "Carga não encontrada." };
  }

  if (confirmCode.trim() !== load.load_code) {
    return {
      error: `Digite exatamente "${load.load_code}" para confirmar a exclusão definitiva.`,
    };
  }

  const { error } = await supabase.from("loads").delete().eq("id", loadId);
  if (error) {
    return { error: error.message };
  }

  revalidatePath("/dashboard");
  redirect("/dashboard");
}

export async function resolveDivergenceAction(
  loadId: string,
  divergenceId: string,
  resolutionNote: string
) {
  return updateDivergenceTriageAction(
    loadId,
    divergenceId,
    "resolved",
    null,
    resolutionNote
  );
}

export async function updateDivergenceTriageAction(
  loadId: string,
  divergenceId: string,
  triageStatus: DivergenceTriageStatus,
  assignedTo: string | null,
  resolutionNote: string
) {
  const supabase = await createClient();
  const { operator, error: authErr } = await getAuthenticatedOperator(supabase);
  if (!operator) {
    return { error: authErr ?? "Usuário não autenticado." };
  }

  if (!isSupervisorRole(operator.role)) {
    return {
      error: "Apenas supervisores ou administradores podem atualizar a tratativa de divergências.",
    };
  }

  const isResolved = triageStatus === "resolved";
  const now = new Date().toISOString();

  const { error } = await supabase
    .from("divergences")
    .update({
      triage_status: triageStatus,
      assigned_to: assignedTo || operator.id,
      resolved: isResolved,
      resolution_note:
        resolutionNote.trim() ||
        (isResolved ? "Resolvido pela supervisão" : "Em tratativa"),
      resolved_by: isResolved ? operator.id : null,
      resolved_at: isResolved ? now : null,
      updated_at: now,
    })
    .eq("id", divergenceId);

  if (error) {
    return { error: error.message };
  }

  const statusLabelPt = TRIAGE_STATUS_LABELS[triageStatus] ?? triageStatus;

  await recordLoadAudit(supabase, {
    load_id: loadId,
    actor_id: operator.id,
    actor_name: operator.full_name,
    event_type: "divergence_triage_updated",
    description: `Tratativa de divergência atualizada para "${statusLabelPt}"`,
    reason: resolutionNote.trim() || null,
  });

  // 3.1 (v3): When all divergences on a 'divergent' load are resolved, keep load status consistent
  if (isResolved) {
    const { count: remainingOpen } = await supabase
      .from("divergences")
      .select("id", { count: "exact", head: true })
      .eq("load_id", loadId)
      .eq("resolved", false);

    if ((remainingOpen ?? 0) === 0) {
      await supabase
        .from("loads")
        .update({ status: "completed" })
        .eq("id", loadId)
        .eq("status", "divergent");

      await recordLoadAudit(supabase, {
        load_id: loadId,
        actor_id: operator.id,
        actor_name: operator.full_name,
        event_type: "divergence_all_resolved",
        description:
          "Divergências resolvidas com parecer — status final: Concluída com divergência resolvida",
        reason: resolutionNote.trim() || null,
      });
    }
  }

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}
