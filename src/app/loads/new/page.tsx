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

  const { data: profile } = await supabase
    .from("profiles")
    .select("role, client_id")
    .eq("id", user.id)
    .maybeSingle();

  if (profile?.role === "conferente_destino") {
    redirect("/dashboard");
  }

  const boundClientId =
    profile?.role === "conferente_origem" ? profile.client_id ?? null : null;

  const [{ data: clients }, { data: products }] = await Promise.all([
    supabase
      .from("clients")
      .select("id, name, code")
      .eq("active", true)
      .order("name"),
    supabase
      .from("products")
      .select("id, client_id, client_sku, name")
      .eq("active", true)
      .order("name"),
  ]);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
        <Link
          href="/dashboard"
          className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest text-[#0D9488]">
            Etapa 1 • Saída do Cliente
          </span>
          <h1 className="font-serif text-xl font-bold text-[#1C1917]">
            Iniciar Nova Coleta na Origem
          </h1>
          <p className="text-xs text-[#57534E]">
            Informe os dados básicos do caminhão e já comece a bipar os paletes e caixas.
          </p>
        </div>
      </div>

      {!clients || clients.length === 0 ? (
        <div className="bg-white border border-[#E7E5E4] rounded-lg p-6 text-center space-y-3 shadow-subtle">
          <p className="text-sm font-medium text-[#1C1917]">
            Cadastre primeiro o cliente embarcador e seus produtos no Catálogo De-Para.
          </p>
          <Link
            href="/catalog"
            className="inline-block px-4 py-2.5 bg-[#0F172A] text-white text-sm font-semibold rounded-md"
          >
            Abrir Catálogo De-Para
          </Link>
        </div>
      ) : (
        <NewLoadForm
          clients={clients}
          products={products ?? []}
          boundClientId={boundClientId}
        />
      )}
    </div>
  );
}
