// ============================================================
// src/lib/casos.ts — Pipeline de datos de casos desde DB
// SERVER ONLY — No importar desde Client Components.
// ============================================================
import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { contarDiasHabiles, diferenciaDiasCalendario } from "@/lib/rtat";
import { fechaHoyLima } from "@/lib/timezone";
import { PLAZOS_IDEALES, ESTADOS_SIN_SLA } from "@/types/casos.types";
import type { Caso, ClasificacionSLA } from "@/types/casos.types";

// ─── Clasificación SLA ───────────────────────────────────────
// Compara el SLA (días hábiles que el técnico estuvo trabajando el caso,
// fecha_inicio → fecha_salida) con el plazo ideal del tipo de trabajo:
//   · sla ≤ plazo        → A TIEMPO
//   · sla ≤ plazo × 2    → APLAZADO
//   · sla > plazo × 2    → ATRASADO
// Devuelve null si no hay sla o el tipo de trabajo no tiene plazo definido.
export function clasificarSLA(
  sla: number | null,
  tipoTrabajo: string
): ClasificacionSLA {
  if (sla === null) return null;
  const plazo = PLAZOS_IDEALES[tipoTrabajo];
  if (!plazo) return null;

  if (sla <= plazo) return "A TIEMPO";
  if (sla <= plazo * 2) return "APLAZADO";
  return "ATRASADO";
}

// ─── Periodo mensual ─────────────────────────────────────────
function periodoMensual(fechaSalida: string | null): string | null {
  if (!fechaSalida) return null;
  return fechaSalida.slice(0, 7); // YYYY-MM
}

// ─── Lector de Casos desde Base de Datos (paralelo) ──────────
// `sedes` (opcional): limita los casos a esas sucursales — lo usan los roles
// SIN acceso global (técnicos) para no enviar al navegador casos ajenos con
// datos personales. Fail-closed: lista vacía no devuelve ningún caso.
export async function obtenerCasosDesdeDB(sedes?: number[]): Promise<Caso[]> {
  const db = createAdminClient() as any;
  const hoy = fechaHoyLima();

  // Solo las columnas que consume el mapeo de abajo: select("*") arrastraba
  // todas las columnas de la tabla (incluidas las jsonb de archivos adjuntos)
  // en cada carga de Estadísticas/Casos/Reportes.
  const COLUMNAS =
    "id, numeracion_caso, estado_general, descripcion, cliente, modelo, garantia, " +
    "estado_caso, tipo_trabajo, fecha_ingreso, fecha_inicio, fecha_salida, serie, dni, " +
    "sucursales(nombre_ciudad)";

  const aplicarSedes = (q: any) =>
    sedes ? q.in("sucursal_id", sedes.length > 0 ? sedes : [-1]) : q;

  // Usar fetch paralelo: primer batch obtiene count, el resto en paralelo
  const step = 1000;
  const { data: firstBatch, error, count } = await aplicarSedes(
    db.from("casos")
      .select(COLUMNAS, { count: "exact" })
      .eq("estado_sistema", "activo")
  )
    .order("numeracion_caso", { ascending: false })
    .range(0, step - 1);

  if (error) {
    console.error("Error obteniendo casos desde DB:", error);
    return [];
  }

  let allRows: any[] = firstBatch || [];

  // Disparar el resto de bloques en paralelo si hay más
  if (count && count > step) {
    const totalBatches = Math.ceil(count / step);
    const promises = [];
    for (let i = 1; i < totalBatches; i++) {
      const from = i * step;
      promises.push(
        aplicarSedes(
          db.from("casos")
            .select(COLUMNAS)
            .eq("estado_sistema", "activo")
        )
          .order("numeracion_caso", { ascending: false })
          .range(from, from + step - 1)
      );
    }
    const results = await Promise.all(promises);
    for (const res of results) {
      // Antes se ignoraba res.error → si un bloque fallaba se perdían casos
      // en silencio (reporte/notificaciones sobre datos incompletos). Ahora se
      // registra de forma visible para detectarlo.
      if (res.error) {
        console.error("⚠️ Error en batch paralelo de casos (datos posiblemente incompletos):", res.error.message);
        continue;
      }
      if (res.data) allRows = allRows.concat(res.data);
    }
  }

  // Transformar a tipo Caso
  return allRows
    .filter((row: any) => row.numeracion_caso !== "0000")
    .map((row: any) => {
      // SLA = días hábiles fecha_inicio → fecha_salida (o hoy si abierto).
      // Para casos abiertos crece día a día; al cerrar se congela.
      // fecha_inicio = cuándo el técnico EMPEZÓ a trabajar el caso (solo presente
      // en casos creados en el sistema nuevo). Los casos históricos migrados de
      // Lark no la tienen, así que usamos fecha_ingreso (recepción) como inicio
      // para que NO queden excluidos de los dashboards de evolución/SLA por tener
      // clasificacionSLA = null. Para casos nuevos sigue usándose fecha_inicio.
      // Cierres especiales (DEVUELTO / CAMBIO DE EQUIPO): el SLA NO cuenta para
      // estadísticas, así que se deja en null (no se promedia ni clasifica).
      const sinSla = ESTADOS_SIN_SLA.includes(row.estado_caso || "");
      const inicioSla = row.fecha_inicio || row.fecha_ingreso;
      const slaRaw = !sinSla && inicioSla
        ? contarDiasHabiles(inicioSla, row.fecha_salida ?? hoy)
        : null;
      const slaFinal = slaRaw !== null && slaRaw >= 0 ? slaRaw : null;

      // Duración = días calendario fecha_ingreso → fecha_salida (o hoy si abierto).
      const duracionRaw = row.fecha_ingreso
        ? diferenciaDiasCalendario(row.fecha_ingreso, row.fecha_salida ?? hoy)
        : null;
      const duracionFinal = duracionRaw !== null && duracionRaw >= 0 ? duracionRaw : null;

      const periodo = periodoMensual(row.fecha_salida);
      const clasificacion = sinSla ? null : clasificarSLA(slaFinal, row.tipo_trabajo || "SIN TIPO");
      const sucursalNombre = row.sucursales ? row.sucursales.nombre_ciudad : "Sin sucursal";

      return {
        id: row.id,
        numeracionCaso: row.numeracion_caso,
        estadoGeneral: row.estado_general || "ABIERTO",
        descripcion: row.descripcion || "",
        sucursal: sucursalNombre,
        cliente: row.cliente || "",
        modelo: row.modelo || "",
        garantia: row.garantia || "",
        estadoCaso: row.estado_caso || "SIN ESTADO",
        tipoTrabajo: row.tipo_trabajo || "SIN TIPO",
        fechaIngreso: row.fecha_ingreso || null,
        fechaInicio: row.fecha_inicio || null,
        fechaSalida: row.fecha_salida || null,
        periodoMensual: periodo,
        sla: slaFinal,
        duracion: duracionFinal,
        clasificacionSLA: clasificacion,
        serie: row.serie || "",
        dni: row.dni || "",
      };
    });
}
