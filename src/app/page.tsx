import Link from "next/link";
import { PackageCheck, ScanBarcode, ArrowRight } from "lucide-react";

export default function HomePage() {
  return (
    <main className="min-h-screen flex flex-col items-center justify-center p-6">
      <div className="max-w-lg w-full bg-ccargo-surface border border-ccargo-border-subtle rounded-lg p-8 shadow-subtle text-center space-y-6">
        <div className="mx-auto w-14 h-14 rounded-lg bg-ccargo-primary text-white flex items-center justify-center">
          <PackageCheck className="w-7 h-7" />
        </div>
        <div className="space-y-2">
          <h1 className="font-serif text-2xl font-bold text-ccargo-primary">
            CCargo Conferência
          </h1>
          <p className="text-sm text-ccargo-text-secondary">
            Controle de expedição, separação e descarga por código de barras.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-ccargo-accent hover:bg-ccargo-accent-hover text-white font-semibold rounded-md transition-colors shadow-accent-glow"
          >
            <ScanBarcode className="w-5 h-5" />
            Acessar Operação
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </main>
  );
}
