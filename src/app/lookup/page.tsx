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
    <div className="min-h-screen bg-ccargo-bg">
      <header className="bg-ccargo-primary text-white px-4 sm:px-6 py-4">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <Link
            href="/dashboard"
            className="p-2 rounded-md bg-slate-800 hover:bg-slate-700"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h1 className="font-serif text-lg font-bold">
              Consulta & Separação Rápida
            </h1>
            <p className="text-xs text-slate-300">
              Identifique caixas de cargas misturadas e veja para qual destino separar.
            </p>
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto p-4 sm:p-6">
        <LookupClient clients={clients ?? []} />
      </main>
    </div>
  );
}
