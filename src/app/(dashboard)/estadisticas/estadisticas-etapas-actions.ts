"use server";

// ============================================================
// Server action de "Demora media por etapa" (dashboard de estadísticas).
// Lee casos + casos_historial y reconstruye la duración por etapa (bucket de
// estados) promediada por sucursal. Solo roles con acceso global (admin/comercial),
// porque el gráfico compara TODAS las sucursales.
// ============================================================
import { getSession } from "@/lib/auth";
import { tieneAccesoGlobal } from "@/lib/permisos";
import { createAdminClient } from "@/utils/supabase/admin";
import {
  reconstruirDemoraPorEtapa,
  type CasoEtapa,
  type HistorialEstadoRow,
  type DemoraEtapaResultado,
} from "@/lib/estadisticas-etapas";

type Resultado = { error: string } | { data: DemoraEtapaResultado };

export async function obtenerDemoraPorEtapa(): Promise<Resultado> {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!tieneAccesoGlobal(user.role)) return { error: "No autorizado." };

  try {
    const db = createAdminClient() as any;
    const step = 1000;

    // Casos activos con las fechas necesarias + nombre de sucursal.
    let casos: CasoEtapa[] = [];
    for (let from = 0; ; from += step) {
      const { data, error } = await db
        .from("casos")
        .select("id, created_at, fecha_ingreso, fecha_salida, estado_sistema, numeracion_caso, sucursales(nombre_ciudad)")
        .eq("estado_sistema", "activo")
        .order("id", { ascending: true })
        .range(from, from + step - 1);
      if (error) {
        console.error("obtenerDemoraPorEtapa: error casos:", error.message);
        return { error: "No se pudieron leer los casos." };
      }
      const rows = (data ?? []) as any[];
      casos = casos.concat(
        rows
          .filter((r) => r.numeracion_caso !== "0000")
          .map((r) => ({
            id: r.id,
            sucursal: r.sucursales ? r.sucursales.nombre_ciudad : "Sin sucursal",
            created_at: r.created_at ?? null,
            fecha_ingreso: r.fecha_ingreso ?? null,
            fecha_salida: r.fecha_salida ?? null,
          }))
      );
      if (rows.length < step) break;
    }

    // Historial completo (para las transiciones de estado).
    let historial: HistorialEstadoRow[] = [];
    for (let from = 0; ; from += step) {
      const { data, error } = await db
        .from("casos_historial")
        .select("caso_id, fecha_cambio, descripcion_cambio")
        .order("id", { ascending: true })
        .range(from, from + step - 1);
      if (error) {
        console.error("obtenerDemoraPorEtapa: error historial:", error.message);
        return { error: "No se pudo leer el historial." };
      }
      const rows = (data ?? []) as HistorialEstadoRow[];
      historial = historial.concat(rows);
      if (rows.length < step) break;
    }

    return { data: reconstruirDemoraPorEtapa(casos, historial) };
  } catch (e) {
    console.error("obtenerDemoraPorEtapa: excepción:", e);
    return { error: "Error inesperado al calcular la demora por etapa." };
  }
}
