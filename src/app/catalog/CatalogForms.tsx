"use client";

import { useRef, useState } from "react";
import { Building2, PackagePlus, Loader2, AlertCircle, CheckCircle2 } from "lucide-react";
import {
  createClientAction,
  createProductWithBarcodeAction,
  addBarcodeAliasAction,
  toggleProductActiveAction,
  approveProductReviewAction,
  updateOperatorApprovalAction,
  toggleClientActiveAction,
  approvePendingBarcodeAction,
  rejectPendingBarcodeAction,
} from "./actions";

interface ClientItem {
  id: string;
  name: string;
  code: string;
}

export function NewClientForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    const fd = new FormData(e.currentTarget);
    const res = await createClientAction(fd);

    if ("error" in res && res.error) {
      setError(res.error);
    } else if ("success" in res && res.success) {
      setSuccess(res.success);
      formRef.current?.reset();
    }
    setLoading(false);
  };

  return (
    <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-4">
      <div className="flex items-center gap-2 text-ccargo-primary font-semibold text-sm">
        <Building2 className="w-4 h-4 text-ccargo-accent" />
        <h2>Novo Cliente Embarcador</h2>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-2.5 text-xs rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-2.5 text-xs rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
            Nome do Cliente
          </label>
          <input
            name="name"
            required
            placeholder="Ex: Santa Helena"
            className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
            Sigla / Código
          </label>
          <input
            name="code"
            required
            placeholder="Ex: STHL"
            className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono uppercase focus-ring"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white text-sm font-semibold rounded-md transition-colors disabled:opacity-60"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          Cadastrar Cliente
        </button>
      </form>
    </section>
  );
}

export function NewProductForm({ clients }: { clients: ClientItem[] }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    const fd = new FormData(e.currentTarget);
    const res = await createProductWithBarcodeAction(fd);

    if ("error" in res && res.error) {
      setError(res.error);
    } else if ("success" in res && res.success) {
      setSuccess(res.success);
      formRef.current?.reset();
    }
    setLoading(false);
  };

  return (
    <section className="bg-white border border-ccargo-border-subtle rounded-lg p-5 shadow-subtle space-y-4">
      <div className="flex items-center gap-2 text-ccargo-primary font-semibold text-sm">
        <PackagePlus className="w-4 h-4 text-ccargo-accent" />
        <h2>Novo Produto + Código Principal</h2>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-2.5 text-xs rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="flex items-center gap-2 p-2.5 text-xs rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
            Cliente
          </label>
          <select
            name="client_id"
            required
            className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm bg-white focus-ring"
          >
            <option value="">Selecione o cliente...</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              SKU na Lista de Paletes
            </label>
            <input
              name="client_sku"
              required
              placeholder="Ex: 435"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Unidade
            </label>
            <input
              name="unit_measure"
              defaultValue="CX"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
            Nome do Produto (exibido ao bipar)
          </label>
          <input
            name="name"
            required
            placeholder="Ex: PAÇOQUITA ROLHA 100X15G"
            className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm focus-ring"
          />
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Código de Barras da Caixa (DUN-14 / EAN)
            </label>
            <input
              name="barcode"
              placeholder="Ex: 17896336006942"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm font-mono focus-ring"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-ccargo-text-secondary mb-1">
              Tipo
            </label>
            <select
              name="barcode_type"
              defaultValue="dun14"
              className="w-full px-3 py-2 border border-ccargo-border-medium rounded-md text-sm bg-white focus-ring"
            >
              <option value="dun14">DUN-14</option>
              <option value="ean13">EAN-13</option>
              <option value="internal">Interno</option>
              <option value="other">Outro</option>
            </select>
          </div>
        </div>
        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white text-sm font-semibold rounded-md transition-colors disabled:opacity-60"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          Salvar Produto
        </button>
      </form>
    </section>
  );
}

