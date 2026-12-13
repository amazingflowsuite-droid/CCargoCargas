import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "CCargo | Conferência de Cargas",
  description:
    "Sistema de controle e conferência de cargas por código de barras entre expedição e descarga.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#0F172A",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="min-h-screen bg-ccargo-bg text-ccargo-text-primary font-sans">
        {children}
      </body>
    </html>
  );
}
