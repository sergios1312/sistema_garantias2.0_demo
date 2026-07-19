"use server";

import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { fetchAllParallel } from "@/lib/db";
import type { Caso, CasoConEstado } from "@/types/casos.types";
import { canonizarEstadoCaso } from "@/types/casos.types";

/**
 * Estado a persistir en la carga masiva. Última línea de defensa del catálogo: la
 * columna estado_caso es `text` libre sin CHECK, y este upsert es la única vía de
 * escritura masiva, así que un CSV con nomenclatura vieja revertiría la migración
 * entera sin dejar rastro (este camino no escribe en casos_historial).
 */
function estadoCasoParaCarga(c: Pick<Caso, "estadoCaso" | "fechaSalida">): string | null {
  const canon = canonizarEstadoCaso(c.estadoCaso) ?? c.estadoCaso ?? null;
  // Un caso con salida registrada ya se entregó: TERMINADO solo vale para casos
  // abiertos ("listo para entrega"). Mantiene el paso 2 de la migración.
  if (canon === "TERMINADO" && c.fechaSalida) return "ENTREGADO";
  return canon;
}

// ─── Tipos del resultado ──────────────────────────────────────
interface ActionResult {
  success: boolean;
  mensaje?: string;
  error?: string;
}

// ─── Mapeo de Sucursal Nombre → ID ────────────────────────────
async function obtenerDictSucursales(
  rawClient: ReturnType<typeof createAdminClient>
): Promise<Map<string, number>> {
  const { data: sucursalesRows, error: errSuc } = await (rawClient as any)
    .from("sucursales")
    .select("id, nombre_ciudad");

  if (errSuc) {
    throw new Error("Error conectando a la base de sucursales: " + errSuc.message);
  }

  const dict = new Map<string, number>();
  for (const row of sucursalesRows ?? []) {
    if (row.nombre_ciudad) {
      dict.set(row.nombre_ciudad.toLowerCase().trim(), row.id);
    }
  }
  return dict;
}

