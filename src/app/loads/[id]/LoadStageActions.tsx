"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  finalizeOriginAction,
  finalizeReceivingAction,
  resolveDivergenceAction,
} from "./actions";
import {
  Truck,
  CheckCircle2,
  Camera,
  Loader2,
  ShieldCheck,
} from "lucide-react";

export function FinalizeOriginPanel({
  loadId,
  originDiffCount,
}: {
  loadId: string;
  originDiffCount: number;
}) {
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const res = await finalizeOriginAction(loadId, reason);
    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      setMessage(
        originDiffCount > 0
          ? `Carga expedida com ${originDiffCount} divergência(s) registrada(s) na Origem.`
          : "Snapshot da Origem confirmado e carga marcada como Em Trânsito!"
      );
    }
    setLoading(false);
  };

  return (
    <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-ccargo-primary">
          1. Fechar Carregamento na Origem (Expedir Carga)
        </h2>
        {originDiffCount > 0 && (
          <span className="px-2 py-0.5 text-xs font-semibold bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] rounded-sm">
            {originDiffCount} item(ns) diferente(s) da Pallet List
          </span>
        )}
      </div>

      {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
      {message && <p className="text-xs text-[#047857] font-medium">{message}</p>}

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          required={originDiffCount > 0}
          placeholder={
            originDiffCount > 0
              ? "Justificativa obrigatória da diferença na origem..."
              : "Observação de embarque (opcional)..."
          }
          className="flex-1 px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
        />
        <button
          type="submit"
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-ccargo-border-strong hover:bg-ccargo-surface text-ccargo-primary text-sm font-semibold rounded-md disabled:opacity-60"
        >
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Truck className="w-4 h-4" />
          )}
          Encerrar Origem / Expedir
        </button>
      </form>
    </section>
  );
}

export function FinalizeDestinationPanel({
  loadId,
  destDiffCount,
}: {
  loadId: string;
  destDiffCount: number;
}) {
  const [reason, setReason] = useState("");
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-ccargo-primary">
          2. Encerrar Descarga no Destino e Conciliar Divergências
        </h2>
        {destDiffCount > 0 && (
          <span className="px-2 py-0.5 text-xs font-semibold bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded-sm">
            {destDiffCount} divergência(s) detectada(s)
          </span>
        )}
      </div>

      {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
      {message && <p className="text-xs text-[#047857] font-medium">{message}</p>}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            required={destDiffCount > 0}
            placeholder={
              destDiffCount > 0
                ? "Motivo / observação obrigatória da falta ou sobra..."
                : "Observação final da descarga (opcional)..."
            }
            className="flex-1 px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
          />

          <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-ccargo-surface hover:bg-ccargo-surface-raised border border-ccargo-border-medium rounded-md text-xs font-semibold cursor-pointer shrink-0">
            {uploading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4 text-ccargo-accent" />
            )}
            <span>
              {photoPath ? "Foto Anexada ✓" : "Foto Evidência"}
            </span>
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
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white text-sm font-semibold rounded-md disabled:opacity-60 shrink-0"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            Finalizar Conferência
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
        className="flex-1 px-2.5 py-1 bg-white border border-[#FCA5A5] rounded text-xs text-ccargo-text-primary"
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
