import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  BARCODE_TYPE_LABELS,
  isSupervisorRole,
  ROLE_LABELS,
} from "@/lib/load-state-machine";
import { ArrowLeft, Barcode, ShieldCheck, Building2, Link2 } from "lucide-react";
import {
  NewClientForm,
  NewProductForm,
  AddBarcodeAliasForm,
  OperatorApprovalButtons,
  ProductGovernanceButtons,
  ClientActiveToggle,
  PendingBarcodeButtons,
} from "./CatalogForms";

export default async function CatalogPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: myProfile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const isSupervisor = isSupervisorRole(myProfile?.role);
  if (!isSupervisor) {
    redirect("/dashboard");
  }

  const [
    { data: clients },
    { data: products },
    { data: profiles },
    { data: pendingBarcodes },
  ] = await Promise.all([
    supabase.from("clients").select("id, name, code, active").order("name"),
    supabase
      .from("products")
      .select(
        "id, client_id, client_sku, name, unit_measure, active, pending_review, clients(name, code), product_barcodes(id, barcode, barcode_type, is_primary, pending_approval)"
      )
      .order("created_at", { ascending: false })
      .limit(150),
    isSupervisor
      ? supabase
          .from("profiles")
          .select("id, full_name, email, role, active, approval_status, created_at")
          .order("created_at", { ascending: false })
          .limit(50)
      : Promise.resolve({ data: null }),
    isSupervisor
      ? supabase
          .from("product_barcodes")
          .select(
            "id, barcode, barcode_type, created_at, products(client_sku, name), clients(code, name)"
          )
          .eq("pending_approval", true)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: null }),
  ]);

  const activeClients = (clients ?? []).filter((c) => c.active);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
        <Link
          href="/dashboard"
          className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-serif text-xl font-bold text-[#1C1917]">
            Catálogo De-Para & Governança
          </h1>
          <p className="text-xs text-[#57534E]">
            Vincule múltiplos códigos de barras (DUN-14, EAN-13, código interno)
            e gerencie aprovações.
          </p>
        </div>
      </div>

      {/* APROVAÇÃO DE OPERADORES (3.4 — Supervisão) */}
      {isSupervisor && profiles && profiles.length > 0 && (
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 shadow-subtle space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#1C1917]">
            <ShieldCheck className="w-4 h-4 text-[#0D9488]" />
            <h2>Equipe & Aprovação de Operadores ({profiles.length})</h2>
          </div>
          <div className="divide-y divide-[#E7E5E4]">
            {profiles.map((p) => (
              <div
                key={p.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#1C1917]">
                    {p.full_name}
                  </span>
                  {p.email && (
                    <span className="text-[#57534E] ml-2">({p.email})</span>
                  )}
                  <div className="flex items-center gap-2 mt-0.5">
                    <span className="font-mono text-[11px] text-[#57534E]">
                      Perfil: {ROLE_LABELS[p.role] ?? p.role}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                        p.approval_status === "pending"
                          ? "bg-[#FEF3C7] text-[#92400E]"
                          : p.approval_status === "rejected"
                          ? "bg-[#FEF2F2] text-[#B91C1C]"
                          : "bg-[#ECFDF5] text-[#047857]"
                      }`}
                    >
                      {p.approval_status === "pending"
                        ? "Pendente Aprovação"
                        : p.approval_status === "rejected"
                        ? "Recusado"
                        : "Aprovado"}
                    </span>
                  </div>
                </div>
                <OperatorApprovalButtons
                  profileId={p.id}
                  approvalStatus={p.approval_status}
                  role={p.role}
                />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* VÍNCULOS DE CÓDIGO PENDENTES DE APROVAÇÃO (3.2 v4) */}
      {isSupervisor && pendingBarcodes && pendingBarcodes.length > 0 && (
        <section className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg p-5 shadow-subtle space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
            <Link2 className="w-4 h-4" />
            <h2>
              Vínculos de Código Aguardando Aprovação ({pendingBarcodes.length})
            </h2>
          </div>
          <div className="divide-y divide-[#FDE68A]">
            {pendingBarcodes.map((pb) => {
              const prod = Array.isArray(pb.products)
                ? pb.products[0]
                : pb.products;
              const cli = Array.isArray(pb.clients)
                ? pb.clients[0]
                : pb.clients;
              return (
                <div
                  key={pb.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#1C1917]">
                      {pb.barcode}
                    </span>{" "}
                    <span className="text-[#57534E]">
                      ({BARCODE_TYPE_LABELS[pb.barcode_type] ?? pb.barcode_type})
                    </span>{" "}
                    →{" "}
                    <strong>
                      {cli?.code ? `[${cli.code}] ` : ""}
                      {prod?.client_sku ? `[SKU ${prod.client_sku}] ` : ""}
                      {prod?.name ?? "Produto"}
                    </strong>
                  </div>
                  <PendingBarcodeButtons barcodeId={pb.id} />
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <NewClientForm />
        <NewProductForm clients={activeClients} />
      </div>

      {/* CLIENTES (3.8 Exclusão lógica) */}
      {isSupervisor && clients && clients.length > 0 && (
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#57534E]">
            <Building2 className="w-4 h-4 text-[#0D9488]" />
            <span>Clientes Cadastrados ({clients.length})</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {clients.map((c) => (
              <div
                key={c.id}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md border text-xs ${
                  c.active
                    ? "bg-[#FAFAF9] border-[#E7E5E4]"
                    : "bg-[#F5F5F4] border-[#D6D3D1] opacity-60"
                }`}
              >
                <span className="font-mono font-bold">{c.code}</span>
                <span>{c.name}</span>
                <ClientActiveToggle clientId={c.id} active={c.active} />
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#57534E]">
          Produtos Cadastrados ({products?.length ?? 0})
        </h2>
        <div className="grid gap-3">
          {products?.map((product) => {
            const clientInfo = Array.isArray(product.clients)
              ? product.clients[0]
              : product.clients;
            const barcodes = Array.isArray(product.product_barcodes)
              ? product.product_barcodes.filter((bc) => !bc.pending_approval)
              : [];

            return (
              <div
                key={product.id}
                className={`bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle flex flex-col md:flex-row md:items-center justify-between gap-4 ${
                  !product.active ? "opacity-60" : ""
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 text-xs font-mono font-semibold bg-[#F5F5F4] border border-[#E7E5E4] rounded-sm">
                      {clientInfo?.code}
                    </span>
                    <span className="font-mono text-xs text-[#57534E]">
                      SKU: {product.client_sku}
                    </span>
                    <span className="text-sm font-semibold text-[#1C1917]">
                      {product.name}
                    </span>
                    {product.pending_review && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#FEF3C7] text-[#92400E] rounded">
                        Pendente revisão
                      </span>
                    )}
                    {!product.active && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold bg-[#F5F5F4] text-[#78716C] rounded">
                        Desativado
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {barcodes.map((bc) => (
                      <span
                        key={bc.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm"
                      >
                        <Barcode className="w-3 h-3" />
                        {bc.barcode} (
                        {BARCODE_TYPE_LABELS[bc.barcode_type] ?? bc.barcode_type}
                        )
                      </span>
                    ))}
                  </div>
                  {isSupervisor && (
                    <ProductGovernanceButtons
                      productId={product.id}
                      active={product.active}
                      pendingReview={product.pending_review}
                    />
                  )}
                </div>

                <AddBarcodeAliasForm
                  productId={product.id}
                  clientId={product.client_id}
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
