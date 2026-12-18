import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BARCODE_TYPE_LABELS,
  canCancelLoad,
  canEditLoadMetadata,
  canFinalizeDestination,
  canReleaseOrigin,
  canReopenLoad,
  canScanStage,
  computeFinalLoadStatus,
  deriveLoadPresentation,
  ROLE_LABELS,
  STAGE_LABELS,
  TRIAGE_STATUS_LABELS,
} from "./load-state-machine.ts";
import {
  computeGs1CheckDigit,
  translateAuthError,
  validateBarcode,
  validatePasswordPolicy,
  validatePositiveIntegerQty,
  validateVehiclePlate,
} from "./validations.ts";
import { buildStageScanSummary, reconcileLoad } from "./reconciliation.ts";

describe("Load state machine (3.1)", () => {
  it("blocks destination scanning before origin is released", () => {
    const res = canScanStage("origin_checking", "destination");
    assert.equal(res.allowed, false);
    assert.match(res.reason ?? "", /após a liberação/i);
  });

  it("blocks origin scanning after load is released to transit", () => {
    const res = canScanStage("in_transit", "origin");
    assert.equal(res.allowed, false);
    assert.match(res.reason ?? "", /já foi liberada/i);
  });

  it("blocks any scanning on completed or divergent loads", () => {
    assert.equal(canScanStage("completed", "origin").allowed, false);
    assert.equal(canScanStage("completed", "destination").allowed, false);
    assert.equal(canScanStage("divergent", "destination").allowed, false);
    assert.equal(canScanStage("cancelled", "origin").allowed, false);
  });

  it("blocks releasing or finalizing 0-box load without explicit confirmation and reason", () => {
    assert.equal(canReleaseOrigin("origin_checking", 0, false).allowed, false);
    assert.equal(canReleaseOrigin("origin_checking", 0, true, "").allowed, false);
    assert.equal(
      canReleaseOrigin("origin_checking", 0, true, "Coleta cancelada pelo cliente").allowed,
      true
    );

    assert.equal(canFinalizeDestination("in_transit", 0, false).allowed, false);
    assert.equal(
      canFinalizeDestination("in_transit", 0, true, "Mercadoria devolvida na rota").allowed,
      true
    );
  });

  it("blocks finalizing destination while still at origin", () => {
    const res = canFinalizeDestination("origin_checking", 10, false);
    assert.equal(res.allowed, false);
    assert.match(res.reason ?? "", /antes de liberar/i);
  });

  it("restricts reopening and post-release editing to supervisors with reason", () => {
    assert.equal(canReopenLoad("completed", "conferente_origem", "Erro").allowed, false);
    assert.equal(canReopenLoad("completed", "supervisor", "").allowed, false);
    assert.equal(
      canReopenLoad("completed", "supervisor", "Faltou bipar 1 palete").allowed,
      true
    );

    assert.equal(
      canEditLoadMetadata("in_transit", "conferente_origem", "Ajuste").allowed,
      false
    );
    assert.equal(
      canEditLoadMetadata("in_transit", "supervisor", "Correção de placa").allowed,
      true
    );
    assert.equal(
      canCancelLoad("origin_checking", "Carga criada em duplicidade").allowed,
      true
    );
  });
});

