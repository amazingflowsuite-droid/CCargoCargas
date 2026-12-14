"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { ScanMode, ScanStage } from "@/lib/types";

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
 * US-15: Finalizes Origin collection after operator compares the scanned summary
 * against the client's physical paper manifest.
 */
export async function submitOriginPaperComparisonAction(payload: {
  load_id: string;
  paper_matched_100: boolean;
  paper_items: Array<{ product_id: string; paper_qty: number }>;
  reason: string;
  photo_url: string | null;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  // Update manifest photo if operator snapped the paper during comparison
  if (payload.photo_url) {
    await supabase
      .from("loads")
      .update({ manifest_photo_url: payload.photo_url })
      .eq("id", payload.load_id);
  }

  // Replace expected items with paper quantities so Origin vs Paper is audited accurately
  const validPaperItems = payload.paper_items.filter(
    (i) => Boolean(i.product_id) && i.paper_qty >= 0
  );

  if (validPaperItems.length > 0) {
    await supabase
      .from("load_expected_items")
      .delete()
      .eq("load_id", payload.load_id);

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

  // Idempotently replace unresolved origin divergences
  await supabase
    .from("divergences")
    .delete()
    .eq("load_id", payload.load_id)
    .eq("stage", "origin")
    .eq("resolved", false);

  if (
    !payload.paper_matched_100 &&
    reconciliation.hasExpectedList &&
    reconciliation.originDivergences.length > 0
  ) {
    const divRows = reconciliation.originDivergences.map((d) => ({
      load_id: payload.load_id,
      stage: "origin" as const,
      product_id: d.product_id,
      divergence_type: d.divergence_type,
      expected_qty: d.expected_qty,
      scanned_qty: d.scanned_qty,
      diff_qty: d.diff_qty,
      reason:
        payload.reason.trim() ||
        "Diferença identificada contra o papel do cliente na Origem",
      photo_url: payload.photo_url,
      reported_by: user.id,
    }));

    const { error: divErr } = await supabase.from("divergences").insert(divRows);
    if (divErr) {
      return { error: divErr.message };
    }
  }

  const { error } = await supabase
    .from("loads")
    .update({
      status: "in_transit",
      dispatched_at: new Date().toISOString(),
    })
    .eq("id", payload.load_id);

  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${payload.load_id}`);
  revalidatePath("/dashboard");
  return {
    success: true,
    divergencesCount: payload.paper_matched_100
      ? 0
      : reconciliation.originDivergences.length,
  };
}

export async function finalizeReceivingAction(
  loadId: string,
  reason: string,
  photoUrl: string | null
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  const reconciliation = await loadReconciliationInputs(loadId);

  await supabase
    .from("divergences")
    .delete()
    .eq("load_id", loadId)
    .eq("stage", "destination")
    .eq("resolved", false);

  if (reconciliation.destinationDivergences.length > 0) {
    const rows = reconciliation.destinationDivergences.map((d) => ({
      load_id: loadId,
      stage: "destination" as const,
      product_id: d.product_id,
      divergence_type: d.divergence_type,
      expected_qty: d.expected_qty,
      scanned_qty: d.scanned_qty,
      diff_qty: d.diff_qty,
      reason: reason.trim() || "Divergência identificada na descarga",
      photo_url: photoUrl,
      reported_by: user.id,
    }));

    const { error: divErr } = await supabase.from("divergences").insert(rows);
    if (divErr) {
      return { error: divErr.message };
    }
  }

  const finalStatus =
    reconciliation.destinationDivergences.length > 0 ? "divergent" : "completed";

  const { error: loadErr } = await supabase
    .from("loads")
    .update({
      status: finalStatus,
      received_at: new Date().toISOString(),
    })
    .eq("id", loadId);

  if (loadErr) {
    return { error: loadErr.message };
  }

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true, status: finalStatus };
}

export async function resolveDivergenceAction(
  loadId: string,
  divergenceId: string,
  resolutionNote: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: "Usuário não autenticado." };
  }

  const { error } = await supabase
    .from("divergences")
    .update({
      resolved: true,
      resolution_note: resolutionNote.trim() || "Resolvido pela supervisão",
      resolved_by: user.id,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", divergenceId);

  if (error) {
    return { error: error.message };
  }

  revalidatePath(`/loads/${loadId}`);
  revalidatePath("/dashboard");
  return { success: true };
}
