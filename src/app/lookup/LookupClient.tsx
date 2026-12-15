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
  Layers,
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
    if (loading) return;
    if (!barcode.trim()) {
      setError("Digite ou bipe um código de barras ou SKU para consultar.");
      setMatches(null);
      inputRef.current?.focus();
      return;
    }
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
        className="bg-white border-2 border-[#0F172A] rounded-lg p-4 shadow-subtle space-y-3"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F172A] uppercase tracking-wide">
            <ScanBarcode className="w-4 h-4 text-[#0D9488]" />
            Bipe uma caixa solta ou digite o SKU para achar o Palete e o Destino
          </span>
          <button
            type="button"
            onClick={() => setCameraOpen((prev) => !prev)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] text-xs font-semibold text-[#1C1917]"
          >
            <Camera className="w-3.5 h-3.5 text-[#0D9488]" />
            {cameraOpen ? "Fechar Câmera" : "Usar Câmera"}
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-2">
          <select
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            className="px-3 py-2.5 bg-[#FAFAF9] focus:bg-white border border-[#D6D3D1] rounded-md text-sm"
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
              placeholder="Bipe ou digite o SKU..."
              autoFocus
              className="flex-1 px-3 py-2.5 bg-[#FAFAF9] focus:bg-white border border-[#D6D3D1] rounded-md font-mono text-sm focus-ring"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2.5 bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold rounded-md"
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
            className="bg-white border border-[#E7E5E4] rounded-lg p-5 shadow-subtle space-y-4"
          >
            <div className="space-y-1 border-b border-[#E7E5E4] pb-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 text-xs font-mono font-bold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm">
                  {m.client_code}
                </span>
                <span className="text-xs font-mono text-[#57534E]">
                  SKU: {m.client_sku} • Código lido: {m.matched_barcode}
                </span>
              </div>
              <h2 className="text-lg font-bold text-[#1C1917]">
                {m.product_name}
              </h2>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#57534E] flex items-center gap-1.5">
                <PackageSearch className="w-4 h-4 text-[#0D9488]" />
                Cargas Abertas & Localização nos Paletes ({m.open_loads.length})
              </h3>

              {m.open_loads.length === 0 ? (
                <p className="text-xs text-[#57534E] py-2">
                  Nenhuma carga em trânsito ou em conferência aguarda este produto no momento.
                </p>
              ) : (
                <div className="grid gap-2.5">
                  {m.open_loads.map((load) => (
                    <div
                      key={load.load_id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-md bg-[#FAFAF9] border border-[#E7E5E4]"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-sm font-bold text-[#1C1917]">
                            Carga {load.load_code}
                          </span>
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D9488]">
                            <MapPin className="w-3.5 h-3.5" />
                            Destino: {load.destination_name}
                          </span>
                        </div>

                        {load.pallets.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-semibold text-[#57534E] inline-flex items-center gap-1">
                              <Layers className="w-3 h-3 text-[#0D9488]" />
                              Onde está na carga:
                            </span>
                            {load.pallets.map((p) => (
                              <span
                                key={p.pallet_code}
                                className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4]"
                              >
                                Palete {p.pallet_code} ({p.qty} cx)
                              </span>
                            ))}
                          </div>
                        )}

                        <p className="text-xs font-mono text-[#57534E]">
                          Descarga: {load.dest_scanned_qty} / {load.baseline_qty} cx
                          {load.remaining_qty > 0
                            ? ` (Faltam ${load.remaining_qty} cx)`
                            : " (Completa ✓)"}
                        </p>
                      </div>

                      <Link
                        href={`/loads/${load.load_id}/scan?stage=destination`}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold rounded-md shrink-0"
                      >
                        Abrir Descarga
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
