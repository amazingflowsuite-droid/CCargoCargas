"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  submitOriginPaperComparisonAction,
  finalizeReceivingAction,
  updateDivergenceTriageAction,
  reopenLoadAction,
  editLoadMetadataAction,
  cancelLoadAction,
  deleteLoadPermanentlyAction,
} from "./actions";
import { approveEntireLoadVisuallyAction } from "./scan/actions";
import type { ProductComparisonRow } from "@/lib/reconciliation";
import type { LoadStatus } from "@/lib/types";
import { isSupervisorRole } from "@/lib/load-state-machine";
import {
  CheckCircle2,
  Camera,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Plus,
  FileCheck2,
  Copy,
  Share2,
  Pencil,
  Ban,
  RotateCcw,
  Trash2,
  Printer,
} from "lucide-react";

interface CatalogProduct {
  id: string;
  client_sku: string;
  name: string;
}

export function OriginPaperReportPanel({
  loadId,
  rows,
  hasExpectedList,
  totalOriginBoxes,
  palletCount,
  catalogProducts,
  highlightPaperCheck,
}: {
  loadId: string;
  rows: ProductComparisonRow[];
  hasExpectedList: boolean;
  totalOriginBoxes: number;
  palletCount: number;
  catalogProducts: CatalogProduct[];
  highlightPaperCheck: boolean;
}) {
  const [paperQuantities, setPaperQuantities] = useState<
    Record<string, string>
  >(() => {
    const initial: Record<string, string> = {};
    for (const r of rows) {
      initial[r.product_id] =
        hasExpectedList && r.expected_qty > 0 ? String(r.expected_qty) : "";
    }
    return initial;
  });
  const [usedShortcut, setUsedShortcut] = useState(false);
  const [extraProductId, setExtraProductId] = useState("");
  const [extraPaperQty, setExtraPaperQty] = useState(1);
  const [addedMissingProducts, setAddedMissingProducts] = useState<
    Array<{ product_id: string; client_sku: string; product_name: string }>
  >([]);

  const [allowEmptyConfirmed, setAllowEmptyConfirmed] = useState(false);
  const [emptyReason, setEmptyReason] = useState("");
  const [reason, setReason] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const combinedRows = [
    ...rows.map((r) => ({
      product_id: r.product_id,
      client_sku: r.client_sku,
      product_name: r.product_name,
      origin_qty: r.origin_qty,
    })),
    ...addedMissingProducts.map((m) => ({
      ...m,
      origin_qty: 0,
    })),
  ];

  const allPaperFilled =
    usedShortcut ||
    combinedRows.length === 0 ||
    combinedRows.every((item) => {
      const raw = (paperQuantities[item.product_id] ?? "").trim();
      return raw !== "" && /^\d+$/.test(raw);
    });

  const hasAnyDiff =
    !usedShortcut &&
    combinedRows.some((item) => {
      const raw = (paperQuantities[item.product_id] ?? "").trim();
      if (raw === "" || !/^\d+$/.test(raw)) return false;
      return Number(raw) !== item.origin_qty;
    });

  const handleCopyScannedShortcut = () => {
    setUsedShortcut((prev) => {
      const next = !prev;
      setMessage(
        next
          ? "Modo 'Sem papel (exceção)' selecionado: nenhuma quantidade do papel será fabricada e a ausência será registrada na auditoria."
          : null
      );
      return next;
    });
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);

    const supabase = createClient();
    const path = `loads/${loadId}/origin-paper-${Date.now()}-${file.name}`;
    const { error: upErr } = await supabase.storage
      .from("divergence-photos")
      .upload(path, file);

    if (upErr) {
      setError(`Falha ao anexar foto: ${upErr.message}`);
    } else {
      setPhotoPath(path);
    }
    setUploading(false);
  };

  const handleAddMissingPaperProduct = () => {
    if (!extraProductId || extraPaperQty <= 0) return;
    const prod = catalogProducts.find((p) => p.id === extraProductId);
    if (!prod) return;

    if (
      !rows.some((r) => r.product_id === prod.id) &&
      !addedMissingProducts.some((m) => m.product_id === prod.id)
    ) {
      setAddedMissingProducts((prev) => [
        ...prev,
        {
          product_id: prod.id,
          client_sku: prod.client_sku,
          product_name: prod.name,
        },
      ]);
    }
    setPaperQuantities((prev) => ({
      ...prev,
      [prod.id]: String(extraPaperQty),
    }));
    setExtraProductId("");
    setExtraPaperQty(1);
  };

  const handleReleaseOrigin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (totalOriginBoxes === 0) {
      if (!allowEmptyConfirmed || !emptyReason.trim()) {
        setError(
          "Carga com 0 caixas na origem. Marque a confirmação e informe a justificativa."
        );
        return;
      }
    }

    if (!allPaperFilled) {
      setError(
        "Preencha a quantidade do papel/nota em todos os produtos (ou use o atalho explícito) antes de liberar."
      );
      return;
    }

    if (hasAnyDiff && !reason.trim()) {
      setError(
        "Há diferença entre o papel e o que foi bipado. Informe a justificativa antes de liberar."
      );
      return;
    }

    setLoading(true);
    const items = usedShortcut
      ? []
      : combinedRows.map((item) => ({
          product_id: item.product_id,
          paper_qty: Number(paperQuantities[item.product_id] ?? 0),
        }));

    const res = await submitOriginPaperComparisonAction({
      load_id: loadId,
      paper_matched_100: !usedShortcut && !hasAnyDiff,
      paper_items: items,
      reason: usedShortcut
        ? reason.trim() || "Ausência de papel registrada na liberação da coleta"
        : hasAnyDiff
        ? reason.trim()
        : "Conferido na origem: bateu 100% com o papel do cliente",
      photo_url: photoPath,
      used_shortcut: usedShortcut,
      allow_empty_confirmed: allowEmptyConfirmed,
      empty_reason: emptyReason,
    });

    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      setMessage(
        usedShortcut
          ? "Coleta liberada sem papel (exceção registrada na auditoria)!"
          : hasAnyDiff
          ? `Carga liberada para o Destino com ${res.divergencesCount ?? 0} diferença(s) registrada(s) em relação ao papel.`
          : "Coleta conferida com o papel (100% OK) e liberada para o Destino!"
      );
    }
    setLoading(false);
  };

  return (
    <section
      className={`bg-white rounded-lg p-5 sm:p-6 shadow-subtle space-y-5 border-2 ${
        highlightPaperCheck ? "border-[#0D9488]" : "border-[#E7E5E4]"
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E7E5E4] pb-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#0D9488]">
            Fechamento da Etapa 1 • Na Origem
          </span>
          <h2 className="font-serif text-lg font-bold text-[#1C1917]">
            Conferência com o Papel / Nota do Cliente
          </h2>
          <p className="text-xs text-[#57534E]">
            Informe a quantidade que consta no papel do cliente para comparar
            com o que foi bipado antes de liberar o caminhão.
          </p>
        </div>

        <div className="flex items-center gap-3 bg-[#FAFAF9] border border-[#E7E5E4] px-4 py-2.5 rounded-md font-mono text-xs shrink-0">
          <div>
            Total Bipado:{" "}
            <strong className="text-base text-[#0F172A]">
              {totalOriginBoxes} cx
            </strong>
          </div>
          <span className="text-[#D6D3D1]">|</span>
          <div>
            Paletes:{" "}
            <strong className="text-sm text-[#0D9488]">{palletCount}</strong>
          </div>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-xs font-medium"
        >
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] text-xs font-semibold">
          {message}
        </div>
      )}

      <form onSubmit={handleReleaseOrigin} className="space-y-4">
        {combinedRows.length > 0 && (
          <>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold text-[#57534E]">
                {hasExpectedList
                  ? "Quantidades esperadas do papel (travadas conforme pré-cadastro):"
                  : "Digite a quantidade do papel por produto:"}
              </span>
              {!hasExpectedList && (
                <button
                  type="button"
                  onClick={handleCopyScannedShortcut}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded text-[11px] font-semibold ${
                    usedShortcut
                      ? "bg-[#F5F3FF] border-[#C4B5FD] text-[#5B21B6]"
                      : "bg-[#F5F5F4] hover:bg-[#EFEDEB] border-[#D6D3D1] text-[#1C1917]"
                  }`}
                >
                  <Copy className="w-3.5 h-3.5 text-[#0D9488]" />
                  {usedShortcut
                    ? "Modo sem papel ativo (clique para digitar papel)"
                    : "Concluir sem papel (registrar ausência)"}
                </button>
              )}
            </div>

            <div className="rounded-md border border-[#E7E5E4] overflow-x-auto">
              <table className="w-full text-xs sm:text-sm text-left">
                <thead className="bg-[#F5F5F4] text-[#57534E] text-xs border-b border-[#E7E5E4]">
                  <tr>
                    <th className="px-3 py-2">Produto</th>
                    <th className="px-3 py-2 text-right">Bipado Origem</th>
                    <th className="px-3 py-2 text-right">Qtd no Papel</th>
                    <th className="px-3 py-2 text-right">Diferença</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4]">
                  {combinedRows.map((item) => {
                    const rawVal = paperQuantities[item.product_id] ?? "";
                    const parsed =
                      rawVal.trim() !== "" && /^\d+$/.test(rawVal)
                        ? Number(rawVal)
                        : null;
                    const diff =
                      parsed !== null ? item.origin_qty - parsed : null;

                    return (
                      <tr key={item.product_id}>
                        <td className="px-3 py-2.5">
                          <span className="font-mono text-xs text-[#57534E] mr-1.5">
                            [{item.client_sku}]
                          </span>
                          <span className="font-medium text-[#1C1917]">
                            {item.product_name}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">
                          {item.origin_qty} cx
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            required={!usedShortcut}
                            disabled={hasExpectedList || usedShortcut}
                            placeholder="Qtd..."
                            value={rawVal}
                            onChange={(e) => {
                              setUsedShortcut(false);
                              setPaperQuantities((prev) => ({
                                ...prev,
                                [item.product_id]: e.target.value,
                              }));
                            }}
                            className="w-24 px-2 py-1 text-right font-mono border border-[#D6D3D1] rounded bg-[#FAFAF9] focus:bg-white focus-ring disabled:opacity-75 disabled:bg-[#F5F5F4]"
                          />
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold ${
                            diff === null
                              ? "text-[#78716C]"
                              : diff === 0
                              ? "text-[#059669]"
                              : diff < 0
                              ? "text-[#DC2626]"
                              : "text-[#D97706]"
                          }`}
                        >
                          {diff === null
                            ? "—"
                            : diff > 0
                            ? `+${diff}`
                            : diff}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Produto que estava no papel mas nenhuma caixa foi bipada */}
        <div className="flex flex-col sm:flex-row gap-2 items-end bg-[#FAFAF9] p-3 rounded border border-[#E7E5E4]">
          <div className="flex-1 w-full">
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              Consta no papel um produto que não foi bipado?
            </label>
            <select
              value={extraProductId}
              onChange={(e) => setExtraProductId(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded text-xs"
            >
              <option value="">Selecione o produto faltante...</option>
              {catalogProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  [{p.client_sku}] {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="w-28">
            <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
              Qtd no Papel
            </label>
            <input
              type="number"
              min={1}
              value={extraPaperQty}
              onChange={(e) => setExtraPaperQty(Number(e.target.value))}
              className="w-full px-2.5 py-1.5 bg-white border border-[#D6D3D1] rounded text-xs font-mono"
            />
          </div>
          <button
            type="button"
            onClick={handleAddMissingPaperProduct}
            className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F172A] text-white text-xs font-semibold rounded"
          >
            <Plus className="w-3.5 h-3.5" />
            Apontar Falta
          </button>
        </div>

        {totalOriginBoxes === 0 && (
          <div className="p-3 rounded-md bg-[#FEF3C7] border border-[#F59E0B] space-y-2 text-xs text-[#92400E]">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={allowEmptyConfirmed}
                onChange={(e) => setAllowEmptyConfirmed(e.target.checked)}
                className="rounded border-[#D6D3D1]"
              />
              Confirmo que desejo liberar esta carga vazia (0 caixas bipadas).
            </label>
            {allowEmptyConfirmed && (
              <input
                value={emptyReason}
                onChange={(e) => setEmptyReason(e.target.value)}
                required
                placeholder="Justificativa obrigatória para carga vazia..."
                className="w-full px-3 py-2 bg-white border border-[#F59E0B] rounded text-xs text-[#1C1917]"
              />
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required={hasAnyDiff}
            placeholder={
              hasAnyDiff
                ? "Justificativa obrigatória da diferença com o papel..."
                : "Observação da coleta (opcional)..."
            }
            className="flex-1 px-3 py-2 border border-[#D6D3D1] rounded-md text-sm focus-ring"
          />
          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] rounded-md text-xs font-semibold cursor-pointer shrink-0">
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4 text-[#0D9488]" />
            )}
            <span>{photoPath ? "Foto do Papel ✓" : "Foto do Papel"}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        </div>

        <button
          type="submit"
          disabled={
            loading ||
            uploading ||
            !allPaperFilled ||
            (totalOriginBoxes === 0 && !allowEmptyConfirmed)
          }
          className={`w-full py-3.5 px-5 font-bold text-xs sm:text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50 ${
            hasAnyDiff
              ? "bg-[#D97706] hover:bg-[#B45309] text-white"
              : "bg-[#059669] hover:bg-[#047857] text-white"
          }`}
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : hasAnyDiff ? (
            <AlertTriangle className="w-4 h-4" />
          ) : (
            <FileCheck2 className="w-5 h-5" />
          )}
          {hasAnyDiff
            ? "Registrar Divergência e Liberar Carga para Destino"
            : "Confirmar Conferência com Papel e Liberar Carga"}
        </button>
      </form>
    </section>
  );
}

export function FinalizeDestinationPanel({
  loadId,
  operatorName,
  rows,
  totalDestBoxes,
  destDiffCount,
}: {
  loadId: string;
  operatorName: string;
  rows: ProductComparisonRow[];
  totalDestBoxes: number;
  destDiffCount: number;
}) {
  const [reason, setReason] = useState("");
  const [allowEmptyConfirmed, setAllowEmptyConfirmed] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [confirmVisualModal, setConfirmVisualModal] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pendingItems = rows
    .map((r) => ({
      product_id: r.product_id,
      pallet_code: null as string | null,
      remaining_qty: Math.max(0, r.baseline_qty - r.destination_qty),
    }))
    .filter((i) => i.remaining_qty > 0);

  const totalPendingBoxes = pendingItems.reduce(
    (acc, i) => acc + i.remaining_qty,
    0
  );

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);
    const supabase = createClient();
    const path = `loads/${loadId}/${Date.now()}-${file.name}`;
    const { error: upErr } = await supabase.storage
      .from("divergence-photos")
      .upload(path, file);

    if (upErr) {
      setError(`Falha ao anexar foto: ${upErr.message}`);
    } else {
      setPhotoPath(path);
    }
    setUploading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (totalDestBoxes === 0 && (!allowEmptyConfirmed || !reason.trim())) {
      setError(
        "Para concluir com 0 caixas no destino, marque a confirmação e informe a justificativa."
      );
      return;
    }

    setLoading(true);
    const res = await finalizeReceivingAction(loadId, reason, photoPath, {
      allow_empty_confirmed: allowEmptyConfirmed,
      empty_reason: reason,
    });
    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      setMessage(
        res.status === "divergent"
          ? "Descarga finalizada com divergências registradas para auditoria."
          : "Descarga 100% conciliada sem divergências!"
      );
    }
    setLoading(false);
  };

  const handleVisualOkAll = async () => {
    setLoading(true);
    const res = await approveEntireLoadVisuallyAction({
      load_id: loadId,
      items: pendingItems,
    });
    if (res && "error" in res && res.error) {
      setError(res.error);
    }
    setLoading(false);
  };

  return (
    <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#0369A1]">
            Fechamento da Etapa 2 • No Destino
          </span>
          <h2 className="font-serif text-lg font-bold text-[#1C1917]">
            Encerrar Conferência de Chegada (Descarga)
          </h2>
        </div>
        {destDiffCount > 0 && (
          <span className="px-2.5 py-1 text-xs font-semibold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded-sm">
            {destDiffCount} item(ns) pendente(s) ou com diferença
          </span>
        )}
      </div>

      {totalPendingBoxes > 0 && (
        <div className="p-3.5 rounded-md bg-[#F0FDFA] border border-[#99F6E4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-[#1C1917]">
            Os paletes chegaram organizados e você já conferiu visualmente as{" "}
            <strong className="font-mono">{totalPendingBoxes} caixas</strong>{" "}
            restantes?
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => setConfirmVisualModal(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold rounded-md shrink-0"
          >
            <ShieldCheck className="w-4 h-4" />
            Conferido Visualmente — Dar OK na Carga
          </button>
        </div>
      )}

      {confirmVisualModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E7E5E4] rounded-lg max-w-md w-full p-6 shadow-floating space-y-4">
            <h3 className="font-serif text-lg font-bold text-[#1C1917]">
              Confirmar Carga Completa no Destino?
            </h3>
            <p className="text-sm text-[#57534E]">
              Todas as{" "}
              <strong className="font-mono text-[#1C1917]">
                {totalPendingBoxes} caixas restantes
              </strong>{" "}
              serão marcadas como recebidas via{" "}
              <strong>Conferência Visual Auditada</strong> sob responsabilidade
              de <strong>{operatorName}</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmVisualModal(false)}
                className="px-4 py-2 rounded-md border border-[#D6D3D1] text-xs font-semibold"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleVisualOkAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#059669] text-white text-xs font-bold"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Confirmar Tudo Certo
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs text-[#B91C1C] font-medium">
          {error}
        </p>
      )}
      {message && (
        <p className="text-xs text-[#047857] font-semibold">{message}</p>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        {totalDestBoxes === 0 && (
          <div className="p-3 rounded-md bg-[#FEF3C7] border border-[#F59E0B] text-xs text-[#92400E]">
            <label className="flex items-center gap-2 font-semibold cursor-pointer">
              <input
                type="checkbox"
                checked={allowEmptyConfirmed}
                onChange={(e) => setAllowEmptyConfirmed(e.target.checked)}
              />
              Confirmo encerramento da descarga com 0 caixas conferidas (exige
              justificativa abaixo).
            </label>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required={destDiffCount > 0 || totalDestBoxes === 0}
            placeholder={
              destDiffCount > 0 || totalDestBoxes === 0
                ? "Justifique a falta, sobra ou descarga zerada..."
                : "Observação final da descarga (opcional)..."
            }
            className="flex-1 px-3 py-2 border border-[#D6D3D1] rounded-md text-sm focus-ring"
          />

          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] rounded-md text-xs font-semibold cursor-pointer shrink-0">
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4 text-[#0D9488]" />
            )}
            <span>{photoPath ? "Foto Anexada ✓" : "Foto Evidência"}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoChange}
              className="hidden"
            />
          </label>

          <button
            type="submit"
            disabled={
              loading ||
              uploading ||
              (totalDestBoxes === 0 && !allowEmptyConfirmed)
            }
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F172A] hover:bg-[#1E293B] text-white text-sm font-semibold rounded-md disabled:opacity-60 shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#0D9488]" />
            )}
            {destDiffCount > 0
              ? "Encerrar com Divergência"
              : "Concluir Descarga"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ResolveDivergenceButton({
  loadId,
  divergenceId,
  currentStatus,
}: {
  loadId: string;
  divergenceId: string;
  currentStatus?: string;
}) {
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);

  const handleUpdate = async (
    nextStatus: "in_progress" | "resolved",
    e?: React.FormEvent
  ) => {
    if (e) e.preventDefault();
    setLoading(true);
    await updateDivergenceTriageAction(
      loadId,
      divergenceId,
      nextStatus,
      null,
      note
    );
    setLoading(false);
  };

  return (
    <form
      onSubmit={(e) => handleUpdate("resolved", e)}
      className="flex flex-wrap items-center gap-2 mt-2"
    >
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        required
        placeholder="Parecer / tratativa da supervisão..."
        className="flex-1 min-w-[180px] px-2.5 py-1.5 bg-white border border-[#FCA5A5] rounded text-xs text-[#1C1917]"
      />
      {currentStatus !== "in_progress" && (
        <button
          type="button"
          disabled={loading}
          onClick={() => handleUpdate("in_progress")}
          className="px-2.5 py-1.5 bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] text-xs font-semibold rounded disabled:opacity-60"
        >
          Em Tratativa
        </button>
      )}
      <button
        type="submit"
        disabled={loading}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#059669] text-white text-xs font-semibold rounded disabled:opacity-60"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        {loading ? "..." : "Resolver"}
      </button>
    </form>
  );
}

export function LoadGovernancePanel({
  loadId,
  loadCode,
  clientCode,
  clientName,
  originName,
  destinationName,
  vehiclePlate,
  driverName,
  status,
  role,
  totalExpected,
  totalOrigin,
  totalDest,
  shareSummaryText,
}: {
  loadId: string;
  loadCode: string;
  clientCode: string;
  clientName: string;
  originName: string;
  destinationName: string;
  vehiclePlate: string;
  driverName: string;
  status: LoadStatus;
  role: string | null;
  totalExpected: number;
  totalOrigin: number;
  totalDest: number;
  shareSummaryText: string;
}) {
  const isSupervisor = isSupervisorRole(role);
  const canEdit =
    status !== "cancelled" &&
    (status === "draft" || status === "origin_checking" || isSupervisor);
  const canReopen =
    isSupervisor &&
    status !== "draft" &&
    status !== "origin_checking" &&
    status !== "cancelled";

  const [panelMode, setPanelMode] = useState<
    "none" | "edit" | "reopen" | "cancel" | "delete"
  >("none");
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Edit fields
  const [editLoadCode, setEditLoadCode] = useState(loadCode);
  const [editOrigin, setEditOrigin] = useState(originName);
  const [editDest, setEditDest] = useState(destinationName);
  const [editPlate, setEditPlate] = useState(vehiclePlate);
  const [editDriver, setEditDriver] = useState(driverName);
  const [reason, setReason] = useState("");
  const [reopenStage, setReopenStage] = useState<"origin" | "destination">(
    status === "in_transit" ? "origin" : "destination"
  );
  const [deleteConfirm, setDeleteConfirm] = useState("");

  const handleCopyShare = async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    const text = `${shareSummaryText}\n\nLink do relatório: ${url}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      setError("Não foi possível copiar automaticamente.");
    }
  };

  const whatsappHref = `https://wa.me/?text=${encodeURIComponent(
    `${shareSummaryText}\n\nRelatório: ${
      typeof window !== "undefined" ? window.location.href : ""
    }`
  )}`;

  const handleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (
      status !== "draft" &&
      status !== "origin_checking" &&
      (!reason.trim() || reason.trim().length < 5)
    ) {
      setError("Informe o motivo da edição após liberação (mínimo 5 caracteres).");
      return;
    }
    setLoading(true);
    const res = await editLoadMetadataAction(loadId, {
      load_code: editLoadCode,
      origin_name: editOrigin,
      destination_name: editDest,
      vehicle_plate: editPlate,
      driver_name: editDriver,
      reason,
    });
    if (res?.error) setError(res.error);
    else setPanelMode("none");
    setLoading(false);
  };

  const handleReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await reopenLoadAction(loadId, reopenStage, reason);
    if (res?.error) setError(res.error);
    else setPanelMode("none");
    setLoading(false);
  };

  const handleCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await cancelLoadAction(loadId, reason);
    if (res?.error) setError(res.error);
    else setPanelMode("none");
    setLoading(false);
  };

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const res = await deleteLoadPermanentlyAction(loadId, deleteConfirm);
    if (res?.error) {
      setError(res.error);
      setLoading(false);
    }
  };

  return (
    <section className="bg-white border border-[#E7E5E4] rounded-lg p-4 space-y-3 shadow-subtle print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleCopyShare}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0F766E] border border-[#99F6E4] rounded-md text-xs font-semibold"
          >
            <Share2 className="w-3.5 h-3.5" />
            {copied ? "Resumo Copiado ✓" : "Copiar p/ WhatsApp"}
          </button>

          <a
            href={whatsappHref}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#059669] hover:bg-[#047857] text-white rounded-md text-xs font-semibold"
          >
            Enviar WhatsApp
          </a>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] text-[#1C1917] rounded-md text-xs font-semibold"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimir / PDF
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setReason("");
                setPanelMode(panelMode === "edit" ? "none" : "edit");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#D6D3D1] rounded-md text-xs font-semibold text-[#1C1917] hover:bg-[#F5F5F4]"
            >
              <Pencil className="w-3.5 h-3.5" />
              Editar
            </button>
          )}

          {canReopen && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setReason("");
                setPanelMode(panelMode === "reopen" ? "none" : "reopen");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#F59E0B] bg-[#FEF3C7] text-[#92400E] rounded-md text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reabrir Carga
            </button>
          )}

          {status !== "cancelled" && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setReason("");
                setPanelMode(panelMode === "cancel" ? "none" : "cancel");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] rounded-md text-xs font-semibold"
            >
              <Ban className="w-3.5 h-3.5" />
              Cancelar Carga
            </button>
          )}

          {isSupervisor && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                setDeleteConfirm("");
                setPanelMode(panelMode === "delete" ? "none" : "delete");
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#DC2626] text-[#DC2626] hover:bg-[#FEF2F2] rounded-md text-xs font-semibold"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Excluir
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-2.5 rounded bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]">
          {error}
        </div>
      )}

      {panelMode === "edit" && (
        <form
          onSubmit={handleEdit}
          noValidate
          className="p-4 bg-[#FAFAF9] border border-[#E7E5E4] rounded-md space-y-3 text-xs"
        >
          <p className="font-bold text-[#1C1917]">
            Editar Dados da Carga ({clientCode} — {clientName})
          </p>
          <div className="grid sm:grid-cols-3 gap-2">
            <input
              value={editLoadCode}
              onChange={(e) => setEditLoadCode(e.target.value)}
              required
              placeholder="Nº da Carga"
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded font-mono"
            />
            <input
              value={editOrigin}
              onChange={(e) => setEditOrigin(e.target.value)}
              required
              placeholder="Origem"
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded"
            />
            <input
              value={editDest}
              onChange={(e) => setEditDest(e.target.value)}
              required
              placeholder="Destino"
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded"
            />
            <input
              value={editPlate}
              onChange={(e) => setEditPlate(e.target.value.toUpperCase())}
              placeholder="Placa (ABC1D23)"
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded font-mono uppercase"
            />
            <input
              value={editDriver}
              onChange={(e) => setEditDriver(e.target.value)}
              placeholder="Motorista"
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded sm:col-span-2"
            />
          </div>
          {status !== "draft" && status !== "origin_checking" && (
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Motivo obrigatório da edição após liberação..."
              className="w-full px-2.5 py-2 bg-white border border-[#D6D3D1] rounded"
            />
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPanelMode("none")}
              className="px-3 py-1.5 border border-[#D6D3D1] rounded font-semibold"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-1.5 bg-[#0F172A] text-white rounded font-semibold"
            >
              {loading ? "Salvando..." : "Salvar Alterações"}
            </button>
          </div>
        </form>
      )}

      {panelMode === "reopen" && (
        <form
          onSubmit={handleReopen}
          className="p-4 bg-[#FFFBEB] border border-[#F59E0B] rounded-md space-y-3 text-xs"
        >
          <p className="font-bold text-[#92400E]">
            Reabrir Carga (Supervisão) — Origem: {totalOrigin} cx | Destino:{" "}
            {totalDest} cx | Papel: {totalExpected} cx
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              value={reopenStage}
              onChange={(e) =>
                setReopenStage(e.target.value as "origin" | "destination")
              }
              className="px-2.5 py-2 bg-white border border-[#D6D3D1] rounded"
            >
              <option value="origin">Reabrir na Origem (Coleta)</option>
              <option value="destination">Reabrir no Destino (Descarga)</option>
            </select>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Motivo obrigatório da reabertura (mín. 5 caracteres)..."
              className="flex-1 px-2.5 py-2 bg-white border border-[#D6D3D1] rounded"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-[#D97706] text-white rounded font-semibold"
            >
              Confirmar Reabertura
            </button>
          </div>
        </form>
      )}

      {panelMode === "cancel" && (
        <form
          onSubmit={handleCancel}
          className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-md space-y-3 text-xs"
        >
          <p className="font-bold text-[#991B1B]">
            Cancelar Carga — Ela sairá das filas operacionais mas permanecerá no
            histórico auditável.
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Motivo obrigatório do cancelamento..."
              className="flex-1 px-2.5 py-2 bg-white border border-[#FCA5A5] rounded"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-[#DC2626] text-white rounded font-semibold"
            >
              Confirmar Cancelamento
            </button>
          </div>
        </form>
      )}

      {panelMode === "delete" && (
        <form
          onSubmit={handleDelete}
          className="p-4 bg-[#FEF2F2] border-2 border-[#DC2626] rounded-md space-y-3 text-xs"
        >
          <p className="font-bold text-[#991B1B]">
            Exclusão Definitiva (irreversível — restrita à supervisão). Digite{" "}
            <span className="font-mono underline">{loadCode}</span> para
            confirmar:
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              required
              placeholder={`Digite ${loadCode}`}
              className="flex-1 px-2.5 py-2 bg-white border border-[#DC2626] rounded font-mono"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 bg-[#991B1B] text-white rounded font-bold"
            >
              Excluir Definitivamente
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
