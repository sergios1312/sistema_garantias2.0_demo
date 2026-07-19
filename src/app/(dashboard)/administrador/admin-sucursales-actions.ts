"use server";

import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { getTecnicos, esTecnico } from "@/lib/usuarios-data";
import { calcularPuntos, nivelPorPuntos, type NivelCarga } from "@/lib/geo";

// ============================================================
// Server actions del Maestro de Sucursales (solo admin).
// Gestiona datos de sede, estados (saturada/activa) y la asignación
// N:M de técnicos (tabla puente sucursal_tecnicos). NO crea usuarios
// (solo asigna técnicos ya existentes).
// ============================================================

async function requireAdmin() {
  const user = await getSession();
  if (!user || user.role !== "admin") return null;
  return user;
}

export interface TecnicoAsignado {
  usuario: string;
  nombre: string;
  correo: string;
  principal: boolean;
}
export interface TecnicoDisponible {
  usuario: string;
  nombre: string;
  correo: string;
}
export interface SucursalMaestro {
  id: number;
  nombre_ciudad: string;
  direccion: string | null;
  referencia: string | null;
  telefono: string | null;
  url_maps: string | null;
  latitud: number | null;
  longitud: number | null;
  saturada: boolean;
  activa: boolean;
  puntos: number;
  nivel: NivelCarga;
  tecnicos: TecnicoAsignado[];
}

// ─── Lectura: sucursales + técnicos + carga ───────────────────
export async function obtenerSucursalesMaestro(): Promise<
  { sucursales: SucursalMaestro[]; disponibles: TecnicoDisponible[] } | { error: string }
> {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;

  // Técnicos del sistema (tabla `usuarios`, role = 'tecnico').
  const disponibles: TecnicoDisponible[] = (await getTecnicos()).map((t) => ({
    usuario: t.usuario,
    nombre: t.responsable,
    correo: t.email,
  }));
  const nombrePorSlug = new Map(disponibles.map((d) => [d.usuario, d.nombre]));
  const correoPorSlug = new Map(disponibles.map((d) => [d.usuario, d.correo]));

  const [sucRes, stRes, casosRes] = await Promise.all([
    db.from("sucursales").select("*").order("nombre_ciudad"),
    db.from("sucursal_tecnicos").select("sucursal_id, usuario, principal"),
    db.from("casos").select("sucursal_id, fecha_ingreso").eq("estado_sistema", "activo").is("fecha_salida", null),
  ]);

  if (sucRes.error) {
    console.error("obtenerSucursalesMaestro:", sucRes.error.message);
    return { error: "No se pudieron cargar las sucursales." };
  }

  // Puntos por sucursal (ingresado ×1, sin-ingresar ×0.5).
  const agg: Record<number, { ing: number; sin: number }> = {};
  for (const c of (casosRes.data ?? []) as { sucursal_id: number | null; fecha_ingreso: string | null }[]) {
    if (!c.sucursal_id) continue;
    if (!agg[c.sucursal_id]) agg[c.sucursal_id] = { ing: 0, sin: 0 };
    if (c.fecha_ingreso) agg[c.sucursal_id].ing++;
    else agg[c.sucursal_id].sin++;
  }

  // Técnicos asignados por sucursal.
  const tecPorSuc: Record<number, TecnicoAsignado[]> = {};
  for (const st of (stRes.data ?? []) as { sucursal_id: number; usuario: string; principal: boolean }[]) {
    if (!tecPorSuc[st.sucursal_id]) tecPorSuc[st.sucursal_id] = [];
    tecPorSuc[st.sucursal_id].push({
      usuario: st.usuario,
      nombre: nombrePorSlug.get(st.usuario) ?? st.usuario,
      correo: correoPorSlug.get(st.usuario) ?? "",
      principal: !!st.principal,
    });
  }

  const sucursales: SucursalMaestro[] = (sucRes.data ?? []).map((s: any) => {
    const a = agg[s.id] ?? { ing: 0, sin: 0 };
    const puntos = calcularPuntos(a.ing, a.sin);
    return {
      id: s.id,
      nombre_ciudad: s.nombre_ciudad,
      direccion: s.direccion ?? null,
      referencia: s.referencia ?? null,
      telefono: s.telefono ?? null,
      url_maps: s.url_maps ?? null,
      latitud: s.latitud ?? null,
      longitud: s.longitud ?? null,
      saturada: !!s.saturada,
      activa: !!s.activa,
      puntos,
      nivel: s.saturada ? "rojo" : nivelPorPuntos(puntos),
      tecnicos: tecPorSuc[s.id] ?? [],
    };
  });

  return { sucursales, disponibles };
}

