import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  buildStageScanSummary,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { LoadStatus, ScanMode, ScanStage } from "@/lib/types";
import {
  canScanStage,
  isSupervisorRole,
  LOAD_STATUS_LABELS,
} from "@/lib/load-state-machine";
import { ArrowLeft, FileSpreadsheet, Lock } from "lucide-react";
import { ScannerClient } from "./ScannerClient";

export default async function LoadScanPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ stage?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const stage: ScanStage = sp.stage === "destination" ? "destination" : "origin";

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
        "id, client_id, load_code, status, origin_name, destination_name, clients(code, name)"
      )
      .eq("id", id)
      .single(),
  ]);

  if (!load) {
    notFound();
  }

  const loadStatus = load.status as LoadStatus;
  const stageCheck = canScanStage(loadStatus, stage);
  if (!stageCheck.allowed) {
    return (
      <div className="max-w-lg mx-auto my-8 bg-white border border-[#FECACA] rounded-lg p-6 shadow-subtle space-y-4">
        <div className="flex items-center gap-2.5 text-[#B91C1C]">
          <Lock className="w-5 h-5 shrink-0" />
          <h1 className="font-serif text-lg font-bold">
            Bipagem Bloqueada nesta Etapa
          </h1>
        </div>
        <p className="text-sm text-[#57534E]">
          Status atual da carga <strong>{load.load_code}</strong>:{" "}
          <span className="font-semibold text-[#1C1917]">
            {LOAD_STATUS_LABELS[loadStatus] ?? loadStatus}
          </span>
          .
        </p>
        <p className="text-sm text-[#991B1B] bg-[#FEF2F2] p-3 rounded border border-[#FECACA]">
          {stageCheck.reason}
        </p>
        <Link
          href={`/loads/${load.id}`}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0F172A] text-white text-xs font-semibold rounded-md"
        >
          <ArrowLeft className="w-4 h-4" />
          Voltar ao Relatório da Carga
        </Link>
      </div>
    );
  }

  // Important: fetch ALL non-reverted scan_events for this load so Destination
  // automatically inherits Origin's scanned items & pallet locations!
  const [
    { data: expected },
    { data: scans },
    { data: clientProducts },
    { count: openDivCount },
  ] = await Promise.all([
    supabase
      .from("load_expected_items")
      .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
      .eq("load_id", id),
    supabase
      .from("scan_events")
      .select(
        "id, raw_barcode, product_id, stage, pallet_code, qty, scan_mode, status, products(client_sku, name)"
      )
      .eq("load_id", id)
      .neq("status", "reverted")
      .order("scanned_at", { ascending: true }),
    supabase
      .from("products")
      .select("id, client_sku, name")
      .eq("client_id", load.client_id)
      .order("name"),
    supabase
      .from("divergences")
      .select("id", { count: "exact", head: true })
      .eq("load_id", id)
      .eq("resolved", false),
  ]);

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

  const stageScans = (scans ?? []).filter(
    (s) => s.stage === stage && s.status === "matched"
  );
  const lastStageScan =
    stageScans.length > 0
      ? {
          id: stageScans[stageScans.length - 1].id as string,
          raw_barcode: stageScans[stageScans.length - 1].raw_barcode as string,
          product_id:
            (stageScans[stageScans.length - 1].product_id as string | null) ??
            null,
        }
      : null;

  const items = buildStageScanSummary(expectedRecords, scanRecords, stage);

  // Extract existing origin pallets in chronological order so Origin operator
  // resumes on the latest pallet (or starts on P-01)
  const existingPallets = Array.from(
    new Set(
      scanRecords
        .filter((s) => s.stage === "origin" && Boolean(s.pallet_code))
        .map((s) => s.pallet_code!)
    )
  );

  const clientInfo = Array.isArray(load.clients) ? load.clients[0] : load.clients;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 border-b border-[#E7E5E4] pb-3 flex-wrap">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917]"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded-sm border ${
                  stage === "origin"
                    ? "bg-[#F0FDFA] text-[#0D9488] border-[#99F6E4]"
                    : "bg-[#F0F9FF] text-[#0369A1] border-[#BAE6FD]"
                }`}
              >
                {stage === "origin"
                  ? "Etapa 1 • Coleta na Origem"
                  : "Etapa 2 • Conferência no Destino"}
              </span>
              {clientInfo?.code && (
                <span className="font-mono text-xs font-bold text-[#57534E]">
                  {clientInfo.code}
                </span>
              )}
            </div>
            <h1 className="font-mono text-lg font-bold text-[#1C1917] mt-0.5">
              Carga {load.load_code}
            </h1>
          </div>
        </div>

        <Link
          href={
            stage === "origin"
              ? `/loads/${load.id}?conferencia=papel`
              : `/loads/${load.id}`
          }
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F172A] hover:bg-[#1E293B] text-white rounded-md shadow-sm"
        >
          <FileSpreadsheet className="w-4 h-4 text-[#0D9488]" />
          {stage === "origin"
            ? "Concluir & Conferir c/ Papel"
            : "Ver Relatório da Carga"}
        </Link>
      </div>

      <ScannerClient
        loadId={load.id}
        clientId={load.client_id}
        destinationName={load.destination_name}
        operatorName={profile?.full_name ?? user.email ?? "Operador"}
        stage={stage}
        items={items}
        existingPallets={existingPallets}
        catalogProducts={clientProducts ?? []}
        isSupervisor={isSupervisorRole(profile?.role)}
        hasExistingDivergence={
          loadStatus === "divergent" || (openDivCount ?? 0) > 0
        }
        initialLastEvent={lastStageScan}
      />
    </div>
  );
}
