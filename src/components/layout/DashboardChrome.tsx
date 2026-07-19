"use client";

import { useState } from "react";
import { Sidebar } from "./Sidebar";
import { Header } from "./Header";
import type { UserRole } from "@/lib/permisos";

interface Props {
  userEmail: string | undefined;
  userRole: UserRole;
  children: React.ReactNode;
}

/**
 * DashboardChrome — Client Component
 * Estructura visual del dashboard (sidebar + header + contenido) y coordina
 * el estado del menú móvil: el Header dispara la apertura (hamburguesa) y el
 * Sidebar se comporta como drawer deslizable en móvil. En escritorio (md+) el
 * Sidebar vuelve a ser una columna fija con su comportamiento de colapsado.
 *
 * La autenticación se resuelve en el Server Component padre (layout.tsx); aquí
 * solo vive el estado de UI del menú.
 */
export function DashboardChrome({ userEmail, userRole, children }: Props) {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex h-screen bg-slate-950 text-slate-100 overflow-hidden">
      {/* Sidebar: drawer en móvil, columna fija en escritorio */}
      <Sidebar
        userEmail={userEmail}
        userRole={userRole}
        mobileOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
      />

      {/* Overlay oscuro al abrir el drawer en móvil (cierra al tocar) */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Columna de contenido. min-w-0 evita que tablas anchas expandan la
          columna y rompan el layout flex en móvil. */}
      <div className="flex flex-col flex-1 overflow-hidden min-w-0">
        <Header onMenuClick={() => setMobileOpen(true)} />
        <main className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 bg-slate-900">
          {children}
        </main>
      </div>
    </div>
  );
}
