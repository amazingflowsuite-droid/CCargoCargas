"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  recordBarcodeScanAction,
  confirmBulkPalletAction,
  revertScanEventAction,
  linkUnknownBarcodeAndCountAction,
} from "./actions";
import type { StageScanSummaryItem } from "@/lib/reconciliation";
import type { ScanStage } from "@/lib/types";
import { CameraBarcodeScanner } from "@/components/CameraBarcodeScanner";
import {
  ScanBarcode,
  CheckCircle2,
  AlertTriangle,
  Undo2,
  Layers,
  XCircle,
  Camera,
  Link2,
  Radio,
} from "lucide-react";

interface CatalogProductOption {
  id: string;
  client_sku: string;
  name: string;
}

interface LastFeedback {
  status: "matched" | "unexpected" | "unknown_barcode";
  eventId: string | null;
  rawBarcode: string;
  productName: string | null;
  sku: string | null;
}

function playBeep(type: "ok" | "warn" | "error") {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === "ok") {
      osc.frequency.value = 880;
      osc.type = "sine";
      gain.gain.value = 0.15;
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } else if (type === "warn") {
      osc.frequency.value = 520;
      osc.type = "triangle";
      gain.gain.value = 0.2;
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } else {
      osc.frequency.value = 240;
      osc.type = "sawtooth";
      gain.gain.value = 0.25;
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export function ScannerClient({
  loadId,
  clientId,
  destinationName,
  stage,
  items,
  catalogProducts,
}: {
  loadId: string;
  clientId: string;
  destinationName: string;
  stage: ScanStage;
  items: StageScanSummaryItem[];
  catalogProducts: CatalogProductOption[];
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [feedback, setFeedback] = useState<LastFeedback | null>(null);
  const [linkProductId, setLinkProductId] = useState("");

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const processBarcode = useCallback(
    async (rawCode: string) => {
      const code = rawCode.trim();
      if (!code) return;

      setBusy(true);
      const res = await recordBarcodeScanAction({
        load_id: loadId,
        client_id: clientId,
        stage,
        raw_barcode: code,
      });

      if ("error" in res && res.error) {
        playBeep("error");
        if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      } else if (res.status === "matched") {
        playBeep("ok");
        if (navigator.vibrate) navigator.vibrate(60);
        setFeedback({
          status: "matched",
          eventId: res.eventId ?? null,
          rawBarcode: res.rawBarcode ?? code,
          productName: res.product?.name ?? null,
          sku: res.product?.client_sku ?? null,
        });
      } else if (res.status === "unexpected") {
        playBeep("warn");
        if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
        setFeedback({
          status: "unexpected",
          eventId: res.eventId ?? null,
          rawBarcode: res.rawBarcode ?? code,
          productName: res.product?.name ?? null,
          sku: res.product?.client_sku ?? null,
        });
      } else {
        playBeep("error");
        if (navigator.vibrate) navigator.vibrate([200, 80, 200]);
        setFeedback({
          status: "unknown_barcode",
          eventId: res.eventId ?? null,
          rawBarcode: res.rawBarcode ?? code,
          productName: null,
          sku: null,
        });
      }

      setBusy(false);
      if (!cameraOpen) {
        inputRef.current?.focus();
      }
    },
    [clientId, loadId, stage, cameraOpen]
  );

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code || busy) return;
    setBarcodeInput("");
    await processBarcode(code);
  };

  const handleUndo = async () => {
    if (!feedback?.eventId) return;
    setBusy(true);
    await revertScanEventAction(loadId, feedback.eventId);
    setFeedback(null);
    setBusy(false);
    inputRef.current?.focus();
  };

  const handleQuickLink = async () => {
    if (!feedback?.eventId || !linkProductId) return;
    setBusy(true);
    const res = await linkUnknownBarcodeAndCountAction({
      load_id: loadId,
      client_id: clientId,
      event_id: feedback.eventId,
      product_id: linkProductId,
      raw_barcode: feedback.rawBarcode,
    });

    if (!("error" in res) && res.product) {
      playBeep("ok");
      setFeedback({
        status: res.status,
        eventId: feedback.eventId,
        rawBarcode: feedback.rawBarcode,
        productName: res.product.name,
        sku: res.product.client_sku,
      });
      setLinkProductId("");
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  const pallets = Array.from(
    new Set(
      items.map((i) => i.pallet_code).filter((p): p is string => Boolean(p))
    )
  );

  const handleConfirmPallet = async (palletCode: string) => {
    const palletItems = items
      .filter((i) => i.pallet_code === palletCode)
      .map((i) => ({
        product_id: i.product_id,
        remaining_qty: Math.max(0, i.expected_qty - i.scanned_qty),
      }))
      .filter((i) => i.remaining_qty > 0);

    if (palletItems.length === 0) return;
    setBusy(true);
    await confirmBulkPalletAction({
      load_id: loadId,
      stage,
      pallet_code: palletCode,
      items: palletItems,
    });
    playBeep("ok");
    setBusy(false);
    inputRef.current?.focus();
  };

  const showFocusWarning =
    !isInputFocused && !cameraOpen && feedback?.status !== "unknown_barcode";

  return (
    <div className="space-y-4">
      {/* HID Focus Loss Warning (US-06) */}
      {showFocusWarning && (
        <button
          type="button"
          onClick={() => inputRef.current?.focus()}
          className="w-full py-2.5 px-4 rounded-md bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] text-xs font-semibold flex items-center justify-center gap-2 animate-pulse"
        >
          <Radio className="w-4 h-4" />
          Leitor Bluetooth/USB fora de foco — Toque aqui para reativar a bipagem
        </button>
      )}

      {/* Camera Fallback (US-08) */}
      {cameraOpen && (
        <CameraBarcodeScanner
          onDetected={processBarcode}
          onClose={() => {
            setCameraOpen(false);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
        />
      )}

      {/* HID Scanner Input */}
      <form
        onSubmit={handleScanSubmit}
        className="bg-white border-2 border-ccargo-primary rounded-lg p-4 shadow-subtle space-y-2"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ccargo-primary uppercase tracking-wide">
            <ScanBarcode className="w-4 h-4 text-ccargo-accent" />
            Pronto para bipar ({stage === "origin" ? "Origem" : "Descarga"})
          </span>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline font-mono text-xs text-ccargo-text-secondary">
              Destino: {destinationName}
            </span>
            <button
              type="button"
              onClick={() => setCameraOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-ccargo-surface hover:bg-ccargo-surface-raised border border-ccargo-border-medium text-xs font-semibold text-ccargo-primary"
            >
              <Camera className="w-3.5 h-3.5 text-ccargo-accent" />
              {cameraOpen ? "Fechar Câmera" : "Usar Câmera"}
            </button>
          </div>
        </div>

        <div className="flex gap-2">
          <input
            ref={inputRef}
            type="text"
            value={barcodeInput}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
            onChange={(e) => setBarcodeInput(e.target.value)}
            placeholder="Bipe o código de barras ou digite..."
            autoFocus
            className="flex-1 px-3 py-3 bg-ccargo-bg border border-ccargo-border-medium rounded-md font-mono text-base focus-ring"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-3 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white font-semibold text-sm rounded-md"
          >
            OK
          </button>
        </div>
      </form>

      {/* Instant Visual Identification Feedback + Unknown Barcode Linking (US-03) */}
      {feedback && (
        <div
          className={`rounded-lg p-4 border shadow-subtle space-y-3 ${
            feedback.status === "matched"
              ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
              : feedback.status === "unexpected"
              ? "bg-[#FEF3C7] border-[#FDE68A] text-[#B45309]"
              : "bg-[#FEF2F2] border-[#FECACA] text-[#B91C1C]"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 font-semibold text-sm">
                {feedback.status === "matched" && (
                  <CheckCircle2 className="w-5 h-5" />
                )}
                {feedback.status === "unexpected" && (
                  <AlertTriangle className="w-5 h-5" />
                )}
                {feedback.status === "unknown_barcode" && (
                  <XCircle className="w-5 h-5" />
                )}
                <span>
                  {feedback.status === "matched"
                    ? "Produto Confirmado (+1)"
                    : feedback.status === "unexpected"
                    ? "Produto fora da lista prevista (+1 Sobra)"
                    : "Código não reconhecido no catálogo"}
                </span>
              </div>
              {feedback.productName && (
                <p className="text-base font-bold text-ccargo-text-primary">
                  {feedback.sku ? `[${feedback.sku}] ` : ""}
                  {feedback.productName}
                </p>
              )}
              <p className="text-xs font-mono opacity-80">
                Código lido: {feedback.rawBarcode} • Destino: {destinationName}
              </p>
            </div>
            {feedback.eventId && (
              <button
                type="button"
                disabled={busy}
                onClick={handleUndo}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-current rounded-md text-xs font-semibold shrink-0"
              >
                <Undo2 className="w-3.5 h-3.5" />
                {feedback.status === "unknown_barcode"
                  ? "Descartar (Lote/Validade)"
                  : "Desfazer"}
              </button>
            )}
          </div>

          {feedback.status === "unknown_barcode" &&
            feedback.eventId &&
            catalogProducts.length > 0 && (
              <div className="pt-2 border-t border-[#FECACA] flex flex-col sm:flex-row gap-2">
                <select
                  value={linkProductId}
                  onChange={(e) => setLinkProductId(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 bg-white border border-[#FCA5A5] rounded-md text-xs text-ccargo-text-primary"
                >
                  <option value="">
                    Ou vincular este código novo a um produto do cliente...
                  </option>
                  {catalogProducts.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{p.client_sku}] {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!linkProductId || busy}
                  onClick={handleQuickLink}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-ccargo-primary text-white text-xs font-semibold rounded-md disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Vincular e Somar +1
                </button>
              </div>
            )}
        </div>
      )}

      {/* Organized Pallets: 1-Click Bulk Confirmation (US-07) */}
      {pallets.length > 0 && (
        <section className="bg-ccargo-surface border border-ccargo-border-subtle rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-ccargo-primary uppercase tracking-wide">
            <Layers className="w-4 h-4 text-ccargo-accent" />
            <span>Paletes Organizados (Confirmar Lote Completo)</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pallets.map((pallet) => {
              const pItems = items.filter((i) => i.pallet_code === pallet);
              const totalExp = pItems.reduce((acc, i) => acc + i.expected_qty, 0);
              const totalScan = pItems.reduce((acc, i) => acc + i.scanned_qty, 0);
              const done = totalScan >= totalExp;

              return (
                <button
                  key={pallet}
                  type="button"
                  disabled={done || busy}
                  onClick={() => handleConfirmPallet(pallet)}
                  className={`px-3 py-2 rounded-md text-xs font-semibold border transition-colors ${
                    done
                      ? "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                      : "bg-white hover:bg-ccargo-surface-raised text-ccargo-primary border-ccargo-border-medium"
                  }`}
                >
                  Palete {pallet} ({totalScan}/{totalExp} cx)
                  {done ? " ✓" : " — Confirmar Tudo"}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Live Progress List (Expected + Free Scan + Unexpected) */}
      <section className="bg-white border border-ccargo-border-subtle rounded-lg divide-y divide-ccargo-border-subtle shadow-subtle">
        {items.length === 0 ? (
          <div className="p-6 text-center text-sm text-ccargo-text-secondary">
            Conferência livre pronta: bipe a primeira caixa para iniciar a contagem da carga.
          </div>
        ) : (
          items.map((item, idx) => {
            const isFreeScanItem = item.expected_qty === 0 && !item.is_unexpected;
            const diff = item.scanned_qty - item.expected_qty;

            return (
              <div
                key={`${item.product_id}-${item.pallet_code ?? idx}`}
                className="p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-ccargo-text-primary truncate">
                      {item.product_name}
                    </p>
                    {item.is_unexpected && (
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] rounded-sm shrink-0">
                        Não Previsto
                      </span>
                    )}
                  </div>
                  <p className="text-xs font-mono text-ccargo-text-secondary">
                    SKU: {item.client_sku}
                    {item.pallet_code ? ` • Palete: ${item.pallet_code}` : ""}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  {isFreeScanItem ? (
                    <span className="font-mono text-sm font-bold text-[#059669]">
                      {item.scanned_qty} cx
                    </span>
                  ) : (
                    <span
                      className={`font-mono text-sm font-bold ${
                        diff === 0
                          ? "text-[#059669]"
                          : diff > 0
                          ? "text-[#D97706]"
                          : "text-ccargo-primary"
                      }`}
                    >
                      {item.scanned_qty} / {item.expected_qty}
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
