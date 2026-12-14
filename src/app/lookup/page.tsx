import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ArrowLeft } from "lucide-react";
import { LookupClient } from "./LookupClient";

export default async function LookupPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: clients } = await supabase
    .from("clients")
    .select("id, code, name")
    .eq("active", true)
    .order("name");

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center gap-3 border-b border-[#E7E5E4] pb-4">
        <Link
          href="/dashboard"
          className="p-2 rounded-md bg-white border border-[#D6D3D1] hover:bg-[#F5F5F4] text-[#1C1917]"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div>
          <h1 className="font-serif text-xl font-bold text-[#1C1917]">
            Procurar Caixa Solta & Separar Destino
          </h1>
          <p className="text-xs text-[#57534E]">
            Bipe uma caixa ou informe o SKU para saber imediatamente qual produto é, em qual palete está e para qual carga/destino separar.
          </p>
        </div>
      </div>

      <LookupClient clients={clients ?? []} />
    </div>
  );
}
