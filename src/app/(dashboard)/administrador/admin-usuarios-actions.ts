"use server";

import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { hashPassword, generarPasswordTemporal } from "@/lib/password";
import { enviarCredencialesUsuario } from "@/lib/email";
import type { UserRole } from "@/lib/permisos";

// ============================================================
// Server actions del Maestro de Usuarios (solo admin).
// CRUD sobre la tabla `usuarios` (perfil + credenciales), en paralelo al
// Maestro de Sucursales. Los técnicos creados aquí quedan disponibles para
// asignarse a sedes desde el Maestro de Sucursales (getTecnicos: role='tecnico'
// + activo=true). NO gestiona la relación técnico↔sucursal (eso vive en la
// tabla puente `sucursal_tecnicos`, que administra el Maestro de Sucursales).
//
// Los usuarios creados viven SOLO en la BD (fuente de verdad). El snapshot
// SUCURSALES_DATA (constants.ts) queda como respaldo histórico de los usuarios
// que ya estaban ahí; el camino normal lee 100% de la BD.
// ============================================================

const ROLES_VALIDOS: UserRole[] = ["admin", "tecnico", "subdealer", "almacenero", "comercial"];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function requireAdmin() {
  const user = await getSession();
  if (!user || user.role !== "admin") return null;
  return user;
}

export interface UsuarioMaestro {
  usuario: string;
  email: string;
  responsable: string;
  telefono: string;
  ciudad: string;
  role: UserRole;
  maneja_stock: boolean;
  id_db: number | null;
  es_tecnico_adicional: boolean;
  activo: boolean;
  /** N.º de sedes asignadas en sucursal_tecnicos (solo relevante para técnicos). */
  sedes_asignadas: number;
}

export interface CrearUsuarioInput {
  responsable: string;
  email: string;
  role: UserRole;
  usuario?: string;      // slug opcional; si falta se deriva del correo
  telefono?: string;
  ciudad?: string;
  maneja_stock?: boolean;
  es_tecnico_adicional?: boolean;
  id_db?: number | null;
}

export interface EditarUsuarioInput {
  responsable: string;
  role: UserRole;
  telefono?: string;
  ciudad?: string;
  maneja_stock?: boolean;
  es_tecnico_adicional?: boolean;
  id_db?: number | null;
}

// ─── Helpers de saneo/derivación ──────────────────────────────
const limpiar = (v: string | null | undefined, max = 200) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

