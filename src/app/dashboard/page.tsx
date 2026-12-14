import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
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
} from "lucide-react";

interface LoadMetrics {
  originBoxes: number;
  destBoxes: number;
  expectedBoxes: number;
  productCount: number;
  palletCount: number;
}

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: loads } = await supabase
    .from("loads")
    .select(
      "id, load_code, origin_name, destination_name, vehicle_plate, status, created_at, dispatched_at, received_at, clients(name, code)"
    )
    .order("created_at", { ascending: false })
    .limit(50);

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

  if (loadIds.length > 0) {
    const [{ data: expRows }, { data: scanRows }] = await Promise.all([
      supabase
        .from("load_expected_items")
        .select("load_id, product_id, pallet_code, expected_qty")
        .in("load_id", loadIds),
      supabase
        .from("scan_events")
        .select("load_id, product_id, stage, pallet_code, qty")
        .in("load_id", loadIds)
        .neq("status", "reverted"),
    ]);

    const productsPerLoad = new Map<string, Set<string>>();
    const palletsPerLoad = new Map<string, Set<string>>();

    for (const e of expRows ?? []) {
      const m = metricsMap.get(e.load_id);
      if (!m) continue;
      m.expectedBoxes += e.expected_qty;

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

    for (const id of loadIds) {
      const m = metricsMap.get(id)!;
      m.productCount = productsPerLoad.get(id)?.size ?? 0;
      m.palletCount = palletsPerLoad.get(id)?.size ?? 0;
    }
  }

  const originLoads = loadList.filter(
    (l) => l.status === "draft" || l.status === "origin_checking"
  );
  const destinationLoads = loadList.filter(
    (l) => l.status === "in_transit" || l.status === "dest_checking"
  );
  const divergentLoads = loadList.filter((l) => l.status === "divergent");
  const completedLoads = loadList.filter((l) => l.status === "completed");

  return (
    <div className="space-y-8">
      {/* Cabeçalho Operacional Limpo */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E7E5E4] pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#1C1917]">
            Painel de Operação de Cargas
          </h1>
          <p className="text-sm text-[#57534E] mt-0.5">
            Selecione abaixo a etapa em que você está atuando: <strong>1. Coleta no Cliente</strong> ou{" "}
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

      {/* 2 GRANDES BLOCOS GUIADOS DA JORNADA OPERACIONAL (US-14) */}
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        {/* BLOCO 1: NA ORIGEM (SAÍDA DO CLIENTE) */}
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm text-[11px] font-bold uppercase tracking-wider bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4]">
                Etapa 1 • Lá no Cliente (Origem)
              </span>
              <h2 className="text-lg font-bold text-[#1C1917] pt-1">
                Coleta & Carregamento de Paletes
              </h2>
              <p className="text-xs text-[#57534E] leading-relaxed">
                Identifique o palete (<span className="font-mono">P-01</span>,{" "}
                <span className="font-mono">P-02</span>...), bipe as caixas e no final gere o{" "}
                <strong>Relatório da Coleta</strong> para bater com o papel do cliente.
              </p>
            </div>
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
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#57534E]">
                Coletas em Andamento na Origem ({originLoads.length})
              </h3>
            </div>

            {originLoads.length === 0 ? (
              <div className="rounded-md bg-[#FAFAF9] border border-dashed border-[#D6D3D1] p-5 text-center text-xs text-[#78716C]">
                Nenhuma coleta aberta na origem agora. Clique no botão acima quando iniciar um carregamento.
              </div>
            ) : (
              <div className="space-y-2.5">
                {originLoads.map((load) => {
                  const clientInfo = Array.isArray(load.clients)
                    ? load.clients[0]
                    : load.clients;
                  const m = metricsMap.get(load.id)!;

                  return (
                    <div
                      key={load.id}
                      className="rounded-lg border border-[#E7E5E4] bg-[#FAFAF9] p-4 space-y-3"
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
                            {load.origin_name} → <strong>{load.destination_name}</strong>
                          </p>
                        </div>
                        <span className="px-2 py-0.5 text-[11px] font-semibold rounded-sm bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] shrink-0">
                          Carregando
                        </span>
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

        {/* BLOCO 2: NO DESTINO (CHEGADA / DESCARGA NA CCARGO) */}
        <section className="bg-white border border-[#E7E5E4] rounded-lg p-5 sm:p-6 shadow-subtle space-y-5">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm text-[11px] font-bold uppercase tracking-wider bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD]">
              Etapa 2 • Na Chegada (Destino / Depósito)
            </span>
            <h2 className="text-lg font-bold text-[#1C1917] pt-1">
              Conferência de Descarga & Recebimento
            </h2>
            <p className="text-xs text-[#57534E] leading-relaxed">
              Confira cargas que saíram da origem: bipe caixas soltas, localize itens pelo palete ou dê{" "}
              <strong>&ldquo;Está Tudo Certo (OK Visual)&rdquo;</strong> quando os paletes chegarem organizados.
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
                <p className="text-[11px] text-[#78716C]">
                  Assim que uma coleta for liberada na Etapa 1, ela aparecerá aqui automaticamente.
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

                  return (
                    <div
                      key={load.id}
                      className="rounded-lg border border-[#BAE6FD] bg-[#F0F9FF]/40 p-4 space-y-3"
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
                        <span className="px-2 py-0.5 text-[11px] font-semibold rounded-sm bg-[#F0F9FF] text-[#0369A1] border border-[#BAE6FD] shrink-0">
                          {m.destBoxes > 0 ? "Em Descarga" : "Aguardando Chegada"}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-xs font-mono bg-white px-3 py-2 rounded border border-[#E7E5E4]">
                        <span>
                          Saíram: <strong>{baselineBoxes}</strong> cx (
                          {m.productCount} produtos • {m.palletCount} paletes)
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

      {/* BLOCO 3: ALERTAS DE DIVERGÊNCIA ABERTOS (SE HOUVER) */}
      {divergentLoads.length > 0 && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-5 space-y-3">
          <div className="flex items-center gap-2 text-[#B91C1C] font-bold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <h2>Cargas com Divergência Registrada ({divergentLoads.length})</h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {divergentLoads.map((load) => {
              const clientInfo = Array.isArray(load.clients)
                ? load.clients[0]
                : load.clients;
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
                  <span className="text-xs font-semibold text-[#B91C1C] underline">
                    Analisar
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* BLOCO 4: HISTÓRICO RECENTE DE CARGAS CONCLUÍDAS */}
      {completedLoads.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#57534E] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#059669]" />
            Últimas Cargas Concluídas sem Pendência ({completedLoads.length})
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {completedLoads.slice(0, 9).map((load) => {
              const clientInfo = Array.isArray(load.clients)
                ? load.clients[0]
                : load.clients;
              const m = metricsMap.get(load.id)!;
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
                  <span className="px-2 py-0.5 text-[11px] font-semibold rounded-sm bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
                    OK ✓
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
