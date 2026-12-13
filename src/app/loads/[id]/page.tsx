import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  reconcileLoad,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { ScanStage } from "@/lib/types";
import {
  ArrowLeft,
  ScanBarcode,
  AlertTriangle,
  ExternalLink,
  CheckCircle2,
} from "lucide-react";
import {
  FinalizeOriginPanel,
  FinalizeDestinationPanel,
  ResolveDivergenceButton,
} from "./LoadStageActions";

const STATUS_LABELS: Record<string, string> = {
  draft: "Rascunho",
  origin_checking: "Conferindo Origem",
  in_transit: "Em Trânsito",
  dest_checking: "Conferindo Descarga",
  completed: "Concluída (OK)",
  divergent: "Com Divergência",
};

export default async function LoadDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: profile }, { data: load }] = await Promise.all([
    supabase.from("profiles").select("role").eq("id", user.id).single(),
    supabase
      .from("loads")
      .select(
        "id, load_code, origin_name, destination_name, vehicle_plate, driver_name, status, manifest_photo_url, dispatched_at, received_at, clients(name, code)"
      )
      .eq("id", id)
      .single(),
  ]);

  if (!load) {
    notFound();
  }

  const isSupervisor =
    profile?.role === "admin" || profile?.role === "supervisor";

  const [{ data: expected }, { data: scans }, { data: divergences }] =
    await Promise.all([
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
    ]);

  const operators = new Set<string>();
  let bulkPalletCount = 0;

  for (const s of scans ?? []) {
    const prof = Array.isArray(s.profiles) ? s.profiles[0] : s.profiles;
    if (prof?.full_name) operators.add(prof.full_name);
    if (s.scan_mode === "pallet_bulk") bulkPalletCount++;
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
      status: s.status,
    };
  });

  const reconciliation = reconcileLoad(expectedRecords, scanRecords);
  const clientInfo = Array.isArray(load.clients) ? load.clients[0] : load.clients;

  // Signed URL for Pallet List photo if available
  let manifestSignedUrl: string | null = null;
  if (load.manifest_photo_url) {
    const { data: signed } = await supabase.storage
      .from("manifest-photos")
      .createSignedUrl(load.manifest_photo_url, 3600);
    manifestSignedUrl = signed?.signedUrl ?? null;
  }

  return (
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 sm:px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard"
              className="p-2 rounded-md bg-slate-800 hover:bg-slate-700"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="font-mono text-lg font-bold">
                {load.load_code} {clientInfo?.code ? `(${clientInfo.code})` : ""}
              </h1>
              <p className="text-xs text-slate-300">
                {load.origin_name} → {load.destination_name}
                {load.vehicle_plate ? ` • Placa ${load.vehicle_plate}` : ""}
              </p>
            </div>
          </div>
          <span className="px-3 py-1 text-xs font-semibold rounded-sm bg-slate-800 border border-slate-700">
            {STATUS_LABELS[load.status] ?? load.status}
          </span>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-3">
            <Link
              href={`/loads/${load.id}/scan?stage=origin`}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white text-sm font-semibold rounded-md"
            >
              <ScanBarcode className="w-4 h-4" />
              Bipar na Origem
            </Link>

            <Link
              href={`/loads/${load.id}/scan?stage=destination`}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white text-sm font-semibold rounded-md shadow-accent-glow"
            >
              <ScanBarcode className="w-4 h-4" />
              Bipar na Descarga (Destino)
            </Link>
          </div>

          {manifestSignedUrl && (
            <a
              href={manifestSignedUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-ccargo-accent hover:underline"
            >
              Ver Foto da Pallet List
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {(operators.size > 0 || bulkPalletCount > 0) && (
          <div className="text-xs text-ccargo-text-secondary flex flex-wrap gap-4">
            {operators.size > 0 && (
              <span>
                Responsáveis pelas bipagens:{" "}
                <strong>{Array.from(operators).join(", ")}</strong>
              </span>
            )}
            {bulkPalletCount > 0 && (
              <span>
                Confirmações por palete fechado: <strong>{bulkPalletCount}</strong>
              </span>
            )}
          </div>
        )}

        {/* Comparison Table: Previsto x Origem x Destino */}
        <section className="bg-white border border-ccargo-border-subtle rounded-lg overflow-hidden shadow-subtle">
          <div className="px-4 py-3 bg-ccargo-surface border-b border-ccargo-border-subtle flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-sm font-semibold text-ccargo-primary">
              Comparativo: Previsto × Embarcado (Origem) × Recebido (Destino)
            </h2>
            <span className="text-xs text-ccargo-text-secondary">
              Referência da descarga:{" "}
              <strong>
                {reconciliation.hasOriginCheck
                  ? "Embarcado na Origem"
                  : "Lista Prevista"}
              </strong>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-ccargo-text-secondary bg-ccargo-bg border-b border-ccargo-border-subtle">
                <tr>
                  <th className="px-4 py-2.5">SKU / Produto</th>
                  <th className="px-4 py-2.5 text-right">Previsto</th>
                  <th className="px-4 py-2.5 text-right">Origem</th>
                  <th className="px-4 py-2.5 text-right">Destino</th>
                  <th className="px-4 py-2.5 text-right">Dif. Descarga</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ccargo-border-subtle">
                {reconciliation.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-6 text-center text-ccargo-text-secondary text-xs"
                    >
                      Nenhum item previsto ou bipado nesta carga ainda.
                    </td>
                  </tr>
                ) : (
                  reconciliation.rows.map((row) => (
                    <tr key={row.product_id}>
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs text-ccargo-text-secondary mr-2">
                          [{row.client_sku}]
                        </span>
                        <span className="font-medium text-ccargo-text-primary">
                          {row.product_name}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        {reconciliation.hasExpectedList ? row.expected_qty : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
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

        {/* Stage Finalization Panels (US-10 & US-11) */}
        <div className="grid gap-4">
          <FinalizeOriginPanel
            loadId={load.id}
            originDiffCount={reconciliation.originDivergences.length}
          />
          <FinalizeDestinationPanel
            loadId={load.id}
            destDiffCount={reconciliation.destinationDivergences.length}
          />
        </div>

        {/* Recorded Divergences & Supervisor Resolution (US-11 & US-12) */}
        {divergences && divergences.length > 0 && (
          <section className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-4 space-y-3">
            <div className="flex items-center gap-2 text-[#B91C1C] font-semibold text-sm">
              <AlertTriangle className="w-4 h-4" />
              <span>Histórico de Divergências ({divergences.length})</span>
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
                            [{d.stage === "origin" ? "Origem" : "Descarga"}]
                          </span>
                          [{prod?.client_sku ?? "-"}] {prod?.name ?? "Item"} —
                          Esperado: {d.expected_qty} | Lido: {d.scanned_qty} (Dif:{" "}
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
      </main>
    </div>
  );
}
