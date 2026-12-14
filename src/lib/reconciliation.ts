import type { DivergenceType, ScanMode, ScanStage } from "./types";

export interface ExpectedItemRecord {
  product_id: string;
  client_sku: string;
  product_name: string;
  pallet_code: string | null;
  expected_qty: number;
}

export interface ScanEventRecord {
  product_id: string | null;
  client_sku?: string | null;
  product_name?: string | null;
  stage: ScanStage;
  pallet_code: string | null;
  qty: number;
  scan_mode?: ScanMode;
  status: string;
}

export interface PalletAllocation {
  pallet_code: string;
  qty: number;
}

export interface AuditModeCounts {
  box: number;
  pallet_bulk: number;
  visual_ok: number;
}

export interface StageScanSummaryItem {
  product_id: string;
  client_sku: string;
  product_name: string;
  pallet_code: string | null;
  expected_qty: number;
  scanned_qty: number;
  is_unexpected: boolean;
  pallets: PalletAllocation[];
}

export interface ProductComparisonRow {
  product_id: string;
  client_sku: string;
  product_name: string;
  expected_qty: number;
  origin_qty: number;
  destination_qty: number;
  baseline_qty: number;
  origin_diff: number;
  destination_diff: number;
  origin_pallets: PalletAllocation[];
  dest_modes: AuditModeCounts;
}

export interface PalletGroupSummary {
  pallet_code: string;
  total_boxes: number;
  items: Array<{
    product_id: string;
    client_sku: string;
    product_name: string;
    qty: number;
  }>;
}

export interface DivergenceDraft {
  product_id: string;
  divergence_type: DivergenceType;
  expected_qty: number;
  scanned_qty: number;
  diff_qty: number;
}

/**
 * Builds the expected arrival checklist for Destination:
 * - If Origin scanned boxes, Destination expects what physically left Origin (preserving pallet locations!).
 * - Otherwise, falls back to load_expected_items.
 */
export function buildEffectiveExpectedForDestination(
  expected: ExpectedItemRecord[],
  allScans: ScanEventRecord[]
): ExpectedItemRecord[] {
  const originScans = allScans.filter(
    (s) => s.stage === "origin" && s.status !== "reverted" && Boolean(s.product_id)
  );

  if (originScans.length === 0) {
    return expected;
  }

  const metaByProduct = new Map<string, { sku: string; name: string }>();
  for (const e of expected) {
    metaByProduct.set(e.product_id, {
      sku: e.client_sku,
      name: e.product_name,
    });
  }

  const grouped = new Map<
    string,
    { product_id: string; pallet_code: string | null; qty: number }
  >();

  for (const s of originScans) {
    const pid = s.product_id!;
    if (!metaByProduct.has(pid)) {
      metaByProduct.set(pid, {
        sku: s.client_sku ?? pid.slice(0, 6),
        name: s.product_name ?? "Produto",
      });
    }
    const key = `${pid}::${s.pallet_code ?? ""}`;
    const prev = grouped.get(key);
    if (prev) {
      prev.qty += s.qty;
    } else {
      grouped.set(key, {
        product_id: pid,
        pallet_code: s.pallet_code || null,
        qty: s.qty,
      });
    }
  }

  return Array.from(grouped.values()).map((g) => {
    const meta = metaByProduct.get(g.product_id)!;
    return {
      product_id: g.product_id,
      client_sku: meta.sku,
      product_name: meta.name,
      pallet_code: g.pallet_code,
      expected_qty: g.qty,
    };
  });
}

/**
 * Builds the live checklist for the active scanning stage (Origin or Destination).
 */
