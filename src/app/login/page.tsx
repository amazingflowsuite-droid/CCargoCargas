"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { PackageCheck, Loader2, AlertCircle } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [isSignUp, setIsSignUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const missingEnv =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const supabase = createClient();

    if (isSignUp) {
      const { error: signUpError } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName.trim() || email.split("@")[0],
          },
        },
      });
      if (signUpError) {
        setError(signUpError.message);
      } else {
        setMessage("Conta criada! Se necessário, confirme seu e-mail ou faça login.");
        setIsSignUp(false);
      }
      setLoading(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError("E-mail ou senha inválidos.");
      setLoading(false);
      return;
    }

    router.push("/dashboard");
    router.refresh();
  };

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-ccargo-bg">
      <div className="w-full max-w-md bg-ccargo-surface border border-ccargo-border-subtle rounded-lg p-8 shadow-subtle space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-lg bg-ccargo-primary text-white flex items-center justify-center shrink-0">
            <PackageCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="font-serif text-xl font-bold text-ccargo-primary">
              CCargo Conferência
            </h1>
            <p className="text-xs text-ccargo-text-secondary">
              Identifique-se para registrar bipagens e cargas
            </p>
          </div>
        </div>

        {missingEnv && (
          <div className="p-3 text-xs rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
            Configure <strong>NEXT_PUBLIC_SUPABASE_URL</strong> e{" "}
            <strong>NEXT_PUBLIC_SUPABASE_ANON_KEY</strong> nas Environment
            Variables da Vercel e faça Redeploy.
          </div>
        )}

        {error && (
          <div className="flex items-center gap-2 p-3 text-sm rounded-md bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="p-3 text-sm rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
            {message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isSignUp && (
            <div>
              <label className="block text-sm font-medium text-ccargo-text-primary mb-1">
                Nome completo (Conferente)
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Ex: Riebson Silva"
                className="w-full px-3 py-2.5 bg-white border border-ccargo-border-medium rounded-md text-sm focus-ring"
              />
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-ccargo-text-primary mb-1">
              E-mail
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="operador@ccargo.com.br"
              className="w-full px-3 py-2.5 bg-white border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ccargo-text-primary mb-1">
              Senha
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              className="w-full px-3 py-2.5 bg-white border border-ccargo-border-medium rounded-md text-sm focus-ring"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-ccargo-primary hover:bg-ccargo-primary-hover text-white font-semibold text-sm rounded-md transition-colors disabled:opacity-60"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {isSignUp ? "Criar Conta" : "Entrar na Operação"}
          </button>
        </form>

        <div className="text-center">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError(null);
              setMessage(null);
            }}
            className="text-xs text-ccargo-accent hover:underline font-medium"
          >
            {isSignUp
              ? "Já tenho conta — Fazer login"
              : "Primeiro acesso? Cadastrar operador"}
          </button>
        </div>
      </div>
    </main>
  );
}
