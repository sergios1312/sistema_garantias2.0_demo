import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/utils/supabase/admin";
import { SUCURSALES_DATA } from "@/lib/constants";
import type { UserRole } from "@/lib/permisos";

// ============================================================
// src/lib/usuarios-data.ts
// Capa de lectura del PERFIL de usuario desde la tabla `usuarios`.
// SOLO servidor (service-role, RLS cerrado). Reemplaza los lookups que antes
// se hacían contra SUCURSALES_DATA (código).
//
// Disponibilidad: si la BD no responde, degrada al snapshot embebido en
// SUCURSALES_DATA (mismo criterio de fallback que auth.ts:resolverSucursales).
// Esto cubre a los usuarios PRESENTES en el snapshot (mantenerlo sincronizado):
// un usuario que solo exista en BD quedaría sin sesión durante el corte, pero
// su cookie sobrevive y la sesión se restaura al volver la BD. El camino feliz
// lee 100% de la BD.
// ============================================================

export interface PerfilUsuario {
  usuario: string;
  email: string;
  responsable: string;
  telefono: string | null;
  ciudad: string;
  role: UserRole;
  maneja_stock: boolean;
  id_db: number | null;
  es_tecnico_adicional: boolean;
  activo: boolean;
}

// Snapshot de respaldo (solo se usa si la BD falla). Defensa histórica: si
// en el snapshot quedara algún role "sucursal" sin renombrar lo mapea a
// "tecnico" (hoy todas las filas de SUCURSALES_DATA ya son "tecnico").
//
// SEGURIDAD: `activo` se deriva del propio snapshot (no se hardcodea `true`).
// Antes, un usuario DESACTIVADO en BD (activo=false) cuya cookie firmada siga
// viva recuperaba acceso durante CUALQUIER caída/latencia de BD, porque el
// fallback lo marcaba activo. Ahora, para desactivar de verdad a un usuario que
// también está en SUCURSALES_DATA, basta con poner `activo: false` (o quitarlo)
// en su entrada del snapshot — y así la desactivación también aplica offline.
// Los registros sin campo `activo` siguen tratándose como activos (sin regresión).
function desdeSnapshot(): PerfilUsuario[] {
  return SUCURSALES_DATA.map((s: any) => ({
    usuario: s.usuario,
    email: s.correo,
    responsable: s.responsable ?? "",
    telefono: s.telefono ? s.telefono : null,
    ciudad: s.ciudad ?? "",
    role: (s.role === "sucursal" ? "tecnico" : s.role) as UserRole,
    maneja_stock: !!s.maneja_stock,
    id_db: typeof s.id_db === "number" ? s.id_db : null,
    es_tecnico_adicional: !!s.es_tecnico_adicional,
    activo: s.activo !== false,
  }));
}

function normalizar(row: any): PerfilUsuario {
  return {
    usuario: row.usuario,
    email: row.email,
    responsable: row.responsable ?? "",
    telefono: row.telefono ?? null,
    ciudad: row.ciudad ?? "",
    role: row.role as UserRole,
    maneja_stock: !!row.maneja_stock,
    id_db: typeof row.id_db === "number" ? row.id_db : null,
    es_tecnico_adicional: !!row.es_tecnico_adicional,
    activo: row.activo !== false,
  };
}

const COLUMNAS =
  "usuario, email, responsable, telefono, ciudad, role, maneja_stock, id_db, es_tecnico_adicional, activo";

/**
 * Lee TODOS los perfiles una sola vez por request (React cache). Las demás
 * funciones derivan de ésta para no disparar varias queries en un mismo render.
 * Ante error de BD devuelve el snapshot (degradación), nunca lanza.
 */
export const getTodosLosPerfiles = cache(async (): Promise<PerfilUsuario[]> => {
  try {
    const db = createAdminClient() as any;
    const { data, error } = await db.from("usuarios").select(COLUMNAS);
    if (error) {
      console.error("getTodosLosPerfiles: error BD, usando snapshot:", error.message);
      return desdeSnapshot();
    }
    return (data ?? []).map(normalizar);
  } catch (e) {
    console.error("getTodosLosPerfiles: excepción, usando snapshot:", e);
    return desdeSnapshot();
  }
});

/** Perfil por slug (login name). null = no existe (con BD disponible). */
export async function getPerfilPorSlug(usuario: string): Promise<PerfilUsuario | null> {
  if (!usuario) return null;
  const todos = await getTodosLosPerfiles();
  return todos.find((p) => p.usuario === usuario) ?? null;
}

/** Perfil por correo de login (case-insensitive). null = no existe. */
export async function getPerfilPorCorreo(correo: string): Promise<PerfilUsuario | null> {
  if (!correo) return null;
  const email = correo.trim().toLowerCase();
  const todos = await getTodosLosPerfiles();
  return todos.find((p) => p.email.toLowerCase() === email) ?? null;
}

/** Técnicos del sistema activos (role = 'tecnico'). */
export async function getTecnicos(): Promise<PerfilUsuario[]> {
  const todos = await getTodosLosPerfiles();
  return todos.filter((p) => p.role === "tecnico" && p.activo);
}

/** ¿El usuario es un técnico válido? (para el maestro de sucursales). */
export async function esTecnico(usuario: string): Promise<boolean> {
  if (!usuario) return false;
  const todos = await getTodosLosPerfiles();
  return todos.some((p) => p.usuario === usuario && p.role === "tecnico" && p.activo);
}
