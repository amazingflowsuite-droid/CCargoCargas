"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CCargoLogo } from "@/components/ui/CCargoLogo";
import { Lock, Mail, User, AlertCircle, Loader2 } from "lucide-react";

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
        setMessage(
          "Conta criada com sucesso! Faça login abaixo para iniciar a operação."
        );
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
    <div className="min-h-[78vh] flex flex-col items-center justify-center px-4 py-8">
      <div className="max-w-md w-full bg-white rounded-lg border border-[#E7E5E4] shadow-floating p-6 sm:p-8 space-y-6">
        {/* Cabeçalho Oficial CCargo unificado com CCargoClientes */}
        <div className="text-center space-y-2 flex flex-col items-center">
          <CCargoLogo size="lg" showSubtitle={false} />
          <h1 className="font-serif text-xl font-bold text-[#1C1917] pt-1">
            Conferência de Cargas
          </h1>
          <p className="text-xs text-[#57534E]">
            Acesse com seu e-mail corporativo para registrar coletas na origem e
            descargas no destino.
          </p>
        </div>

        {missingEnv && (
          <div className="p-3 text-xs rounded-md bg-[#FEF3C7] text-[#92400E] border border-[#FDE68A]">
            Configure <strong>NEXT_PUBLIC_SUPABASE_URL</strong> e{" "}
            <strong>NEXT_PUBLIC_SUPABASE_ANON_KEY</strong> nas Environment
            Variables da Vercel e faça Redeploy.
          </div>
        )}

        {error && (
          <div className="p-3 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="p-3 text-xs rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
            {message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {isSignUp && (
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
                Nome Completo (Operador)
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex: Riebson Silva"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] focus:bg-white focus-ring"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              E-mail de Acesso
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="seu.email@ccargo.com.br"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] focus:bg-white focus-ring"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5">
              Senha
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] focus:bg-white focus-ring"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2 focus-ring disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#0D9488]" />
                Autenticando...
              </>
            ) : isSignUp ? (
              "Cadastrar Operador"
            ) : (
              "Entrar no Sistema"
            )}
          </button>
        </form>

        <div className="pt-3 border-t border-[#E7E5E4] text-center">
          <button
            type="button"
            onClick={() => {
              setIsSignUp(!isSignUp);
              setError(null);
              setMessage(null);
            }}
            className="text-xs text-[#0D9488] hover:underline font-semibold"
          >
            {isSignUp
              ? "Já possui acesso? Voltar para Login"
              : "Primeiro acesso no celular? Cadastrar operador"}
          </button>
        </div>
      </div>
    </div>
  );
}
