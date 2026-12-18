import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import {
  canScanStage,
  deriveLoadPresentation,
} from "@/lib/load-state-machine";
import type { LoadStatus, ScanMode, ScanStage } from "@/lib/types";
import {
  ArrowLeft,
  ScanBarcode,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
  Layers,
  MapPin,
  Clock,
  FileText,
} from "lucide-react";
import {
  OriginPaperReportPanel,
  FinalizeDestinationPanel,
  ResolveDivergenceButton,
  LoadGovernancePanel,
} from "./LoadStageActions";

function formatDateTimeSP(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      dateStyle: "short",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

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
      .select("full_name, role, active, approval_status")
      .eq("id", user.id)
      .single(),
    supabase
      .from("loads")
      .select(
        "id, client_id, load_code, origin_name, destination_name, vehicle_plate, driver_name, status, manifest_photo_url, dispatched_at, received_at, cancelled_at, cancel_reason, paper_checked_at, paper_shortcut_used, no_paper_exception, no_paper_authorized_name, no_paper_reason, pallet_seals, origin_notes, receiving_notes, created_at, clients(name, code)"
      )
      .eq("id", id)
      .single(),
  ]);

  if (!load) {
    notFound();
  }

  const loadStatus = load.status as LoadStatus;
  const isSupervisor =
    profile?.role === "admin" || profile?.role === "supervisor";

  const [
    { data: expected },
    { data: scans },
    { data: divergences },
    { data: clientProducts },
    { data: auditLogs },
  ] = await Promise.all([
    supabase
      .from("load_expected_items")
      .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
      .eq("load_id", id),
    supabase
      .from("scan_events")
      .select(
        "product_id, stage, pallet_code, qty, scan_mode, status, products(client_sku, name, pending_review), profiles(full_name)"
      )
      .eq("load_id", id)
      .neq("status", "reverted"),
    supabase
      .from("divergences")
      .select(
        "id, stage, divergence_type, expected_qty, scanned_qty, diff_qty, reason, photo_url, resolved, triage_status, resolution_note, created_at, resolved_at, products(client_sku, name), reporter:profiles!divergences_reported_by_fkey(full_name), resolver:profiles!divergences_resolved_by_fkey(full_name)"
      )
      .eq("load_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("products")
      .select("id, client_sku, name")
      .eq("client_id", load.client_id)
      .eq("active", true)
      .order("name"),
    supabase
      .from("load_audit_logs")
      .select("id, actor_name, event_type, description, reason, created_at")
      .eq("load_id", id)
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const operators = new Set<string>();
  const pendingReviewProducts = new Set<string>();
  for (const s of scans ?? []) {
    const prof = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    if (prof?.full_name) operators.add(prof.full_name);
    const prod = Array.isArray(s.products) ? s.products[0] : s.products;
    if (
      prod &&
      "pending_review" in prod &&
      prod.pending_review &&
      s.product_id
    ) {
      pendingReviewProducts.add(s.product_id);
    }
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
  const totalExpectedBoxes = reconciliation.rows.reduce(
    (acc, r) => acc + r.expected_qty,
    0
  );
  const clientInfo = Array.isArray(load.clients)
    ? load.clients[0]
    : load.clients;
  const openDivergencesCount = (divergences ?? []).filter(
    (d) => !d.resolved
  ).length;
  const resolvedDivergencesCount = (divergences ?? []).filter(
    (d) => d.resolved
  ).length;
  const presentation = deriveLoadPresentation({
    status: loadStatus,
    hasExpectedList: reconciliation.hasExpectedList,
    originDivergencesCount: reconciliation.originDivergences.length,
    destinationDivergencesCount: reconciliation.destinationDivergences.length,
    openDivergencesCount,
    resolvedDivergencesCount,
    noPaperException: Boolean(load.no_paper_exception),
    paperShortcutUsed: Boolean(load.paper_shortcut_used),
  });
  const statusLabel = presentation.label;
  const statusClass = presentation.badgeClass;

  let manifestSignedUrl: string | null = null;
  if (load.manifest_photo_url) {
    const { data: signed } = await supabase.storage
      .from("manifest-photos")
      .createSignedUrl(load.manifest_photo_url, 3600);
    manifestSignedUrl = signed?.signedUrl ?? null;
  }

  const canScanOrigin = canScanStage(loadStatus, "origin").allowed;
  const canScanDest = canScanStage(loadStatus, "destination").allowed;
  const isOriginPhase =
    loadStatus === "draft" || loadStatus === "origin_checking";
  const isDestPhase =
    loadStatus === "in_transit" || loadStatus === "dest_checking";

  const palletSeals = (load.pallet_seals as Record<string, string> | null) ?? {};

  const shareLines = [
    `*CCargo Conferência — Carga ${load.load_code}*`,
    `Cliente: ${clientInfo?.code ?? ""} ${clientInfo?.name ?? ""}`,
    `Rota: ${load.origin_name} → ${load.destination_name}`,
    `Status: ${statusLabel}`,
    `Papel: ${totalExpectedBoxes} cx | Origem: ${reconciliation.totalOriginBoxes} cx | Destino: ${reconciliation.totalDestinationBoxes} cx`,
  ];
  if (divergences && divergences.length > 0) {
    shareLines.push(`Divergências (${divergences.length}):`);
    for (const d of divergences.slice(0, 5)) {
      const prod = Array.isArray(d.products) ? d.products[0] : d.products;
      shareLines.push(
        `- [${prod?.client_sku ?? "-"}] Dif: ${
          d.diff_qty > 0 ? `+${d.diff_qty}` : d.diff_qty
        } (${d.reason})`
      );
    }
  }
  const shareSummaryText = shareLines.join("\n");

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Cabeçalho da Carga */}
      <div className="flex items-start justify-between gap-4 border-b border-[#E7E5E4] pb-4 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            aria-label="Voltar ao painel"
            className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917] print:hidden"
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
                className={`px-2.5 py-0.5 text-xs font-semibold rounded-sm border ${statusClass}`}
              >
                {statusLabel}
              </span>
            </div>
            <p className="text-xs text-[#57534E] mt-1">
              {load.origin_name} → <strong>{load.destination_name}</strong>
              {load.vehicle_plate ? ` • Placa ${load.vehicle_plate}` : ""}
              {load.driver_name ? ` • Motorista ${load.driver_name}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {canScanOrigin && (
            <Link
              href={`/loads/${load.id}/scan?stage=origin`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold rounded-md"
            >
              <ScanBarcode className="w-4 h-4 text-[#0D9488]" />
              Bipar na Origem
            </Link>
          )}
          {canScanDest && (
            <Link
              href={`/loads/${load.id}/scan?stage=destination`}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold rounded-md shadow-sm"
            >
              <ScanBarcode className="w-4 h-4" />
              Conferir Chegada (Destino)
            </Link>
          )}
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

      {loadStatus === "cancelled" && (
        <div className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
          <strong>Carga Cancelada</strong> em {formatDateTimeSP(load.cancelled_at)}.
          Motivo: {load.cancel_reason || "Não informado"}.
        </div>
      )}

      {/* Governança: Compartilhar, Editar, Reabrir, Cancelar, Excluir */}
      <LoadGovernancePanel
        loadId={load.id}
        loadCode={load.load_code}
        clientCode={clientInfo?.code ?? ""}
        clientName={clientInfo?.name ?? ""}
        originName={load.origin_name}
        destinationName={load.destination_name}
        vehiclePlate={load.vehicle_plate ?? ""}
        driverName={load.driver_name ?? ""}
        status={loadStatus}
        role={profile?.role ?? null}
        totalExpected={totalExpectedBoxes}
        totalOrigin={reconciliation.totalOriginBoxes}
        totalDest={reconciliation.totalDestinationBoxes}
        shareSummaryText={shareSummaryText}
      />

      {/* Auditoria de Operadores e Modalidades */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-[#57534E] bg-white border border-[#E7E5E4] rounded-lg px-4 py-3 shadow-subtle">
        <span>
          Operadores:{" "}
          <strong className="text-[#1C1917]">
            {operators.size > 0
              ? Array.from(operators).join(", ")
              : "Aguardando leituras"}
          </strong>
        </span>
        {load.no_paper_exception ? (
          <>
            <span className="text-[#D6D3D1]">|</span>
            <span className="text-[#5B21B6]">
              Exceção sem papel autorizada por{" "}
              <strong>{load.no_paper_authorized_name || "Operador"}</strong>
              {load.no_paper_reason ? ` (${load.no_paper_reason})` : ""}
            </span>
          </>
        ) : (
          load.paper_checked_at && (
            <>
              <span className="text-[#D6D3D1]">|</span>
              <span>
                Papel conferido em{" "}
                <strong className="text-[#1C1917]">
                  {formatDateTimeSP(load.paper_checked_at)}
                </strong>
              </span>
            </>
          )
        )}
        {reconciliation.totalDestinationBoxes > 0 && (
          <>
            <span className="text-[#D6D3D1]">|</span>
            <span>
              Descarga:{" "}
              <strong className="font-mono text-[#1C1917]">
                {reconciliation.destAuditTotals.box} bipadas
              </strong>{" "}
              •{" "}
              <strong className="font-mono text-[#0D9488]">
                {reconciliation.destAuditTotals.pallet_bulk} palete
              </strong>{" "}
              •{" "}
              <strong className="font-mono text-[#059669]">
                {reconciliation.destAuditTotals.visual_ok} OK Visual
              </strong>
            </span>
          </>
        )}
      </div>

      {/* Etapa 1: Conferência com Papel na Origem */}
      {isOriginPhase && (
        <OriginPaperReportPanel
          loadId={load.id}
          rows={reconciliation.rows}
          hasExpectedList={reconciliation.hasExpectedList}
          totalOriginBoxes={reconciliation.totalOriginBoxes}
          palletCount={reconciliation.palletGroups.length}
          catalogProducts={clientProducts ?? []}
          highlightPaperCheck={highlightPaperCheck}
        />
      )}

      {/* Etapa 2: Encerrar Conferência no Destino */}
      {isDestPhase && (
        <FinalizeDestinationPanel
          loadId={load.id}
          operatorName={profile?.full_name ?? user.email ?? "Operador"}
          rows={reconciliation.rows}
          totalDestBoxes={reconciliation.totalDestinationBoxes}
          destDiffCount={reconciliation.destinationDivergences.length}
        />
      )}

      {/* MAPA DE PALETES */}
      {reconciliation.palletGroups.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#57534E] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[#0D9488]" />
              Mapa de Paletes Carregados ({reconciliation.palletGroups.length}{" "}
              paletes)
            </h2>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {reconciliation.palletGroups.map((pg) => (
              <div
                key={pg.pallet_code}
                className="bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle space-y-2.5"
              >
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-2">
                  <div>
                    <span className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-[#0F172A]">
                      <MapPin className="w-4 h-4 text-[#0D9488]" />
                      Palete {pg.pallet_code}
                    </span>
                    {palletSeals[pg.pallet_code] && (
                      <div className="text-[11px] font-mono text-[#57534E]">
                        Lacre: {palletSeals[pg.pallet_code]}
                      </div>
                    )}
                  </div>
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
            Relatório Consolidado (Papel × Origem × Destino)
          </h2>
          <span className="text-xs text-[#57534E]">
            Papel:{" "}
            <strong className="font-mono">
              {totalExpectedBoxes} cx
            </strong>{" "}
            • Origem:{" "}
            <strong className="font-mono">
              {reconciliation.totalOriginBoxes} cx
            </strong>{" "}
            • Destino:{" "}
            <strong className="font-mono">
              {reconciliation.totalDestinationBoxes} cx
            </strong>
          </span>
        </div>

        {/* Cartões responsivos no celular (4.3: evita espremer Saldo) */}
        <div className="sm:hidden divide-y divide-[#E7E5E4]">
          {reconciliation.rows.length === 0 ? (
            <p className="p-4 text-center text-xs text-[#57534E]">
              Nenhuma caixa bipada nesta carga ainda.
            </p>
          ) : (
            reconciliation.rows.map((row) => {
              const originMismatch =
                reconciliation.hasExpectedList && row.origin_diff !== 0;
              return (
                <div key={row.product_id} className="p-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="font-mono text-[11px] text-[#57534E]">
                        [{row.client_sku}]
                      </span>
                      <div className="text-xs font-semibold text-[#1C1917]">
                        {row.product_name}
                      </div>
                      {pendingReviewProducts.has(row.product_id) && (
                        <span className="inline-block mt-1 px-1.5 py-0.5 text-[10px] font-semibold bg-[#FEF3C7] text-[#92400E] rounded">
                          Cadastrado na bipagem (revisar)
                        </span>
                      )}
                    </div>
                    <span
                      className={`font-mono text-sm font-bold shrink-0 ${
                        row.destination_diff === 0 && !originMismatch
                          ? "text-[#059669]"
                          : "text-[#DC2626]"
                      }`}
                    >
                      Saldo:{" "}
                      {row.destination_diff > 0
                        ? `+${row.destination_diff}`
                        : row.destination_diff}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center bg-[#FAFAF9] p-2 rounded border border-[#E7E5E4] text-[11px]">
                    <div>
                      <div className="text-[#78716C]">Papel</div>
                      <div className="font-mono font-bold">
                        {reconciliation.hasExpectedList ? row.expected_qty : "—"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#78716C]">Origem</div>
                      <div className="font-mono font-bold">{row.origin_qty}</div>
                    </div>
                    <div>
                      <div className="text-[#78716C]">Destino</div>
                      <div className="font-mono font-bold">
                        {row.destination_qty}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Tabela desktop/tablet */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[#57534E] bg-[#FAFAF9] border-b border-[#E7E5E4]">
              <tr>
                <th className="px-4 py-2.5">SKU / Produto & Paletes</th>
                <th className="px-4 py-2.5 text-right">Esperado (Papel)</th>
                <th className="px-4 py-2.5 text-right">Bipado Origem</th>
                <th className="px-4 py-2.5 text-right">Bipado Destino</th>
                <th className="px-4 py-2.5 text-right">Saldo (Coleta / Desc.)</th>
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
                reconciliation.rows.map((row) => {
                  const originMismatch =
                    reconciliation.hasExpectedList && row.origin_diff !== 0;
                  return (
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
                              {p.pallet_code}: {p.qty} cx
                            </span>
                          ))}
                          {row.dest_modes.visual_ok > 0 && (
                            <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm">
                              OK Visual: {row.dest_modes.visual_ok} cx
                            </span>
                          )}
                          {pendingReviewProducts.has(row.product_id) && (
                            <span className="px-1.5 py-0.5 text-[11px] font-semibold bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A] rounded-sm">
                              Cadastro na bipagem (pendente revisão)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {reconciliation.hasExpectedList
                          ? row.expected_qty
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {row.origin_qty}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">
                        {row.destination_qty}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs space-y-0.5">
                        {originMismatch && (
                          <div className="font-bold text-[#D97706]">
                            Coleta:{" "}
                            {row.origin_diff > 0
                              ? `+${row.origin_diff}`
                              : row.origin_diff}
                          </div>
                        )}
                        <div
                          className={`font-bold ${
                            row.destination_diff === 0
                              ? "text-[#059669]"
                              : row.destination_diff < 0
                              ? "text-[#DC2626]"
                              : "text-[#D97706]"
                          }`}
                        >
                          Descarga:{" "}
                          {row.destination_diff > 0
                            ? `+${row.destination_diff}`
                            : row.destination_diff}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Histórico de Divergências (Origem e Destino) com Autor, Data/Hora e Tratativa */}
      {divergences && divergences.length > 0 && (
        <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 space-y-3">
          <div className="flex items-center gap-2 text-[#B91C1C] font-semibold text-sm">
            <AlertTriangle className="w-4 h-4" />
            <span>
              Ocorrências & Divergências Registradas ({divergences.length})
            </span>
          </div>
          <div className="space-y-2.5">
            {await Promise.all(
              divergences.map(async (d) => {
                const prod = Array.isArray(d.products)
                  ? d.products[0]
                  : d.products;
                const reporter = Array.isArray(d.reporter)
                  ? d.reporter[0]
                  : d.reporter;
                const resolver = Array.isArray(d.resolver)
                  ? d.resolver[0]
                  : d.resolver;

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
                          [
                          {d.stage === "origin"
                            ? "Coleta / Papel"
                            : "Descarga Destino"}
                          ]
                        </span>
                        [{prod?.client_sku ?? "-"}] {prod?.name ?? "Item"} — Ref:{" "}
                        {d.expected_qty} | Contado: {d.scanned_qty} (Dif:{" "}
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
                    <p className="mt-1 font-medium">
                      Justificativa: {d.reason}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-80">
                      Registrado por {reporter?.full_name ?? "Operador"} em{" "}
                      {formatDateTimeSP(d.created_at)}
                      {d.triage_status === "in_progress" &&
                        !d.resolved &&
                        " • Status: Em tratativa"}
                    </p>
                    {d.resolved ? (
                      <p className="mt-1 inline-flex items-center gap-1 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Resolvida por {resolver?.full_name ?? "Supervisão"} em{" "}
                        {formatDateTimeSP(d.resolved_at)}: {d.resolution_note}
                      </p>
                    ) : (
                      isSupervisor && (
                        <ResolveDivergenceButton
                          loadId={load.id}
                          divergenceId={d.id}
                          currentStatus={d.triage_status}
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

      {/* Observações registradas na Coleta e na Descarga (US-V2-05) */}
      {(load.origin_notes || load.receiving_notes) && (
        <section className="bg-[#FAFAF9] border border-[#E7E5E4] rounded-lg p-4 space-y-2 text-xs">
          <h2 className="font-bold uppercase tracking-wider text-[#57534E]">
            Observações Registradas
          </h2>
          {load.origin_notes && (
            <p className="text-[#1C1917]">
              <strong>Coleta (Origem):</strong> {load.origin_notes}
            </p>
          )}
          {load.receiving_notes && (
            <p className="text-[#1C1917]">
              <strong>Descarga (Destino):</strong> {load.receiving_notes}
            </p>
          )}
        </section>
      )}

      {/* Trilha de Auditoria Completa (3.3) */}
      <section className="bg-white border border-[#E7E5E4] rounded-lg p-4 space-y-3 shadow-subtle">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#57534E]">
          <FileText className="w-4 h-4 text-[#0D9488]" />
          <span>Trilha de Auditoria da Carga (America/Sao_Paulo)</span>
        </div>
        {!auditLogs || auditLogs.length === 0 ? (
          <p className="text-xs text-[#78716C]">
            Nenhum evento de auditoria registrado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-[#E7E5E4] text-xs">
            {auditLogs.map((log) => (
              <li
                key={log.id}
                className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <div>
                  <span className="font-semibold text-[#1C1917]">
                    {log.description}
                  </span>
                  {log.reason && (
                    <span className="block text-[#57534E]">
                      Motivo/Obs: {log.reason}
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-[#78716C] shrink-0 flex items-center gap-1.5">
                  <Clock className="w-3 h-3" />
                  <span>{log.actor_name}</span>
                  <span>•</span>
                  <span className="font-mono">
                    {formatDateTimeSP(log.created_at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
