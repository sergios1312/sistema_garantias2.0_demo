"use client";

import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";

const ROUTE_LABELS: Record<string, string> = {
  "/inventario": "📦 Solicitudes de Repuestos",
  "/reportes": "📋 Casos de Garantía",
  "/estadisticas": "📊 Estadísticas y Dashboards",
  "/casos": "📋 Procesos y Notificaciones",
  "/administrador": "⚙️ Panel de Administrador",
};

interface HeaderProps {
  /** Abre el drawer del menú en móvil (provisto por DashboardChrome). */
  onMenuClick?: () => void;
}

export function Header({ onMenuClick }: HeaderProps) {
  const pathname = usePathname();

  const title =
    Object.entries(ROUTE_LABELS).find(([key]) => pathname.startsWith(key))?.[1] ??
    "Sistema de Garantías";

  return (
    <header className="flex items-center gap-2 h-14 px-4 md:px-6 border-b border-slate-800 bg-slate-950 shrink-0">
      {/* Hamburguesa: solo móvil, abre el drawer del sidebar */}
      <button
        type="button"
        onClick={onMenuClick}
        aria-label="Abrir menú"
        className="md:hidden flex items-center justify-center w-10 h-10 -ml-2 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
      >
        <Menu className="w-5 h-5" />
      </button>
      <h1 className="text-sm font-semibold text-slate-100 truncate">{title}</h1>
    </header>
  );
}
