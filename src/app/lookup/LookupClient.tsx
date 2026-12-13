"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import {
  lookupBoxForSeparationAction,
  type SeparationProductMatch,
} from "./actions";
import { CameraBarcodeScanner } from "@/components/CameraBarcodeScanner";
import {
  ScanBarcode,
  Camera,
  MapPin,
  ArrowRight,
  AlertCircle,
  PackageSearch,
} from "lucide-react";

interface ClientOption {
  id: string;
  code: string;
  name: string;
}

export function LookupClient({ clients }: { clients: ClientOption[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [clientId, setClientId] = useState("");
  const [barcode, setBarcode] = useState("");
  const [cameraOpen, setCameraOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastScanned, setLastScanned] = useState<string | null>(null);
  const [matches, setMatches] = useState<SeparationProductMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runLookup = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      setLoading(true);
      setError(null);
      setLastScanned(trimmed);

      const res = await lookupBoxForSeparationAction(
        trimmed,
        clientId || undefined
      );

      if (res.error) {
        setError(res.error);
        setMatches(null);
      } else {
        setMatches(res.matches ?? []);
      }
      setLoading(false);
      if (!cameraOpen) {
        inputRef.current?.focus();
      }
    },
    [clientId, cameraOpen]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!barcode.trim() || loading) return;
    const current = barcode;
    setBarcode("");
    await runLookup(current);
  };

  return (
    <div className="space-y-5">
      {cameraOpen && (
        <CameraBarcodeScanner
          onDetected={runLookup}
          onClose={() => {
            setCameraOpen(false);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
        />
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-white border-2 border-ccargo-primary rounded-lg p-4 shadow-subtle space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ccargo-primary uppercase tracking-wide">
            <ScanBarcode className="w-4 h-4 text-ccargo-accent" />
            Bipe uma caixa solta para identificar produto e destino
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

        <div className="grid sm:grid-cols-3 gap-2">
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="px-3 py-2.5 bg-white border border-ccargo-border-medium rounded-md text-sm"
          >
            <option value="">Todos os clientes</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>

          <div className="sm:col-span-2 flex gap-2">
            <input
              ref={inputRef}
              type="text"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Bipe o código de barras da caixa..."
              autoFocus
              className="flex-1 px-3 py-2.5 bg-ccargo-bg border border-ccargo-border-medium rounded-md font-mono text-sm focus-ring"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white text-sm font-semibold rounded-md"
            >
              {loading ? "..." : "Consultar"}
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="p-3 rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-sm">
          {error}
        </div>
      )}

      {matches !== null && matches.length === 0 && (
        <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-5 text-[#991B1B] space-y-2">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertCircle className="w-5 h-5" />
            <span>Nenhum produto encontrado para o código {lastScanned}</span>
          </div>
          <p className="text-xs">
            Verifique se não foi bipado o código de Lote/Validade ou cadastre o código no{" "}
            <Link href="/catalog" className="underline font-semibold">
              Catálogo De-Para
            </Link>
            .
          </p>
        </div>
      )}

      {matches &&
        matches.map((m) => (
          <section
            key={m.product_id}
            className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-4"
          >
            <div className="space-y-1 border-b border-ccargo-border-subtle pb-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-mono font-bold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm">
                  {m.client_code}
                </span>
                <span className="text-xs font-mono text-ccargo-text-secondary">
                  SKU: {m.client_sku} • Código lido: {m.matched_barcode}
                </span>
              </div>
              <h2 className="text-lg font-bold text-ccargo-primary">
                {m.product_name}
              </h2>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ccargo-text-secondary flex items-center gap-1.5">
                <PackageSearch className="w-4 h-4 text-ccargo-accent" />
                Cargas / Destinos em Aberto aguardando este produto (
                {m.open_loads.length})
              </h3>

              {m.open_loads.length === 0 ? (
                <p className="text-xs text-ccargo-text-secondary py-2">
                  Nenhuma carga em trânsito ou em conferência aguarda este produto no momento.
                </p>
              ) : (
                <div className="grid gap-2.5">
                  {m.open_loads.map((load) => (
                    <div
                      key={load.load_id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-md bg-ccargo-surface border border-ccargo-border-subtle"
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-sm font-bold text-ccargo-primary">
                            {load.load_code}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-ccargo-accent">
                            <MapPin className="w-3.5 h-3.5" />
                            Separar para: {load.destination_name}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-ccargo-text-secondary">
                          Descarga: {load.dest_scanned_qty} / {load.baseline_qty} cx
                          {load.remaining_qty > 0
                            ? ` (Faltam ${load.remaining_qty} cx)`
                            : " (Completa ✓)"}
                        </p>
                      </div>

                      <Link
                        href={`/loads/${load.load_id}/scan?stage=destination`}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white text-xs font-semibold rounded-md shrink-0"
                      >
                        Ir para Descarga
                        <ArrowRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        ))}
    </div>
  );
}
