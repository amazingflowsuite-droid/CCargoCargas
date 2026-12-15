import type { BarcodeType } from "./types";

/**
 * Validates Brazilian license plates (old ABC-1234 / ABC1234 and Mercosul ABC1D23).
 * Empty string is allowed because vehicle plate is optional.
 */
export function validateVehiclePlate(raw: string): {
  valid: boolean;
  normalized: string | null;
  error?: string;
} {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, "");
  if (!cleaned) {
    return { valid: true, normalized: null };
  }

  const compact = cleaned.replace(/-/g, "");
  const oldPattern = /^[A-Z]{3}\d{4}$/;
  const mercosulPattern = /^[A-Z]{3}\d[A-Z]\d{2}$/;

  if (oldPattern.test(compact)) {
    return {
      valid: true,
      normalized: `${compact.slice(0, 3)}-${compact.slice(3)}`,
    };
  }

  if (mercosulPattern.test(compact)) {
    return {
      valid: true,
      normalized: compact,
    };
  }

  return {
    valid: false,
    normalized: null,
    error:
      "Placa inválida. Use o formato antigo (ABC-1234) ou Mercosul (ABC1D23).",
  };
}

/**
 * Standard GS1 Mod-10 check digit calculation for EAN-13 (12+1) and DUN-14 (13+1).
 */
export function computeGs1CheckDigit(bodyDigits: string): number {
  let sum = 0;
  // Traverse from right to left; rightmost body digit gets weight 3, alternating 3 and 1
  for (let i = 0; i < bodyDigits.length; i++) {
    const digit = Number(bodyDigits[bodyDigits.length - 1 - i]);
    const weight = i % 2 === 0 ? 3 : 1;
    sum += digit * weight;
  }
  return (10 - (sum % 10)) % 10;
}

export function validateBarcode(
  raw: string,
  type: BarcodeType
): { valid: boolean; normalized: string; error?: string } {
  const barcode = raw.trim();
  if (!barcode) {
    return { valid: false, normalized: "", error: "Informe o código de barras." };
  }

  if (type === "dun14") {
    if (!/^\d{14}$/.test(barcode)) {
      return {
        valid: false,
        normalized: barcode,
        error: "DUN-14 deve conter exatamente 14 dígitos numéricos.",
      };
    }
    const expectedCheck = computeGs1CheckDigit(barcode.slice(0, 13));
    if (Number(barcode[13]) !== expectedCheck) {
      return {
        valid: false,
        normalized: barcode,
        error: `Dígito verificador do DUN-14 inválido (esperado final ${expectedCheck}).`,
      };
    }
    return { valid: true, normalized: barcode };
  }

  if (type === "ean13") {
    if (!/^\d{13}$/.test(barcode)) {
      return {
        valid: false,
        normalized: barcode,
        error: "EAN-13 deve conter exatamente 13 dígitos numéricos.",
      };
    }
    const expectedCheck = computeGs1CheckDigit(barcode.slice(0, 12));
    if (Number(barcode[12]) !== expectedCheck) {
      return {
        valid: false,
        normalized: barcode,
        error: `Dígito verificador do EAN-13 inválido (esperado final ${expectedCheck}).`,
      };
    }
    return { valid: true, normalized: barcode };
  }

  if (type === "internal") {
    if (!/^[A-Za-z0-9._/-]{2,40}$/.test(barcode)) {
      return {
        valid: false,
        normalized: barcode,
        error:
          "Código interno deve ter entre 2 e 40 caracteres (letras, números, '.', '_', '-', '/'), sem espaços.",
      };
    }
    return { valid: true, normalized: barcode };
  }

  if (barcode.length < 2 || barcode.length > 64) {
    return {
      valid: false,
      normalized: barcode,
      error: "Código deve ter entre 2 e 64 caracteres.",
    };
  }
  return { valid: true, normalized: barcode };
}

/**
 * Validates strictly positive integer quantities without silent sign flipping.
 */
export function validatePositiveIntegerQty(raw: unknown): {
  valid: boolean;
  value: number;
  error?: string;
} {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { valid: false, value: 0, error: "Informe uma quantidade." };
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return {
      valid: false,
      value: 0,
      error: "Quantidade deve ser um número inteiro maior que zero.",
    };
  }
  return { valid: true, value: num };
}

export function validateNonNegativeIntegerQty(raw: unknown): {
  valid: boolean;
  value: number;
  error?: string;
} {
  if (raw === null || raw === undefined || String(raw).trim() === "") {
    return { valid: false, value: 0, error: "Informe uma quantidade." };
  }
  const num = typeof raw === "number" ? raw : Number(String(raw).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    return {
      valid: false,
      value: 0,
      error: "Quantidade deve ser um número inteiro igual ou maior que zero.",
    };
  }
  return { valid: true, value: num };
}

export function validatePasswordPolicy(password: string): {
  valid: boolean;
  error?: string;
} {
  if (password.length < 8) {
    return {
      valid: false,
      error: "A senha deve ter no mínimo 8 caracteres.",
    };
  }
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return {
      valid: false,
      error: "A senha deve conter pelo menos uma letra e um número.",
    };
  }
  return { valid: true };
}

export function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes("invalid login credentials")) {
    return "E-mail ou senha inválidos.";
  }
  if (lower.includes("unable to validate email address") || lower.includes("invalid format") || lower.includes("email address")) {
    return "Informe um endereço de e-mail válido.";
  }
  if (lower.includes("password should be at least")) {
    return "A senha não atende ao tamanho mínimo exigido (8 caracteres com letras e números).";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests")) {
    return "Muitas tentativas em sequência. Aguarde alguns instantes e tente novamente.";
  }
  if (lower.includes("user already registered")) {
    return "Se este e-mail ainda não tiver conta, o cadastro foi recebido. Se você já tem conta, faça login ou recupere a senha.";
  }
  if (lower.includes("same password")) {
    return "A nova senha deve ser diferente da senha atual.";
  }
  return "Não foi possível concluir a autenticação. Verifique os dados e tente novamente.";
}
