"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";

interface BarcodeDetectorResult {
  rawValue: string;
}

interface BarcodeDetectorInstance {
  detect(image: ImageBitmapSource): Promise<BarcodeDetectorResult[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats: string[] }): BarcodeDetectorInstance;
    };
  }
}

const COOLDOWN_MS = 1500;

export function CameraBarcodeScanner({
  onDetected,
  onClose,
}: {
  onDetected: (barcode: string) => void;
  onClose: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const lastReadAtRef = useRef<number>(0);
  const onDetectedRef = useRef(onDetected);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onDetectedRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let cancelled = false;

    async function startCamera() {
      if (!window.BarcodeDetector) {
        setError(
          "Este navegador não suporta leitura nativa por câmera (use Chrome no Android ou o leitor Bluetooth/digitação)."
        );
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        const detector = new window.BarcodeDetector({
          formats: [
            "itf",
            "ean_13",
            "ean_8",
            "code_128",
            "code_39",
            "upc_a",
            "qr_code",
          ],
        });

        const scanFrame = async () => {
          if (cancelled) return;
          const video = videoRef.current;
          if (video && video.readyState >= 2) {
            try {
              const results = await detector.detect(video);
              const now = Date.now();
              if (
                results.length > 0 &&
                results[0].rawValue &&
                now - lastReadAtRef.current >= COOLDOWN_MS
              ) {
                lastReadAtRef.current = now;
                onDetectedRef.current(results[0].rawValue.trim());
              }
            } catch {
              // Ignore transient frame errors
            }
          }
          rafId = requestAnimationFrame(scanFrame);
        };

        rafId = requestAnimationFrame(scanFrame);
      } catch {
        setError(
          "Não foi possível acessar a câmera traseira. Verifique a permissão do navegador."
        );
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="bg-ccargo-primary text-white rounded-lg p-3 space-y-2 shadow-subtle">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
          <Camera className="w-4 h-4 text-ccargo-accent" />
          Leitura via Câmera (intervalo anti-duplicidade 1,5s)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded bg-slate-800 hover:bg-slate-700"
          title="Fechar câmera"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {error ? (
        <p className="text-xs text-amber-300 py-2">{error}</p>
      ) : (
        <div className="relative rounded-md overflow-hidden bg-black aspect-video max-h-56 mx-auto">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />
          <div className="pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 h-0.5 bg-teal-400/80 shadow" />
        </div>
      )}
    </div>
  );
}