// ─── Editar datos de la sede ──────────────────────────────────
export async function actualizarDatosSucursal(
  id: number,
  datos: {
    direccion?: string | null;
    referencia?: string | null;
    telefono?: string | null;
    url_maps?: string | null;
    latitud?: number | null;
    longitud?: number | null;
  }
) {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;

  const limpiarTexto = (v: string | null | undefined) =>
    typeof v === "string" ? (v.trim().slice(0, 500) || null) : null;
  const limpiarCoord = (v: number | null | undefined, min: number, max: number) => {
    if (v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) return null;
    return n;
  };

  const updates = {
    direccion: limpiarTexto(datos.direccion),
    referencia: limpiarTexto(datos.referencia),
    telefono: limpiarTexto(datos.telefono),
    url_maps: limpiarTexto(datos.url_maps),
    latitud: limpiarCoord(datos.latitud, -90, 90),
    longitud: limpiarCoord(datos.longitud, -180, 180),
  };

  const { error } = await db.from("sucursales").update(updates).eq("id", id);
  if (error) {
    console.error("actualizarDatosSucursal:", error.message);
    return { error: "No se pudieron guardar los datos." };
  }
  revalidatePath("/administrador");
  revalidatePath("/cuestionario");
  return { success: true };
}

// ─── Estados: saturada / activa ───────────────────────────────
export async function toggleSaturadaSucursal(id: number, valor: boolean) {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;
  const { error } = await db.from("sucursales").update({ saturada: !!valor }).eq("id", id);
  if (error) return { error: "No se pudo actualizar el estado." };
  revalidatePath("/administrador");
  revalidatePath("/cuestionario");
  return { success: true };
}

export async function toggleActivaSucursal(id: number, valor: boolean) {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;
  const { error } = await db.from("sucursales").update({ activa: !!valor }).eq("id", id);
  if (error) return { error: "No se pudo actualizar el estado." };
  revalidatePath("/administrador");
  revalidatePath("/cuestionario");
  return { success: true };
}

// ─── Asignación de técnicos (tabla puente N:M) ────────────────
export async function asignarTecnico(sucursalId: number, usuario: string, principal: boolean = false) {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  if (!(await esTecnico(usuario))) return { error: "Técnico no válido." };
  const db = createAdminClient() as any;

  // Insertar/actualizar la asignación PRIMERO (así el técnico nunca queda sin
  // principal si una operación posterior falla a mitad).
  const { error } = await db
    .from("sucursal_tecnicos")
    .upsert({ sucursal_id: sucursalId, usuario, principal: !!principal }, { onConflict: "sucursal_id,usuario" });
  if (error) {
    console.error("asignarTecnico:", error.message);
    return { error: "No se pudo asignar el técnico." };
  }

  // Una sola sede "principal" por técnico: si ésta lo es, quita el flag de las DEMÁS.
  if (principal) {
    const { error: errClean } = await db
      .from("sucursal_tecnicos")
      .update({ principal: false })
      .eq("usuario", usuario)
      .neq("sucursal_id", sucursalId);
    if (errClean) console.error("asignarTecnico (limpiar principal):", errClean.message);
  }
  revalidatePath("/administrador");
  return { success: true };
}

export async function quitarTecnico(sucursalId: number, usuario: string) {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;

  // ¿Era esta su sede principal? (para promover otra si hace falta)
  const { data: fila } = await db
    .from("sucursal_tecnicos")
    .select("principal")
    .eq("sucursal_id", sucursalId)
    .eq("usuario", usuario)
    .maybeSingle();

  const { error } = await db
    .from("sucursal_tecnicos")
    .delete()
    .eq("sucursal_id", sucursalId)
    .eq("usuario", usuario);
  if (error) {
    console.error("quitarTecnico:", error.message);
    return { error: "No se pudo quitar el técnico." };
  }

  // Si se quitó la sede principal y al técnico le quedan otras, promover una
  // a principal para que no quede sin sede base.
  if (fila?.principal) {
    const { data: restantes } = await db
      .from("sucursal_tecnicos")
      .select("sucursal_id")
      .eq("usuario", usuario)
      .order("sucursal_id")
      .limit(1);
    if (restantes && restantes.length > 0) {
      await db
        .from("sucursal_tecnicos")
        .update({ principal: true })
        .eq("usuario", usuario)
        .eq("sucursal_id", restantes[0].sucursal_id);
    }
  }

  revalidatePath("/administrador");
  return { success: true };
}