export function buildStageScanSummary(
  expected: ExpectedItemRecord[],
  scans: ScanEventRecord[],
  stage: ScanStage
): StageScanSummaryItem[] {
  const activeExpected =
    stage === "destination"
      ? buildEffectiveExpectedForDestination(expected, scans)
      : expected;

  const activeScans = scans.filter(
    (s) => s.stage === stage && s.status !== "reverted" && Boolean(s.product_id)
  );

  const palletScanMap = new Map<string, number>();
  const looseScanByProduct = new Map<string, number>();
  const palletsByProduct = new Map<string, Map<string, number>>();
  const productMeta = new Map<string, { sku: string; name: string }>();

  for (const item of activeExpected) {
    productMeta.set(item.product_id, {
      sku: item.client_sku,
      name: item.product_name,
    });
    if (item.pallet_code) {
      const pMap = palletsByProduct.get(item.product_id) ?? new Map<string, number>();
      if (!pMap.has(item.pallet_code)) pMap.set(item.pallet_code, 0);
      palletsByProduct.set(item.product_id, pMap);
    }
  }

  for (const scan of activeScans) {
    const pid = scan.product_id!;
    if (!productMeta.has(pid)) {
      productMeta.set(pid, {
        sku: scan.client_sku ?? pid.slice(0, 6),
        name: scan.product_name ?? "Produto não previsto",
      });
    }

    if (scan.pallet_code) {
      const key = `${pid}::${scan.pallet_code}`;
      palletScanMap.set(key, (palletScanMap.get(key) ?? 0) + scan.qty);

      const pMap = palletsByProduct.get(pid) ?? new Map<string, number>();
      pMap.set(scan.pallet_code, (pMap.get(scan.pallet_code) ?? 0) + scan.qty);
      palletsByProduct.set(pid, pMap);
    } else {
      looseScanByProduct.set(pid, (looseScanByProduct.get(pid) ?? 0) + scan.qty);
    }
  }

  const getProductPallets = (pid: string): PalletAllocation[] => {
    const pMap = palletsByProduct.get(pid);
    if (!pMap) return [];
    return Array.from(pMap.entries())
      .filter(([, q]) => q > 0)
      .map(([pallet_code, qty]) => ({ pallet_code, qty }));
  };

  // When scanning at Origin without a pre-loaded list (Scan-First flow),
  // consolidate one row per product while displaying its pallet tags (US-15 + US-18).
  if (stage === "origin" && activeExpected.length === 0) {
    const totalByProduct = new Map<string, number>();
    for (const scan of activeScans) {
      const pid = scan.product_id!;
      totalByProduct.set(pid, (totalByProduct.get(pid) ?? 0) + scan.qty);
    }

    return Array.from(totalByProduct.entries()).map(([pid, total]) => {
      const meta = productMeta.get(pid)!;
      return {
        product_id: pid,
        client_sku: meta.sku,
        product_name: meta.name,
        pallet_code: null,
        expected_qty: 0,
        scanned_qty: total,
        is_unexpected: false,
        pallets: getProductPallets(pid),
      };
    });
  }

  const summary: StageScanSummaryItem[] = activeExpected.map((item) => {
    const palletScanned = item.pallet_code
      ? palletScanMap.get(`${item.product_id}::${item.pallet_code}`) ?? 0
      : 0;

    return {
      product_id: item.product_id,
      client_sku: item.client_sku,
      product_name: item.product_name,
      pallet_code: item.pallet_code,
      expected_qty: item.expected_qty,
      scanned_qty: palletScanned,
      is_unexpected: false,
      pallets: getProductPallets(item.product_id),
    };
  });

  const rowsByProduct = new Map<string, StageScanSummaryItem[]>();
  for (const row of summary) {
    const list = rowsByProduct.get(row.product_id) ?? [];
    list.push(row);
    rowsByProduct.set(row.product_id, list);
  }

  for (const [pid, looseTotal] of looseScanByProduct.entries()) {
    const rows = rowsByProduct.get(pid);
    if (!rows || rows.length === 0) {
      const meta = productMeta.get(pid)!;
      summary.push({
        product_id: pid,
        client_sku: meta.sku,
        product_name: meta.name,
        pallet_code: null,
        expected_qty: 0,
        scanned_qty: looseTotal,
        is_unexpected: activeExpected.length > 0,
        pallets: getProductPallets(pid),
      });
      continue;
    }

    let remaining = looseTotal;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const isLast = i === rows.length - 1;
      if (isLast) {
        row.scanned_qty += remaining;
        remaining = 0;
      } else {
        const capacity = Math.max(0, row.expected_qty - row.scanned_qty);
        const allocate = Math.min(remaining, capacity);
        row.scanned_qty += allocate;
        remaining -= allocate;
      }
    }
  }

  for (const [key, qty] of palletScanMap.entries()) {
    const [pid, palletCode] = key.split("::");
    const matchedExpected = activeExpected.some(
      (e) => e.product_id === pid && e.pallet_code === palletCode
    );
    if (!matchedExpected) {
      // If product exists in expected (under another pallet or null pallet), add to its row
      const existingRows = rowsByProduct.get(pid);
      if (existingRows && existingRows.length > 0) {
        existingRows[existingRows.length - 1].scanned_qty += qty;
      } else {
        const meta = productMeta.get(pid) ?? {
          sku: pid.slice(0, 6),
          name: "Produto",
        };
        summary.push({
          product_id: pid,
          client_sku: meta.sku,
          product_name: meta.name,
          pallet_code: palletCode || null,
          expected_qty: 0,
          scanned_qty: qty,
          is_unexpected: activeExpected.length > 0,
          pallets: getProductPallets(pid),
        });
      }
    }
  }

  return summary;
}

