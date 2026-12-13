import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  PackagePlus,
  ScanBarcode,
  Tags,
  LogOut,
  SearchCode,
} from "lucide-react";

const STATUS_BADGES: Record<string, { label: string; classes: string }> = {
  draft: {
    label: "Rascunho",
    classes: "bg-ccargo-surface text-ccargo-text-secondary border-ccargo-border-subtle",
  },
  origin_checking: {
    label: "Conferindo Origem",
    classes: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  },
  in_transit: {
    label: "Em Trânsito",
    classes: "bg-sky-50 text-sky-800 border-sky-200",
  },
  dest_checking: {
    label: "Em Descarga",
    classes: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  },
  completed: {
    label: "Concluída",
    classes: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]",
  },
  divergent: {
    label: "Com Divergência",
    classes: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
  },
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const sp = await searchParams;
  const activeFilter = sp.status || "all";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, unit_name")
    .eq("id", user.id)
    .single();

  let query = supabase
    .from("loads")
    .select(
      "id, load_code, origin_name, destination_name, status, created_at, clients(name, code)"
    )
    .order("created_at", { ascending: false })
    .limit(40);

  if (activeFilter !== "all") {
    query = query.eq("status", activeFilter);
  }

  const { data: loads } = await query;

  async function signOut() {
    "use server";
    const client = await createClient();
    await client.auth.signOut();
    redirect("/login");
  }

  const filters = [
    { key: "all", label: "Todas" },
    { key: "divergent", label: "Com Divergência" },
    { key: "in_transit", label: "Em Trânsito" },
    { key: "origin_checking", label: "Na Origem" },
    { key: "completed", label: "Concluídas" },
  ];

  return (
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 sm:px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="font-serif text-lg font-bold">CCargo Conferência</h1>
            <p className="text-xs text-slate-300">
              Operador: {profile?.full_name ?? user.email}
              {profile?.role ? ` (${profile.role})` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/lookup"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-ccargo-accent hover:bg-ccargo-accent-hover rounded-md transition-colors"
            >
              <SearchCode className="w-4 h-4" />
              Separar / Consultar Caixa
            </Link>
            <Link
              href="/catalog"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-md transition-colors"
            >
              <Tags className="w-4 h-4" />
              Catálogo De-Para
            </Link>
            <form action={signOut}>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 rounded-md transition-colors"
                title="Sair"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-ccargo-text-primary">
              Cargas & Romaneios
            </h2>
            <p className="text-sm text-ccargo-text-secondary">
              Acompanhe expedições na origem, separação e conferências na descarga.
            </p>
          </div>
          <Link
            href="/loads/new"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white text-sm font-semibold rounded-md shadow-accent-glow transition-colors"
          >
            <PackagePlus className="w-4 h-4" />
            Nova Carga / Pallet List
          </Link>
        </div>

        {/* Status Filter Bar (US-12) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {filters.map((f) => (
            <Link
              key={f.key}
              href={f.key === "all" ? "/dashboard" : `/dashboard?status=${f.key}`}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold border whitespace-nowrap transition-colors ${
                activeFilter === f.key
                  ? "bg-ccargo-primary text-white border-ccargo-primary"
                  : "bg-white text-ccargo-text-secondary border-ccargo-border-subtle hover:border-ccargo-border-medium"
              }`}
            >
              {f.label}
            </Link>
          ))}
        </div>

        {!loads || loads.length === 0 ? (
          <div className="bg-ccargo-surface border border-ccargo-border-subtle rounded-lg p-8 text-center space-y-3">
            <ScanBarcode className="w-10 h-10 mx-auto text-ccargo-text-tertiary" />
            <p className="text-sm font-medium text-ccargo-text-primary">
              Nenhuma carga encontrada neste filtro
            </p>
            <p className="text-xs text-ccargo-text-secondary">
              Cadastre um cliente/produtos no Catálogo De-Para ou inicie uma nova carga.
            </p>
          </div>
        ) : (
          <div className="grid gap-3">
            {loads.map((load) => {
              const badge = STATUS_BADGES[load.status] ?? {
                label: load.status,
                classes:
                  "bg-ccargo-surface text-ccargo-text-primary border-ccargo-border-subtle",
              };
              const clientInfo = Array.isArray(load.clients)
                ? load.clients[0]
                : load.clients;

              return (
                <Link
                  key={load.id}
                  href={`/loads/${load.id}`}
                  className="block bg-white border border-ccargo-border-subtle hover:border-ccargo-border-strong rounded-lg p-4 shadow-subtle transition-colors"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        {clientInfo?.code && (
                          <span className="px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-ccargo-surface border border-ccargo-border-subtle rounded-sm">
                            {clientInfo.code}
                          </span>
                        )}
                        <span className="font-mono text-sm font-semibold text-ccargo-primary">
                          {load.load_code}
                        </span>
                      </div>
                      <p className="text-xs text-ccargo-text-secondary mt-1">
                        {load.origin_name} → {load.destination_name}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-1 text-xs font-medium rounded-sm border ${badge.classes}`}
                    >
                      {badge.label}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
