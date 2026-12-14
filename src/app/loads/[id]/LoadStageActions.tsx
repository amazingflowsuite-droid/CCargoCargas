"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  submitOriginPaperComparisonAction,
  finalizeReceivingAction,
  resolveDivergenceAction,
} from "./actions";
import { approveEntireLoadVisuallyAction } from "./scan/actions";
import type { ProductComparisonRow } from "@/lib/reconciliation";
import {
  Truck,
  CheckCircle2,
  Camera,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Plus,
  FileCheck2,
} from "lucide-react";

interface CatalogProduct {
  id: string;
  client_sku: string;
  name: string;
}

export function OriginPaperReportPanel({
  loadId,
  rows,
  totalOriginBoxes,
  palletCount,
  catalogProducts,
  highlightPaperCheck,
}: {
  loadId: string;
  rows: ProductComparisonRow[];
  totalOriginBoxes: number;
  palletCount: number;
  catalogProducts: CatalogProduct[];
  highlightPaperCheck: boolean;
}) {
  const [hasDifferenceMode, setHasDifferenceMode] = useState(false);
  const [paperQuantities, setPaperQuantities] = useState<Record<string, number>>(
    () => {
      const initial: Record<string, number> = {};
      for (const r of rows) {
        initial[r.product_id] = r.expected_qty > 0 ? r.expected_qty : r.origin_qty;
      }
      return initial;
    }
  );
  const [extraProductId, setExtraProductId] = useState("");
  const [extraPaperQty, setExtraPaperQty] = useState(1);
  const [addedMissingProducts, setAddedMissingProducts] = useState<
    Array<{ product_id: string; client_sku: string; product_name: string }>
  >([]);

  const [reason, setReason] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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
      [prod.id]: extraPaperQty,
    }));
    setExtraProductId("");
    setExtraPaperQty(1);
  };

  const handleConfirm100Percent = async () => {
    setLoading(true);
    setError(null);
    setMessage(null);

    const items = rows.map((r) => ({
      product_id: r.product_id,
      paper_qty: r.origin_qty,
    }));

    const res = await submitOriginPaperComparisonAction({
      load_id: loadId,
      paper_matched_100: true,
      paper_items: items,
      reason: "Conferido na origem: bateu 100% com o papel do cliente",
      photo_url: photoPath,
    });

    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      setMessage(
        "Coleta confirmada (100% igual ao papel) e liberada para conferência no Destino!"
      );
    }
    setLoading(false);
  };

  const handleConfirmWithDifferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const allIds = new Set<string>([
      ...rows.map((r) => r.product_id),
      ...addedMissingProducts.map((m) => m.product_id),
    ]);

    const items = Array.from(allIds).map((pid) => ({
      product_id: pid,
      paper_qty: Number(paperQuantities[pid] ?? 0),
    }));

    const res = await submitOriginPaperComparisonAction({
      load_id: loadId,
      paper_matched_100: false,
      paper_items: items,
      reason,
      photo_url: photoPath,
    });

    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      setMessage(
        `Carga liberada para o Destino com ${res.divergencesCount ?? 0} diferença(s) registrada(s) em relação ao papel do cliente.`
      );
      setHasDifferenceMode(false);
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
            Relatório da Coleta × Papel do Cliente
          </h2>
          <p className="text-xs text-[#57534E]">
            Confira os totais bipados abaixo com a folha do cliente antes do caminhão sair.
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
            Paletes: <strong className="text-sm text-[#0D9488]">{palletCount}</strong>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-xs font-medium">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] text-xs font-semibold">
          {message}
        </div>
      )}

      {!hasDifferenceMode ? (
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            disabled={loading || totalOriginBoxes === 0}
            onClick={handleConfirm100Percent}
            className="flex-1 py-3.5 px-5 bg-[#059669] hover:bg-[#047857] text-white font-bold text-xs sm:text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <FileCheck2 className="w-5 h-5" />
            )}
            Bateu 100% com o Papel — Liberar Carga para o Destino
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => setHasDifferenceMode(true)}
            className="py-3.5 px-4 bg-[#FEF3C7] hover:bg-[#FDE68A] text-[#92400E] border border-[#F59E0B] font-bold text-xs sm:text-sm rounded-md transition-colors flex items-center justify-center gap-2"
          >
            <AlertTriangle className="w-4 h-4" />
            Deu Diferença com o Papel
          </button>
        </div>
      ) : (
        <form onSubmit={handleConfirmWithDifferences} className="space-y-4">
          <div className="rounded-md border border-[#E7E5E4] overflow-hidden">
            <table className="w-full text-xs sm:text-sm text-left">
              <thead className="bg-[#F5F5F4] text-[#57534E] text-xs border-b border-[#E7E5E4]">
                <tr>
                  <th className="px-3 py-2">Produto</th>
                  <th className="px-3 py-2 text-right">Bipado no Caminhão</th>
                  <th className="px-3 py-2 text-right">Qtd que está no Papel</th>
                  <th className="px-3 py-2 text-right">Diferença</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {[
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
                ].map((item) => {
                  const paperQty =
                    paperQuantities[item.product_id] ?? item.origin_qty;
                  const diff = item.origin_qty - paperQty;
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
                          value={paperQty}
                          onChange={(e) =>
                            setPaperQuantities((prev) => ({
                              ...prev,
                              [item.product_id]: Math.max(
                                0,
                                Number(e.target.value)
                              ),
                            }))
                          }
                          className="w-24 px-2 py-1 text-right font-mono border border-[#D6D3D1] rounded bg-[#FAFAF9] focus:bg-white"
                        />
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-bold ${
                          diff === 0
                            ? "text-[#059669]"
                            : diff < 0
                            ? "text-[#DC2626]"
                            : "text-[#D97706]"
                        }`}
                      >
                        {diff > 0 ? `+${diff}` : diff}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Caso faltou 100% de um produto que estava no papel mas não entrou nenhuma caixa */}
          <div className="flex flex-col sm:flex-row gap-2 items-end bg-[#FAFAF9] p-3 rounded border border-[#E7E5E4]">
            <div className="flex-1 w-full">
              <label className="block text-[11px] font-semibold text-[#57534E] mb-1">
                Faltou um produto inteiro que estava no papel e não foi bipado?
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

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder="Descreva a divergência encontrada com o papel do cliente..."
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

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setHasDifferenceMode(false)}
              className="px-4 py-2.5 border border-[#D6D3D1] rounded-md text-xs font-semibold text-[#1C1917]"
            >
              Voltar
            </button>
            <button
              type="submit"
              disabled={loading || uploading}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs sm:text-sm font-semibold rounded-md"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Truck className="w-4 h-4 text-[#0D9488]" />
              )}
              Registrar Diferença e Liberar Carga
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function FinalizeDestinationPanel({
  loadId,
  operatorName,
  rows,
  destDiffCount,
}: {
  loadId: string;
  operatorName: string;
  rows: ProductComparisonRow[];
  destDiffCount: number;
}) {
  const [reason, setReason] = useState("");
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
    setLoading(true);
    setError(null);
    setMessage(null);

    const res = await finalizeReceivingAction(loadId, reason, photoPath);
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
    await approveEntireLoadVisuallyAction({
      load_id: loadId,
      items: pendingItems,
    });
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
            Está Tudo Certo — Dar OK na Carga Toda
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
              <strong>Conferência Visual (Lote OK)</strong> sob responsabilidade de{" "}
              <strong>{operatorName}</strong>.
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

      {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
      {message && (
        <p className="text-xs text-[#047857] font-semibold">{message}</p>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required={destDiffCount > 0}
            placeholder={
              destDiffCount > 0
                ? "Justifique a falta ou sobra encontrada na descarga..."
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
            disabled={loading || uploading}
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
}: {
  loadId: string;
  divergenceId: string;
}) {
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);

  const handleResolve = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    await resolveDivergenceAction(loadId, divergenceId, note);
    setLoading(false);
  };

  return (
    <form onSubmit={handleResolve} className="flex items-center gap-2 mt-1.5">
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        required
        placeholder="Parecer da supervisão..."
        className="flex-1 px-2.5 py-1 bg-white border border-[#FCA5A5] rounded text-xs text-[#1C1917]"
      />
      <button
        type="submit"
        disabled={loading}
        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#059669] text-white text-xs font-semibold rounded disabled:opacity-60"
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        {loading ? "..." : "Resolver"}
      </button>
    </form>
  );
}
