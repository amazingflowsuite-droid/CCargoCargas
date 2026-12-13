import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import {
  buildStageScanSummary,
  type ExpectedItemRecord,
  type ScanEventRecord,
} from "@/lib/reconciliation";
import type { ScanStage } from "@/lib/types";
import { ArrowLeft } from "lucide-react";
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

  const { data: load } = await supabase
    .from("loads")
    .select("id, client_id, load_code, destination_name")
    .eq("id", id)
    .single();

  if (!load) {
    notFound();
  }

  const [{ data: expected }, { data: scans }, { data: clientProducts }] =
    await Promise.all([
      supabase
        .from("load_expected_items")
        .select("product_id, pallet_code, expected_qty, products(client_sku, name)")
        .eq("load_id", id),
      supabase
        .from("scan_events")
        .select("product_id, stage, pallet_code, qty, status, products(client_sku, name)")
        .eq("load_id", id)
        .eq("stage", stage)
        .neq("status", "reverted"),
      supabase
        .from("products")
        .select("id, client_sku, name")
        .eq("client_id", load.client_id)
        .order("name"),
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
      status: s.status,
    };
  });

  const items = buildStageScanSummary(expectedRecords, scanRecords, stage);

  return (
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 py-3 sticky top-0 z-10">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href={`/loads/${load.id}`}
              className="p-2 rounded-md bg-slate-800 hover:bg-slate-700"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="font-mono text-base font-bold">{load.load_code}</h1>
              <p className="text-xs text-slate-300">
                {stage === "origin"
                  ? "Conferência na Origem"
                  : "Conferência na Descarga"}
              </p>
            </div>
          </div>
          <Link
            href={`/loads/${load.id}`}
            className="px-3 py-1.5 text-xs font-semibold bg-ccargo-accent rounded-md"
          >
            Resumo
          </Link>
        </div>
      </header>

      <main className="max-w-2xl mx-auto p-4">
        <ScannerClient
          loadId={load.id}
          clientId={load.client_id}
          destinationName={load.destination_name}
          stage={stage}
          items={items}
          catalogProducts={clientProducts ?? []}
        />
      </main>
    </div>
  );
}
