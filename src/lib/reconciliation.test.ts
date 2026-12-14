import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildStageScanSummary,
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "./reconciliation.ts";

describe("buildStageScanSummary", () => {
  it("counts box-by-box loose scans even when expected item has a pallet_code (BLOCKING-02)", () => {
    const expected: ExpectedItemRecord[] = [
      {
        product_id: "prod-435",
        client_sku: "435",
        product_name: "PACOQUITA ROLHA 100X15G",
        pallet_code: "7/23",
        expected_qty: 166,
      },
    ];
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-435",
        stage: "origin",
        pallet_code: null,
        qty: 1,
        status: "matched",
      },
      {
        product_id: "prod-435",
        stage: "origin",
        pallet_code: null,
        qty: 1,
        status: "matched",
      },
      {
        product_id: "prod-435",
        stage: "origin",
        pallet_code: null,
        qty: 1,
        status: "reverted",
      },
    ];

    const summary = buildStageScanSummary(expected, scans, "origin");

    assert.equal(summary.length, 1);
    assert.equal(summary[0].scanned_qty, 2);
    assert.equal(summary[0].is_unexpected, false);
  });

  it("consolidates Scan-First Origin items and tracks which pallet each loose box is in (US-15 & US-18)", () => {
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-1",
        client_sku: "590",
        product_name: "MENDORATO 70G",
        stage: "origin",
        pallet_code: "P-01",
        qty: 10,
        status: "matched",
      },
      {
        product_id: "prod-1",
        client_sku: "590",
        product_name: "MENDORATO 70G",
        stage: "origin",
        pallet_code: "P-04",
        qty: 2,
        status: "matched",
      },
    ];

    // At Origin: consolidated SKU with pallet breakdown
    const originSummary = buildStageScanSummary([], scans, "origin");
    assert.equal(originSummary.length, 1);
    assert.equal(originSummary[0].scanned_qty, 12);
    assert.deepEqual(originSummary[0].pallets, [
      { pallet_code: "P-01", qty: 10 },
      { pallet_code: "P-04", qty: 2 },
    ]);

    // At Destination: automatically builds arrival checklist from Origin's pallets!
    const destSummary = buildStageScanSummary([], scans, "destination");
    assert.equal(destSummary.length, 2);
    assert.equal(destSummary[0].pallet_code, "P-01");
    assert.equal(destSummary[0].expected_qty, 10);
    assert.equal(destSummary[1].pallet_code, "P-04");
    assert.equal(destSummary[1].expected_qty, 2);
  });

  it("distributes loose scans across multiple pallets of the same product without losing overflow", () => {
    const expected: ExpectedItemRecord[] = [
      {
        product_id: "prod-1",
        client_sku: "100",
        product_name: "BISCOITO LEITE",
        pallet_code: "P1",
        expected_qty: 10,
      },
      {
        product_id: "prod-1",
        client_sku: "100",
        product_name: "BISCOITO LEITE",
        pallet_code: "P2",
        expected_qty: 10,
      },
    ];
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-1",
        stage: "destination",
        pallet_code: "P1",
        qty: 10,
        status: "matched",
      },
      {
        product_id: "prod-1",
        stage: "destination",
        pallet_code: null,
        qty: 12,
        status: "matched",
      },
    ];

    const summary = buildStageScanSummary(expected, scans, "destination");

    assert.equal(summary[0].scanned_qty, 10);
    assert.equal(summary[1].scanned_qty, 12);
  });
});

describe("reconcileLoad", () => {
  it("uses Origin snapshot as baseline even when one expected SKU had 0 boxes loaded at Origin", () => {
    const expected: ExpectedItemRecord[] = [
      {
        product_id: "prod-A",
        client_sku: "A1",
        product_name: "PRODUTO A",
        pallet_code: null,
        expected_qty: 10,
      },
      {
        product_id: "prod-B",
        client_sku: "B2",
        product_name: "PRODUTO B",
        pallet_code: null,
        expected_qty: 5,
      },
    ];
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-A",
        stage: "origin",
        pallet_code: "P-01",
        qty: 10,
        status: "matched",
      },
      {
        product_id: "prod-A",
        stage: "destination",
        pallet_code: null,
        qty: 10,
        scan_mode: "visual_ok",
        status: "matched",
      },
    ];

    const result = reconcileLoad(expected, scans);

    assert.equal(result.hasOriginCheck, true);
    assert.equal(result.originDivergences.length, 1);
    assert.equal(result.originDivergences[0].product_id, "prod-B");
    assert.equal(result.originDivergences[0].diff_qty, -5);
    assert.equal(result.destinationDivergences.length, 0);
    assert.equal(result.destAuditTotals.visual_ok, 10);
    assert.equal(result.palletGroups.length, 1);
    assert.equal(result.palletGroups[0].pallet_code, "P-01");
  });

  it("preserves SKU, Product Name, and Pallet Map for Free-Scan loads (US-17 & US-18)", () => {
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-free",
        client_sku: "05.01.000476",
        product_name: "Kit Sacola Encanto AT",
        stage: "origin",
        pallet_code: "P-03",
        qty: 20,
        status: "matched",
      },
      {
        product_id: "prod-free",
        client_sku: "05.01.000476",
        product_name: "Kit Sacola Encanto AT",
        stage: "destination",
        pallet_code: null,
        qty: 18,
        scan_mode: "box",
        status: "matched",
      },
    ];

    const result = reconcileLoad([], scans);

    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].client_sku, "05.01.000476");
    assert.deepEqual(result.rows[0].origin_pallets, [
      { pallet_code: "P-03", qty: 20 },
    ]);
    assert.equal(result.destAuditTotals.box, 18);
    assert.equal(result.destinationDivergences.length, 1);
    assert.equal(result.destinationDivergences[0].diff_qty, -2);
  });
});
