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
    .limit(100);

  return (
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 sm:px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center gap-3">
          <Link
            href="/dashboard"
            className="p-2 rounded-md bg-slate-800 hover:bg-slate-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-serif text-lg font-bold">
              Catálogo De-Para por Cliente
            </h1>
            <p className="text-xs text-slate-300">
              Vincule múltiplos códigos de barras (DUN-14, EAN-13, código interno) a cada produto.
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-8">
        <div className="grid md:grid-cols-2 gap-6">
          <NewClientForm />
          <NewProductForm clients={clients ?? []} />
        </div>

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-ccargo-text-primary">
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
                  className="bg-white border border-ccargo-border-subtle rounded-lg p-4 shadow-subtle flex flex-col md:flex-row md:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 text-xs font-mono font-semibold bg-ccargo-surface border border-ccargo-border-subtle rounded-sm">
                        {clientInfo?.code}
                      </span>
                      <span className="font-mono text-xs text-ccargo-text-secondary">
                        SKU: {product.client_sku}
                      </span>
                      <span className="text-sm font-semibold text-ccargo-text-primary">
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
      </main>
    </div>
  );
}
