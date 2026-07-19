"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { puedeAdministrarInventario } from "@/lib/permisos";
import type { ConfigPedidos, ConfiguracionSistema } from "@/types/database.types";

// Valor por defecto cuando no hay tabla o fila en DB
const CONFIG_DEFAULT: ConfigPedidos = {
  abastecimiento: true,
  internos: true,
  reposicion: true,
  modo_prueba: false,
};

/**
 * getConfigPedidos()
 * Lee el estado de los 3 switches desde la tabla configuracion_sistema.
 * Si la tabla no existe o hay error, retorna todo habilitado (fail-safe).
 */
export async function getConfigPedidos(): Promise<ConfigPedidos> {
  try {
    const db = createAdminClient();
    const { data, error } = await (db as unknown as any)
      .from("configuracion_sistema")
      .select("clave, valor")
      .in("clave", ["pedidos_abastecimiento", "pedidos_internos", "pedidos_reposicion", "modo_prueba"]);

    if (error || !data) return CONFIG_DEFAULT;

    const rows = data as { clave: string; valor: string }[];
    const map = Object.fromEntries(rows.map((r) => [r.clave, r.valor === "true"]));

    return {
      abastecimiento: map["pedidos_abastecimiento"] ?? true,
      internos: map["pedidos_internos"] ?? true,
      reposicion: map["pedidos_reposicion"] ?? true,
      modo_prueba: map["modo_prueba"] ?? false,
    };
  } catch {
    return CONFIG_DEFAULT;
  }
}

/**
 * updateConfigPedido()
 * Actualiza un switch en configuracion_sistema.
 * Solo puede ser llamado por admins.
 */
export async function updateConfigPedido(
  clave: "pedidos_abastecimiento" | "pedidos_internos" | "pedidos_reposicion" | "modo_prueba",
  habilitado: boolean
): Promise<{ error: string | null }> {
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) {
    return { error: "No autorizado." };
  }

  try {
    const db = createAdminClient();
    const { error } = await (db as unknown as any)
      .from("configuracion_sistema")
      .upsert(
        { clave, valor: String(habilitado), updated_at: new Date().toISOString() },
        { onConflict: "clave" }
      );

    if (error) return { error: error.message };

    // Acción especial: Limpiar registros si apagan modo prueba
    if (clave === "modo_prueba" && !habilitado) {
      // Usamos db admin para poder borrar donde sea
      await (db as unknown as any).from("historial_pedidos_prueba").delete().neq('id', -1); // deletes all rows
    }

    revalidatePath("/inventario");
    revalidatePath("/administrador"); // Importante
    return { error: null };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "Error desconocido";
    return { error: msg };
  }
}

export interface UltimasActualizaciones {
  maestro: string | null;
  stock: string | null;
  casos: string | null;
}

export async function getUltimasActualizaciones(): Promise<UltimasActualizaciones> {
  const DEFAULT = { maestro: null, stock: null, casos: null };
  try {
    const db = createAdminClient();
    const { data, error } = await (db as unknown as any)
      .from("configuracion_sistema")
      .select("clave, valor, updated_at")
      .in("clave", ["ultima_actualizacion_maestro", "ultima_actualizacion_stock", "ultima_actualizacion_casos"]);

    if (error || !data) return DEFAULT;

    const rows = data as { clave: string; valor: string; updated_at: string }[];
    const map = Object.fromEntries(rows.map((r) => [r.clave, r.updated_at || r.valor]));

    return {
      maestro: map["ultima_actualizacion_maestro"] ?? null,
      stock: map["ultima_actualizacion_stock"] ?? null,
      casos: map["ultima_actualizacion_casos"] ?? null,
    };
  } catch {
    return DEFAULT;
  }
}

// ─── Flag de visibilidad del rastreo público de casos ────────
// Default OFF: si la fila no existe en configuracion_sistema, la feature
// está oculta (el código no se muestra y la página de rastreo no es accesible).
export async function getRastreoActivo(): Promise<boolean> {
  try {
    const db = createAdminClient();
    const { data, error } = await (db as unknown as any)
      .from("configuracion_sistema")
      .select("valor")
      .eq("clave", "rastreo_activo")
      .maybeSingle();
    if (error || !data) return false;
    return data.valor === "true";
  } catch {
    return false;
  }
}

export async function updateRastreoActivo(
  habilitado: boolean
): Promise<{ error: string | null }> {
  const user = await getSession();
  if (!user || user.role !== "admin") return { error: "No autorizado." };
  try {
    const db = createAdminClient();
    const { error } = await (db as unknown as any)
      .from("configuracion_sistema")
      .upsert(
        { clave: "rastreo_activo", valor: String(habilitado), updated_at: new Date().toISOString() },
        { onConflict: "clave" }
      );
    if (error) return { error: error.message };
    revalidatePath("/administrador");
    revalidatePath("/cuestionario");
    return { error: null };
  } catch (e: unknown) {
    return { error: e instanceof Error ? e.message : "Error desconocido" };
  }
}
