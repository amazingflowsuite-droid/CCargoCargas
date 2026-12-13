"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  createLoadAction,
  quickCreateOcrProductsAction,
  type ExpectedItemInput,
} from "./actions";
import {
  Camera,
  Loader2,
  Plus,
  Trash2,
  ScanBarcode,
  FileCheck,
  Sparkles,
} from "lucide-react";

interface ClientOption {
  id: string;
  name: string;
  code: string;
}

interface ProductOption {
  id: string;
  client_id: string;
  client_sku: string;
  name: string;
}

interface DraftItem extends ExpectedItemInput {
  tempId: string;
  label: string;
}

interface UnmatchedOcrItem {
  client_sku: string;
  description: string;
  pallet_code: string | null;
  expected_qty: number;
}

export function NewLoadForm({
  clients,
  products: initialProducts,
}: {
  clients: ClientOption[];
  products: ProductOption[];
}) {
  const [products, setProducts] = useState<ProductOption[]>(initialProducts);
  const [clientId, setClientId] = useState(clients[0]?.id ?? "");
  const [loadCode, setLoadCode] = useState("");
  const [originName, setOriginName] = useState("");
  const [destinationName, setDestinationName] = useState("CD CCargo");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [driverName, setDriverName] = useState("");
  const [manifestPhotoUrl, setManifestPhotoUrl] = useState<string | null>(null);

  const [items, setItems] = useState<DraftItem[]>([]);
  const [unmatchedOcr, setUnmatchedOcr] = useState<UnmatchedOcrItem[]>([]);
  const [creatingSkus, setCreatingSkus] = useState(false);

  const [selectedProductId, setSelectedProductId] = useState("");
  const [palletCode, setPalletCode] = useState("");
  const [expectedQty, setExpectedQty] = useState(1);

  const [ocrLoading, setOcrLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientProducts = products.filter((p) => p.client_id === clientId);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setOcrLoading(true);
    setError(null);
    setMessage(null);
    setUnmatchedOcr([]);

    try {
      const supabase = createClient();
      const filePath = `manifests/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage
        .from("manifest-photos")
        .upload(filePath, file);

      if (!uploadError) {
        setManifestPhotoUrl(filePath);
      }

      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/ocr/pallet-list", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();
      if (!res.ok) {
        setMessage(
          data.error ||
            "Foto salva! Preencha os itens abaixo ou inicie uma Conferência Livre."
        );
        setOcrLoading(false);
        return;
      }

      if (data.load_code && !loadCode) {
        setLoadCode(data.load_code);
      }

      if (Array.isArray(data.items) && data.items.length > 0) {
        const mapped: DraftItem[] = [];
        const pendingUnmatched: UnmatchedOcrItem[] = [];

        for (const item of data.items) {
          const skuStr = String(item.client_sku || "").trim();
          const matched = clientProducts.find(
            (p) => p.client_sku.toLowerCase() === skuStr.toLowerCase()
          );
          if (matched) {
            mapped.push({
              tempId: crypto.randomUUID(),
              product_id: matched.id,
              pallet_code: item.pallet_code || null,
              expected_qty: Number(item.expected_qty) || 1,
              source: "ocr",
              label: `${matched.client_sku} — ${matched.name}`,
            });
          } else if (skuStr) {
            pendingUnmatched.push({
              client_sku: skuStr,
              description: String(item.description || `Produto ${skuStr}`),
              pallet_code: item.pallet_code || null,
              expected_qty: Number(item.expected_qty) || 1,
            });
          }
        }

        if (mapped.length > 0) {
          setItems((prev) => [...prev, ...mapped]);
        }
        setUnmatchedOcr(pendingUnmatched);

        if (mapped.length > 0 && pendingUnmatched.length === 0) {
          setMessage(`${mapped.length} itens importados da foto com sucesso!`);
        } else if (pendingUnmatched.length > 0) {
          setMessage(
            `${mapped.length} itens reconhecidos e ${pendingUnmatched.length} SKUs novos encontrados na folha.`
          );
        }
      }
    } catch {
      setError("Falha ao enviar foto da Pallet List.");
    } finally {
      setOcrLoading(false);
    }
  };

  const handleQuickRegisterUnmatched = async () => {
    if (unmatchedOcr.length === 0 || !clientId) return;
    setCreatingSkus(true);
    setError(null);

    const res = await quickCreateOcrProductsAction(
      clientId,
      unmatchedOcr.map((u) => ({
        client_sku: u.client_sku,
        description: u.description,
      }))
    );

    if ("error" in res && res.error) {
      setError(res.error);
      setCreatingSkus(false);
      return;
    }

    const updatedCatalog = [...products, ...(res.products ?? [])];
    setProducts(updatedCatalog);

    const newlyMapped: DraftItem[] = [];
    for (const u of unmatchedOcr) {
      const found = updatedCatalog.find(
        (p) =>
          p.client_id === clientId &&
          p.client_sku.toLowerCase() === u.client_sku.toLowerCase()
      );
      if (found) {
        newlyMapped.push({
          tempId: crypto.randomUUID(),
          product_id: found.id,
          pallet_code: u.pallet_code,
          expected_qty: u.expected_qty,
          source: "ocr",
          label: `${found.client_sku} — ${found.name}`,
        });
      }
    }

    setItems((prev) => [...prev, ...newlyMapped]);
    setUnmatchedOcr([]);
    setMessage(
      `${newlyMapped.length} itens novos cadastrados no catálogo e incluídos na carga!`
    );
    setCreatingSkus(false);
  };

  const addManualItem = () => {
    const product = clientProducts.find((p) => p.id === selectedProductId);
    if (!product || expectedQty <= 0) return;

    setItems((prev) => [
      ...prev,
      {
        tempId: crypto.randomUUID(),
        product_id: product.id,
        pallet_code: palletCode.trim() || null,
        expected_qty: expectedQty,
        source: "manual",
        label: `${product.client_sku} — ${product.name}`,
      },
    ]);
    setSelectedProductId("");
    setExpectedQty(1);
  };

  const handleSubmit = async (startScanningImmediately: boolean) => {
    if (
      !clientId ||
      !loadCode.trim() ||
      !originName.trim() ||
      !destinationName.trim()
    ) {
      setError("Preencha Cliente, Código da Carga, Origem e Destino.");
      return;
    }

    setSubmitting(true);
    setError(null);

    const res = await createLoadAction({
      client_id: clientId,
      load_code: loadCode,
      origin_name: originName,
      destination_name: destinationName,
      vehicle_plate: vehiclePlate,
      driver_name: driverName,
      manifest_photo_url: manifestPhotoUrl,
      items: items.map(({ product_id, pallet_code, expected_qty, source }) => ({
        product_id,
        pallet_code,
        expected_qty,
        source,
      })),
      start_scanning_immediately: startScanningImmediately,
    });

    if (res?.error) {
      setError(res.error);
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-sm">
          {error}
        </div>
      )}
      {message && (
        <div className="p-3 rounded-md bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] text-sm">
          {message}
        </div>
      )}

      <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-4">
        <h2 className="text-sm font-semibold text-ccargo-primary">
          1. Dados da Carga / Romaneio
        </h2>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Cliente Embarcador
            </label>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm bg-white focus-ring"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Número da Carga / DT
            </label>
            <input
              value={loadCode}
              onChange={(e) => setLoadCode(e.target.value)}
              placeholder="Ex: CC7715422"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Origem (Doca / Cliente)
            </label>
            <input
              value={originName}
              onChange={(e) => setOriginName(e.target.value)}
              placeholder="Ex: Fábrica STHL"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Destino (Depósito / Filial)
            </label>
            <input
              value={destinationName}
              onChange={(e) => setDestinationName(e.target.value)}
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Placa do Veículo (opcional)
            </label>
            <input
              value={vehiclePlate}
              onChange={(e) => setVehiclePlate(e.target.value)}
              placeholder="ABC-1D23"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono uppercase focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Motorista (opcional)
            </label>
            <input
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Nome do motorista"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>
        </div>
      </section>

      <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-ccargo-primary">
              2. Itens Previstos (Opcional — ou faça Conferência Livre)
            </h2>
            <p className="text-xs text-ccargo-text-secondary">
              Fotografe a Pallet List que veio com o caminhão ou adicione manualmente.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 px-3.5 py-2 bg-ccargo-surface hover:bg-ccargo-surface-raised border border-ccargo-border-medium rounded-md text-xs font-semibold cursor-pointer">
            {ocrLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Camera className="w-4 h-4 text-ccargo-accent" />
            )}
            <span>{ocrLoading ? "Lendo folha..." : "Foto da Pallet List"}</span>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handlePhotoUpload}
              className="hidden"
            />
          </label>
        </div>

        {/* Unmatched OCR SKUs One-Click Registration (US-05 Scenario 2) */}
        {unmatchedOcr.length > 0 && (
          <div className="p-4 rounded-md bg-[#FEF3C7] border border-[#FDE68A] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#92400E]">
                SKUs encontrados na foto que ainda não existem no catálogo ({unmatchedOcr.length}):
              </p>
              <button
                type="button"
                disabled={creatingSkus}
                onClick={handleQuickRegisterUnmatched}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-ccargo-primary text-white text-xs font-semibold rounded-md disabled:opacity-60"
              >
                {creatingSkus ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                Cadastrar e incluir todos em 1 clique
              </button>
            </div>
            <ul className="text-xs text-[#92400E] font-mono space-y-1">
              {unmatchedOcr.map((u, idx) => (
                <li key={`${u.client_sku}-${idx}`}>
                  • [{u.client_sku}] {u.description} — {u.expected_qty} cx
                  {u.pallet_code ? ` (Palete ${u.pallet_code})` : ""}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid sm:grid-cols-12 gap-2 items-end">
          <div className="sm:col-span-5">
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Produto
            </label>
            <select
              value={selectedProductId}
              onChange={(e) => setSelectedProductId(e.target.value)}
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm bg-white"
            >
              <option value="">Selecione...</option>
              {clientProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.client_sku} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Palete (se organizado)
            </label>
            <input
              value={palletCode}
              onChange={(e) => setPalletCode(e.target.value)}
              placeholder="Ex: P-01 ou Y601..."
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Qtde Caixas
            </label>
            <input
              type="number"
              min={1}
              value={expectedQty}
              onChange={(e) => setExpectedQty(Number(e.target.value))}
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={addManualItem}
              className="w-full inline-flex items-center justify-center gap-1 py-2 px-3 bg-ccargo-primary text-white text-sm font-semibold rounded-md"
            >
              <Plus className="w-4 h-4" />
              Incluir
            </button>
          </div>
        </div>

        {items.length > 0 && (
          <div className="divide-y divide-ccargo-border-subtle border border-ccargo-border-subtle rounded-md">
            {items.map((item) => (
              <div
                key={item.tempId}
                className="flex items-center justify-between px-3 py-2 text-sm"
              >
                <div>
                  <span className="font-medium">{item.label}</span>
                  {item.pallet_code && (
                    <span className="ml-2 px-1.5 py-0.5 text-xs font-mono bg-ccargo-surface rounded-sm">
                      Palete: {item.pallet_code}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold">
                    {item.expected_qty} cx
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setItems((prev) =>
                        prev.filter((i) => i.tempId !== item.tempId)
                      )
                    }
                    className="text-ccargo-status-critical hover:opacity-80"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="flex flex-col sm:flex-row gap-3 justify-end">
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSubmit(false)}
          className="inline-flex items-center justify-center gap-2 px-5 py-3 border border-ccargo-border-medium bg-white hover:bg-ccargo-surface text-ccargo-text-primary font-semibold text-sm rounded-md"
        >
          <FileCheck className="w-4 h-4" />
          Salvar Rascunho
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => handleSubmit(true)}
          className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white font-semibold text-sm rounded-md shadow-accent-glow"
        >
          {submitting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <ScanBarcode className="w-4 h-4" />
          )}
          Iniciar Bipagem na Origem
        </button>
      </div>
    </div>
  );
}