/**
 * Reconciles Expected x Origin x Destination across the entire load,
 * including pallet locations (US-18) and verification mode breakdown (US-17).
 */
export function reconcileLoad(
  expected: ExpectedItemRecord[],
  scans: ScanEventRecord[]
): {
  hasExpectedList: boolean;
  hasOriginCheck: boolean;
  totalOriginBoxes: number;
  totalDestinationBoxes: number;
  rows: ProductComparisonRow[];
  palletGroups: PalletGroupSummary[];
  destAuditTotals: AuditModeCounts;
  originDivergences: DivergenceDraft[];
  destinationDivergences: DivergenceDraft[];
} {
  const validScans = scans.filter(
    (s) => s.status !== "reverted" && Boolean(s.product_id)
  );

  const hasExpectedList = expected.length > 0;
  const hasOriginCheck = validScans.some((s) => s.stage === "origin");

  const productMeta = new Map<string, { sku: string; name: string }>();
  const expectedMap = new Map<string, number>();
  const originMap = new Map<string, number>();
  const destMap = new Map<string, number>();
  const originPalletsByProduct = new Map<string, Map<string, number>>();
  const palletGroupMap = new Map<string, Map<string, number>>();
  const destModesByProduct = new Map<string, AuditModeCounts>();
  const destAuditTotals: AuditModeCounts = {
    box: 0,
    pallet_bulk: 0,
    visual_ok: 0,
  };

  for (const item of expected) {
    productMeta.set(item.product_id, {
      sku: item.client_sku,
      name: item.product_name,
    });
    expectedMap.set(
      item.product_id,
      (expectedMap.get(item.product_id) ?? 0) + item.expected_qty
    );

    if (!hasOriginCheck && item.pallet_code && item.expected_qty > 0) {
      const pMap =
        originPalletsByProduct.get(item.product_id) ?? new Map<string, number>();
      pMap.set(
        item.pallet_code,
        (pMap.get(item.pallet_code) ?? 0) + item.expected_qty
      );
      originPalletsByProduct.set(item.product_id, pMap);

      const gMap = palletGroupMap.get(item.pallet_code) ?? new Map<string, number>();
      gMap.set(item.product_id, (gMap.get(item.product_id) ?? 0) + item.expected_qty);
      palletGroupMap.set(item.pallet_code, gMap);
    }
  }

  for (const scan of validScans) {
    const pid = scan.product_id!;
    if (!productMeta.has(pid)) {
      productMeta.set(pid, {
        sku: scan.client_sku ?? pid.slice(0, 6),
        name: scan.product_name ?? "Produto não previsto",
      });
    }

    if (scan.stage === "origin") {
      originMap.set(pid, (originMap.get(pid) ?? 0) + scan.qty);
      if (scan.pallet_code) {
        const pMap = originPalletsByProduct.get(pid) ?? new Map<string, number>();
        pMap.set(scan.pallet_code, (pMap.get(scan.pallet_code) ?? 0) + scan.qty);
        originPalletsByProduct.set(pid, pMap);

        const gMap =
          palletGroupMap.get(scan.pallet_code) ?? new Map<string, number>();
        gMap.set(pid, (gMap.get(pid) ?? 0) + scan.qty);
        palletGroupMap.set(scan.pallet_code, gMap);
      }
    } else {
      destMap.set(pid, (destMap.get(pid) ?? 0) + scan.qty);
      const mode: ScanMode = scan.scan_mode ?? "box";
      const currentModes = destModesByProduct.get(pid) ?? {
        box: 0,
        pallet_bulk: 0,
        visual_ok: 0,
      };
      currentModes[mode] += scan.qty;
      destModesByProduct.set(pid, currentModes);
      destAuditTotals[mode] += scan.qty;
    }
  }

  const allProductIds = Array.from(
    new Set([...expectedMap.keys(), ...originMap.keys(), ...destMap.keys()])
  );

  const rows: ProductComparisonRow[] = [];
  const originDivergences: DivergenceDraft[] = [];
  const destinationDivergences: DivergenceDraft[] = [];
  let totalOriginBoxes = 0;
  let totalDestinationBoxes = 0;

  for (const pid of allProductIds) {
    const meta = productMeta.get(pid)!;
    const exp = expectedMap.get(pid) ?? 0;
    const orig = originMap.get(pid) ?? 0;
    const dest = destMap.get(pid) ?? 0;

    totalOriginBoxes += orig;
    totalDestinationBoxes += dest;

    const baseline = hasOriginCheck ? orig : exp;
    const originDiff = hasExpectedList ? orig - exp : 0;
    const destDiff = dest - baseline;

    const pMap = originPalletsByProduct.get(pid);
    const originPallets: PalletAllocation[] = pMap
      ? Array.from(pMap.entries()).map(([pallet_code, qty]) => ({
          pallet_code,
          qty,
        }))
      : [];

    rows.push({
      product_id: pid,
      client_sku: meta.sku,
      product_name: meta.name,
      expected_qty: exp,
      origin_qty: orig,
      destination_qty: dest,
      baseline_qty: baseline,
      origin_diff: originDiff,
      destination_diff: destDiff,
      origin_pallets: originPallets,
      dest_modes: destModesByProduct.get(pid) ?? {
        box: 0,
        pallet_bulk: 0,
        visual_ok: 0,
      },
    });

    if (hasExpectedList && originDiff !== 0) {
      originDivergences.push({
        product_id: pid,
        divergence_type:
          exp === 0 ? "unexpected_item" : originDiff < 0 ? "missing" : "excess",
        expected_qty: exp,
        scanned_qty: orig,
        diff_qty: originDiff,
      });
    }

    if (destDiff !== 0) {
      destinationDivergences.push({
        product_id: pid,
        divergence_type:
          baseline === 0
            ? "unexpected_item"
            : destDiff < 0
            ? "missing"
            : "excess",
        expected_qty: baseline,
        scanned_qty: dest,
        diff_qty: destDiff,
      });
    }
  }

  const palletGroups: PalletGroupSummary[] = Array.from(
    palletGroupMap.entries()
  )
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR", { numeric: true }))
    .map(([pallet_code, prodMap]) => {
      const items = Array.from(prodMap.entries()).map(([pid, qty]) => {
        const meta = productMeta.get(pid)!;
        return {
          product_id: pid,
          client_sku: meta.sku,
          product_name: meta.name,
          qty,
        };
      });
      const total_boxes = items.reduce((acc, i) => acc + i.qty, 0);
      return { pallet_code, total_boxes, items };
    });

  return {
    hasExpectedList,
    hasOriginCheck,
    totalOriginBoxes,
    totalDestinationBoxes,
    rows,
    palletGroups,
    destAuditTotals,
    originDivergences,
    destinationDivergences,
  };
}
