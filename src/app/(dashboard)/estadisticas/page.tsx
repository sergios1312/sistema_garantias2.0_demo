import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { obtenerPermisos, rutaInicialParaRol, tieneAccesoGlobal } from "@/lib/permisos";
import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { obtenerCasosDesdeDB } from "@/lib/casos";
import { TRABAJOS_BANEADOS } from "@/types/casos.types";
import { EstadisticasDashboard } from "@/components/estadisticas/EstadisticasDashboard";
import { getUltimasActualizaciones } from "@/app/(dashboard)/inventario/config-actions";
import { createAdminClient } from "@/utils/supabase/admin";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Estadísticas | Sistema de Garantías",
  description: "Dashboards de KPIs, SLA, RTAT y evolución de casos de garantía.",
};

export default async function EstadisticasPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  if (!obtenerPermisos(user.role).puedeVerEstadisticas) redirect(rutaInicialParaRol(user.role));

  const db = createAdminClient();

  // ── Pipeline de datos desde BD ──────────────────────────────
  // Los roles sin acceso global (técnicos) solo reciben los casos de SUS
  // sucursales: antes viajaban al navegador TODOS los casos (con cliente,
  // DNI y serie) de todas las sedes, y el dashboard solo filtraba en el cliente.
  const [casos, actualizaciones, sucursalesRes] = await Promise.all([
    obtenerCasosDesdeDB(tieneAccesoGlobal(user.role) ? undefined : (user.sucursales ?? [])),
    getUltimasActualizaciones(),
    db.from("sucursales").select("id, nombre_ciudad").order("nombre_ciudad")
  ]);

  // Nombres de las sucursales asignadas al usuario (para el filtro por defecto
  // de Estadísticas; un técnico que cubre otra sede ve ambas).
  const mapaSucursales = new Map((sucursalesRes.data ?? []).map((s: any) => [s.id, s.nombre_ciudad]));
  const userSucursalesNombres = (user.sucursales ?? [])
    .map((id: number) => mapaSucursales.get(id))
    .filter((n: unknown): n is string => typeof n === "string" && n.length > 0);

  // ── Listas para selectores de filtros ────────────────────────
  const periodosSet   = new Set(casos.map((c) => c.periodoMensual).filter(Boolean) as string[]);
  const tiposSet      = new Set(casos.map((c) => c.tipoTrabajo).filter((t) =>
    t && !TRABAJOS_BANEADOS.includes(t)
  ));

  const sucursalesDisponibles = sucursalesRes.data?.map((s: any) => s.nombre_ciudad) || [];
  const periodosDisponibles = [...periodosSet].sort();
  const tiposTrabajoDisponibles = [...tiposSet].sort();
  const equiposSet = new Set(casos.map((c) => c.modelo).filter(Boolean) as string[]);
  const equiposDisponibles = [...equiposSet].sort();

  return (
    <div className="-mt-6">
      <EstadisticasDashboard
        user={user}
        casos={casos}
        sucursalesDisponibles={sucursalesDisponibles}
        userSucursalesNombres={userSucursalesNombres}
        periodosDisponibles={periodosDisponibles}
        tiposTrabajoDisponibles={tiposTrabajoDisponibles}
        equiposDisponibles={equiposDisponibles}
        fechaActualizacion={actualizaciones.casos}
      />
    </div>
  );
}
