export type UserRole =
  | "admin"
  | "supervisor"
  | "conferente_origem"
  | "conferente_destino";

export type LoadStatus =
  | "draft"
  | "origin_checking"
  | "in_transit"
  | "dest_checking"
  | "completed"
  | "divergent"
  | "cancelled";

export type ApprovalStatus = "pending" | "approved" | "rejected";
export type DivergenceTriageStatus = "open" | "in_progress" | "resolved";

export type ScanStage = "origin" | "destination";
export type ScanMode = "box" | "pallet_bulk" | "visual_ok";
export type ScanStatus = "matched" | "unexpected" | "unknown_barcode" | "reverted";
export type BarcodeType = "dun14" | "ean13" | "internal" | "other";
export type DivergenceType = "missing" | "excess" | "unexpected_item";

export interface Profile {
  id: string;
  full_name: string;
  role: UserRole;
  unit_name: string | null;
  badge_code: string | null;
  active: boolean;
  created_at: string;
}

export interface Client {
  id: string;
  name: string;
  code: string;
  active: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  client_id: string;
  client_sku: string;
  name: string;
  unit_measure: string;
  created_at: string;
}

export interface ProductBarcode {
  id: string;
  product_id: string;
  client_id: string;
  barcode: string;
  barcode_type: BarcodeType;
  is_primary: boolean;
  created_at: string;
}

export interface Load {
  id: string;
  client_id: string;
  load_code: string;
  origin_name: string;
  destination_name: string;
  vehicle_plate: string | null;
  driver_name: string | null;
  status: LoadStatus;
  manifest_photo_url: string | null;
  created_by: string | null;
  dispatched_at: string | null;
  received_at: string | null;
  created_at: string;
}

export interface Divergence {
  id: string;
  load_id: string;
  stage: ScanStage;
  product_id: string | null;
  raw_barcode: string | null;
  divergence_type: DivergenceType;
  expected_qty: number;
  scanned_qty: number;
  diff_qty: number;
  reason: string;
  photo_url: string | null;
  resolved: boolean;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  reported_by: string;
  created_at: string;
}
