"use server";

import { createClient } from "@/lib/supabase/server";

export interface SeparationLoadCandidate {
  load_id: string;
  load_code: string;
  origin_name: string;
  destination_name: string;
  status: string;
  baseline_qty: number;
  dest_scanned_qty: number;
  remaining_qty: number;
  pallets: Array<{ pallet_code: string; qty: number }>;
}

export interface SeparationProductMatch {
  product_id: string;
  client_code: string;
  client_name: string;
  client_sku: string;
  product_name: string;
  matched_barcode: string;
  open_loads: SeparationLoadCandidate[];
}

export async function lookupBoxForSeparationAction(
  rawBarcode: string,
  clientId?: string
): Promise<{ error?: string; matches?: SeparationProductMatch[] }> {
  const supabase = await createClient();
  const barcode = rawBarcode.trim();

  if (!barcode) {
    return { error: "Informe ou bipe um código de barras." };
  }

  let bcQuery = supabase
    .from("product_barcodes")
    .select(
      "barcode, product_id, client_id, products(id, client_sku, name), clients(code, name)"
    )
    .eq("barcode", barcode)
    .eq("pending_approval", false);

  if (clientId) {
    bcQuery = bcQuery.eq("client_id", clientId);
  }

  const { data: bcRows, error: bcError } = await bcQuery;
  if (bcError) {
    return { error: bcError.message };
  }

  if (!bcRows || bcRows.length === 0) {
    return { matches: [] };
  }

  const matches: SeparationProductMatch[] = [];

  for (const row of bcRows) {
    const prod = Array.isArray(row.products) ? row.products[0] : row.products;
    const client = Array.isArray(row.clients) ? row.clients[0] : row.clients;
    if (!prod) continue;

    const { data: activeLoads } = await supabase
      .from("loads")
      .select("id, load_code, origin_name, destination_name, status")
      .eq("client_id", row.client_id)
      .in("status", ["draft", "origin_checking", "in_transit", "dest_checking"])
      .order("created_at", { ascending: false });

    const openLoads: SeparationLoadCandidate[] = [];

    if (activeLoads && activeLoads.length > 0) {
      const loadIds = activeLoads.map((l) => l.id);

      const [{ data: expRows }, { data: scanRows }] = await Promise.all([
        supabase
          .from("load_expected_items")
          .select("load_id, pallet_code, expected_qty")
          .in("load_id", loadIds)
          .eq("product_id", prod.id),
        supabase
          .from("scan_events")
          .select("load_id, product_id, stage, pallet_code, qty")
          .in("load_id", loadIds)
          .neq("status", "reverted"),
      ]);

      for (const load of activeLoads) {
        const loadExp = (expRows ?? []).filter((e) => e.load_id === load.id);
        const expQty = loadExp.reduce((acc, e) => acc + e.expected_qty, 0);

        const loadScans = (scanRows ?? []).filter((s) => s.load_id === load.id);
        const hasOriginCheck = loadScans.some((s) => s.stage === "origin");

        const prodOriginScans = loadScans.filter(
          (s) => s.stage === "origin" && s.product_id === prod.id
        );
        const origQty = prodOriginScans.reduce((acc, s) => acc + s.qty, 0);

        const destQty = loadScans
          .filter((s) => s.stage === "destination" && s.product_id === prod.id)
          .reduce((acc, s) => acc + s.qty, 0);

        // Compute pallet location map (US-18)
        const palletMap = new Map<string, number>();
        if (hasOriginCheck) {
          for (const s of prodOriginScans) {
            if (s.pallet_code) {
              palletMap.set(
                s.pallet_code,
                (palletMap.get(s.pallet_code) ?? 0) + s.qty
              );
            }
          }
        } else {
          for (const e of loadExp) {
            if (e.pallet_code) {
              palletMap.set(
                e.pallet_code,
                (palletMap.get(e.pallet_code) ?? 0) + e.expected_qty
              );
            }
          }
        }

        const pallets = Array.from(palletMap.entries()).map(
          ([pallet_code, qty]) => ({ pallet_code, qty })
        );

        const baseline = hasOriginCheck ? origQty : expQty;
        if (baseline > 0 || destQty > 0) {
          openLoads.push({
            load_id: load.id,
            load_code: load.load_code,
            origin_name: load.origin_name,
            destination_name: load.destination_name,
            status: load.status,
            baseline_qty: baseline,
            dest_scanned_qty: destQty,
            remaining_qty: Math.max(0, baseline - destQty),
            pallets,
          });
        }
      }
    }

    matches.push({
      product_id: prod.id,
      client_code: client?.code ?? "-",
      client_name: client?.name ?? "Cliente",
      client_sku: prod.client_sku,
      product_name: prod.name,
      matched_barcode: row.barcode,
      open_loads: openLoads,
    });
  }

  return { matches };
}
