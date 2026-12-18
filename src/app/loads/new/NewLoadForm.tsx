"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  createLoadAction,
  quickCreateOcrProductsAction,
  type ExpectedItemInput,
} from "./actions";
import {
  validatePositiveIntegerQty,
  validateVehiclePlate,
} from "@/lib/validations";
import {
  Camera,
  Loader2,
  Plus,
  Trash2,
  ScanBarcode,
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
  boundClientId = null,
}: {
  clients: ClientOption[];
  products: ProductOption[];
  boundClientId?: string | null;
}) {
  const DRAFT_KEY = "ccargo_new_load_draft_v1";
  const initialClient =
    clients.find((c) => c.id === boundClientId) ?? clients[0];

  const [products, setProducts] = useState<ProductOption[]>(initialProducts);
  const [clientId, setClientId] = useState(initialClient?.id ?? "");
  const [loadCode, setLoadCode] = useState("");
  const [originName, setOriginName] = useState(
    initialClient ? `Doca ${initialClient.name}` : ""
  );
  const [destinationName, setDestinationName] = useState("CD CCargo");
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [driverName, setDriverName] = useState("");
  const [manifestPhotoUrl, setManifestPhotoUrl] = useState<string | null>(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const [items, setItems] = useState<DraftItem[]>([]);
  const [unmatchedOcr, setUnmatchedOcr] = useState<UnmatchedOcrItem[]>([]);
  const [creatingSkus, setCreatingSkus] = useState(false);

  const [selectedProductId, setSelectedProductId] = useState("");
  const [palletCode, setPalletCode] = useState("P-01");
  const [expectedQtyText, setExpectedQtyText] = useState("1");
  const [noPaperConfirmed, setNoPaperConfirmed] = useState(false);
  const [noPaperReason, setNoPaperReason] = useState("");
  const [duplicateReason, setDuplicateReason] = useState("");

  const [ocrLoading, setOcrLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<{
    message: string;
    existingLoadId: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clientProducts = products.filter((p) => p.client_id === clientId);

  // Restore saved draft from localStorage (US-V2-09 / Seção 4)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!boundClientId && saved.clientId) setClientId(saved.clientId);
      if (saved.loadCode) setLoadCode(saved.loadCode);
      if (saved.originName) setOriginName(saved.originName);
      if (saved.destinationName) setDestinationName(saved.destinationName);
      if (saved.vehiclePlate) setVehiclePlate(saved.vehiclePlate);
      if (saved.driverName) setDriverName(saved.driverName);
      if (Array.isArray(saved.items) && saved.items.length > 0) {
        setItems(saved.items);
      }
      setDraftRestored(true);
    } catch {
      // Ignore storage errors
    }
  }, [boundClientId]);

  useEffect(() => {
    try {
      if (loadCode || vehiclePlate || driverName || items.length > 0) {
        localStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({
            clientId,
            loadCode,
            originName,
            destinationName,
            vehiclePlate,
            driverName,
            items,
          })
        );
      }
    } catch {
      // Ignore storage errors
    }
  }, [clientId, loadCode, originName, destinationName, vehiclePlate, driverName, items]);

  const clearDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore
    }
    setLoadCode("");
    setVehiclePlate("");
    setDriverName("");
    setItems([]);
    setDraftRestored(false);
  };

  const handleClientChange = (newId: string) => {
    setClientId(newId);
    const c = clients.find((item) => item.id === newId);
    if (c && (!originName || originName.startsWith("Doca "))) {
      setOriginName(`Doca ${c.name}`);
    }
  };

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
            "Foto anexada à carga! Você pode iniciar a bipagem direto agora."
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
        setMessage(
          `${mapped.length} itens reconhecidos na foto${
            pendingUnmatched.length > 0
              ? ` e ${pendingUnmatched.length} SKUs inéditos.`
              : "."
          }`
        );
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
    setMessage(`${newlyMapped.length} SKUs novos cadastrados e incluídos!`);
    setCreatingSkus(false);
  };

  const addManualItem = () => {
    const product = clientProducts.find((p) => p.id === selectedProductId);
    if (!product) {
      setError("Selecione um produto do catálogo.");
      return;
    }
    const qtyCheck = validatePositiveIntegerQty(expectedQtyText);
    if (!qtyCheck.valid) {
      setError(qtyCheck.error ?? "Quantidade esperada inválida.");
      return;
    }

    setError(null);
    setItems((prev) => [
      ...prev,
      {
        tempId: crypto.randomUUID(),
        product_id: product.id,
        pallet_code: palletCode.trim() || null,
        expected_qty: qtyCheck.value,
        source: "manual",
        label: `${product.client_sku} — ${product.name}`,
      },
    ]);
    setSelectedProductId("");
    setExpectedQtyText("1");
  };

  const handleSubmit = async (confirmDuplicate = false) => {
    if (
      !clientId ||
      !loadCode.trim() ||
      !originName.trim() ||
      !destinationName.trim()
    ) {
      setError("Preencha Cliente, Número da Carga/DT, Origem e Destino.");
      return;
    }

    const plateCheck = validateVehiclePlate(vehiclePlate);
    if (!plateCheck.valid) {
      setError(plateCheck.error ?? "Placa inválida.");
      return;
    }

    if (items.length === 0) {
      if (!noPaperConfirmed || noPaperReason.trim().length < 5) {
        setError(
          "Informe pelo menos um produto com a quantidade do papel (ou marque 'Sem papel no momento' com justificativa de no mínimo 5 caracteres)."
        );
        return;
      }
    }

    if (confirmDuplicate && duplicateReason.trim().length < 5) {
      setError(
        "Informe o motivo obrigatório (mínimo 5 caracteres) para criar carga com número duplicado."
      );
      return;
    }

    setSubmitting(true);
    setError(null);
    if (!confirmDuplicate) {
      setDuplicateWarning(null);
    }

    // Clear draft BEFORE calling server action because redirect() throws and skips post-await code (3.6 v3)
    try {
      localStorage.removeItem(DRAFT_KEY);
    } catch {
      // Ignore
    }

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
      start_scanning_immediately: true,
      confirm_duplicate: confirmDuplicate,
      duplicate_reason: duplicateReason,
      no_paper_confirmed: noPaperConfirmed,
      no_paper_reason: noPaperReason,
    });

    if (res && "duplicateWarning" in res && res.duplicateWarning) {
      setDuplicateWarning({
        message: res.error ?? "Carga duplicada encontrada.",
        existingLoadId: String(res.existingLoadId ?? ""),
      });
      setSubmitting(false);
      return;
    }

    if (res?.error) {
      setError(res.error);
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {draftRestored && (
        <div className="p-3 rounded-md bg-[#F0FDFA] text-[#0F766E] border border-[#99F6E4] text-xs flex items-center justify-between gap-2">
          <span>Rascunho anterior recuperado automaticamente.</span>
          <button
            type="button"
            onClick={clearDraft}
            className="underline font-semibold"
          >
            Limpar rascunho
          </button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-xs font-medium"
        >
          {error}
        </div>
      )}
      {duplicateWarning && (
        <div className="p-4 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] text-xs space-y-2.5">
          <p className="font-semibold">{duplicateWarning.message}</p>
          <input
            value={duplicateReason}
            onChange={(e) => setDuplicateReason(e.target.value)}
            placeholder="Motivo obrigatório para criar com número duplicado (mín. 5 caracteres)..."
            className="w-full px-3 py-2 bg-white border border-[#D97706] rounded text-xs text-[#1C1917]"
          />
          <div className="flex flex-wrap items-center gap-2">
            {duplicateWarning.existingLoadId && (
              <a
                href={`/loads/${duplicateWarning.existingLoadId}`}
                className="px-3 py-1.5 bg-white border border-[#D97706] rounded font-semibold text-[#92400E] hover:bg-[#FFFBEB]"
              >
                Ver Carga Existente
              </a>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleSubmit(true)}
              className="px-3 py-1.5 bg-[#0F172A] text-white rounded font-semibold hover:bg-[#1E293B]"
            >
              Confirmar Exceção e Criar Carga
            </button>
          </div>
        </div>
      )}
      {message && (
        <div className="p-3 rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] text-xs font-medium">
          {message}
        </div>
      )}

      {/* PASSO RÁPIDO PRINCIPAL: DADOS DO CAMINHÃO -> JÁ ABRE BIPANDO (US-15) */}
      <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-4">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Cliente Embarcador
            </label>
            <select
              value={clientId}
              disabled={Boolean(boundClientId)}
              onChange={(e) => handleClientChange(e.target.value)}
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm bg-[#FAFAF9] focus:bg-white focus-ring disabled:opacity-75"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Nº da Carga / Romaneio / DT
            </label>
            <input
              value={loadCode}
              onChange={(e) => setLoadCode(e.target.value)}
              placeholder="Ex: CC7715422 ou 5012180"
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm font-mono bg-[#FAFAF9] focus:bg-white focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Local de Coleta (Origem)
            </label>
            <input
              value={originName}
              onChange={(e) => setOriginName(e.target.value)}
              placeholder="Ex: Doca Dr. Oetker"
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm bg-[#FAFAF9] focus:bg-white focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Destino da Carga
            </label>
            <input
              value={destinationName}
              onChange={(e) => setDestinationName(e.target.value)}
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm bg-[#FAFAF9] focus:bg-white focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Placa do Veículo (Opcional)
            </label>
            <input
              value={vehiclePlate}
              onChange={(e) => setVehiclePlate(e.target.value)}
              placeholder="ABC-1D23"
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm font-mono uppercase bg-[#FAFAF9] focus:bg-white focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Motorista (Opcional)
            </label>
            <input
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              placeholder="Nome do motorista"
              className="w-full px-3 py-2.5 border border-[#D6D3D1] rounded-md text-sm bg-[#FAFAF9] focus:bg-white focus-ring"
            />
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => handleSubmit(false)}
            className="w-full py-3.5 px-6 bg-[#0D9488] hover:bg-[#0F766E] text-white font-semibold text-sm sm:text-base rounded-md shadow-accent-glow transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <ScanBarcode className="w-5 h-5" />
            )}
            Iniciar Bipagem dos Paletes e Caixas Agora
          </button>
          <p className="text-[11px] text-center text-[#57534E] mt-2">
            Preencha abaixo a quantidade do papel/nota antes de iniciar a bipagem.
          </p>
        </div>
      </section>

      {/* QUANTIDADE ESPERADA NO PAPEL / NOTA (VISÍVEL NO FLUXO PRINCIPAL — US-V2-01 & 8.3) */}
      <section className="bg-white border-2 border-[#0D9488]/40 rounded-lg p-5 shadow-subtle space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="text-sm font-bold text-[#1C1917]">
              Quantas caixas o papel diz? (Lista esperada da nota)
            </h2>
            <p className="text-xs text-[#57534E]">
              Essas quantidades ficam travadas como referência para apontar qualquer falta ou sobra na coleta.
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-[#E7E5E4] space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs text-[#57534E]">
              Fotografe a lista de paletes para pré-carregar os itens esperados:
            </span>
            <label className="inline-flex items-center gap-2 px-3 py-2 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] rounded-md text-xs font-semibold cursor-pointer">
              {ocrLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4 text-[#0D9488]" />
              )}
              <span>{ocrLoading ? "Lendo folha..." : "Foto da Lista de Paletes"}</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </label>
          </div>

          {unmatchedOcr.length > 0 && (
            <div className="p-3.5 rounded-md bg-[#FEF3C7] border border-[#FDE68A] space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-xs font-semibold text-[#92400E]">
                  SKUs inéditos na foto ({unmatchedOcr.length}):
                </p>
                <button
                  type="button"
                  disabled={creatingSkus}
                  onClick={handleQuickRegisterUnmatched}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F172A] text-white text-xs font-semibold rounded-md"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0D9488]" />
                  Cadastrar e incluir em 1 clique
                </button>
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Produto
              </label>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full px-3 py-2 border border-[#D6D3D1] rounded-md text-sm bg-white"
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
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Palete
              </label>
              <input
                value={palletCode}
                onChange={(e) => setPalletCode(e.target.value)}
                placeholder="P-01"
                className="w-full px-3 py-2 border border-[#D6D3D1] rounded-md text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#57534E] mb-1">
                Qtde
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={expectedQtyText}
                onChange={(e) => setExpectedQtyText(e.target.value)}
                className="w-full px-3 py-2 border border-[#D6D3D1] rounded-md text-sm font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="button"
                onClick={addManualItem}
                className="w-full inline-flex items-center justify-center gap-1 py-2 px-3 bg-[#0F172A] text-white text-sm font-semibold rounded-md"
              >
                <Plus className="w-4 h-4" />
                Incluir
              </button>
            </div>
          </div>

          {items.length === 0 && (
            <div className="p-3 rounded-md bg-[#FAFAF9] border border-[#E7E5E4] space-y-2 text-xs text-[#57534E]">
              <label className="flex items-center gap-2 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={noPaperConfirmed}
                  onChange={(e) => setNoPaperConfirmed(e.target.checked)}
                />
                Exceção: coleta sem papel/nota no momento (exige justificativa)
              </label>
              {noPaperConfirmed && (
                <div className="space-y-1">
                  <textarea
                    rows={2}
                    value={noPaperReason}
                    onChange={(e) => setNoPaperReason(e.target.value)}
                    placeholder="Justificativa obrigatória para iniciar sem papel (mínimo 5 caracteres)"
                    className="w-full px-3 py-2 bg-white border border-[#D6D3D1] rounded text-xs text-[#1C1917]"
                  />
                  {error && !noPaperReason.trim() && (
                    <p className="text-[11px] font-semibold text-[#B91C1C]">
                      Informe a justificativa para iniciar sem papel (mínimo 5 caracteres).
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {items.length > 0 && (
            <div className="divide-y divide-[#E7E5E4] border border-[#E7E5E4] rounded-md">
              {items.map((item) => (
                <div
                  key={item.tempId}
                  className="flex items-center justify-between px-3 py-2 text-xs sm:text-sm"
                >
                  <div>
                    <span className="font-medium">{item.label}</span>
                    {item.pallet_code && (
                      <span className="ml-2 px-1.5 py-0.5 text-xs font-mono bg-[#F5F5F4] rounded-sm">
                        Palete {item.pallet_code}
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
                      className="text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
