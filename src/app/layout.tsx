import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Sistema de Garantías 2.0",
    template: "%s | Sistema de Garantías",
  },
  description:
    "Sistema de gestión de garantías y control de inventario para múltiples sucursales.",
};

// Viewport explícito: garantiza el escalado correcto en móviles. No se fija
// maximum-scale ni user-scalable=no para no romper la accesibilidad (zoom manual).
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

/**
 * RootLayout: contenedor principal de la aplicación.
 * Aplica la fuente Inter globalmente y establece el idioma en español.
 */
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body className={`${inter.className} antialiased bg-background text-foreground min-h-screen`}>
        {children}
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}

