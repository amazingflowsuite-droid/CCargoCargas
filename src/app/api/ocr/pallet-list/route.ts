import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
]);

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error:
          "GEMINI_API_KEY não configurada no .env.local. Preencha os itens manualmente ou inicie uma Conferência Livre.",
      },
      { status: 503 }
    );
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Envie uma imagem da Pallet List." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { error: "A imagem excede o limite máximo de 10 MB." },
        { status: 413 }
      );
    }

    const mimeType = (file.type || "image/jpeg").toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return NextResponse.json(
        { error: "Formato inválido. Envie uma foto JPG, PNG ou WebP." },
        { status: 415 }
      );
    }

    const bytes = await file.arrayBuffer();
    const base64 = Buffer.from(bytes).toString("base64");

    const prompt = `Analise esta imagem de uma folha de romaneio / Pallet List / Conferência por Pallet de transporte.
Extraia os dados em JSON estrito no seguinte formato (sem markdown):
{
  "load_code": "string ou null",
  "client_code": "string ou null",
  "items": [
    {
      "pallet_code": "string ou null",
      "client_sku": "string",
      "description": "string",
      "expected_qty": number
    }
  ]
}
Regras:
- Extraia todos os produtos listados com suas quantidades de caixas.
- Se houver código de pallet (ex: Y6010000428487 ou 7/23), preencha pallet_code.
- expected_qty deve ser um número inteiro positivo.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: prompt },
                { inline_data: { mime_type: mimeType, data: base64 } },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: 0.1,
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return NextResponse.json(
        { error: `Falha no OCR: ${errText}` },
        { status: 502 }
      );
    }

    const data = await response.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
    const parsed = JSON.parse(rawText);

    const safeItems = Array.isArray(parsed?.items)
      ? parsed.items
          .map((item: Record<string, unknown>) => ({
            pallet_code: item.pallet_code
              ? String(item.pallet_code).trim().slice(0, 60)
              : null,
            client_sku: String(item.client_sku ?? "").trim().slice(0, 60),
            description: String(item.description ?? "Produto OCR")
              .trim()
              .slice(0, 160),
            expected_qty: Math.max(1, Math.round(Number(item.expected_qty) || 1)),
          }))
          .filter((item: { client_sku: string }) => item.client_sku.length > 0)
      : [];

    return NextResponse.json({
      load_code: parsed?.load_code ? String(parsed.load_code).trim() : null,
      client_code: parsed?.client_code ? String(parsed.client_code).trim() : null,
      items: safeItems,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Erro inesperado ao processar OCR.",
      },
      { status: 500 }
    );
  }
}