export function AddBarcodeAliasForm({
  productId,
  clientId,
}: {
  productId: string;
  clientId: string;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const fd = new FormData(e.currentTarget);
    const res = await addBarcodeAliasAction(fd);
    if ("error" in res && res.error) {
      setError(res.error);
    } else {
      formRef.current?.reset();
    }
    setLoading(false);
  };

  return (
    <div className="space-y-1 shrink-0">
      <form ref={formRef} onSubmit={handleSubmit} className="flex items-center gap-2">
        <input type="hidden" name="product_id" value={productId} />
        <input type="hidden" name="client_id" value={clientId} />
        <input
          name="barcode"
          required
          placeholder="+ Outro código (bipar)"
          className="w-44 px-2.5 py-1.5 border border-ccargo-border-medium rounded-md text-xs font-mono focus-ring"
        />
        <select
          name="barcode_type"
          defaultValue="internal"
          className="px-2 py-1.5 border border-ccargo-border-medium rounded-md text-xs bg-white"
        >
          <option value="internal">Interno</option>
          <option value="dun14">DUN-14</option>
          <option value="ean13">EAN-13</option>
          <option value="other">Outro</option>
        </select>
        <button
          type="submit"
          disabled={loading}
          className="px-3 py-1.5 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white text-xs font-semibold rounded-md disabled:opacity-60"
        >
          {loading ? "..." : "Vincular"}
        </button>
      </form>
      {error && <p className="text-xs text-[#B91C1C]">{error}</p>}
    </div>
  );
}

export function OperatorApprovalButtons({
  profileId,
  approvalStatus,
  role,
}: {
  profileId: string;
  approvalStatus: string;
  role: string;
}) {
  const [loading, setLoading] = useState(false);

  const run = async (
    decision: "approve" | "reject" | "promote_supervisor" | "set_operator"
  ) => {
    setLoading(true);
    await updateOperatorApprovalAction(profileId, decision);
    setLoading(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {approvalStatus !== "approved" && (
        <button
          type="button"
          disabled={loading}
          onClick={() => run("approve")}
          className="px-2.5 py-1 bg-[#059669] text-white text-xs font-semibold rounded"
        >
          Aprovar
        </button>
      )}
      {approvalStatus !== "rejected" && (
        <button
          type="button"
          disabled={loading}
          onClick={() => run("reject")}
          className="px-2.5 py-1 bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-xs font-semibold rounded"
        >
          Recusar
        </button>
      )}
      {approvalStatus === "approved" && role !== "admin" && (
        <button
          type="button"
          disabled={loading}
          onClick={() =>
            run(role === "supervisor" ? "set_operator" : "promote_supervisor")
          }
          className="px-2.5 py-1 bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded"
        >
          {role === "supervisor" ? "Tornar Operador" : "Tornar Supervisor"}
        </button>
      )}
    </div>
  );
}

export function ProductGovernanceButtons({
  productId,
  active,
  pendingReview,
}: {
  productId: string;
  active: boolean;
  pendingReview: boolean;
}) {
  const [loading, setLoading] = useState(false);

  return (
    <div className="flex items-center gap-1.5">
      {pendingReview && (
        <button
          type="button"
          disabled={loading}
          onClick={async () => {
            setLoading(true);
            await approveProductReviewAction(productId);
            setLoading(false);
          }}
          className="px-2 py-1 bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] text-[11px] font-semibold rounded"
        >
          Aprovar Revisão
        </button>
      )}
      <button
        type="button"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          await toggleProductActiveAction(productId, !active);
          setLoading(false);
        }}
        className={`px-2 py-1 text-[11px] font-semibold rounded border ${
          active
            ? "bg-white border-[#D6D3D1] text-[#57534E] hover:text-[#DC2626]"
            : "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
        }`}
      >
        {active ? "Desativar" : "Reativar"}
      </button>
    </div>
  );
}

export function ClientActiveToggle({
  clientId,
  active,
}: {
  clientId: string;
  active: boolean;
}) {
  const [loading, setLoading] = useState(false);
  return (
    <button
      type="button"
      disabled={loading}
      onClick={async () => {
        setLoading(true);
        await toggleClientActiveAction(clientId, !active);
        setLoading(false);
      }}
      className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
        active
          ? "bg-white border-[#D6D3D1] text-[#57534E] hover:text-[#DC2626]"
          : "bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]"
      }`}
    >
      {active ? "Desativar" : "Reativar"}
    </button>
  );
}

export function PendingBarcodeButtons({ barcodeId }: { barcodeId: string }) {
  const [loading, setLoading] = useState(false);

  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          await approvePendingBarcodeAction(barcodeId);
          setLoading(false);
        }}
        className="px-2.5 py-1 bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold rounded"
      >
        Aprovar Vínculo
      </button>
      <button
        type="button"
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          await rejectPendingBarcodeAction(barcodeId);
          setLoading(false);
        }}
        className="px-2.5 py-1 bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] text-xs font-semibold rounded"
      >
        Rejeitar
      </button>
    </div>
  );
}
