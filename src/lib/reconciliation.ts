import type { DivergenceType, ScanStage } from "./types";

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
  status: string;
}

export interface StageScanSummaryItem {
  product_id: string;
  client_sku: string;
  product_name: string;
  pallet_code: string | null;
  expected_qty: number;
  scanned_qty: number;
  is_unexpected: boolean;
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
}

export interface DivergenceDraft {
  product_id: string;
  divergence_type: DivergenceType;
  expected_qty: number;
  scanned_qty: number;
  diff_qty: number;
}

/**
 * Builds the live checklist for the active scanning stage (Origin or Destination).
 * - Matches pallet-specific scans first.
 * - Distributes loose box-by-box scans (pallet_code = null) across expected rows of that product.
 * - Appends free-scan / unexpected products that were not in load_expected_items.
 */
export function buildStageScanSummary(
  expected: ExpectedItemRecord[],
  scans: ScanEventRecord[],
  stage: ScanStage
): StageScanSummaryItem[] {
  const activeScans = scans.filter(
    (s) => s.stage === stage && s.status !== "reverted" && Boolean(s.product_id)
  );

  const palletScanMap = new Map<string, number>();
  const looseScanByProduct = new Map<string, number>();
  const productMeta = new Map<string, { sku: string; name: string }>();

  for (const item of expected) {
    productMeta.set(item.product_id, {
      sku: item.client_sku,
      name: item.product_name,
    });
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
    } else {
      looseScanByProduct.set(pid, (looseScanByProduct.get(pid) ?? 0) + scan.qty);
    }
  }

  // First pass: assign explicit pallet scans
  const summary: StageScanSummaryItem[] = expected.map((item) => {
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
    };
  });

  // Second pass: distribute loose box scans across expected rows for that product
  const rowsByProduct = new Map<string, StageScanSummaryItem[]>();
  for (const row of summary) {
    const list = rowsByProduct.get(row.product_id) ?? [];
    list.push(row);
    rowsByProduct.set(row.product_id, list);
  }

  for (const [pid, looseTotal] of looseScanByProduct.entries()) {
    const rows = rowsByProduct.get(pid);
    if (!rows || rows.length === 0) {
      // Free-scan or unexpected product!
      const meta = productMeta.get(pid)!;
      summary.push({
        product_id: pid,
        client_sku: meta.sku,
        product_name: meta.name,
        pallet_code: null,
        expected_qty: 0,
        scanned_qty: looseTotal,
        is_unexpected: expected.length > 0,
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

  // Also include pallet scans whose pallet_code/product wasn't in expected
  for (const [key, qty] of palletScanMap.entries()) {
    const [pid, palletCode] = key.split("::");
    const matchedExpected = expected.some(
      (e) => e.product_id === pid && e.pallet_code === palletCode
    );
    if (!matchedExpected) {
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
        is_unexpected: expected.length > 0,
      });
    }
  }

  return summary;
}

/**
 * Reconciles Expected x Origin x Destination across the entire load.
 */
export function reconcileLoad(
  expected: ExpectedItemRecord[],
  scans: ScanEventRecord[]
): {
  hasExpectedList: boolean;
  hasOriginCheck: boolean;
  rows: ProductComparisonRow[];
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

  for (const item of expected) {
    productMeta.set(item.product_id, {
      sku: item.client_sku,
      name: item.product_name,
    });
    expectedMap.set(
      item.product_id,
      (expectedMap.get(item.product_id) ?? 0) + item.expected_qty
    );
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
    } else {
      destMap.set(pid, (destMap.get(pid) ?? 0) + scan.qty);
    }
  }

  const allProductIds = Array.from(
    new Set([...expectedMap.keys(), ...originMap.keys(), ...destMap.keys()])
  );

  const rows: ProductComparisonRow[] = [];
  const originDivergences: DivergenceDraft[] = [];
  const destinationDivergences: DivergenceDraft[] = [];

  for (const pid of allProductIds) {
    const meta = productMeta.get(pid)!;
    const exp = expectedMap.get(pid) ?? 0;
    const orig = originMap.get(pid) ?? 0;
    const dest = destMap.get(pid) ?? 0;

    // If Origin check happened, Origin snapshot is the custody baseline for Destination;
    // otherwise fall back to the Expected list.
    const baseline = hasOriginCheck ? orig : exp;
    const originDiff = hasExpectedList ? orig - exp : 0;
    const destDiff = dest - baseline;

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

  return {
    hasExpectedList,
    hasOriginCheck,
    rows,
    originDivergences,
    destinationDivergences,
  };
}
