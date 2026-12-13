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
    // Arrange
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

    // Act
    const summary = buildStageScanSummary(expected, scans, "origin");

    // Assert
    assert.equal(summary.length, 1);
    assert.equal(summary[0].scanned_qty, 2);
    assert.equal(summary[0].is_unexpected, false);
  });

  it("displays scanned products during Free Scan when expected list is empty (BLOCKING-03 / US-04)", () => {
    // Arrange
    const expected: ExpectedItemRecord[] = [];
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-1",
        client_sku: "590",
        product_name: "MENDORATO 70G",
        stage: "origin",
        pallet_code: null,
        qty: 1,
        status: "unexpected",
      },
      {
        product_id: "prod-1",
        client_sku: "590",
        product_name: "MENDORATO 70G",
        stage: "origin",
        pallet_code: null,
        qty: 1,
        status: "unexpected",
      },
    ];

    // Act
    const summary = buildStageScanSummary(expected, scans, "origin");

    // Assert
    assert.equal(summary.length, 1);
    assert.equal(summary[0].client_sku, "590");
    assert.equal(summary[0].product_name, "MENDORATO 70G");
    assert.equal(summary[0].scanned_qty, 2);
    assert.equal(summary[0].is_unexpected, false);
  });

  it("distributes loose scans across multiple pallets of the same product without losing overflow", () => {
    // Arrange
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

    // Act
    const summary = buildStageScanSummary(expected, scans, "destination");

    // Assert
    assert.equal(summary[0].scanned_qty, 10);
    assert.equal(summary[1].scanned_qty, 12);
  });
});

describe("reconcileLoad", () => {
  it("uses Origin snapshot as baseline even when one expected SKU had 0 boxes loaded at Origin (IMPORTANT-04)", () => {
    // Arrange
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
      // Origin checked prod-A (10) and loaded 0 of prod-B
      {
        product_id: "prod-A",
        stage: "origin",
        pallet_code: null,
        qty: 10,
        status: "matched",
      },
      // Destination received 10 of prod-A and 0 of prod-B
      {
        product_id: "prod-A",
        stage: "destination",
        pallet_code: null,
        qty: 10,
        status: "matched",
      },
    ];

    // Act
    const result = reconcileLoad(expected, scans);

    // Assert: Divergence happened at Origin (-5 on prod-B), NOT between Origin and Destination!
    assert.equal(result.hasOriginCheck, true);
    assert.equal(result.originDivergences.length, 1);
    assert.equal(result.originDivergences[0].product_id, "prod-B");
    assert.equal(result.originDivergences[0].diff_qty, -5);
    assert.equal(result.destinationDivergences.length, 0);
  });

  it("preserves SKU and Product Name for Free-Scan and unexpected items (BLOCKING-03 / US-11)", () => {
    // Arrange
    const scans: ScanEventRecord[] = [
      {
        product_id: "prod-free",
        client_sku: "05.01.000476",
        product_name: "Kit Sacola Encanto AT",
        stage: "origin",
        pallet_code: null,
        qty: 20,
        status: "unexpected",
      },
      {
        product_id: "prod-free",
        client_sku: "05.01.000476",
        product_name: "Kit Sacola Encanto AT",
        stage: "destination",
        pallet_code: null,
        qty: 18,
        status: "unexpected",
      },
    ];

    // Act
    const result = reconcileLoad([], scans);

    // Assert
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].client_sku, "05.01.000476");
    assert.equal(result.rows[0].product_name, "Kit Sacola Encanto AT");
    assert.equal(result.destinationDivergences.length, 1);
    assert.equal(result.destinationDivergences[0].divergence_type, "missing");
    assert.equal(result.destinationDivergences[0].diff_qty, -2);
  });
});
