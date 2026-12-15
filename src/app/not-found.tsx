import Link from "next/link";
import { CCargoLogo } from "@/components/ui/CCargoLogo";
import { AlertCircle, ArrowLeft, LogIn } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 py-12 text-center">
      <div className="max-w-md w-full bg-white border border-[#E7E5E4] rounded-lg p-8 shadow-subtle space-y-5">
        <div className="flex justify-center">
          <CCargoLogo size="md" showSubtitle={false} />
        </div>
        <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[#FEF2F2] text-[#B91C1C]">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h1 className="font-serif text-xl font-bold text-[#1C1917]">
            Página não encontrada (404)
          </h1>
          <p className="text-xs text-[#57534E]">
            O endereço acessado não existe ou a carga foi removida.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#0F172A] hover:bg-[#1E293B] text-white text-xs font-semibold rounded-md"
          >
            <LogIn className="w-4 h-4" />
            Voltar ao login
          </Link>
          <Link
            href="/dashboard"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#F5F5F4] hover:bg-[#EFEDEB] border border-[#D6D3D1] text-[#1C1917] text-xs font-semibold rounded-md"
          >
            <ArrowLeft className="w-4 h-4" />
            Ir para Operação
          </Link>
        </div>
      </div>
    </div>
  );
}
