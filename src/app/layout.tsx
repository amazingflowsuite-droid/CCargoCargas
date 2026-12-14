import type { Metadata, Viewport } from "next";
import { Inter, Libre_Baskerville, Source_Code_Pro } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/Navbar";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const libreBaskerville = Libre_Baskerville({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-baskerville",
  display: "swap",
});

const sourceCodePro = Source_Code_Pro({
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "CCargo | Conferência de Cargas",
  description:
    "Sistema de controle e conferência de cargas por código de barras entre coleta na origem e descarga no destino.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#FAFAF9",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="pt-BR"
      className={`${inter.variable} ${libreBaskerville.variable} ${sourceCodePro.variable}`}
    >
      <body className="min-h-screen bg-[#FAFAF9] text-[#1C1917] antialiased flex flex-col font-sans">
        <Navbar />
        <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5">
          {children}
        </main>
        <footer className="border-t border-[#E7E5E4] bg-[#F5F5F4] py-4 text-center text-xs text-[#57534E]">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>
              CCargo Transportes Rodoviários &copy; {new Date().getFullYear()} —
              Plataforma de Conferência de Cargas
            </span>
            <span className="text-[#78716C]">
              Suíte Operacional CCargo
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
