import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { ScanMode, ScanStage } from "@/lib/types";
import {
  ArrowLeft,
  ScanBarcode,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  Layers,
  MapPin,
} from "lucide-react";
import {
  OriginPaperReportPanel,
  FinalizeDestinationPanel,
  ResolveDivergenceButton,
} from "./LoadStageActions";

const STATUS_BADGES: Record<string, { label: string; classes: string }> = {
  draft: {
    label: "Rascunho na Origem",
    classes: "bg-[#F5F5F4] text-[#57534E] border-[#D6D3D1]",
  },
  origin_checking: {
    label: "Bipando na Origem",
    classes: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  },
  in_transit: {
    label: "Em Trânsito p/ Destino",
    classes: "bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]",
  },
  dest_checking: {
    label: "Em Descarga no Destino",
    classes: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]",
  },
  completed: {
    label: "Concluída (100% OK)",
    classes: "bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]",
  },
  divergent: {
    label: "Com Divergência",
    classes: "bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]",
  },
};

export default async function LoadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ conferencia?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const highlightPaperCheck = sp.conferencia === "papel";

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: profile }, { data: load }] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, role")
      .eq("id", user.id)
      .single(),
    supabase
      .from("loads")
      .select(
        "id, client_id, load_code, origin_name, destination_name, vehicle_plate, driver_name, status, manifest_photo_url, dispatched_at, received_at, clients(name, code)"
      )
      .eq("id", id)
      .single(),
  ]);

  if (!load) {
    notFound();
  }

  const isSupervisor =
    profile?.role === "admin" || profile?.role === "supervisor";

  const [
    { data: expected },
    { data: scans },
    { data: divergences },
    { data: clientProducts },
  ] = await Promise.all([
    supabase
      .from("load_expected_items")
      .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
      .eq("load_id", id),
    supabase
      .from("scan_events")
      .select(
        "product_id, stage, pallet_code, qty, scan_mode, status, products(client_sku, name), profiles(full_name)"
      )
      .eq("load_id", id)
      .neq("status", "reverted"),
    supabase
      .from("divergences")
      .select(
        "id, stage, divergence_type, expected_qty, scanned_qty, diff_qty, reason, photo_url, resolved, resolution_note, products(client_sku, name)"
      )
      .eq("load_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("products")
      .select("id, client_sku, name")
      .eq("client_id", load.client_id)
      .order("name"),
  ]);

  const operators = new Set<string>();
  for (const s of scans ?? []) {
    const prof = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    if (prof?.full_name) operators.add(prof.full_name);
  }

  const expectedRecords: ExpectedItemRecord[] = (expected ?? []).map((item) => {
    const prod = Array.isArray(item.products) ? item.products[0] : item.products;
    return {
      product_id: item.product_id,
      client_sku: prod?.client_sku ?? "",
      product_name: prod?.name ?? "Produto",
      pallet_code: item.pallet_code,
      expected_qty: item.expected_qty,
    };
  });

  const scanRecords: ScanEventRecord[] = (scans ?? []).map((s) => {
    const prod = Array.isArray(s.products) ? s.products[0] : s.products;
    return {
      product_id: s.product_id,
      client_sku: prod?.client_sku ?? null,
      product_name: prod?.name ?? null,
      stage: s.stage as ScanStage,
      pallet_code: s.pallet_code,
      qty: s.qty,
      scan_mode: (s.scan_mode as ScanMode) ?? "box",
      status: s.status,
    };
  });

  const reconciliation = reconcileLoad(expectedRecords, scanRecords);
  const clientInfo = Array.isArray(load.clients) ? load.clients[0] : load.clients;
  const statusBadge = STATUS_BADGES[load.status] ?? {
    label: load.status,
    classes: "bg-[#F5F5F4] text-[#1C1917] border-[#D6D3D1]",
  };

  let manifestSignedUrl: string | null = null;
  if (load.manifest_photo_url) {
    const { data: signed } = await supabase.storage
      .from("manifest-photos")
      .createSignedUrl(load.manifest_photo_url, 3600);
    manifestSignedUrl = signed?.signedUrl ?? null;
  }

  const isOriginPhase =
    load.status === "draft" ||
    load.status === "origin_checking" ||
    highlightPaperCheck;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Cabeçalho da Carga */}
      <div className="flex items-start justify-between gap-4 border-b border-[#E7E5E4] pb-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917]"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              {clientInfo?.code && (
                <span className="px-2 py-0.5 text-xs font-mono font-bold bg-[#F5F5F4] border border-[#D6D3D1] rounded-sm text-[#0F172A]">
                  {clientInfo.code}
                </span>
              )}
              <h1 className="font-mono text-xl font-bold text-[#1C1917]">
                Carga {load.load_code}
              </h1>
              <span
                className={`px-2.5 py-0.5 text-xs font-semibold rounded-sm border ${statusBadge.classes}`}
              >
                {statusBadge.label}
              </span>
            </div>
            <p className="text-xs text-[#57534E] mt-1">
              {load.origin_name} → <strong>{load.destination_name}</strong>
              {load.vehicle_plate ? ` • Placa ${load.vehicle_plate}` : ""}
              {load.driver_name ? ` • Motorista ${load.driver_name}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/loads/${load.id}/scan?stage=origin`}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#F5F5F4] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded-md"
          >
            <ScanBarcode className="w-4 h-4 text-[#0F172A]" />
            Bipar na Origem
          </Link>
          <Link
            href={`/loads/${load.id}/scan?stage=destination`}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold rounded-md shadow-sm"
          >
            <ScanBarcode className="w-4 h-4" />
            Conferir Chegada (Destino)
          </Link>
          {manifestSignedUrl && (
            <a
              href={manifestSignedUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#0D9488] hover:underline"
            >
              Foto do Papel
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Auditoria de Operadores e Modalidades de Conferência (US-17) */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#57534E] bg-white border border-[#E7E5E4] rounded-lg px-4 py-3 shadow-subtle">
        <span>
          Operadores:{" "}
          <strong className="text-[#1C1917]">
            {operators.size > 0
              ? Array.from(operators).join(", ")
              : "Aguardando leituras"}
          </strong>
        </span>
        {reconciliation.totalDestinationBoxes > 0 && (
          <>
            <span className="text-[#D6D3D1]">|</span>
            <span>
              Auditoria da Descarga:{" "}
              <strong className="font-mono text-[#1C1917]">
                {reconciliation.destAuditTotals.box} cx bipadas
              </strong>{" "}
              •{" "}
              <strong className="font-mono text-[#0D9488]">
                {reconciliation.destAuditTotals.pallet_bulk} cx por palete
              </strong>{" "}
              •{" "}
              <strong className="font-mono text-[#059669]">
                {reconciliation.destAuditTotals.visual_ok} cx por OK Visual
              </strong>
            </span>
          </>
        )}
      </div>

      {/* Se estiver na fase de Origem ou clicou em Relatório x Papel, destaca o Relatório da Origem no topo! */}
      {isOriginPhase && (
        <OriginPaperReportPanel
          loadId={load.id}
          rows={reconciliation.rows}
          totalOriginBoxes={reconciliation.totalOriginBoxes}
          palletCount={reconciliation.palletGroups.length}
          catalogProducts={clientProducts ?? []}
          highlightPaperCheck={highlightPaperCheck}
        />
      )}

      {/* MAPA DE PALETES DA CARGA — ONDE ESTÁ CADA CAIXA (US-18) */}
      {reconciliation.palletGroups.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#57534E] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[#0D9488]" />
              Mapa de Paletes Carregados ({reconciliation.palletGroups.length} paletes)
            </h2>
            <span className="text-xs text-[#78716C]">
              Localize rapidamente qualquer caixa solta em paletes mistos
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {reconciliation.palletGroups.map((pg) => (
              <div
                key={pg.pallet_code}
                className="bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle space-y-2.5"
              >
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-[#0F172A]">
                    <MapPin className="w-4 h-4 text-[#0D9488]" />
                    Palete {pg.pallet_code}
                  </span>
                  <span className="px-2 py-0.5 text-xs font-mono font-bold bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4] rounded-sm">
                    {pg.total_boxes} cx
                  </span>
                </div>
                <ul className="space-y-1.5 text-xs">
                  {pg.items.map((it) => (
                    <li
                      key={it.product_id}
                      className="flex items-start justify-between gap-2"
                    >
                      <span className="text-[#1C1917] leading-snug">
                        <span className="font-mono text-[#57534E] mr-1">
                          [{it.client_sku}]
                        </span>
                        {it.product_name}
                      </span>
                      <span className="font-mono font-bold text-[#0F172A] shrink-0">
                        {it.qty} cx
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TABELA COMPARATIVA CONSOLIDADA: PAPEL x ORIGEM x DESTINO */}
      <section className="bg-white border border-[#E7E5E4] rounded-lg overflow-hidden shadow-subtle">
        <div className="px-4 py-3 bg-[#F5F5F4] border-b border-[#E7E5E4] flex items-center justify-between flex-wrap gap-2">
          <h2 className="text-sm font-bold text-[#1C1917]">
            Relatório Consolidado por Produto (Papel × Origem × Destino)
          </h2>
          <span className="text-xs text-[#57534E]">
            Total Embarcado: <strong className="font-mono">{reconciliation.totalOriginBoxes} cx</strong> •
            Total Conferido Destino:{" "}
            <strong className="font-mono">{reconciliation.totalDestinationBoxes} cx</strong>
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[#57534E] bg-[#FAFAF9] border-b border-[#E7E5E4]">
              <tr>
                <th className="px-4 py-2.5">SKU / Produto & Paletes</th>
                <th className="px-4 py-2.5 text-right">Papel Cliente</th>
                <th className="px-4 py-2.5 text-right">Bipado Origem</th>
                <th className="px-4 py-2.5 text-right">Conferido Destino</th>
                <th className="px-4 py-2.5 text-right">Saldo Chegada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E7E5E4]">
              {reconciliation.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-6 text-center text-[#57534E] text-xs"
                  >
                    Nenhuma caixa bipada nesta carga ainda.
                  </td>
                </tr>
              ) : (
                reconciliation.rows.map((row) => (
                  <tr key={row.product_id}>
                    <td className="px-4 py-3 space-y-1">
                      <div>
                        <span className="font-mono text-xs text-[#57534E] mr-2">
                          [{row.client_sku}]
                        </span>
                        <span className="font-semibold text-[#1C1917]">
                          {row.product_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {row.origin_pallets.map((p) => (
                          <span
                            key={p.pallet_code}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-mono font-semibold bg-[#F0FDFA] text-[#0D9488] border border-[#99F6E4] rounded-sm"
                          >
                            📍 {p.pallet_code}: {p.qty} cx
                          </span>
                        ))}
                        {row.dest_modes.visual_ok > 0 && (
                          <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm">
                            OK Visual: {row.dest_modes.visual_ok} cx
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {reconciliation.hasExpectedList ? row.expected_qty : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {row.origin_qty}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold">
                      {row.destination_qty}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-bold ${
                        row.destination_diff === 0
                          ? "text-[#059669]"
                          : row.destination_diff < 0
                          ? "text-[#DC2626]"
                          : "text-[#D97706]"
                      }`}
                    >
                      {row.destination_diff > 0
                        ? `+${row.destination_diff}`
                        : row.destination_diff}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Painéis de Fechamento de Etapa */}
      {!isOriginPhase && (
        <OriginPaperReportPanel
          loadId={load.id}
          rows={reconciliation.rows}
          totalOriginBoxes={reconciliation.totalOriginBoxes}
          palletCount={reconciliation.palletGroups.length}
          catalogProducts={clientProducts ?? []}
          highlightPaperCheck={false}
        />
      )}

      <FinalizeDestinationPanel
        loadId={load.id}
        operatorName={profile?.full_name ?? user.email ?? "Operador"}
        rows={reconciliation.rows}
        destDiffCount={reconciliation.destinationDivergences.length}
      />

      {/* Histórico de Divergências (Origem e Destino) */}
      {divergences && divergences.length > 0 && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-[#B91C1C] font-semibold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span>Ocorrências & Divergências Registradas ({divergences.length})</span>
          </div>
          <div className="space-y-2.5">
            {await Promise.all(
              divergences.map(async (d) => {
                const prod = Array.isArray(d.products)
                  ? d.products[0]
                  : d.products;
                let photoSignedUrl: string | null = null;
                if (d.photo_url) {
                  const { data: signed } = await supabase.storage
                    .from("divergence-photos")
                    .createSignedUrl(d.photo_url, 3600);
                  photoSignedUrl = signed?.signedUrl ?? null;
                }

                return (
                  <div
                    key={d.id}
                    className={`p-3 rounded-md border text-xs ${
                      d.resolved
                        ? "bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]"
                        : "bg-white border-[#FCA5A5] text-[#991B1B]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div className="font-mono">
                        <span className="uppercase font-bold mr-2">
                          [{d.stage === "origin" ? "Origem × Papel" : "Descarga Destino"}]
                        </span>
                        [{prod?.client_sku ?? "-"}] {prod?.name ?? "Item"} —
                        Referência: {d.expected_qty} | Contado: {d.scanned_qty} (Dif:{" "}
                        {d.diff_qty > 0 ? `+${d.diff_qty}` : d.diff_qty})
                      </div>
                      {photoSignedUrl && (
                        <a
                          href={photoSignedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 underline font-semibold"
                        >
                          Ver Foto
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <p className="mt-1">Motivo: {d.reason}</p>
                    {d.resolved ? (
                      <p className="mt-1 inline-flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Resolvida: {d.resolution_note}
                      </p>
                    ) : (
                      isSupervisor && (
                        <ResolveDivergenceButton
                          loadId={load.id}
                          divergenceId={d.id}
                        />
                      )
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