/** Deriva el slug de login del correo: "jose.callirgos@x" → "jose_callirgos". */
function slugDesdeEmail(email: string): string {
  return email
    .split("@")[0]
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function sanearSlug(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
}

// ─── Lectura: todos los usuarios + nº de sedes por técnico ─────
export async function obtenerUsuariosMaestro(): Promise<
  { usuarios: UsuarioMaestro[] } | { error: string }
> {
  const user = await requireAdmin();
  if (!user) return { error: "No autorizado." };
  const db = createAdminClient() as any;

  const [usrRes, stRes] = await Promise.all([
    db
      .from("usuarios")
      .select(
        "usuario, email, responsable, telefono, ciudad, role, maneja_stock, id_db, es_tecnico_adicional, activo"
      )
      .order("role")
      .order("responsable"),
    db.from("sucursal_tecnicos").select("usuario"),
  ]);

  if (usrRes.error) {
    console.error("obtenerUsuariosMaestro:", usrRes.error.message);
    return { error: "No se pudieron cargar los usuarios." };
  }

  const sedesPorUsuario: Record<string, number> = {};
  for (const st of (stRes.data ?? []) as { usuario: string }[]) {
    sedesPorUsuario[st.usuario] = (sedesPorUsuario[st.usuario] ?? 0) + 1;
  }

  const usuarios: UsuarioMaestro[] = (usrRes.data ?? []).map((u: any) => ({
    usuario: u.usuario,
    email: u.email,
    responsable: u.responsable ?? "",
    telefono: u.telefono ?? "",
    ciudad: u.ciudad ?? "",
    role: u.role as UserRole,
    maneja_stock: !!u.maneja_stock,
    id_db: typeof u.id_db === "number" ? u.id_db : null,
    es_tecnico_adicional: !!u.es_tecnico_adicional,
    activo: u.activo !== false,
    sedes_asignadas: sedesPorUsuario[u.usuario] ?? 0,
  }));

  return { usuarios };
}

// ─── Crear usuario (perfil + credencial + correo) ─────────────
export async function crearUsuario(input: CrearUsuarioInput): Promise<
  | { success: true; usuario: string; emailEnviado: boolean; passwordTemporal?: string }
  | { error: string }
> {
  const admin = await requireAdmin();
  if (!admin) return { error: "No autorizado." };

  // Validación
  const responsable = limpiar(input.responsable, 150);
  const email = limpiar(input.email, 100).toLowerCase();
  const role = input.role;
  if (!responsable) return { error: "El nombre del responsable es obligatorio." };
  if (!EMAIL_RE.test(email)) return { error: "El correo no tiene un formato válido." };
  if (!ROLES_VALIDOS.includes(role)) return { error: "Rol no válido." };

  const slug = input.usuario ? sanearSlug(input.usuario) : slugDesdeEmail(email);
  if (!slug) return { error: "No se pudo generar un identificador válido para el usuario." };

  const telefono = limpiar(input.telefono, 30) || null;
  const ciudad = limpiar(input.ciudad, 80) || null;
  const idDb =
    input.id_db == null || Number.isNaN(Number(input.id_db)) ? null : Math.trunc(Number(input.id_db));

  const db = createAdminClient() as any;

  // Unicidad de slug (PK) y correo. La tabla es pequeña: traer todo y comparar
  // en JS evita falsos positivos de ilike (el "_" es comodín en LIKE).
  const { data: existentes, error: errCheck } = await db
    .from("usuarios")
    .select("usuario, email");
  if (errCheck) {
    console.error("crearUsuario (check):", errCheck.message);
    return { error: "No se pudo validar la unicidad. Intenta de nuevo." };
  }
  for (const e of (existentes ?? []) as { usuario: string; email: string }[]) {
    if (e.usuario === slug) return { error: `Ya existe un usuario con el identificador "${slug}".` };
    if ((e.email ?? "").toLowerCase() === email)
      return { error: `Ya existe un usuario con el correo "${email}".` };
  }

  // Credencial
  const passwordTemporal = generarPasswordTemporal(10);
  const password_hash = await hashPassword(passwordTemporal);

  const { error: errIns } = await db.from("usuarios").insert({
    usuario: slug,
    email,
    password_hash,
    responsable,
    telefono,
    ciudad,
    role,
    maneja_stock: !!input.maneja_stock,
    id_db: idDb,
    es_tecnico_adicional: !!input.es_tecnico_adicional,
    activo: true,
    updated_at: new Date().toISOString(),
  });
  if (errIns) {
    console.error("crearUsuario (insert):", errIns.message);
    return { error: "No se pudo crear el usuario." };
  }

  // Correo de credenciales. Si falla, el usuario YA quedó creado: se devuelve la
  // contraseña temporal para que el admin la comparta manualmente (no se pierde).
  const emailEnviado = await enviarCredencialesUsuario({ email, nombre: responsable, password: passwordTemporal, role, ciudad });

  revalidatePath("/administrador");
  return emailEnviado
    ? { success: true, usuario: slug, emailEnviado: true }
    : { success: true, usuario: slug, emailEnviado: false, passwordTemporal };
}

// ─── Editar perfil (no toca email ni contraseña) ──────────────
export async function actualizarPerfilUsuario(
  usuario: string,
  input: EditarUsuarioInput
): Promise<{ success: true } | { error: string }> {
  const admin = await requireAdmin();
  if (!admin) return { error: "No autorizado." };
  if (!usuario) return { error: "Usuario no válido." };

  const responsable = limpiar(input.responsable, 150);
  const role = input.role;
  if (!responsable) return { error: "El nombre del responsable es obligatorio." };
  if (!ROLES_VALIDOS.includes(role)) return { error: "Rol no válido." };

  // Anti-bloqueo: un admin no puede quitarse a sí mismo el rol de administrador.
  if (usuario === admin.usuario && role !== "admin") {
    return { error: "No puedes quitarte a ti mismo el rol de administrador." };
  }

  const db = createAdminClient() as any;
  const idDb =
    input.id_db == null || Number.isNaN(Number(input.id_db)) ? null : Math.trunc(Number(input.id_db));

  const { error } = await db
    .from("usuarios")
    .update({
      responsable,
      telefono: limpiar(input.telefono, 30) || null,
      ciudad: limpiar(input.ciudad, 80) || null,
      role,
      maneja_stock: !!input.maneja_stock,
      es_tecnico_adicional: !!input.es_tecnico_adicional,
      id_db: idDb,
      updated_at: new Date().toISOString(),
    })
    .eq("usuario", usuario);
  if (error) {
    console.error("actualizarPerfilUsuario:", error.message);
    return { error: "No se pudieron guardar los cambios." };
  }
  revalidatePath("/administrador");
  return { success: true };
}

// ─── Activar / Desactivar (activo=false bloquea login) ────────
export async function toggleActivoUsuario(
  usuario: string,
  activo: boolean
): Promise<{ success: true } | { error: string }> {
  const admin = await requireAdmin();
  if (!admin) return { error: "No autorizado." };
  if (!usuario) return { error: "Usuario no válido." };

  // Anti-bloqueo: no puedes desactivar tu propia cuenta.
  if (usuario === admin.usuario && !activo) {
    return { error: "No puedes desactivar tu propia cuenta." };
  }

  const db = createAdminClient() as any;

  // Anti-bloqueo: no dejar el sistema sin ningún administrador activo.
  if (!activo) {
    const { data: objetivo } = await db
      .from("usuarios")
      .select("role")
      .eq("usuario", usuario)
      .maybeSingle();
    if (objetivo?.role === "admin") {
      const { count } = await db
        .from("usuarios")
        .select("usuario", { count: "exact", head: true })
        .eq("role", "admin")
        .eq("activo", true);
      if ((count ?? 0) <= 1) {
        return { error: "No puedes desactivar al único administrador activo." };
      }
    }
  }

  const { error } = await db
    .from("usuarios")
    .update({ activo: !!activo, updated_at: new Date().toISOString() })
    .eq("usuario", usuario);
  if (error) {
    console.error("toggleActivoUsuario:", error.message);
    return { error: "No se pudo actualizar el estado del usuario." };
  }
  revalidatePath("/administrador");
  return { success: true };
}
