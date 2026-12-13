import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ArrowLeft } from "lucide-react";
import { NewLoadForm } from "./NewLoadForm";

export default async function NewLoadPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: clients }, { data: products }] = await Promise.all([
    supabase.from("clients").select("id, name, code").eq("active", true).order("name"),
    supabase.from("products").select("id, client_id, client_sku, name").order("name"),
  ]);

  return (
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 sm:px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center gap-3">
          <Link
            href="/dashboard"
            className="p-2 rounded-md bg-slate-800 hover:bg-slate-700 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-serif text-lg font-bold">Nova Carga / Romaneio</h1>
            <p className="text-xs text-slate-300">
              Registre pela foto da Pallet List, manualmente ou inicie conferência livre.
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto p-4 sm:p-6">
        {!clients || clients.length === 0 ? (
          <div className="bg-white border border-ccargo-border-subtle rounded-lg p-6 text-center space-y-3">
            <p className="text-sm font-medium">
              Cadastre primeiro um cliente e seus produtos no Catálogo De-Para.
            </p>
            <Link
              href="/catalog"
              className="inline-block px-4 py-2 bg-ccargo-accent text-white text-sm font-semibold rounded-md"
            >
              Ir para Catálogo De-Para
            </Link>
          </div>
        ) : (
          <NewLoadForm clients={clients} products={products ?? []} />
        )}
      </main>
    </div>
  );
}