describe("Input validations (3.7 & 3.4)", () => {
  it("validates Brazilian old and Mercosul plates and rejects invalid ones like '123'", () => {
    assert.equal(validateVehiclePlate("").valid, true);
    assert.equal(validateVehiclePlate("123").valid, false);
    assert.deepEqual(validateVehiclePlate("abc1234"), {
      valid: true,
      normalized: "ABC-1234",
    });
    assert.deepEqual(validateVehiclePlate("bra2e19"), {
      valid: true,
      normalized: "BRA2E19",
    });
  });

  it("validates DUN-14 and EAN-13 with GS1 check digits and rejects '123'", () => {
    assert.equal(validateBarcode("123", "dun14").valid, false);
    assert.equal(validateBarcode("123", "ean13").valid, false);

    const eanBody = "789100010010";
    const eanCheck = computeGs1CheckDigit(eanBody);
    assert.equal(validateBarcode(`${eanBody}${eanCheck}`, "ean13").valid, true);
    assert.equal(
      validateBarcode(`${eanBody}${(eanCheck + 1) % 10}`, "ean13").valid,
      false
    );

    const dunBody = "1789100010010";
    const dunCheck = computeGs1CheckDigit(dunBody);
    assert.equal(validateBarcode(`${dunBody}${dunCheck}`, "dun14").valid, true);
  });

  it("rejects negative, zero, and non-integer quantities without silent sign flipping", () => {
    assert.equal(validatePositiveIntegerQty(-5).valid, false);
    assert.equal(validatePositiveIntegerQty("-5").valid, false);
    assert.equal(validatePositiveIntegerQty(0).valid, false);
    assert.equal(validatePositiveIntegerQty(1.5).valid, false);
    assert.deepEqual(validatePositiveIntegerQty("12"), { valid: true, value: 12 });
  });

  it("enforces password policy and translates auth errors to Portuguese", () => {
    assert.equal(validatePasswordPolicy("123456").valid, false);
    assert.equal(validatePasswordPolicy("abcdefgh").valid, false);
    assert.equal(validatePasswordPolicy("Ccarga123").valid, true);
    assert.match(
      translateAuthError("User already registered"),
      /Se este e-mail ainda não tiver conta/i
    );
    assert.match(
      translateAuthError("email rate limit exceeded"),
      /Muitas tentativas/i
    );
  });
});

describe("Three-way reconciliation immutability (US-V2-01)", () => {
  it("reports origin shortage (-1) when expected is 10 and origin is 9, even if destination is 9", () => {
    const rec = reconcileLoad(
      [
        {
          product_id: "p1",
          client_sku: "SKU-1",
          product_name: "Produto A",
          pallet_code: "P-01",
          expected_qty: 10,
        },
      ],
      [
        {
          product_id: "p1",
          stage: "origin",
          pallet_code: "P-01",
          qty: 9,
          status: "matched",
        },
        {
          product_id: "p1",
          stage: "destination",
          pallet_code: "P-01",
          qty: 9,
          status: "matched",
        },
      ]
    );

    assert.equal(rec.rows[0].expected_qty, 10);
    assert.equal(rec.rows[0].origin_qty, 9);
    assert.equal(rec.rows[0].destination_qty, 9);
    assert.equal(rec.rows[0].origin_diff, -1);
    assert.equal(rec.originDivergences.length, 1);
    assert.equal(rec.originDivergences[0].diff_qty, -1);
  });

  it("reports transport shortage (-1) when expected is 10, origin is 10, destination is 9", () => {
    const rec = reconcileLoad(
      [
        {
          product_id: "p1",
          client_sku: "SKU-1",
          product_name: "Produto A",
          pallet_code: "P-01",
          expected_qty: 10,
        },
      ],
      [
        {
          product_id: "p1",
          stage: "origin",
          pallet_code: "P-01",
          qty: 10,
          status: "matched",
        },
        {
          product_id: "p1",
          stage: "destination",
          pallet_code: "P-01",
          qty: 9,
          status: "matched",
        },
      ]
    );

    assert.equal(rec.originDivergences.length, 0);
    assert.equal(rec.destinationDivergences.length, 1);
    assert.equal(rec.destinationDivergences[0].diff_qty, -1);
  });
});

describe("Honest final load status & PT-BR triage (3.1 & 4 v3)", () => {
  it("never marks load completed when origin shortage, transport shortage, or open divergence exists", () => {
    assert.equal(
      computeFinalLoadStatus({
        originDivergencesCount: 1,
        destinationDivergencesCount: 0,
        openDivergencesCount: 1,
      }),
      "divergent"
    );
    assert.equal(
      computeFinalLoadStatus({
        originDivergencesCount: 0,
        destinationDivergencesCount: 1,
        openDivergencesCount: 1,
      }),
      "divergent"
    );
    assert.equal(
      computeFinalLoadStatus({
        originDivergencesCount: 0,
        destinationDivergencesCount: 0,
        openDivergencesCount: 1,
      }),
      "divergent"
    );
    assert.equal(
      computeFinalLoadStatus({
        originDivergencesCount: 0,
        destinationDivergencesCount: 0,
        openDivergencesCount: 0,
      }),
      "completed"
    );
  });

  it("translates triage statuses to Portuguese without leaking English", () => {
    assert.equal(TRIAGE_STATUS_LABELS.open, "Aberta");
    assert.equal(TRIAGE_STATUS_LABELS.in_progress, "Em tratativa");
    assert.equal(TRIAGE_STATUS_LABELS.resolved, "Resolvida");
    assert.equal(ROLE_LABELS.conferente_origem, "Conferente de Origem");
    assert.equal(ROLE_LABELS.admin, "Administrador");
    assert.equal(BARCODE_TYPE_LABELS.other, "Outro");
    assert.equal(STAGE_LABELS.origin, "Origem");
    assert.equal(STAGE_LABELS.destination, "Destino");
  });
});

