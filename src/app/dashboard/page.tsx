import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  deriveLoadPresentation,
  type LoadPresentation,
} from "@/lib/load-state-machine";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { LoadStatus, ScanMode, ScanStage } from "@/lib/types";
import {
  PackagePlus,
  ScanBarcode,
  Truck,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Layers,
  SearchCode,
  ArrowRight,
  Clock,
  ShieldAlert,
  Search,
} from "lucide-react";

interface LoadMetrics {
  originBoxes: number;
  destBoxes: number;
  expectedBoxes: number;
  productCount: number;
  palletCount: number;
}

function formatAgeLabel(iso: string | null | undefined): {
  label: string;
  hours: number;
} {
  if (!iso) return { label: "agora", hours: 0 };
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
  if (hours < 1) {
    const mins = Math.max(1, Math.floor(diffMs / (1000 * 60)));
    return { label: `há ${mins} min`, hours: 0 };
  }
  if (hours < 24) {
    return { label: `há ${hours}h`, hours };
  }
  const days = Math.floor(hours / 24);
  return { label: `há ${days}d`, hours };
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string; client_id?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const statusFilter = (sp.status ?? "").trim();
  const clientFilter = (sp.client_id ?? "").trim();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, active, approval_status, client_id, clients(code, name)")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !profile.active || profile.approval_status !== "approved") {
    return (
      <div className="max-w-lg mx-auto my-12 bg-white border border-[#FDE68A] rounded-lg p-6 shadow-subtle space-y-4 text-center">
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[#FEF3C7] text-[#B45309]">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h1 className="font-serif text-xl font-bold text-[#1C1917]">
          Cadastro Aguardando Aprovação
        </h1>
        <p className="text-sm text-[#57534E]">
          Olá, <strong>{profile?.full_name || user.email}</strong>. Seu acesso
          foi registrado como pendente de aprovação por um supervisor. Assim que
          for liberado, você poderá visualizar e conferir as cargas.
        </p>
        <p className="text-xs text-[#78716C]">
          Use o botão de sair no topo caso precise trocar de operador neste
          aparelho.
        </p>
      </div>
    );
  }

  const isSupervisor =
    profile.role === "admin" || profile.role === "supervisor";
  const isOriginOp = profile.role === "conferente_origem";
  const isDestOp = profile.role === "conferente_destino";
  const boundClient = Array.isArray(profile.clients)
    ? profile.clients[0]
    : profile.clients;

  let loadsQuery = supabase
    .from("loads")
    .select(
      "id, client_id, load_code, origin_name, destination_name, vehicle_plate, status, no_paper_exception, paper_shortcut_used, created_at, dispatched_at, received_at, clients(name, code)"
    )
    .order("created_at", { ascending: false })
    .limit(60);

  if (isOriginOp && profile.client_id) {
    loadsQuery = loadsQuery.eq("client_id", profile.client_id);
  }
  if (q) {
    loadsQuery = loadsQuery.ilike("load_code", `%${q}%`);
  }
  if (statusFilter && statusFilter !== "divergent") {
    loadsQuery = loadsQuery.eq("status", statusFilter);
  } else if (!statusFilter) {
    loadsQuery = loadsQuery.neq("status", "cancelled");
  } else {
    // statusFilter === "divergent": include non-cancelled loads so resolved-divergence loads also appear
    loadsQuery = loadsQuery.neq("status", "cancelled");
  }
  if (clientFilter && isSupervisor) {
    loadsQuery = loadsQuery.eq("client_id", clientFilter);
  }

  const [
    { data: loads },
    { data: clients },
    { data: openDivergences },
    { data: openSupervisorCalls },
  ] = await Promise.all([
    loadsQuery,
    supabase
      .from("clients")
      .select("id, code, name")
      .eq("active", true)
      .order("name"),
    supabase
      .from("divergences")
      .select(
        "id, load_id, stage, divergence_type, diff_qty, reason, triage_status, created_at, loads(load_code, clients(code, name)), products(client_sku, name), reporter:profiles!divergences_reported_by_fkey(full_name)"
      )
      .eq("resolved", false)
      .order("created_at", { ascending: true })
      .limit(30),
    isSupervisor
      ? supabase
          .from("supervisor_calls")
          .select(
            "id, load_id, stage, raw_barcode, called_by_name, created_at, loads(load_code, clients(code, name))"
          )
          .eq("resolved", false)
          .order("created_at", { ascending: true })
          .limit(20)
      : Promise.resolve({ data: [] }),
  ]);

  const loadList = loads ?? [];
  const loadIds = loadList.map((l) => l.id);

  const metricsMap = new Map<string, LoadMetrics>();
  for (const id of loadIds) {
    metricsMap.set(id, {
      originBoxes: 0,
      destBoxes: 0,
      expectedBoxes: 0,
      productCount: 0,
      palletCount: 0,
    });
  }

  const presentationMap = new Map<string, LoadPresentation>();
  const divCountsByLoad = new Map<string, { open: number; resolved: number }>();

  if (loadIds.length > 0) {
    const [{ data: expRows }, { data: scanRows }, { data: allDivRows }] =
      await Promise.all([
        supabase
          .from("load_expected_items")
          .select("load_id, product_id, pallet_code, expected_qty")
          .in("load_id", loadIds),
        supabase
          .from("scan_events")
          .select("load_id, product_id, stage, pallet_code, qty, scan_mode, status")
          .in("load_id", loadIds)
          .eq("status", "matched"),
        supabase
          .from("divergences")
          .select("load_id, resolved")
          .in("load_id", loadIds),
      ]);

    const productsPerLoad = new Map<string, Set<string>>();
    const palletsPerLoad = new Map<string, Set<string>>();
    const expByLoad = new Map<string, ExpectedItemRecord[]>();
    const scansByLoad = new Map<string, ScanEventRecord[]>();

    for (const d of allDivRows ?? []) {
      const cur = divCountsByLoad.get(d.load_id) ?? { open: 0, resolved: 0 };
      if (d.resolved) cur.resolved += 1;
      else cur.open += 1;
      divCountsByLoad.set(d.load_id, cur);
    }

    for (const e of expRows ?? []) {
      const m = metricsMap.get(e.load_id);
      if (!m) continue;
      m.expectedBoxes += e.expected_qty;

      const list = expByLoad.get(e.load_id) ?? [];
      list.push({
        product_id: e.product_id,
        client_sku: "",
        product_name: "",
        pallet_code: e.pallet_code,
        expected_qty: e.expected_qty,
      });
      expByLoad.set(e.load_id, list);

      const pSet = productsPerLoad.get(e.load_id) ?? new Set<string>();
      pSet.add(e.product_id);
      productsPerLoad.set(e.load_id, pSet);

      if (e.pallet_code) {
        const palSet = palletsPerLoad.get(e.load_id) ?? new Set<string>();
        palSet.add(e.pallet_code);
        palletsPerLoad.set(e.load_id, palSet);
      }
    }

    for (const s of scanRows ?? []) {
      const m = metricsMap.get(s.load_id);
      if (!m) continue;
      if (s.stage === "origin") m.originBoxes += s.qty;
      else m.destBoxes += s.qty;

      const list = scansByLoad.get(s.load_id) ?? [];
      list.push({
        product_id: s.product_id,
        stage: s.stage as ScanStage,
        pallet_code: s.pallet_code,
        qty: s.qty,
        scan_mode: (s.scan_mode as ScanMode) ?? "box",
        status: s.status,
      });
      scansByLoad.set(s.load_id, list);

      if (s.product_id) {
        const pSet = productsPerLoad.get(s.load_id) ?? new Set<string>();
        pSet.add(s.product_id);
        productsPerLoad.set(s.load_id, pSet);
      }

      if (s.pallet_code) {
        const palSet = palletsPerLoad.get(s.load_id) ?? new Set<string>();
        palSet.add(s.pallet_code);
        palletsPerLoad.set(s.load_id, palSet);
      }
    }

    for (const l of loadList) {
      const m = metricsMap.get(l.id)!;
      m.productCount = productsPerLoad.get(l.id)?.size ?? 0;
      m.palletCount = palletsPerLoad.get(l.id)?.size ?? 0;

      const rec = reconcileLoad(
        expByLoad.get(l.id) ?? [],
        scansByLoad.get(l.id) ?? []
      );
      const dc = divCountsByLoad.get(l.id) ?? { open: 0, resolved: 0 };
      presentationMap.set(
        l.id,
        deriveLoadPresentation({
          status: l.status as LoadStatus,
          hasExpectedList: rec.hasExpectedList,
          originDivergencesCount: rec.originDivergences.length,
          destinationDivergencesCount: rec.destinationDivergences.length,
          openDivergencesCount: dc.open,
          resolvedDivergencesCount: dc.resolved,
          noPaperException: Boolean(l.no_paper_exception),
          paperShortcutUsed: Boolean(l.paper_shortcut_used),
        })
      );
    }
  }

  const openDivLoadIds = new Set(
    (openDivergences ?? []).map((d) => d.load_id)
  );
  const originLoads = loadList.filter(
    (l) => l.status === "draft" || l.status === "origin_checking"
  );
  const destinationLoads = loadList.filter(
    (l) => l.status === "in_transit" || l.status === "dest_checking"
  );
  // 3.1 (v4): Divergent filter includes both open divergences and resolved-divergence loads
  const divergentLoads = loadList.filter((l) => {
    const p = presentationMap.get(l.id);
    if (statusFilter === "divergent") {
      return (
        l.status === "divergent" ||
        openDivLoadIds.has(l.id) ||
        p?.kind === "divergent" ||
        p?.kind === "resolved_with_divergence"
      );
    }
    return (
      (l.status === "divergent" && openDivLoadIds.has(l.id)) ||
      (l.status === "completed" && openDivLoadIds.has(l.id))
    );
  });
  const completedLoads = loadList.filter(
    (l) => l.status === "completed" && !openDivLoadIds.has(l.id)
  );
  const cancelledLoads = loadList.filter((l) => l.status === "cancelled");

  const activeDivergences = isSupervisor ? openDivergences ?? [] : [];
  const activeSupervisorCalls = isSupervisor ? openSupervisorCalls ?? [] : [];
  const showActiveStages =
    statusFilter !== "completed" &&
    statusFilter !== "divergent" &&
    statusFilter !== "cancelled";

  // US-V2-08 (Seção 8.1): Tela simplificada para Operador da Origem
  if (isOriginOp) {
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <div className="space-y-1 border-b border-[#E7E5E4] pb-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">
            Operador de Coleta • {profile.full_name}
          </p>
          <h1 className="font-serif text-2xl font-bold text-[#1C1917]">
            {boundClient ? `${boundClient.code} — ${boundClient.name}` : "Minhas Coletas"}
          </h1>
          <p className="text-sm text-[#57534E]">
            Toque no botão abaixo para começar a bipar uma nova carga.
          </p>
        </div>

        <Link
          href="/loads/new"
          className="w-full min-h-[60px] py-4 px-5 bg-[#0F172A] hover:bg-[#1E293B] text-white font-bold text-base rounded-lg shadow-sm transition-colors flex items-center justify-center gap-3 focus-ring"
        >
          <PackagePlus className="w-6 h-6 text-[#0D9488]" />
          <span>Iniciar Coleta</span>
          <ArrowRight className="w-5 h-5 ml-auto" />
        </Link>

        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
            Coletas em Andamento ({originLoads.length})
          </h2>
          {originLoads.length === 0 ? (
            <div className="rounded-lg bg-white border border-dashed border-[#D6D3D1] p-6 text-center text-sm text-[#78716C]">
              Nenhuma coleta aberta agora.
            </div>
          ) : (
            <div className="space-y-3">
              {originLoads.map((load) => {
                const m = metricsMap.get(load.id)!;
                return (
                  <div
                    key={load.id}
                    className="bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-base font-bold text-[#1C1917]">
                        Carga {load.load_code}
                      </span>
                      <span className="font-mono text-sm font-bold text-[#0D9488]">
                        {m.originBoxes} caixas
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        href={`/loads/${load.id}/scan?stage=origin`}
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-bold rounded-md"
                      >
                        <ScanBarcode className="w-5 h-5" />
                        Continuar
                      </Link>
                      <Link
                        href={`/loads/${load.id}?conferencia=papel`}
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 py-2.5 px-3 bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-sm font-bold rounded-md"
                      >
                        Finalizar
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    );
  }

  // US-V2-08 (Seção 8.1): Tela simplificada para Operador de Destino / CD
  if (isDestOp) {
    return (
      <div className="max-w-xl mx-auto space-y-6">
        <div className="space-y-1 border-b border-[#E7E5E4] pb-4">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0369A1]">
            Conferente de Chegada • {profile.full_name}
          </p>
          <h1 className="font-serif text-2xl font-bold text-[#1C1917]">
            Cargas para Conferir ({destinationLoads.length})
          </h1>
          <p className="text-sm text-[#57534E]">
            Escolha o caminhão que chegou para conferir as caixas na descarga.
          </p>
        </div>

        {destinationLoads.length === 0 ? (
          <div className="rounded-lg bg-white border border-dashed border-[#D6D3D1] p-8 text-center text-sm text-[#78716C]">
            Nenhuma carga aguardando descarga no momento.
          </div>
        ) : (
          <div className="space-y-3">
            {destinationLoads.map((load) => {
              const clientInfo = Array.isArray(load.clients)
                ? load.clients[0]
                : load.clients;
              const m = metricsMap.get(load.id)!;
              const baselineBoxes =
                m.originBoxes > 0 ? m.originBoxes : m.expectedBoxes;
              return (
                <div
                  key={load.id}
                  className="bg-white border-2 border-[#BAE6FD] rounded-lg p-4 shadow-subtle space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="font-mono text-base font-bold text-[#1C1917]">
                        {clientInfo?.code ? `[${clientInfo.code}] ` : ""}
                        Carga {load.load_code}
                      </span>
                      <p className="text-xs text-[#57534E]">
                        {load.origin_name} → {load.destination_name}
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-[#0D9488]">
                      {m.destBoxes}/{baselineBoxes} cx
                    </span>
                  </div>
                  <Link
                    href={`/loads/${load.id}/scan?stage=destination`}
                    className="w-full min-h-[54px] inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#0D9488] hover:bg-[#0F766E] text-white text-base font-bold rounded-md shadow-sm"
                  >
                    <ScanBarcode className="w-5 h-5" />
                    Conferir Chegada
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Cabeçalho Operacional Limpo */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#1C1917]">
            Painel de Operação de Cargas
          </h1>
          <p className="text-sm text-[#57534E] mt-0.5">
            <strong>1. Coleta no Cliente</strong> ou{" "}
            <strong>2. Conferência de Chegada no Destino</strong>.
          </p>
        </div>
        <Link
          href="/lookup"
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white hover:bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs sm:text-sm font-semibold rounded-md shadow-subtle transition-colors shrink-0"
        >
          <SearchCode className="w-4 h-4 text-[#0D9488]" />
          Procurar Caixa Solta / Palete
        </Link>
      </div>

      {/* CHAMADOS DE SUPERVISOR NA BIPAGEM (3.2 v4) */}
      {activeSupervisorCalls.length > 0 && (
        <section className="bg-[#FFFBEB] border-2 border-[#F59E0B] rounded-lg p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-[#92400E] font-bold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h2>Chamados de Supervisor ({activeSupervisorCalls.length})</h2>
            </div>
            <span className="text-[11px] font-semibold text-[#B45309]">
              Caixa desconhecida ou fora da carga aguardando conferência
            </span>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {activeSupervisorCalls.map((call) => {
              const loadObj = Array.isArray(call.loads)
                ? call.loads[0]
                : call.loads;
              const clientObj = loadObj
                ? Array.isArray(loadObj.clients)
                  ? loadObj.clients[0]
                  : loadObj.clients
                : null;
              const age = formatAgeLabel(call.created_at);
              return (
                <Link
                  key={call.id}
                  href={`/loads/${call.load_id}`}
                  className="bg-white border border-[#FCD34D] hover:border-[#D97706] rounded-md p-3 space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#92400E]">
                      {clientObj?.code ? `[${clientObj.code}] ` : ""}
                      {loadObj?.load_code ?? "Carga"}
                    </span>
                    <span className="text-[10px] font-bold text-[#B45309]">
                      {age.label}
                    </span>
                  </div>
                  <p className="text-xs font-mono font-semibold text-[#1C1917] break-all">
                    Código: {call.raw_barcode}
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    {call.stage === "origin" ? "Coleta" : "Descarga"} • Chamado por{" "}
                    {call.called_by_name}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* FILA PRIORITÁRIA DE TRATATIVA DE DIVERGÊNCIAS (3.5) */}
      {activeDivergences.length > 0 && (
        <section className="bg-[#FEF2F2] border-2 border-[#FCA5A5] rounded-lg p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 text-[#991B1B] font-bold text-sm">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <h2>
                Fila de Tratativa de Divergências ({activeDivergences.length})
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-[#B91C1C]">
              Ação imediata para evitar perda de prazo
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {activeDivergences.map((d) => {
              const loadObj = Array.isArray(d.loads) ? d.loads[0] : d.loads;
              const clientObj = loadObj
                ? Array.isArray(loadObj.clients)
                  ? loadObj.clients[0]
                  : loadObj.clients
                : null;
              const prod = Array.isArray(d.products)
                ? d.products[0]
                : d.products;
              const reporter = Array.isArray(d.reporter)
                ? d.reporter[0]
                : d.reporter;
              const age = formatAgeLabel(d.created_at);
              const isCriticalAge = age.hours >= 48;

              return (
                <Link
                  key={d.id}
                  href={`/loads/${d.load_id}`}
                  className="bg-white border border-[#FCA5A5] hover:border-[#DC2626] rounded-md p-3 space-y-1.5 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#991B1B]">
                      {clientObj?.code ? `[${clientObj.code}] ` : ""}
                      {loadObj?.load_code ?? "Carga"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold rounded ${
                        isCriticalAge
                          ? "bg-[#991B1B] text-white"
                          : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      <Clock className="w-3 h-3" />
                      {age.label}
                    </span>
                  </div>
                  <p
                    title={`[${prod?.client_sku ?? "-"}] ${prod?.name ?? "Item"}`}
                    className="text-xs font-semibold text-[#1C1917] break-words"
                  >
                    [{prod?.client_sku ?? "-"}] {prod?.name ?? "Item"} (
                    {d.diff_qty > 0 ? `+${d.diff_qty}` : d.diff_qty} cx)
                  </p>
                  <p className="text-[11px] text-[#57534E] break-words">
                    {d.stage === "origin" ? "Coleta" : "Descarga"} • Por{" "}
                    {reporter?.full_name ?? "Operador"} •{" "}
                    <span className="font-semibold">
                      {d.triage_status === "in_progress"
                        ? "Em tratativa"
                        : "Aberta"}
                    </span>
                  </p>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* BUSCA E FILTROS DO DIA A DIA (4.4) */}
      <form
        method="GET"
        className="bg-white border border-[#E7E5E4] rounded-lg p-3.5 shadow-subtle grid sm:grid-cols-12 gap-2.5 items-center"
      >
        <div className="relative sm:col-span-5">
          <Search className="w-4 h-4 text-[#78716C] absolute left-3 top-2.5" />
          <input
            name="q"
            defaultValue={q}
            placeholder="Buscar nº da carga..."
            className="w-full pl-9 pr-3 py-2 bg-[#FAFAF9] border border-[#D6D3D1] rounded-md text-xs sm:text-sm focus:bg-white focus-ring"
          />
        </div>
        <select
          name="client_id"
          defaultValue={clientFilter}
          className="sm:col-span-3 px-3 py-2 bg-[#FAFAF9] border border-[#D6D3D1] rounded-md text-xs sm:text-sm"
        >
          <option value="">Todos os clientes</option>
          {(clients ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name}
            </option>
          ))}
        </select>
        <select
          name="status"
          defaultValue={statusFilter}
          className="sm:col-span-2 px-3 py-2 bg-[#FAFAF9] border border-[#D6D3D1] rounded-md text-xs sm:text-sm"
        >
          <option value="">Ativas</option>
          <option value="origin_checking">Na Origem</option>
          <option value="in_transit">Em Trânsito</option>
          <option value="dest_checking">Em Descarga</option>
          <option value="divergent">Com Divergência</option>
          <option value="completed">Concluídas</option>
          <option value="cancelled">Canceladas</option>
        </select>
        <div className="sm:col-span-2 flex gap-1.5">
          <button
            type="submit"
            className="flex-1 py-2 px-3 bg-[#0F172A] text-white text-xs font-semibold rounded-md"
          >
            Filtrar
          </button>
          {(q || statusFilter || clientFilter) && (
            <Link
              href="/dashboard"
              className="py-2 px-2.5 bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded-md"
            >
              Limpar
            </Link>
          )}
        </div>
      </form>

      {/* 2 GRANDES BLOCOS GUIADOS DA JORNADA OPERACIONAL */}
      {showActiveStages && (
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        {/* BLOCO 1: NA ORIGEM */}
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-5">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm text-[11px] font-bold uppercase tracking-wider bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4]">
              Etapa 1 • Lá no Cliente (Origem)
            </span>
            <h2 className="text-lg font-bold text-[#1C1917] pt-1">
              Coleta & Carregamento de Paletes
            </h2>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Identifique o palete (<span className="font-mono">P-01</span>,{" "}
              <span className="font-mono">P-02</span>...), bipe as caixas e no
              final confira com o papel do cliente.
            </p>
          </div>

          <Link
            href="/loads/new"
            className="w-full py-3.5 px-5 bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2.5 focus-ring"
          >
            <PackagePlus className="w-5 h-5 text-[#0D9488]" />
            <span>Iniciar Nova Coleta e Bipar Caixas</span>
            <ArrowRight className="w-4 h-4 ml-auto opacity-80" />
          </Link>

          <div className="space-y-2.5 pt-1">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
              Coletas em Andamento na Origem ({originLoads.length})
            </h3>

            {originLoads.length === 0 ? (
              <div className="rounded-md bg-[#FAFAF9] border border-dashed border-[#D6D3D1] p-5 text-center text-xs text-[#78716C]">
                Nenhuma coleta aberta na origem agora.
              </div>
            ) : (
              <div className="space-y-2.5">
                {originLoads.map((load) => {
                  const clientInfo = Array.isArray(load.clients)
                    ? load.clients[0]
                    : load.clients;
                  const m = metricsMap.get(load.id)!;
                  const age = formatAgeLabel(load.created_at);
                  const isStale = age.hours >= 4;

                  return (
                    <div
                      key={load.id}
                      className={`rounded-lg border p-4 space-y-3 ${
                        isStale
                          ? "border-[#F59E0B] bg-[#FFFBEB]/60"
                          : "border-[#E7E5E4] bg-[#FAFAF9]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {clientInfo?.code && (
                              <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-white border border-[#D6D3D1] rounded-sm text-[#0F172A]">
                                {clientInfo.code}
                              </span>
                            )}
                            <span className="font-mono text-sm font-bold text-[#1C1917]">
                              Carga {load.load_code}
                            </span>
                            {load.vehicle_plate && (
                              <span className="text-xs font-mono text-[#57534E]">
                                • Placa {load.vehicle_plate}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#57534E] mt-1">
                            {load.origin_name} →{" "}
                            <strong>{load.destination_name}</strong>
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-sm bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]">
                            Carregando
                          </span>
                          {isStale && (
                            <span className="text-[10px] font-bold text-[#B45309]">
                              Parada {age.label}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs font-mono text-[#1C1917] bg-white px-3 py-2 rounded border border-[#E7E5E4]">
                        <span>
                          <strong>{m.originBoxes}</strong> cx bipadas
                        </span>
                        <span className="text-[#D6D3D1]">|</span>
                        <span className="inline-flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-[#0D9488]" />
                          <strong>{m.palletCount}</strong> palete(s)
                        </span>
                        <span className="text-[#D6D3D1]">|</span>
                        <span>
                          <strong>{m.productCount}</strong> SKU(s)
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          href={`/loads/${load.id}/scan?stage=origin`}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold rounded-md transition-colors"
                        >
                          <ScanBarcode className="w-4 h-4" />
                          Continuar Bipando
                        </Link>
                        <Link
                          href={`/loads/${load.id}?conferencia=papel`}
                          className="inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-white hover:bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded-md transition-colors"
                        >
                          <FileSpreadsheet className="w-4 h-4 text-[#0F172A]" />
                          Relatório × Papel
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* BLOCO 2: NO DESTINO */}
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-5">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm text-[11px] font-bold uppercase tracking-wider bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD]">
              Etapa 2 • Na Chegada (Destino / Depósito)
            </span>
            <h2 className="text-lg font-bold text-[#1C1917] pt-1">
              Conferência de Descarga & Recebimento
            </h2>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Confira cargas que saíram da origem: bipe caixas soltas, localize
              itens pelo palete ou dê{" "}
              <strong>&ldquo;Conferido Visualmente&rdquo;</strong>.
            </p>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
              Cargas Aguardando ou em Descarga ({destinationLoads.length})
            </h3>

            {destinationLoads.length === 0 ? (
              <div className="rounded-md bg-[#FAFAF9] border border-dashed border-[#D6D3D1] p-6 text-center space-y-1">
                <Truck className="w-7 h-7 mx-auto text-[#A8A29E]" />
                <p className="text-xs font-medium text-[#57534E]">
                  Nenhuma carga em trânsito aguardando descarga no momento.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {destinationLoads.map((load) => {
                  const clientInfo = Array.isArray(load.clients)
                    ? load.clients[0]
                    : load.clients;
                  const m = metricsMap.get(load.id)!;
                  const baselineBoxes =
                    m.originBoxes > 0 ? m.originBoxes : m.expectedBoxes;
                  const age = formatAgeLabel(
                    load.dispatched_at ?? load.created_at
                  );
                  const isStale = age.hours >= 48;

                  return (
                    <div
                      key={load.id}
                      className={`rounded-lg border p-4 space-y-3 ${
                        isStale
                          ? "border-[#F59E0B] bg-[#FFFBEB]/60"
                          : "border-[#BAE6FD] bg-[#F0F9FF]/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {clientInfo?.code && (
                              <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-white border border-[#D6D3D1] rounded-sm text-[#0F172A]">
                                {clientInfo.code}
                              </span>
                            )}
                            <span className="font-mono text-sm font-bold text-[#1C1917]">
                              Carga {load.load_code}
                            </span>
                            {load.vehicle_plate && (
                              <span className="text-xs font-mono text-[#57534E]">
                                • Placa {load.vehicle_plate}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#57534E] mt-1">
                            Saindo de {load.origin_name} →{" "}
                            <strong>{load.destination_name}</strong>
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <span className="px-2 py-0.5 text-[11px] font-semibold rounded-sm bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD]">
                            {m.destBoxes > 0
                              ? "Em Descarga"
                              : "Aguardando Chegada"}
                          </span>
                          {isStale && (
                            <span className="text-[10px] font-bold text-[#B45309]">
                              Em trânsito {age.label}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs font-mono bg-white px-3 py-2 rounded border border-[#E7E5E4]">
                        <span>
                          Saíram: <strong>{baselineBoxes}</strong> cx (
                          {m.productCount} prod • {m.palletCount} pal)
                        </span>
                        <span className="font-bold text-[#0D9488]">
                          Conferidas: {m.destBoxes}/{baselineBoxes}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <Link
                          href={`/loads/${load.id}/scan?stage=destination`}
                          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold rounded-md shadow-sm transition-colors"
                        >
                          <ScanBarcode className="w-4 h-4" />
                          Conferir Chegada
                        </Link>
                        <Link
                          href={`/loads/${load.id}`}
                          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3 bg-white hover:bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded-md transition-colors"
                        >
                          Ver Mapa / Relatório
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
      )}

      {/* BLOCO 3: CARGAS COM DIVERGÊNCIA */}
      {(divergentLoads.length > 0 || statusFilter === "divergent") && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-[#B91C1C] font-bold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <h2>Cargas com Divergência Registrada ({divergentLoads.length})</h2>
          </div>
          {divergentLoads.length === 0 ? (
            <p className="text-xs text-[#78716C]">
              Nenhuma carga com divergência encontrada para este filtro.
            </p>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {divergentLoads.map((load) => {
                const clientInfo = Array.isArray(load.clients)
                  ? load.clients[0]
                  : load.clients;
                const pres = presentationMap.get(load.id);
                return (
                  <Link
                    key={load.id}
                    href={`/loads/${load.id}`}
                    className="bg-white border border-[#FCA5A5] hover:border-[#DC2626] rounded-md p-3.5 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-[#991B1B]">
                        {clientInfo?.code ? `[${clientInfo.code}] ` : ""}
                        {load.load_code}
                      </span>
                      <p className="text-[11px] text-[#57534E] mt-0.5">
                        {load.origin_name} → {load.destination_name}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-sm border shrink-0 ${
                        pres?.badgeClass ??
                        "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]"
                      }`}
                    >
                      {pres?.shortLabel ?? "Analisar"}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* BLOCO 4: HISTÓRICO RECENTE DE CARGAS CONCLUÍDAS */}
      {(completedLoads.length > 0 || statusFilter === "completed") && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#57534E] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#059669]" />
            {statusFilter === "completed"
              ? `Cargas Concluídas (${completedLoads.length})`
              : `Últimas Cargas Concluídas (${completedLoads.length})`}
          </h2>
          {completedLoads.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D6D3D1] rounded-md p-5 text-center text-xs text-[#78716C]">
              Nenhuma carga concluída encontrada para este filtro.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {(statusFilter === "completed"
                ? completedLoads
                : completedLoads.slice(0, 9)
              ).map((load) => {
                const clientInfo = Array.isArray(load.clients)
                  ? load.clients[0]
                  : load.clients;
                const m = metricsMap.get(load.id)!;
                const pres = presentationMap.get(load.id);
                return (
                  <Link
                    key={load.id}
                    href={`/loads/${load.id}`}
                    className="bg-white border border-[#E7E5E4] hover:border-[#78716C] rounded-md p-3.5 flex items-center justify-between gap-2 shadow-subtle transition-colors"
                  >
                    <div>
                      <span className="font-mono text-xs font-bold text-[#1C1917]">
                        {clientInfo?.code ? `[${clientInfo.code}] ` : ""}
                        {load.load_code}
                      </span>
                      <p className="text-[11px] text-[#57534E] mt-0.5">
                        {m.destBoxes} cx conferidas • {load.destination_name}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded-sm border shrink-0 ${
                        pres?.badgeClass ??
                        "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]"
                      }`}
                    >
                      {pres?.shortLabel ?? "Concluída"}
                    </span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* BLOCO 5: CARGAS CANCELADAS (VISÍVEL AO FILTRAR) */}
      {(cancelledLoads.length > 0 || statusFilter === "cancelled") && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#78716C]">
            Cargas Canceladas ({cancelledLoads.length})
          </h2>
          {cancelledLoads.length === 0 ? (
            <div className="bg-white border border-dashed border-[#D6D3D1] rounded-md p-5 text-center text-xs text-[#78716C]">
              Nenhuma carga cancelada encontrada para este filtro.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {cancelledLoads.map((load) => (
                <Link
                  key={load.id}
                  href={`/loads/${load.id}`}
                  className="bg-[#FAFAF9] border border-[#D6D3D1] rounded-md p-3.5 flex items-center justify-between gap-2"
                >
                  <span className="font-mono text-xs font-bold text-[#78716C] line-through">
                    {load.load_code}
                  </span>
                  <span className="text-[11px] text-[#78716C]">Cancelada</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