// ─── Nueva Server Action: recibe casos ya parseados desde el cliente ──
export async function confirmarSubidaCasos(
  casosParseados: CasoConEstado[]
): Promise<ActionResult> {
  const user = await getSession();
  if (!user || user.role !== "admin") {
    return { success: false, error: "No tienes permisos de administrador." };
  }

  if (!casosParseados || casosParseados.length === 0) {
    return { success: false, error: "No se recibieron casos para procesar." };
  }

  try {
    const rawClient = createAdminClient();
    const dictSucursales = await obtenerDictSucursales(rawClient);

    // Formatear para upsert
    const casosBD = casosParseados.map((c) => {
      let sucId: number | null = null;
      if (c.sucursal) {
        const busqueda = c.sucursal.toLowerCase().trim();
        for (const [nombreDb, idDb] of dictSucursales.entries()) {
          if (busqueda.includes(nombreDb)) {
            sucId = idDb;
            break;
          }
        }
      }

      return {
        numeracion_caso: c.numeracionCaso,
        estado_general: c.estadoGeneral,
        descripcion: c.descripcion || null,
        sucursal_id: sucId,
        cliente: c.cliente || null,
        modelo: c.modelo || null,
        garantia: c.garantia || null,
        // Guarda de servidor: el panel ya canoniza, pero esta acción es la única vía
        // de escritura MASIVA a `casos` y la BD no tiene CHECK sobre estado_caso.
        // Sin esto, un CSV con la nomenclatura retirada revierte la migración entera.
        // El caso TERMINADO+cerrado se lleva a ENTREGADO por el mismo motivo (ver
        // la regla equivalente en CargaCasosPanel).
        estado_caso: estadoCasoParaCarga(c),
        tipo_trabajo: c.tipoTrabajo || null,
        fecha_ingreso: c.fechaIngreso || null,
        fecha_salida: c.fechaSalida || null,
        serie: c.serie ? c.serie.substring(0, 100) : null,
        dni: c.dni ? c.dni.substring(0, 15) : null,
        estado_sistema: c.estadoCarga === "purgado" ? "inactivo" : "activo",
      };
    });

    // Upsert en lotes de 1000
    const BATCH_SIZE = 1000;
    let procesados = 0;

    for (let i = 0; i < casosBD.length; i += BATCH_SIZE) {
      const lote = casosBD.slice(i, i + BATCH_SIZE);
      const { error: errUpsert } = await (rawClient as any)
        .from("casos")
        .upsert(lote, { onConflict: "numeracion_caso" });

      if (errUpsert) {
        return {
          success: false,
          error: `Fallo en el lote de posición ${i}: ` + errUpsert.message,
        };
      }
      procesados += lote.length;
    }

    const fecha = new Date().toISOString();
    await (rawClient as any).from("configuracion_sistema").upsert(
      { clave: "ultima_actualizacion_casos", valor: fecha, updated_at: fecha },
      { onConflict: "clave" }
    );

    // ── Vinculación de Clientes y Equipos (dni → cliente_id, serie → equipo_id) ──
    // Se resuelven los IDs en memoria y se escriben en UN upsert parcial por lote
    // (solo numeracion_caso + columna vinculada), en lugar de un UPDATE por fila
    // (N+1 que con miles de casos excedía el timeout del server action).
    // fetchAllParallel evita el truncado a 1000 filas del límite de PostgREST.
    const [clientesRows, equiposRows] = await Promise.all([
      fetchAllParallel<{ id: number; documento: string | null }>(rawClient, "clientes", "id, documento"),
      fetchAllParallel<{ id: number; serie: string | null }>(rawClient, "equipos", "id, serie"),
    ]);

    const dictClientes = new Map<string, number>();
    for (const cl of clientesRows) {
      if (cl.documento) dictClientes.set(cl.documento.trim(), cl.id);
    }
    const dictEquipos = new Map<string, number>();
    for (const eq of equiposRows) {
      if (eq.serie) dictEquipos.set(eq.serie.trim(), eq.id);
    }

    // Igual que antes, solo se escribe el vínculo cuando HAY match (nunca se
    // pisa un vínculo existente con null).
    const vinculosCliente = casosBD
      .map((c) => ({ numeracion_caso: c.numeracion_caso, cliente_id: c.dni ? dictClientes.get(c.dni.trim()) ?? null : null }))
      .filter((v) => v.cliente_id !== null);
    const vinculosEquipo = casosBD
      .map((c) => ({ numeracion_caso: c.numeracion_caso, equipo_id: c.serie ? dictEquipos.get(c.serie.trim()) ?? null : null }))
      .filter((v) => v.equipo_id !== null);

    for (const [vinculos, etiqueta] of [
      [vinculosCliente, "clientes"],
      [vinculosEquipo, "equipos"],
    ] as const) {
      for (let i = 0; i < vinculos.length; i += BATCH_SIZE) {
        const lote = vinculos.slice(i, i + BATCH_SIZE);
        const { error: errVinc } = await (rawClient as any)
          .from("casos")
          .upsert(lote, { onConflict: "numeracion_caso" });
        if (errVinc) {
          console.error(`Error vinculando ${etiqueta} (lote ${i}):`, errVinc.message);
        }
      }
    }

    revalidatePath("/estadisticas");
    revalidatePath("/casos");

    return {
      success: true,
      mensaje: `Sincronización completada. ${procesados.toLocaleString()} casos procesados y vinculados en la base de datos.`,
    };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Error interno desconocido.";
    return { success: false, error: "Error fatal de servidor: " + msg };
  }
}

/**
 * obtenerCasosExistentesDetalle()
 * Devuelve un array con los datos clave de todos los casos actuales.
 * Utilizado por el Panel de Carga para detectar cambios reales (Smart Diffing).
 */
export async function obtenerCasosExistentesDetalle(): Promise<any[]> {
  // Uso exclusivo del Panel de Carga (admin). Sin este guard, cualquier
  // visitante sin sesión podía invocar el action y descargar todos los casos.
  const user = await getSession();
  if (!user || user.role !== "admin") return [];

  const supabase = createAdminClient();
  try {
    // fetchAllParallel pagina de 1000 en 1000: sin esto, el Smart Diffing del
    // Panel de Carga comparaba contra solo las primeras 1000 filas (límite por
    // defecto de PostgREST) y re-subía casos sin cambios.
    const data = await fetchAllParallel<any>(
      supabase,
      "casos",
      "numeracion_caso, estado_general, descripcion, cliente, modelo, garantia, " +
        "estado_caso, tipo_trabajo, fecha_ingreso, fecha_salida, serie, dni, " +
        "estado_sistema, sucursales(nombre_ciudad)",
      "numeracion_caso"
    );
    return data.filter((c: any) => c.numeracion_caso !== "0000");
  } catch (error) {
    console.error("Error obteniendo detalle de casos:", error);
    return [];
  }
}
