import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getRastreoActivo } from "@/app/(dashboard)/inventario/config-actions";
import { getSession } from "@/lib/auth";
import { FormularioRastreo } from "@/components/rastreo/FormularioRastreo";

// Hereda el layout público de /cuestionario (fondo, sin sidebar ni sesión).
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Rastrea tu caso",
  description: "Consulta el estado de tu caso de garantía.",
  robots: { index: false, follow: false },
};

export default async function RastreoPage() {
  // Feature oculta para el PÚBLICO si el flag está OFF. EXCEPCIÓN: un admin con
  // sesión iniciada siempre puede ver el rastreo (vista previa).
  const [activo, session] = await Promise.all([getRastreoActivo(), getSession()]);
  const esAdmin = session?.role === "admin";
  if (!activo && !esAdmin) notFound();

  return (
    <div className="flex flex-col items-center py-8 px-4 sm:px-6 lg:px-8">
      <div className="text-center mb-8 max-w-2xl">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm font-medium mb-4">
          🔍 Rastreo de garantía
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-white mb-3 tracking-tight">
          Rastrea tu caso
        </h1>
        <p className="text-slate-400 text-base sm:text-lg leading-relaxed">
          Consulta el estado de tu equipo con el código de seguimiento que recibiste,
          o con tu número de caso y la serie del equipo.
        </p>
      </div>

      <FormularioRastreo />
    </div>
  );
}
