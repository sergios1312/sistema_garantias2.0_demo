"use server";

// ============================================================
// Server actions de la pestaña "Estadísticas Web".
// Carga perezosa (solo cuando los usuarios autorizados abren la pestaña) del
// contraste de ediciones de fecha, que requiere leer casos_historial.
// ============================================================
import { getSession } from "@/lib/auth";
import { puedeVerEstadisticasWeb } from "@/lib/permisos";
import { createAdminClient } from "@/utils/supabase/admin";
import { obtenerCasosDesdeDB } from "@/lib/casos";
import {
  reconstruirContrasteEdiciones,
  type ContrasteEdiciones,
  type HistorialRow,
} from "@/lib/estadisticas-web-ediciones";

type Resultado = { error: string } | { data: ContrasteEdiciones };

export async function obtenerContrasteEdiciones(): Promise<Resultado> {
  // Gate: mismo criterio que la pestaña. Fail-closed.
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!puedeVerEstadisticasWeb(user.usuario)) {
    return { error: "No autorizado." };
  }

  try {
    const db = createAdminClient() as any;

    // Casos globales (todas las sedes) — la auditoría mira todo el universo.
    const casos = await obtenerCasosDesdeDB();

    // Historial completo (paginado). Solo las 4 columnas necesarias.
    const step = 1000;
    let historial: HistorialRow[] = [];
    for (let from = 0; ; from += step) {
      const { data, error } = await db
        .from("casos_historial")
        .select("caso_id, fecha_cambio, usuario, descripcion_cambio")
        .order("id", { ascending: true })
        .range(from, from + step - 1);
      if (error) {
        console.error("obtenerContrasteEdiciones: error historial:", error.message);
        return { error: "No se pudo leer el historial de cambios." };
      }
      historial = historial.concat((data ?? []) as HistorialRow[]);
      if (!data || data.length < step) break;
    }

    return { data: reconstruirContrasteEdiciones(casos, historial) };
  } catch (e) {
    console.error("obtenerContrasteEdiciones: excepción:", e);
    return { error: "Error inesperado al calcular el contraste de ediciones." };
  }
}
