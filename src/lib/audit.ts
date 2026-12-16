import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuthenticatedOperator {
  id: string;
  email: string | null;
  full_name: string;
  role: string;
  active: boolean;
  approval_status: string;
  client_id: string | null;
}

export async function getAuthenticatedOperator(
  supabase: SupabaseClient
): Promise<{ operator: AuthenticatedOperator | null; error?: string }> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { operator: null, error: "Usuário não autenticado." };
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, role, active, approval_status, client_id")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile || !profile.active || profile.approval_status === "pending") {
    return {
      operator: null,
      error:
        "Seu cadastro está aguardando aprovação de um supervisor para operar o sistema.",
    };
  }

  if (profile.approval_status === "rejected") {
    return {
      operator: null,
      error: "Acesso não autorizado. Entre em contato com a supervisão.",
    };
  }

  return {
    operator: {
      id: user.id,
      email: user.email ?? null,
      full_name: profile.full_name || user.email || "Operador",
      role: profile.role,
      active: profile.active,
      approval_status: profile.approval_status,
      client_id: profile.client_id ?? null,
    },
  };
}

export async function recordLoadAudit(
  supabase: SupabaseClient,
  params: {
    load_id: string;
    actor_id: string;
    actor_name: string;
    event_type: string;
    description: string;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  await supabase.from("load_audit_logs").insert({
    load_id: params.load_id,
    actor_id: params.actor_id,
    actor_name: params.actor_name,
    event_type: params.event_type,
    description: params.description,
    reason: params.reason ?? null,
    metadata: params.metadata ?? {},
  });
}