describe("Checklist v4 regressions (3.1, 3.2, 3.3)", () => {
  it("never shows 100% OK for origin shortage, transport shortage, excess (even after resolution), or no-paper", () => {
    const cases = [
      {
        name: "falta coleta (10/9/9) resolvida",
        input: {
          status: "completed" as const,
          hasExpectedList: true,
          originDivergencesCount: 1,
          destinationDivergencesCount: 0,
          openDivergencesCount: 0,
          resolvedDivergencesCount: 1,
        },
        expectedLabel: "Concluída com divergência resolvida",
      },
      {
        name: "falta transporte (10/10/9) resolvida",
        input: {
          status: "completed" as const,
          hasExpectedList: true,
          originDivergencesCount: 0,
          destinationDivergencesCount: 1,
          openDivergencesCount: 0,
          resolvedDivergencesCount: 1,
        },
        expectedLabel: "Concluída com divergência resolvida",
      },
      {
        name: "sobra (10/11/11) resolvida",
        input: {
          status: "completed" as const,
          hasExpectedList: true,
          originDivergencesCount: 1,
          destinationDivergencesCount: 0,
          openDivergencesCount: 0,
          resolvedDivergencesCount: 1,
        },
        expectedLabel: "Concluída com divergência resolvida",
      },
      {
        name: "sem papel (exceção)",
        input: {
          status: "completed" as const,
          hasExpectedList: false,
          originDivergencesCount: 0,
          destinationDivergencesCount: 0,
          openDivergencesCount: 0,
          resolvedDivergencesCount: 0,
          noPaperException: true,
          paperShortcutUsed: true,
        },
        expectedLabel: "Concluída sem papel (exceção)",
      },
    ];

    for (const c of cases) {
      const pres = deriveLoadPresentation(c.input);
      assert.equal(pres.label, c.expectedLabel, c.name);
      assert.equal(pres.label.includes("100% OK"), false, c.name);
      assert.equal(pres.shortLabel.includes("OK ✓"), false, c.name);
    }

    const happy = deriveLoadPresentation({
      status: "completed",
      hasExpectedList: true,
      originDivergencesCount: 0,
      destinationDivergencesCount: 0,
      openDivergencesCount: 0,
      resolvedDivergencesCount: 0,
    });
    assert.equal(happy.label, "Concluída (100% OK)");
    assert.equal(happy.shortLabel, "OK ✓");
  });

  it("does not count unexpected (known box outside load) or unknown_barcode before supervisor/operator decision", () => {
    const expected = [
      {
        product_id: "p1",
        client_sku: "SKU-1",
        product_name: "Paçoquinha",
        pallet_code: "P-01",
        expected_qty: 10,
      },
    ];
    const scans = [
      {
        product_id: "p2",
        client_sku: "SKU-OUT",
        product_name: "Fora da Carga",
        stage: "destination" as const,
        pallet_code: null,
        qty: 1,
        status: "unexpected",
      },
      {
        product_id: null,
        stage: "destination" as const,
        pallet_code: null,
        qty: 1,
        status: "unknown_barcode",
      },
    ];

    const summary = buildStageScanSummary(expected, scans, "destination");
    assert.equal(summary.length, 1);
    assert.equal(summary[0].scanned_qty, 0);

    const rec = reconcileLoad(expected, scans);
    assert.equal(rec.totalDestinationBoxes, 0);
  });
});
