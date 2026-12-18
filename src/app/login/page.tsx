"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { CCargoLogo } from "@/components/ui/CCargoLogo";
import { translateAuthError, validatePasswordPolicy } from "@/lib/validations";
import {
  Lock,
  Mail,
  User,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  ShieldAlert,
  ArrowLeft,
} from "lucide-react";

type AuthMode = "login" | "signup" | "forgot" | "reset";

function LoginFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const initialModeParam = searchParams.get("mode");
  const initialMode: AuthMode =
    initialModeParam === "signup"
      ? "signup"
      : initialModeParam === "forgot"
      ? "forgot"
      : initialModeParam === "reset"
      ? "reset"
      : "login";

  const rawRedirectTo = searchParams.get("redirectTo");
  const redirectTo =
    rawRedirectTo && rawRedirectTo.startsWith("/") && !rawRedirectTo.startsWith("//")
      ? rawRedirectTo
      : "/dashboard";

  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const missingEnv =
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setPassword("");
    setConfirmPassword("");
    setError(null);
    setMessage(null);
    const params = new URLSearchParams(searchParams.toString());
    if (nextMode === "login") {
      params.delete("mode");
    } else {
      params.set("mode", nextMode);
    }
    const qs = params.toString();
    router.replace(qs ? `/login?${qs}` : "/login");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);

    const supabase = createClient();

    if (mode === "forgot") {
      const cleanEmail = email.trim();
      if (!cleanEmail || !cleanEmail.includes("@")) {
        setError("Informe um endereço de e-mail válido.");
        setLoading(false);
        return;
      }
      const origin =
        typeof window !== "undefined" ? window.location.origin : "";
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(
        cleanEmail,
        { redirectTo: `${origin}/login?mode=reset` }
      );
      if (resetErr) {
        setError(translateAuthError(resetErr.message));
      } else {
        setMessage(
          "Se este e-mail estiver cadastrado, você receberá um link para redefinir sua senha em instantes."
        );
      }
      setLoading(false);
      return;
    }

    if (mode === "reset") {
      const policy = validatePasswordPolicy(password);
      if (!policy.valid) {
        setError(policy.error ?? "Senha inválida.");
        setLoading(false);
        return;
      }
      if (password !== confirmPassword) {
        setError("As senhas digitadas não coincidem.");
        setLoading(false);
        return;
      }
      const { error: updErr } = await supabase.auth.updateUser({ password });
      if (updErr) {
        setError(translateAuthError(updErr.message));
      } else {
        setMessage("Senha redefinida com sucesso! Faça login para continuar.");
        setPassword("");
        setConfirmPassword("");
        switchMode("login");
      }
      setLoading(false);
      return;
    }

    if (mode === "signup") {
      if (!fullName.trim() || fullName.trim().length < 3) {
        setError("Informe o nome completo do operador (mínimo 3 caracteres).");
        setLoading(false);
        return;
      }

      const cleanEmail = email.trim();
      if (!cleanEmail) {
        setError("Informe seu e-mail de acesso.");
        setLoading(false);
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError("Informe um endereço de e-mail válido (ex.: nome@empresa.com.br).");
        setLoading(false);
        return;
      }

      const policy = validatePasswordPolicy(password);
      if (!policy.valid) {
        setError(policy.error ?? "Senha inválida.");
        setLoading(false);
        return;
      }

      const { data: signUpData, error: signUpError } =
        await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              full_name: fullName.trim(),
            },
          },
        });

      if (signUpError) {
        setError(translateAuthError(signUpError.message));
      } else {
        // Supabase returns empty identities array when email already exists without leaking via error
        const identitiesCount = signUpData.user?.identities?.length ?? 1;
        if (identitiesCount === 0) {
          setMessage(
            "Se este e-mail ainda não tiver conta, o cadastro foi recebido e aguardará aprovação de um supervisor. Se você já tem conta, faça login ou use 'Esqueci minha senha'."
          );
        } else {
          setMessage(
            "Cadastro recebido! Novos operadores ficam pendentes de aprovação por um supervisor antes de acessar as cargas."
          );
        }
        setPassword("");
      }
      setLoading(false);
      return;
    }

    // mode === "login"
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError("Informe seu e-mail de acesso.");
      setLoading(false);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Informe um endereço de e-mail válido.");
      setLoading(false);
      return;
    }
    if (!password) {
      setError("Informe sua senha.");
      setLoading(false);
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (signInError) {
      setError("E-mail ou senha inválidos.");
      setLoading(false);
      return;
    }

    router.push(redirectTo);
    router.refresh();
  };

  return (
    <div className="min-h-[78vh] flex flex-col items-center justify-center px-4 py-8">
      <div className="max-w-md w-full bg-white rounded-lg border border-[#E7E5E4] shadow-floating p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2 flex flex-col items-center">
          <Link
            href={
              rawRedirectTo
                ? `/login?redirectTo=${encodeURIComponent(rawRedirectTo)}`
                : "/login"
            }
          >
            <CCargoLogo size="lg" showSubtitle={false} />
          </Link>
          <h1 className="font-serif text-xl font-bold text-[#1C1917] pt-1">
            {mode === "signup"
              ? "Solicitar Acesso de Operador"
              : mode === "forgot"
              ? "Recuperar Senha"
              : mode === "reset"
              ? "Definir Nova Senha"
              : "Conferência de Cargas"}
          </h1>
          <p className="text-xs text-[#57534E]">
            {mode === "signup"
              ? "Cadastros novos passam por aprovação da supervisão antes de acessar os dados operacionais."
              : mode === "forgot"
              ? "Informe seu e-mail para receber o link de redefinição."
              : "Acesse com seu e-mail corporativo para registrar coletas na origem e descargas no destino."}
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
          <div
            role="alert"
            className="p-3 rounded-md bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {message && (
          <div className="p-3 text-xs rounded-md bg-[#ECFDF5] text-[#047857] border border-[#A7F3D0]">
            {message}
          </div>
        )}

        {mode === "signup" && (
          <div className="p-3 rounded-md bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E] text-xs flex items-start gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Aprovação obrigatória:</strong> após o cadastro, um
              supervisor precisa liberar seu acesso no sistema.
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {mode === "signup" && (
            <div>
              <label
                htmlFor="login-fullname"
                className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5"
              >
                Nome Completo (Operador)
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  id="login-fullname"
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Ex: João Operador"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] placeholder:text-[#78716C] focus:bg-white focus-ring"
                />
              </div>
            </div>
          )}

          {mode !== "reset" && (
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5"
              >
                E-mail de Acesso
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu.email@ccargo.com.br"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] placeholder:text-[#78716C] focus:bg-white focus-ring"
                />
              </div>
            </div>
          )}

          {mode !== "forgot" && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  {mode === "reset" ? "Nova Senha" : "Senha"}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    onClick={() => switchMode("forgot")}
                    className="text-xs font-medium text-[#0D9488] hover:underline focus-ring rounded"
                  >
                    Esqueci minha senha
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#78716C] absolute left-3.5 top-3" />
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] placeholder:text-[#78716C] focus:bg-white focus-ring"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((p) => !p)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="absolute right-2.5 top-2.5 p-1 text-[#57534E] hover:text-[#1C1917] rounded focus-ring"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
              {(mode === "signup" || mode === "reset") && (
                <p className="text-[11px] text-[#57534E] mt-1">
                  Mínimo de 8 caracteres, com pelo menos 1 letra e 1 número.
                </p>
              )}
            </div>
          )}

          {mode === "reset" && (
            <div>
              <label
                htmlFor="login-confirm-password"
                className="block text-xs font-semibold uppercase tracking-wider text-[#57534E] mb-1.5"
              >
                Confirmar Nova Senha
              </label>
              <input
                id="login-confirm-password"
                type={showPassword ? "text" : "password"}
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-md border border-[#D6D3D1] bg-[#FAFAF9] text-sm text-[#1C1917] focus:bg-white focus-ring"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 bg-[#0F172A] hover:bg-[#1E293B] text-white font-semibold text-sm rounded-md shadow-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-60 focus-ring"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === "signup"
              ? "Solicitar Cadastro"
              : mode === "forgot"
              ? "Enviar Link de Recuperação"
              : mode === "reset"
              ? "Salvar Nova Senha"
              : "Entrar no Sistema"}
          </button>
        </form>

        <div className="pt-2 border-t border-[#E7E5E4] text-center space-y-1.5">
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className="text-xs text-[#0F766E] hover:text-[#0D9488] font-semibold underline-offset-2 hover:underline focus-ring rounded px-2 py-1"
            >
              Primeiro acesso no celular? Solicitar cadastro de operador
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode("login")}
              className="inline-flex items-center gap-1 text-xs text-[#0F766E] hover:text-[#0D9488] font-semibold underline-offset-2 hover:underline focus-ring rounded px-2 py-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar para o login
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[78vh] flex items-center justify-center text-xs text-[#57534E]">
          Carregando acesso...
        </div>
      }
    >
      <LoginFormContent />
    </Suspense>
  );
}
