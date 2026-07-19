import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Formulario de garantía",
  description:
    "Formulario público para reportar fallas, colisiones y solicitudes de garantía.",
  // Prevent indexing internal system info via robots meta
  robots: { index: false, follow: false },
};

/**
 * Layout público para /cuestionario.
 * Completamente aislado: no incluye sidebar, header, ni enlaces al dashboard.
 * No renderiza componentes de sesión ni tokens de autenticación.
 */
export default function CuestionarioLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 relative overflow-hidden">
      {/* Patrón decorativo de fondo */}
      <div className="absolute inset-0 opacity-[0.03] pointer-events-none"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, rgba(255,255,255,0.15) 1px, transparent 0)",
          backgroundSize: "40px 40px",
        }}
      />
      {/* Orbes de color decorativos */}
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-emerald-600/5 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10">{children}</div>

      {/* Footer mínimo sin enlaces al sistema */}
      <footer className="relative z-10 text-center py-6">
        <p className="text-xs text-slate-600">
          © {new Date().getFullYear()} Sistema de Garantías · Formulario público
        </p>
      </footer>
    </div>
  );
}
