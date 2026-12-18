"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { validatePositiveIntegerQty } from "@/lib/validations";
import {
  recordBarcodeScanAction,
  recordOriginBatchAction,
  confirmBulkPalletAction,
  approveDestinationItemVisuallyAction,
  approveEntireLoadVisuallyAction,
  revertScanEventAction,
  linkUnknownBarcodeAndCountAction,
  recordUnexpectedBoxDecisionAction,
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
  Plus,
  Search,
  Eye,
  ShieldCheck,
  FileSpreadsheet,
  MapPin,
  Loader2,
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
  palletCode: string | null;
  productId: string | null;
  productName: string | null;
  sku: string | null;
}

function nextPalletCode(existing: string[], current: string): string {
  const all = new Set([...existing, current]);
  let index = all.size + 1;
  while (all.has(`P-${String(index).padStart(2, "0")}`)) {
    index++;
  }
  return `P-${String(index).padStart(2, "0")}`;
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
  operatorName,
  stage,
  items,
  existingPallets,
  catalogProducts,
  isSupervisor = false,
  hasExistingDivergence = false,
  initialLastEvent = null,
}: {
  loadId: string;
  clientId: string;
  destinationName: string;
  operatorName: string;
  stage: ScanStage;
  items: StageScanSummaryItem[];
  existingPallets: string[];
  catalogProducts: CatalogProductOption[];
  isSupervisor?: boolean;
  hasExistingDivergence?: boolean;
  initialLastEvent?: {
    id: string;
    raw_barcode: string;
    product_id: string | null;
  } | null;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const feedbackRef = useRef<HTMLDivElement>(null);
  const lastCameraScanRef = useRef<{ code: string; at: number } | null>(null);
  const scanQueueRef = useRef<Array<{ code: string; fromCamera: boolean }>>([]);
  const isProcessingQueueRef = useRef(false);
  const [queuePendingCount, setQueuePendingCount] = useState(0);
  const [optimisticItemDeltas, setOptimisticItemDeltas] = useState<
    Record<string, number>
  >({});
  const [lastUndoableEvent, setLastUndoableEvent] = useState<{
    id: string;
    raw_barcode: string;
    product_id: string | null;
  } | null>(initialLastEvent);
  const [confirmVisualItem, setConfirmVisualItem] =
    useState<StageScanSummaryItem | null>(null);

  // Sync server props back to optimistic state when RSC refreshes
  useEffect(() => {
    setOptimisticItemDeltas({});
  }, [items]);

  useEffect(() => {
    setLastUndoableEvent(initialLastEvent);
  }, [initialLastEvent]);
  const [activePallet, setActivePallet] = useState<string>(
    existingPallets[existingPallets.length - 1] ?? "P-01"
  );
  const [knownPallets, setKnownPallets] = useState<string[]>(
    existingPallets.length > 0 ? existingPallets : ["P-01"]
  );
  const [editingPallet, setEditingPallet] = useState(false);
  const [customPalletDraft, setCustomPalletDraft] = useState("");

  // Origin batch quantity helper (string state prevents "-5" turning into "5"!)
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchProductId, setBatchProductId] = useState("");
  const [batchQtyText, setBatchQtyText] = useState("10");

  // Destination Visual OK All Security Lock Modal (US-16)
  const [confirmVisualModalOpen, setConfirmVisualModalOpen] = useState(false);

  // Search filter for finding loose boxes / pallets (US-18)
  const [searchFilter, setSearchFilter] = useState("");

  const [barcodeInput, setBarcodeInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [isInputFocused, setIsInputFocused] = useState(true);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [feedback, setFeedback] = useState<LastFeedback | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [linkProductId, setLinkProductId] = useState("");
  const [confirmPalletCode, setConfirmPalletCode] = useState<string | null>(null);
  const [pendingOffline, setPendingOffline] = useState<
    Array<{ code: string; pallet: string | null; at: string }>
  >([]);

  const offlineKey = `ccargo_offline_${loadId}_${stage}`;

  useEffect(() => {
    try {
      const saved = localStorage.getItem(offlineKey);
      if (saved) {
        setPendingOffline(JSON.parse(saved));
      }
    } catch {
      // Ignore storage errors
    }
  }, [offlineKey]);

  const persistOffline = useCallback(
    (next: Array<{ code: string; pallet: string | null; at: string }>) => {
      setPendingOffline(next);
      try {
        if (next.length === 0) localStorage.removeItem(offlineKey);
        else localStorage.setItem(offlineKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
    },
    [offlineKey]
  );

  useEffect(() => {
    if (feedback || scanError) {
      feedbackRef.current?.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
      });
    }
  }, [feedback, scanError]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleAddNextPallet = () => {
    const nextCode = nextPalletCode(knownPallets, activePallet);
    setKnownPallets((prev) =>
      prev.includes(nextCode) ? prev : [...prev, nextCode]
    );
    setActivePallet(nextCode);
    inputRef.current?.focus();
  };

  const handleSaveCustomPallet = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customPalletDraft.trim().toUpperCase();
    if (!cleaned) return;
    setKnownPallets((prev) =>
      prev.includes(cleaned) ? prev : [...prev, cleaned]
    );
    setActivePallet(cleaned);
    setCustomPalletDraft("");
    setEditingPallet(false);
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  const processBarcode = useCallback(
    async (rawCode: string, fromCamera = false) => {
      const code = rawCode.trim();
      if (!code) return;

      if (fromCamera) {
        const now = Date.now();
        if (
          lastCameraScanRef.current &&
          lastCameraScanRef.current.code === code &&
          now - lastCameraScanRef.current.at < 1200
        ) {
          return;
        }
        lastCameraScanRef.current = { code, at: now };
      }

      setBusy(true);
      setScanError(null);
      setToastMsg(null);
      const palletToSend = stage === "origin" ? activePallet : null;

      try {
        const res = await recordBarcodeScanAction({
          load_id: loadId,
          client_id: clientId,
          stage,
          raw_barcode: code,
          pallet_code: palletToSend,
        });

        if ("error" in res && res.error) {
          playBeep("error");
          if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
          setScanError(res.error);
        } else if (res.status === "matched") {
          playBeep("ok");
          if (navigator.vibrate) navigator.vibrate(60);
          if (res.product?.id) {
            const pid = res.product.id;
            setOptimisticItemDeltas((prev) => ({
              ...prev,
              [pid]: (prev[pid] ?? 0) + 1,
            }));
          }
          if (res.eventId) {
            setLastUndoableEvent({
              id: res.eventId,
              raw_barcode: res.rawBarcode ?? code,
              product_id: res.product?.id ?? null,
            });
          }
          setFeedback({
            status: "matched",
            eventId: res.eventId ?? null,
            rawBarcode: res.rawBarcode ?? code,
            palletCode: res.palletCode ?? null,
            productId: res.product?.id ?? null,
            productName: res.product?.name ?? null,
            sku: res.product?.client_sku ?? null,
          });
        } else if (res.status === "unexpected") {
          playBeep("warn");
          if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
          // 3.2 (v4): Do NOT sum known product outside load before operator decision!
          setFeedback({
            status: "unexpected",
            eventId: res.eventId ?? null,
            rawBarcode: res.rawBarcode ?? code,
            palletCode: res.palletCode ?? null,
            productId: res.product?.id ?? null,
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
            palletCode: res.palletCode ?? null,
            productId: null,
            productName: null,
            sku: null,
          });
        }
      } catch {
        playBeep("error");
        if (navigator.vibrate) navigator.vibrate([150, 60, 150]);
        const nextQueue = [
          ...pendingOffline,
          { code, pallet: palletToSend, at: new Date().toISOString() },
        ];
        persistOffline(nextQueue);
        setScanError(
          `Sem conexão no momento. A leitura "${code}" foi salva na fila local para reenvio.`
        );
      }

      setBusy(false);
      if (!cameraOpen) {
        inputRef.current?.focus();
      }
    },
    [
      clientId,
      loadId,
      stage,
      activePallet,
      cameraOpen,
      pendingOffline,
      persistOffline,
    ]
  );

  const handleFlushOffline = async () => {
    if (pendingOffline.length === 0 || busy) return;
    setBusy(true);
    setScanError(null);
    const remaining = [...pendingOffline];
    let synced = 0;

    while (remaining.length > 0) {
      const item = remaining[0];
      try {
        const res = await recordBarcodeScanAction({
          load_id: loadId,
          client_id: clientId,
          stage,
          raw_barcode: item.code,
          pallet_code: item.pallet,
        });
        if ("error" in res && res.error) {
          setScanError(res.error);
          break;
        }
        remaining.shift();
        synced++;
      } catch {
        setScanError("Ainda sem conexão estável para sincronizar.");
        break;
      }
    }

    persistOffline(remaining);
    if (synced > 0) {
      setToastMsg(`${synced} leitura(s) pendente(s) sincronizada(s)!`);
      router.refresh();
    }
    setBusy(false);
  };

  const enqueueScan = useCallback(
    (rawCode: string, fromCamera = false) => {
      const code = rawCode.trim();
      if (!code) return;

      if (fromCamera) {
        const now = Date.now();
        if (
          lastCameraScanRef.current &&
          lastCameraScanRef.current.code === code &&
          now - lastCameraScanRef.current.at < 1200
        ) {
          return;
        }
        lastCameraScanRef.current = { code, at: now };
      }

      scanQueueRef.current.push({ code, fromCamera });
      setQueuePendingCount(scanQueueRef.current.length);

      if (isProcessingQueueRef.current) return;
      isProcessingQueueRef.current = true;

      (async () => {
        let shouldRefresh = false;
        while (scanQueueRef.current.length > 0) {
          const next = scanQueueRef.current.shift()!;
          setQueuePendingCount(scanQueueRef.current.length);
          await processBarcode(next.code, false);
          shouldRefresh = true;
        }
        isProcessingQueueRef.current = false;
        setQueuePendingCount(0);
        if (shouldRefresh) {
          router.refresh();
        }
      })();
    },
    [processBarcode, router]
  );

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = barcodeInput.trim();
    if (!code) return;
    setBarcodeInput("");
    enqueueScan(code, false);
    inputRef.current?.focus();
  };

  const handleOriginBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanError(null);
    const qtyCheck = validatePositiveIntegerQty(batchQtyText);
    if (!batchProductId || !qtyCheck.valid) {
      setScanError(
        qtyCheck.valid
          ? "Selecione um produto."
          : qtyCheck.error ?? "Quantidade inválida."
      );
      return;
    }
    setBusy(true);
    const res = await recordOriginBatchAction({
      load_id: loadId,
      product_id: batchProductId,
      pallet_code: activePallet,
      qty: qtyCheck.value,
    });
    if ("error" in res && res.error) {
      setScanError(res.error);
    } else {
      playBeep("ok");
      setOptimisticItemDeltas((prev) => ({
        ...prev,
        [batchProductId]: (prev[batchProductId] ?? 0) + qtyCheck.value,
      }));
      setToastMsg(
        `Lote de ${qtyCheck.value} cx adicionado ao palete ${activePallet}.`
      );
      setBatchOpen(false);
      setBatchProductId("");
      setBatchQtyText("10");
      router.refresh();
    }
    setBusy(false);
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  const handleUndo = async () => {
    const targetEventId = feedback?.eventId ?? lastUndoableEvent?.id ?? null;
    const isUnknownOrUnexpected =
      feedback?.status === "unknown_barcode" ||
      feedback?.status === "unexpected";
    const targetProductId =
      feedback?.productId ?? lastUndoableEvent?.product_id ?? null;
    const undoneCode =
      feedback?.rawBarcode ?? lastUndoableEvent?.raw_barcode ?? "última leitura";

    if (!targetEventId) {
      if (isUnknownOrUnexpected) {
        setFeedback(null);
        setToastMsg(`Código ${undoneCode} descartado.`);
      } else {
        setScanError("Não há leitura ativa nesta etapa para desfazer.");
      }
      return;
    }

    setBusy(true);
    setScanError(null);
    const res = await revertScanEventAction(loadId, targetEventId);
    if (res && "error" in res && res.error) {
      setScanError(res.error);
      if (isUnknownOrUnexpected) setFeedback(null);
    } else {
      if (!isUnknownOrUnexpected && targetProductId) {
        setOptimisticItemDeltas((prev) => ({
          ...prev,
          [targetProductId]: (prev[targetProductId] ?? 0) - 1,
        }));
      }
      setFeedback(null);
      setLastUndoableEvent(null);
      setToastMsg(
        isUnknownOrUnexpected
          ? `Leitura ${undoneCode} descartada sem somar.`
          : `Leitura de ${undoneCode} desfeita (-1) e total atualizado.`
      );
      router.refresh();
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  const handleBoxDecision = async (decision: "separate" | "call_supervisor") => {
    if (!feedback) return;
    setBusy(true);
    setScanError(null);
    const res = await recordUnexpectedBoxDecisionAction({
      load_id: loadId,
      event_id: feedback.eventId,
      raw_barcode: feedback.rawBarcode,
      decision,
      stage,
    });
    if (res && "error" in res && res.error) {
      setScanError(res.error);
    } else {
      setFeedback(null);
      setToastMsg(
        decision === "separate"
          ? `Caixa ${feedback.rawBarcode} marcada para separação (não somada).`
          : `Supervisor chamado às ${res.calledAt ?? ""} para a caixa ${
              feedback.rawBarcode
            } (registrado na auditoria e na fila).`
      );
      router.refresh();
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  const handleQuickLink = async () => {
    if (!feedback?.eventId || !linkProductId) return;
    setBusy(true);
    setScanError(null);
    const res = await linkUnknownBarcodeAndCountAction({
      load_id: loadId,
      client_id: clientId,
      event_id: feedback.eventId,
      product_id: linkProductId,
      raw_barcode: feedback.rawBarcode,
    });

    if ("error" in res && res.error) {
      setScanError(res.error);
    } else {
      playBeep("warn");
      setFeedback(null);
      setLinkProductId("");
      setToastMsg(
        `Vínculo pendente criado para ${feedback.rawBarcode} → ${
          res.product?.name ?? "Produto"
        }. A caixa não foi somada e aguarda aprovação do supervisor no Catálogo.`
      );
      router.refresh();
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  // 3.3 (v4): Derive item rows, header total, and remaining counts from the exact same source
  const displayItems: StageScanSummaryItem[] = (() => {
    const remainingDeltas = { ...optimisticItemDeltas };
    const nextItems = items.map((item) => {
      const d = remainingDeltas[item.product_id] ?? 0;
      if (d === 0) return item;
      const nextQty = Math.max(0, item.scanned_qty + d);
      const consumed = nextQty - item.scanned_qty;
      remainingDeltas[item.product_id] = d - consumed;
      return { ...item, scanned_qty: nextQty };
    });

    for (const [pid, delta] of Object.entries(remainingDeltas)) {
      if (delta > 0) {
        const prod = catalogProducts.find((p) => p.id === pid);
        nextItems.push({
          product_id: pid,
          client_sku: prod?.client_sku ?? pid.slice(0, 6),
          product_name: prod?.name ?? "Produto bipado",
          pallet_code: stage === "origin" ? activePallet : null,
          expected_qty: 0,
          scanned_qty: delta,
          is_unexpected: false,
          pallets:
            stage === "origin"
              ? [{ pallet_code: activePallet, qty: delta }]
              : [],
        });
      }
    }
    return nextItems;
  })();

  const pallets = Array.from(
    new Set(
      displayItems
        .map((i) => i.pallet_code)
        .filter((p): p is string => Boolean(p))
    )
  );

  const handleConfirmPallet = async (palletCode: string) => {
    const palletItems = displayItems
      .filter((i) => i.pallet_code === palletCode)
      .map((i) => ({
        product_id: i.product_id,
        remaining_qty: Math.max(0, i.expected_qty - i.scanned_qty),
      }))
      .filter((i) => i.remaining_qty > 0);

    if (palletItems.length === 0) return;
    setBusy(true);
    setScanError(null);
    const res = await confirmBulkPalletAction({
      load_id: loadId,
      stage,
      pallet_code: palletCode,
      items: palletItems,
    });
    if (res && "error" in res && res.error) {
      setScanError(res.error);
    } else {
      playBeep("ok");
      setToastMsg(`Palete ${palletCode} confirmado com sucesso!`);
      router.refresh();
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  const handleVisualOkSingleItem = async (item: StageScanSummaryItem) => {
    const remaining = Math.max(0, item.expected_qty - item.scanned_qty);
    if (remaining <= 0) return;
    setBusy(true);
    setScanError(null);
    const res = await approveDestinationItemVisuallyAction({
      load_id: loadId,
      product_id: item.product_id,
      pallet_code: item.pallet_code,
      remaining_qty: remaining,
    });
    if (res && "error" in res && res.error) {
      setScanError(res.error);
    } else {
      playBeep("ok");
      setToastMsg(
        `OK Visual registrado (+${remaining} cx de ${item.product_name}).`
      );
      router.refresh();
    }
    setBusy(false);
    inputRef.current?.focus();
  };

  const pendingDestinationItems = displayItems
    .map((i) => ({
      product_id: i.product_id,
      pallet_code: i.pallet_code,
      remaining_qty: Math.max(0, i.expected_qty - i.scanned_qty),
    }))
    .filter((i) => i.remaining_qty > 0);

  const totalPendingBoxes = pendingDestinationItems.reduce(
    (acc, i) => acc + i.remaining_qty,
    0
  );

  const totalScannedBoxes = displayItems.reduce(
    (acc, i) => acc + i.scanned_qty,
    0
  );
  const totalExpectedBoxes = displayItems.reduce(
    (acc, i) => acc + i.expected_qty,
    0
  );

  const handleConfirmAllVisually = async () => {
    setBusy(true);
    await approveEntireLoadVisuallyAction({
      load_id: loadId,
      items: pendingDestinationItems,
    });
    setBusy(false);
  };

  const filteredItems = displayItems.filter((item) => {
    if (!searchFilter.trim()) return true;
    const q = searchFilter.toLowerCase();
    const matchesText =
      item.product_name.toLowerCase().includes(q) ||
      item.client_sku.toLowerCase().includes(q) ||
      (item.pallet_code && item.pallet_code.toLowerCase().includes(q));
    const matchesSubPallet = item.pallets.some((p) =>
      p.pallet_code.toLowerCase().includes(q)
    );
    return Boolean(matchesText || matchesSubPallet);
  });

  const showFocusWarning =
    !isInputFocused &&
    !cameraOpen &&
    !editingPallet &&
    !batchOpen &&
    !confirmVisualModalOpen &&
    feedback?.status !== "unknown_barcode";

  return (
    <div className="space-y-4">
      {/* ETAPA 1 (ORIGEM): IDENTIFICAÇÃO OBRIGATÓRIA DO PALETE ATIVO (US-18) */}
      {stage === "origin" && (
        <section className="bg-white border-2 border-[#0D9488] rounded-lg p-4 shadow-subtle space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#0D9488]" />
              <span className="text-xs font-bold uppercase tracking-wider text-[#1C1917]">
                Palete em Carregamento Agora:
              </span>
              <span className="px-2.5 py-0.5 rounded bg-[#0F172A] text-white font-mono text-sm font-bold">
                {activePallet}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleAddNextPallet}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0D9488] border border-[#99F6E4] rounded-md text-xs font-bold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Novo Palete ({nextPalletCode(knownPallets, activePallet)})
              </button>
              <button
                type="button"
                onClick={() => setEditingPallet((prev) => !prev)}
                className="px-2.5 py-1.5 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] rounded-md text-xs font-medium text-[#1C1917]"
              >
                Etiqueta Própria
              </button>
            </div>
          </div>

          {knownPallets.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-[#57534E] mr-1">Alternar:</span>
              {knownPallets.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setActivePallet(p);
                    inputRef.current?.focus();
                  }}
                  className={`px-2.5 py-1 rounded text-xs font-mono font-semibold border ${
                    activePallet === p
                      ? "bg-[#0F172A] text-white border-[#0F172A]"
                      : "bg-[#FAFAF9] text-[#57534E] border-[#D6D3D1] hover:bg-white"
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>
          )}

          {editingPallet && (
            <form
              onSubmit={handleSaveCustomPallet}
              className="flex items-center gap-2 pt-2 border-t border-[#E7E5E4]"
            >
              <input
                value={customPalletDraft}
                onChange={(e) => setCustomPalletDraft(e.target.value)}
                placeholder="Bipe ou digite o código da etiqueta do palete (ex: Y6010000428487)..."
                autoFocus
                className="flex-1 px-3 py-2 border border-[#D6D3D1] rounded-md text-xs font-mono"
              />
              <button
                type="submit"
                className="px-3 py-2 bg-[#0F172A] text-white text-xs font-semibold rounded-md"
              >
                Usar Código
              </button>
            </form>
          )}
        </section>
      )}

      {/* ETAPA 2 (DESTINO): BOTÃO "ESTÁ TUDO CERTO — DAR OK VISUAL NA CARGA TODA" (US-16) */}
      {stage === "destination" &&
        displayItems.length > 0 &&
        totalPendingBoxes > 0 && (
          <section className="bg-[#F0FDFA] border border-[#99F6E4] rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-subtle">
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#0F766E] uppercase tracking-wider">
                {hasExistingDivergence
                  ? "Carga com divergência registrada — conferência visual"
                  : "Carga chegou organizada e conferida no olho?"}
              </p>
              <p className="text-xs text-[#1C1917]">
                Você pode aprovar visualmente as{" "}
                <strong className="font-mono">{totalPendingBoxes} caixas</strong>{" "}
                restantes sem precisar bipar uma por uma.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmVisualModalOpen(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold rounded-md shadow-sm transition-colors shrink-0"
            >
              <ShieldCheck className="w-4 h-4" />
              {hasExistingDivergence
                ? "Dar OK Visual nas Restantes (c/ Divergência)"
                : "Está Tudo Certo — Dar OK na Carga Toda"}
            </button>
          </section>
        )}

      {/* MODAL DE TRAVA DE SEGURANÇA DA APROVAÇÃO VISUAL COMPLETA (US-16 & 3.2 v4) */}
      {confirmVisualModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E7E5E4] rounded-lg max-w-md w-full p-6 shadow-floating space-y-4">
            <div
              className={`flex items-center gap-2.5 ${
                hasExistingDivergence ? "text-[#B45309]" : "text-[#059669]"
              }`}
            >
              {hasExistingDivergence ? (
                <AlertTriangle className="w-6 h-6 shrink-0" />
              ) : (
                <ShieldCheck className="w-6 h-6 shrink-0" />
              )}
              <h3 className="font-serif text-lg font-bold text-[#1C1917]">
                {hasExistingDivergence
                  ? "Confirmar Conferência Visual (Carga com Divergência)?"
                  : "Confirmar Carga Completa?"}
              </h3>
            </div>
            {hasExistingDivergence && (
              <div className="p-3 rounded bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] font-medium">
                Atenção: esta carga já possui divergência registrada. A
                confirmação visual encerrará a descarga mantendo o status{" "}
                <strong>Com Divergência</strong> para tratativa da supervisão.
              </div>
            )}
            <p className="text-sm text-[#57534E] leading-relaxed">
              Você está declarando que conferiu visualmente e estão presentes todas as{" "}
              <strong className="text-[#1C1917] font-mono">
                {totalPendingBoxes} caixas restantes
              </strong>{" "}
              ({pendingDestinationItems.length} item/palete).
            </p>
            <div className="p-3 rounded bg-[#FAFAF9] border border-[#E7E5E4] text-xs text-[#57534E]">
              Responsável registrado na auditoria:{" "}
              <strong className="text-[#1C1917]">{operatorName}</strong> • Modalidade:{" "}
              <strong>Conferência Visual (Lote OK)</strong>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmVisualModalOpen(false)}
                className="px-4 py-2 rounded-md border border-[#D6D3D1] text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleConfirmAllVisually}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-white text-xs font-bold ${
                  hasExistingDivergence
                    ? "bg-[#D97706] hover:bg-[#B45309]"
                    : "bg-[#059669] hover:bg-[#047857]"
                }`}
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4" />
                )}
                {hasExistingDivergence
                  ? "Confirmar Conferência Visual"
                  : "Sim, Confirmar Tudo Certo"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HID Focus Loss Warning (US-06) — fixed at bottom to prevent layout shift on button clicks */}
      {showFocusWarning && (
        <div className="fixed bottom-4 left-4 right-4 z-30 max-w-xl mx-auto">
          <button
            type="button"
            onClick={() => inputRef.current?.focus()}
            className="w-full py-2.5 px-4 rounded-md bg-[#FEF3C7] border border-[#F59E0B] text-[#92400E] text-xs font-semibold flex items-center justify-center gap-2 shadow-floating"
          >
            <Radio className="w-4 h-4" />
            Leitor Bluetooth/USB fora de foco — Toque aqui para reativar a bipagem
          </button>
        </div>
      )}

      {/* Camera Fallback (US-08) */}
      {cameraOpen && (
        <CameraBarcodeScanner
          onDetected={(code) => enqueueScan(code, true)}
          onClose={() => {
            setCameraOpen(false);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
        />
      )}

      {/* Placar de Alta Visibilidade para Operador (Seção 8.2) */}
      <div className="bg-[#0F172A] text-white rounded-lg p-4 shadow-subtle space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-[#99F6E4] font-bold">
              {stage === "origin"
                ? `Palete ${activePallet} • Coleta`
                : "Conferência de Chegada"}
            </p>
            <p className="text-xl sm:text-2xl font-mono font-bold mt-0.5">
              {totalScannedBoxes}
              {totalExpectedBoxes > 0
                ? ` de ${totalExpectedBoxes} caixas`
                : " caixas bipadas"}
            </p>
            {totalExpectedBoxes > 0 && (
              <p className="text-xs font-semibold text-[#FDE68A]">
                {totalExpectedBoxes - totalScannedBoxes > 0
                  ? `Faltam ${totalExpectedBoxes - totalScannedBoxes} caixas`
                  : totalExpectedBoxes === totalScannedBoxes
                  ? "Quantidade completa!"
                  : `Sobrou ${totalScannedBoxes - totalExpectedBoxes} caixa(s)`}
              </p>
            )}
          </div>
          {queuePendingCount > 0 && (
            <span className="px-2.5 py-1 rounded bg-[#0D9488] text-xs font-semibold">
              Sincronizando {queuePendingCount}...
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleUndo}
            className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white text-xs sm:text-sm font-bold rounded-md border border-white/20"
          >
            <Undo2 className="w-4 h-4" />
            Desfazer última
          </button>
          <Link
            href={
              stage === "origin"
                ? `/loads/${loadId}?conferencia=papel`
                : `/loads/${loadId}`
            }
            className="min-h-[48px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs sm:text-sm font-bold rounded-md"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Finalizar carga
          </Link>
        </div>
      </div>

      {/* HID Scanner Input */}
      <form
        onSubmit={handleScanSubmit}
        className="bg-white border-2 border-[#0F172A] rounded-lg p-4 shadow-subtle space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A] uppercase tracking-wide">
            <ScanBarcode className="w-4 h-4 text-[#0D9488]" />
            {stage === "origin"
              ? `Bipando para o Palete ${activePallet}`
              : "Bipar Caixas na Descarga"}
          </span>
          <div className="flex items-center gap-2">
            {stage === "origin" && catalogProducts.length > 0 && (
              <button
                type="button"
                onClick={() => setBatchOpen((prev) => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] text-xs font-semibold text-[#1C1917]"
              >
                <Plus className="w-3.5 h-3.5 text-[#0D9488]" />
                Lançar Palete Fechado
              </button>
            )}
            <button
              type="button"
              onClick={() => setCameraOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] text-xs font-semibold text-[#1C1917]"
            >
              <Camera className="w-3.5 h-3.5 text-[#0D9488]" />
              {cameraOpen ? "Fechar Câmera" : "Câmera"}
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
            placeholder="Bipe ou digite o código..."
            autoFocus
            className="flex-1 px-3 py-3 bg-[#FAFAF9] focus:bg-white border border-[#D6D3D1] rounded-md font-mono text-base focus-ring"
          />
          <button
            type="submit"
            className="px-5 py-3 bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold text-sm rounded-md"
          >
            Bipar
          </button>
        </div>
      </form>

      {/* Lançamento Rápido de Palete Fechado na Origem */}
      {stage === "origin" && batchOpen && (
        <form
          onSubmit={handleOriginBatchSubmit}
          className="bg-[#F5F5F4] border border-[#D6D3D1] rounded-lg p-4 space-y-3"
        >
          <p className="text-xs font-bold text-[#1C1917]">
            Adicionar lote fechado direto no Palete{" "}
            <span className="font-mono text-[#0D9488]">{activePallet}</span>:
          </p>
          <div className="grid sm:grid-cols-12 gap-2">
            <select
              value={batchProductId}
              onChange={(e) => setBatchProductId(e.target.value)}
              required
              className="sm:col-span-7 px-3 py-2 bg-white border border-[#D6D3D1] rounded-md text-xs"
            >
              <option value="">Selecione o produto...</option>
              {catalogProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.client_sku}] {p.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              inputMode="numeric"
              value={batchQtyText}
              onChange={(e) => setBatchQtyText(e.target.value)}
              placeholder="Qtd caixas"
              className="sm:col-span-3 px-3 py-2 bg-white border border-[#D6D3D1] rounded-md text-xs font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="sm:col-span-2 py-2 px-3 bg-[#0F172A] text-white text-xs font-semibold rounded-md"
            >
              Somar
            </button>
          </div>
        </form>
      )}

      {/* Feedback de Erro, Fila Offline & Toast */}
      <div ref={feedbackRef} className="space-y-2">
        {pendingOffline.length > 0 && (
          <div className="p-3 rounded-lg bg-[#FEF3C7] border border-[#F59E0B] text-xs text-[#92400E] flex items-center justify-between gap-2 flex-wrap">
            <span>
              <strong>{pendingOffline.length}</strong> leitura(s) aguardando
              conexão para sincronizar.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleFlushOffline}
              className="px-3 py-1 bg-[#0F172A] text-white rounded font-semibold"
            >
              Tentar Reenviar Agora
            </button>
          </div>
        )}
        {scanError && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C] font-medium"
          >
            {scanError}
          </div>
        )}
        {toastMsg && (
          <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#047857] font-semibold">
            {toastMsg}
          </div>
        )}
      </div>

      {/* Instant Visual Feedback Card */}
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
                    ? `Caixa registrada (+1)${
                        feedback.palletCode
                          ? ` no Palete ${feedback.palletCode}`
                          : ""
                      }`
                    : feedback.status === "unexpected"
                    ? "Produto conhecido fora da lista (não somado)"
                    : "Esta caixa não está na lista desta carga."}
                </span>
              </div>
              {feedback.productName && (
                <p className="text-base font-bold text-[#1C1917]">
                  {feedback.sku ? `[${feedback.sku}] ` : ""}
                  {feedback.productName}
                </p>
              )}
              <p className="text-xs font-mono opacity-80">
                Código: {feedback.rawBarcode} • Destino: {destinationName}
              </p>
            </div>
            {feedback.eventId && (
              <button
                type="button"
                disabled={busy}
                onMouseDown={(e) => e.preventDefault()}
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

          {(feedback.status === "unknown_barcode" ||
            feedback.status === "unexpected") && (
            <div className="pt-2 border-t border-[#FECACA] grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBoxDecision("separate")}
                className="min-h-[48px] px-3 py-2 bg-white border-2 border-[#B91C1C] text-[#B91C1C] text-xs sm:text-sm font-bold rounded-md"
              >
                Separar a caixa
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBoxDecision("call_supervisor")}
                className="min-h-[48px] px-3 py-2 bg-[#0F172A] text-white text-xs sm:text-sm font-bold rounded-md"
              >
                Chamar o supervisor
              </button>
            </div>
          )}

          {feedback.status === "unknown_barcode" &&
            isSupervisor &&
            feedback.eventId &&
            catalogProducts.length > 0 && (
              <div className="pt-2 border-t border-[#FECACA] flex flex-col sm:flex-row gap-2">
                <select
                  value={linkProductId}
                  onChange={(e) => setLinkProductId(e.target.value)}
                  className="flex-1 px-2.5 py-1.5 bg-white border border-[#FCA5A5] rounded-md text-xs text-[#1C1917]"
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
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#0F172A] text-white text-xs font-semibold rounded-md disabled:opacity-50"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  Vincular p/ Aprovação (sem somar)
                </button>
              </div>
            )}
        </div>
      )}

      {/* No Destino: Confirmação em 1 Clique por Palete Organizado */}
      {stage === "destination" && pallets.length > 0 && (
        <section className="bg-[#F5F5F4] border border-[#E7E5E4] rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold text-[#1C1917] uppercase tracking-wide">
            <Layers className="w-4 h-4 text-[#0D9488]" />
            <span>Confirmar Palete Inteiro de Uma Vez</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pallets.map((pallet) => {
              const pItems = displayItems.filter((i) => i.pallet_code === pallet);
              const totalExp = pItems.reduce((acc, i) => acc + i.expected_qty, 0);
              const totalScan = pItems.reduce((acc, i) => acc + i.scanned_qty, 0);
              const done = totalScan >= totalExp;

              return (
                <button
                  key={pallet}
                  type="button"
                  disabled={done || busy}
                  onClick={() => setConfirmPalletCode(pallet)}
                  className={`px-3 py-2 rounded-md text-xs font-semibold border transition-colors ${
                    done
                      ? "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                      : "bg-white hover:bg-[#EFEDEB] text-[#0F172A] border-[#D6D3D1]"
                  }`}
                >
                  Palete {pallet} ({totalScan}/{totalExp} cx)
                  {done ? " ✓" : " — Conferir Palete"}
                </button>
              );
            })}
          </div>

          {confirmPalletCode && (
            <div className="p-3.5 bg-white border-2 border-[#0D9488] rounded-md space-y-2.5 text-xs">
              <p className="font-bold text-[#0F172A]">
                Confirmar recebimento do Palete {confirmPalletCode}?
              </p>
              <ul className="space-y-1 text-[#57534E]">
                {displayItems
                  .filter((i) => i.pallet_code === confirmPalletCode)
                  .map((i) => (
                    <li key={i.product_id} className="font-mono">
                      [{i.client_sku}] {i.product_name}:{" "}
                      <strong>
                        {i.scanned_qty} / {i.expected_qty} cx
                      </strong>
                    </li>
                  ))}
              </ul>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmPalletCode(null)}
                  className="px-3 py-1.5 border border-[#D6D3D1] rounded font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    const code = confirmPalletCode;
                    setConfirmPalletCode(null);
                    await handleConfirmPallet(code);
                  }}
                  className="px-3 py-1.5 bg-[#059669] text-white rounded font-bold"
                >
                  Confirmar Palete {confirmPalletCode}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Placar Geral & Busca Rápida de Caixa Solta / Palete (US-18) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
        <div className="text-xs font-mono text-[#57534E]">
          Total acumulado:{" "}
          <strong className="text-sm text-[#1C1917]">
            {totalScannedBoxes}
            {totalExpectedBoxes > 0 ? ` / ${totalExpectedBoxes}` : ""} caixas
          </strong>{" "}
          ({displayItems.length} linhas)
        </div>
        {displayItems.length > 0 && (
          <div className="relative sm:w-72">
            <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-2.5" />
            <input
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              placeholder="Achar produto, SKU ou palete..."
              className="w-full pl-8 pr-3 py-1.5 bg-white border border-[#D6D3D1] rounded-md text-xs"
            />
          </div>
        )}
      </div>

      {/* Lista de Produtos Bipados / Esperados com Localização de Palete e OK Visual */}
      <section className="bg-white border border-[#E7E5E4] rounded-lg divide-y divide-[#E7E5E4] shadow-subtle">
        {filteredItems.length === 0 ? (
          <div className="p-6 text-center text-sm text-[#57534E]">
            {displayItems.length === 0
              ? `Nenhuma caixa bipada ainda. Selecione o palete (${activePallet}) e bipe a primeira caixa.`
              : "Nenhum item encontrado para esse filtro."}
          </div>
        ) : (
          filteredItems.map((item, idx) => {
            const isFreeScanItem =
              item.expected_qty === 0 && !item.is_unexpected;
            const remaining = Math.max(0, item.expected_qty - item.scanned_qty);
            const diff = item.scanned_qty - item.expected_qty;

            return (
              <div
                key={`${item.product_id}-${item.pallet_code ?? idx}`}
                className="p-3.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-[#1C1917]">
                      {item.product_name}
                    </p>
                    {item.is_unexpected && (
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] rounded-sm">
                        Sobra / Não Previsto
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap text-xs font-mono text-[#57534E]">
                    <span>SKU: {item.client_sku}</span>
                    {item.pallet_code && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4] font-bold">
                        <MapPin className="w-3 h-3" />
                        Palete {item.pallet_code}
                      </span>
                    )}
                    {!item.pallet_code &&
                      item.pallets.map((p) => (
                        <span
                          key={p.pallet_code}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4] font-bold"
                        >
                          <MapPin className="w-3 h-3" />
                          {p.pallet_code}: {p.qty} cx
                        </span>
                      ))}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {stage === "destination" && remaining > 0 && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmVisualItem(item)}
                      title="Confirmar visualmente que este item está completo"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#ECFDF5] hover:bg-[#D1FAE5] text-[#047857] border border-[#A7F3D0] text-xs font-bold transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      OK Visual
                    </button>
                  )}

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
                          : "text-[#0F172A]"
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

      {/* Modal de confirmação para OK Visual de item individual (3.5 v3) */}
      {confirmVisualItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E7E5E4] rounded-lg max-w-md w-full p-6 shadow-floating space-y-4">
            <h3 className="font-serif text-lg font-bold text-[#1C1917]">
              Confirmar OK Visual do Produto?
            </h3>
            <p className="text-sm text-[#57534E]">
              Confirma visualmente as{" "}
              <strong className="font-mono text-[#1C1917]">
                {Math.max(
                  0,
                  confirmVisualItem.expected_qty - confirmVisualItem.scanned_qty
                )}{" "}
                caixas restantes
              </strong>{" "}
              de <strong>{confirmVisualItem.product_name}</strong>
              {confirmVisualItem.pallet_code
                ? ` (Palete ${confirmVisualItem.pallet_code})`
                : ""}
              ?
            </p>
            <p className="text-xs text-[#57534E] bg-[#FAFAF9] p-2.5 rounded border border-[#E7E5E4]">
              Responsável registrado: <strong>{operatorName}</strong>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmVisualItem(null)}
                className="px-4 py-2 rounded-md border border-[#D6D3D1] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const target = confirmVisualItem;
                  setConfirmVisualItem(null);
                  await handleVisualOkSingleItem(target);
                }}
                className="px-4 py-2 rounded-md bg-[#059669] text-white text-xs font-bold"
              >
                Confirmar OK Visual
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CTA Final na Origem para Abrir o Relatório e Conferir com o Papel (US-15) */}
      {stage === "origin" && totalScannedBoxes > 0 && (
        <div className="pt-2">
          <Link
            href={`/loads/${loadId}?conferencia=papel`}
            className="w-full py-3.5 px-5 bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold text-sm rounded-md shadow-sm flex items-center justify-center gap-2"
          >
            <FileSpreadsheet className="w-5 h-5 text-[#0D9488]" />
            Finalizar Bipagem e Gerar Relatório p/ Conferir com Papel ({totalScannedBoxes} cx)
          </Link>
        </div>
      )}
    </div>
  );
}
