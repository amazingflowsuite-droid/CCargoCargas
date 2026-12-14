import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ArrowLeft, Barcode } from "lucide-react";
import {
  NewClientForm,
  NewProductForm,
  AddBarcodeAliasForm,
} from "./CatalogForms";

export default async function CatalogPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: clients } = await supabase
    .from("clients")
    .select("id, name, code, active")
    .order("name");

  const { data: products } = await supabase
    .from("products")
    .select(
      "id, client_id, client_sku, name, unit_measure, clients(name, code), product_barcodes(id, barcode, barcode_type, is_primary)"
    )
    .order("created_at", { ascending: false })
    .limit(150);

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
        <Link
          href="/dashboard"
          className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-serif text-xl font-bold text-[#1C1917]">
            Catálogo De-Para por Cliente
          </h1>
          <p className="text-xs text-[#57534E]">
            Vincule múltiplos códigos de barras (DUN-14, EAN-13, código interno) a cada produto.
          </p>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <NewClientForm />
        <NewProductForm clients={clients ?? []} />
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-[#57534E]">
          Produtos Cadastrados ({products?.length ?? 0})
        </h2>
        <div className="grid gap-3">
          {products?.map((product) => {
            const clientInfo = Array.isArray(product.clients)
              ? product.clients[0]
              : product.clients;
            const barcodes = Array.isArray(product.product_barcodes)
              ? product.product_barcodes
              : [];

            return (
              <div
                key={product.id}
                className="bg-white border border-[#E7E5E4] rounded-lg p-4 shadow-subtle flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 text-xs font-mono font-semibold bg-[#F5F5F4] border border-[#E7E5E4] rounded-sm">
                      {clientInfo?.code}
                    </span>
                    <span className="font-mono text-xs text-[#57534E]">
                      SKU: {product.client_sku}
                    </span>
                    <span className="text-sm font-semibold text-[#1C1917]">
                      {product.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {barcodes.map((bc) => (
                      <span
                        key={bc.id}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-mono bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0] rounded-sm"
                      >
                        <Barcode className="w-3 h-3" />
                        {bc.barcode} ({bc.barcode_type})
                      </span>
                    ))}
                  </div>
                </div>

                <AddBarcodeAliasForm
                  productId={product.id}
                  clientId={product.client_id}
                />
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
