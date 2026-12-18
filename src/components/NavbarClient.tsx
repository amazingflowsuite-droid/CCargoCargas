"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  SearchCode,
  Tags,
  PackagePlus,
  ShieldCheck,
  UserCheck,
  LogOut,
} from "lucide-react";
import { CCargoLogo } from "@/components/ui/CCargoLogo";
import { createClient } from "@/lib/supabase/client";

interface NavbarClientProps {
  userEmail: string | null;
  fullName: string | null;
  role: string | null;
}

const ROLE_LABELS: Record<string, string> = {
  admin: "Admin",
  supervisor: "Supervisor",
  conferente_origem: "Origem",
  conferente_destino: "Destino",
};

export const NavbarClient: React.FC<NavbarClientProps> = ({
  userEmail,
  fullName,
  role,
}) => {
  const pathname = usePathname();
  const router = useRouter();
  const isAuthenticated = Boolean(userEmail);
  const isSupervisor = role === "admin" || role === "supervisor";
  const isDestOperator = role === "conferente_destino";

  async function handleLogout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    } else {
      router.replace("/login");
      router.refresh();
    }
  }

  const navLinkClass = (path: string) => {
    const isActive =
      pathname === path || (path !== "/dashboard" && pathname?.startsWith(path));
    return `flex items-center gap-1.5 px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-medium rounded-md transition-colors focus-ring ${
      isActive
        ? "bg-[#F0FDFA] text-[#0D9488] font-semibold border border-[#99F6E4]"
        : "text-[#1C1917] hover:text-[#0D9488] hover:bg-[#F5F5F4]"
    }`;
  };

  return (
    <header className="sticky top-0 z-40 bg-[#FAFAF9]/95 backdrop-blur-md border-b border-[#E7E5E4]">
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 shrink-0">
          {pathname === "/login" ? (
            <div className="flex items-center">
              <CCargoLogo
                size="sm"
                showSubtitle={true}
                hideSubtitleOnMobile={true}
                subtitleText="Conferência"
                secondaryText="Controle de Cargas"
              />
            </div>
          ) : (
            <Link
              href={isAuthenticated ? "/dashboard" : "/login"}
              className="flex items-center group focus-ring rounded"
            >
              <CCargoLogo
                size="sm"
                showSubtitle={true}
                hideSubtitleOnMobile={true}
                subtitleText="Conferência"
                secondaryText="Controle de Cargas"
              />
            </Link>
          )}
        </div>

        {isAuthenticated && pathname !== "/login" ? (
          <div className="flex items-center gap-1 sm:gap-2.5">
            <nav
              aria-label="Navegação principal"
              className="flex items-center gap-0.5 sm:gap-1"
            >
              <Link
                href="/dashboard"
                title="Operação"
                aria-label="Operação"
                className={navLinkClass("/dashboard")}
              >
                <LayoutDashboard className="w-4 h-4 text-[#78716C] shrink-0" />
                <span className="text-[11px] sm:text-sm">Início</span>
              </Link>

              <Link
                href="/lookup"
                title="Achar Caixa ou Palete"
                aria-label="Achar Caixa ou Palete"
                className={navLinkClass("/lookup")}
              >
                <SearchCode className="w-4 h-4 text-[#0D9488] shrink-0" />
                <span className="text-[11px] sm:text-sm">Buscar</span>
              </Link>

              {isSupervisor && (
                <Link
                  href="/catalog"
                  title="Catálogo e Equipe"
                  aria-label="Catálogo e Equipe"
                  className={navLinkClass("/catalog")}
                >
                  <Tags className="w-4 h-4 text-[#78716C] shrink-0" />
                  <span className="text-[11px] sm:text-sm">Catálogo</span>
                </Link>
              )}
            </nav>

            <div className="flex items-center gap-1.5 pl-2 border-l border-[#E7E5E4]">
              <div className="text-right">
                <div className="text-[11px] sm:text-xs font-bold text-[#1C1917] leading-tight max-w-[90px] sm:max-w-[150px] truncate">
                  {fullName || userEmail}
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wider flex items-center justify-end gap-1">
                  {isSupervisor ? (
                    <span className="text-[#047857] flex items-center gap-0.5">
                      <ShieldCheck className="w-3 h-3" />
                      <span className="hidden sm:inline">
                        {ROLE_LABELS[role ?? "supervisor"] ?? "Gestor"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-blue-700 flex items-center gap-0.5">
                      <UserCheck className="w-3 h-3" />
                      <span className="hidden sm:inline">
                        {ROLE_LABELS[role ?? "conferente_origem"] ?? "Operador"}
                      </span>
                    </span>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Sair do sistema"
                aria-label="Sair do sistema"
                className="p-1.5 sm:p-2 text-[#57534E] hover:text-red-600 hover:bg-red-50 rounded-md transition-colors focus-ring"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>

            {!isDestOperator && (
              <Link
                href="/loads/new"
                className="flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0F172A] hover:bg-[#1E293B] rounded-md shadow-sm transition-all focus-ring whitespace-nowrap"
              >
                <PackagePlus className="w-4 h-4 text-[#0D9488]" />
                <span>Coleta</span>
              </Link>
            )}
          </div>
        ) : null}
      </div>
    </header>
  );
};
