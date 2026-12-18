import type { LoadStatus, ScanStage } from "./types";

export interface TransitionCheck {
  allowed: boolean;
  reason?: string;
}

export const LOAD_STATUS_LABELS: Record<LoadStatus, string> = {
  draft: "Rascunho na Origem",
  origin_checking: "Bipando na Origem",
  in_transit: "Em Trânsito p/ Destino",
  dest_checking: "Em Descarga no Destino",
  completed: "Concluída (100% OK)",
  divergent: "Com Divergência",
  cancelled: "Cancelada",
};

export function isSupervisorRole(role: string | null | undefined): boolean {
  return role === "admin" || role === "supervisor";
}

export function isLoadReadOnly(status: LoadStatus): boolean {
  return status === "completed" || status === "divergent" || status === "cancelled";
}

export function canScanStage(
  status: LoadStatus,
  stage: ScanStage
): TransitionCheck {
  if (status === "cancelled") {
    return {
      allowed: false,
      reason: "Esta carga foi cancelada e está bloqueada para bipagem.",
    };
  }

  if (status === "completed" || status === "divergent") {
    return {
      allowed: false,
      reason:
        "Carga já encerrada (somente leitura). Solicite a um supervisor a reabertura com motivo caso precise corrigir.",
    };
  }

  if (stage === "origin") {
    if (status === "draft" || status === "origin_checking") {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason:
        "A coleta na Origem já foi liberada. Não é permitido bipar na Origem após a liberação (solicite reabertura a um supervisor se necessário).",
    };
  }

  // stage === "destination"
  if (status === "in_transit" || status === "dest_checking") {
    return { allowed: true };
  }

  return {
    allowed: false,
    reason:
      "A descarga no Destino só pode ser iniciada após a liberação da coleta na Origem.",
  };
}

export function canReleaseOrigin(
  status: LoadStatus,
  totalOriginBoxes: number,
  allowEmptyConfirmed: boolean,
  emptyReason?: string
): TransitionCheck {
  if (status !== "draft" && status !== "origin_checking") {
    return {
      allowed: false,
      reason: `A carga está no status "${LOAD_STATUS_LABELS[status]}" e não pode ser liberada novamente pela Origem.`,
    };
  }

  if (totalOriginBoxes <= 0) {
    if (!allowEmptyConfirmed || !emptyReason?.trim()) {
      return {
        allowed: false,
        reason:
          "Não é permitido liberar uma carga com 0 caixas sem confirmação explícita e justificativa registrada.",
      };
    }
  }

  return { allowed: true };
}

export function canFinalizeDestination(
  status: LoadStatus,
  totalDestBoxes: number,
  allowEmptyConfirmed: boolean,
  emptyReason?: string
): TransitionCheck {
  if (status !== "in_transit" && status !== "dest_checking") {
    if (status === "draft" || status === "origin_checking") {
      return {
        allowed: false,
        reason:
          "Não é possível concluir a descarga antes de liberar a coleta na Origem.",
      };
    }
    return {
      allowed: false,
      reason: `Esta carga já está no status "${LOAD_STATUS_LABELS[status]}" (somente leitura).`,
    };
  }

  if (totalDestBoxes <= 0) {
    if (!allowEmptyConfirmed || !emptyReason?.trim()) {
      return {
        allowed: false,
        reason:
          "Não é permitido concluir a descarga com 0 caixas conferidas sem confirmação explícita e justificativa registrada.",
      };
    }
  }

  return { allowed: true };
}

export function canReopenLoad(
  status: LoadStatus,
  role: string | null | undefined,
  reason?: string
): TransitionCheck {
  if (!isSupervisorRole(role)) {
    return {
      allowed: false,
      reason: "Apenas supervisores ou administradores podem reabrir uma carga.",
    };
  }
  if (status === "cancelled") {
    return {
      allowed: false,
      reason: "Cargas canceladas não podem ser reabertas.",
    };
  }
  if (status === "draft" || status === "origin_checking") {
    return {
      allowed: false,
      reason: "A carga já está aberta na etapa de Origem.",
    };
  }
  if (!reason?.trim() || reason.trim().length < 5) {
    return {
      allowed: false,
      reason: "Informe o motivo da reabertura (mínimo 5 caracteres).",
    };
  }
  return { allowed: true };
}

export function canEditLoadMetadata(
  status: LoadStatus,
  role: string | null | undefined,
  reason?: string
): TransitionCheck {
  if (status === "cancelled") {
    return {
      allowed: false,
      reason: "Cargas canceladas são somente leitura e não podem ser editadas.",
    };
  }

  if (status === "draft" || status === "origin_checking") {
    return { allowed: true };
  }

  if (!isSupervisorRole(role)) {
    return {
      allowed: false,
      reason:
        "Após a liberação da carga, apenas supervisores podem editar os dados cadastrais.",
    };
  }

  if (!reason?.trim() || reason.trim().length < 5) {
    return {
      allowed: false,
      reason: "Informe o motivo da edição após liberação (mínimo 5 caracteres).",
    };
  }

  return { allowed: true };
}

export function canCancelLoad(
  status: LoadStatus,
  reason?: string
): TransitionCheck {
  if (status === "cancelled") {
    return {
      allowed: false,
      reason: "Esta carga já está cancelada.",
    };
  }
  if (!reason?.trim() || reason.trim().length < 5) {
    return {
      allowed: false,
      reason: "Informe o motivo do cancelamento (mínimo 5 caracteres).",
    };
  }
  return { allowed: true };
}

/**
 * 3.1 (v3): A load can NEVER be marked 'completed' (100% OK) if there is any
 * origin divergence, destination divergence, or unresolved divergence record.
 */
export function computeFinalLoadStatus(params: {
  originDivergencesCount: number;
  destinationDivergencesCount: number;
  openDivergencesCount: number;
}): "completed" | "divergent" {
  if (
    params.originDivergencesCount > 0 ||
    params.destinationDivergencesCount > 0 ||
    params.openDivergencesCount > 0
  ) {
    return "divergent";
  }
  return "completed";
}

export const TRIAGE_STATUS_LABELS: Record<string, string> = {
  open: "Aberta",
  in_progress: "Em tratativa",
  resolved: "Resolvida",
};
