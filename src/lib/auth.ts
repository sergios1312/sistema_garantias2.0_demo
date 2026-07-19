import { cookies } from "next/headers";
import { cache } from "react";
import { createHash, createHmac, timingSafeEqual } from "crypto";
import { getPerfilPorSlug } from "@/lib/usuarios-data";
import { createAdminClient } from "@/utils/supabase/admin";
import type { UserRole } from "@/lib/permisos";

// ============================================================
// src/lib/auth.ts
// Sesión basada en cookie FIRMADA (HMAC-SHA256).
//
// La cookie `sede_session` guarda "<usuario>.<exp>.<ver>.<firma>":
//   · exp   = expiración unix (segundos). La sesión caduca server-side
//             aunque la cookie sobreviva en el navegador.
//   · ver   = versión de credencial (derivada del password_hash). Al cambiar
//             la contraseña TODAS las sesiones previas del usuario se
//             invalidan de inmediato.
//   · firma = HMAC-SHA256("<usuario>|<exp>|<ver>") con SESSION_SECRET
//             (nadie puede falsificarla ni alterar exp/ver).
//
// La metadata del usuario (role, ciudad, correo…) se lee de la tabla
// `usuarios` (vía usuarios-data.ts; degrada al snapshot si la BD falla).
// La RELACIÓN técnico↔sucursal vive en la BD (tabla `sucursal_tecnicos`):
// `sucursales` = todas sus sedes asignadas, `id_db` = su sede PRINCIPAL.
// ============================================================

export interface SessionUser {
  usuario: string;
  ciudad: string;
  responsable: string;
  telefono: string;
  correo: string;
  role: UserRole;
  maneja_stock: boolean;
  email: string;
  /** Sucursal PRINCIPAL (sede base) — para crear casos, inventario, identidad. */
  id_db?: number;
  /** TODAS las sucursales asignadas — para VER/editar casos y estadísticas. */
  sucursales: number[];
  es_tecnico_adicional?: boolean;
}

export const SESSION_COOKIE = "sede_session";

/** Duración de la sesión (30 días). Compartida con el maxAge de la cookie. */
export const SESSION_DURACION_SEG = 60 * 60 * 24 * 30;

function getSecret(): string | null {
  const s = process.env.SESSION_SECRET;
  return s && s.length > 0 ? s : null;
}

function firmar(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

/** Versión de credencial: cambia cuando cambia el password_hash. */
function versionCredencial(passwordHash: string | null | undefined): string {
  return createHash("sha256").update(passwordHash ?? "").digest("hex").slice(0, 12);
}

/**
 * Lee la versión de credencial vigente del usuario desde la tabla `usuarios`.
 * Devuelve null si la BD no responde (el llamador decide no invalidar por
 * un problema de disponibilidad, no de seguridad).
 */
async function obtenerVersionCredencial(usuario: string): Promise<string | null> {
  try {
    const db = createAdminClient() as any;
    const { data, error } = await db
      .from("usuarios")
      .select("password_hash")
      .eq("usuario", usuario)
      .maybeSingle();
    if (error) {
      console.error("obtenerVersionCredencial: error BD:", error.message);
      return null;
    }
    return versionCredencial(data?.password_hash);
  } catch (e) {
    console.error("obtenerVersionCredencial: excepción:", e);
    return null;
  }
}

/**
 * Devuelve el valor firmado para la cookie de sesión:
 * "<usuario>.<exp>.<ver>.<firma>".
 * Lanza si SESSION_SECRET no está configurado (fail-closed en login).
 */
export async function crearValorSesion(usuario: string): Promise<string> {
  const secret = getSecret();
  if (!secret) {
    throw new Error("SESSION_SECRET no está configurado en el entorno.");
  }
  // Fail-closed: la versión de credencial DEBE leerse de la BD. Si firmáramos
  // con una versión de relleno (hash vacío) cuando la lectura falla, getSession
  // —que lee la versión REAL en cada request— la rechazaría de inmediato,
  // expulsando al usuario recién logueado en un bucle confuso. Mejor abortar con
  // error claro; ambos llamadores (login y cambio de contraseña) ya capturan la
  // excepción y muestran un mensaje en lugar de un 500.
  const ver = await obtenerVersionCredencial(usuario);
  if (ver === null) {
    throw new Error("No se pudo verificar la credencial del usuario (BD no disponible).");
  }
  const exp = Math.floor(Date.now() / 1000) + SESSION_DURACION_SEG;
  const firma = firmar(`${usuario}|${exp}|${ver}`, secret);
  return `${usuario}.${exp}.${ver}.${firma}`;
}

/**
 * Resuelve las sucursales asignadas a un técnico desde la tabla puente.
 * Fallback robusto: si la BD falla o no hay filas, usa la sede de planta
 * de SUCURSALES_DATA (no rompe el login ni el acceso existente).
 */
async function resolverSucursales(
  usuario: string,
  idDbPlanta?: number
): Promise<{ sucursales: number[]; principal?: number; ciudadPrincipal?: string }> {
  try {
    const db = createAdminClient() as any;
    const { data, error } = await db
      .from("sucursal_tecnicos")
      .select("sucursal_id, principal, sucursales(nombre_ciudad)")
      .eq("usuario", usuario);
    if (!error && data && data.length > 0) {
      const sucursales = data.map((r: any) => r.sucursal_id as number);
      const principalRow = data.find((r: any) => r.principal) ?? data[0];
      return {
        sucursales,
        principal: principalRow.sucursal_id,
        ciudadPrincipal: principalRow.sucursales?.nombre_ciudad ?? undefined,
      };
    }
  } catch (e) {
    console.error("resolverSucursales: fallo BD, fallback a SUCURSALES_DATA:", e);
  }
  // Fallback: sede de planta definida en el código.
  return idDbPlanta ? { sucursales: [idDbPlanta], principal: idDbPlanta } : { sucursales: [] };
}

// getSession se memoiza por request (React cache) para no consultar la BD
// repetidas veces dentro del mismo render/acción.
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const secret = getSecret();
  if (!secret) return null; // sin secreto, ninguna sesión es válida (fail-closed)

  const cookieStore = await cookies();
  const raw = cookieStore.get(SESSION_COOKIE)?.value;
  if (!raw) return null;

  // Formato "<usuario>.<exp>.<ver>.<firma>". Los slugs no contienen puntos,
  // pero por robustez se parsea desde el final. Las cookies con el formato
  // antiguo "<usuario>.<firma>" quedan inválidas (re-login único tras deploy).
  const parts = raw.split(".");
  if (parts.length < 4) return null;
  const firma = parts.pop() as string;
  const ver = parts.pop() as string;
  const expStr = parts.pop() as string;
  const usuario = parts.join(".");
  if (!usuario) return null;

  const esperada = firmar(`${usuario}|${expStr}|${ver}`, secret);
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  // Comparación de tiempo constante (requiere misma longitud).
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  // Expiración server-side.
  const exp = parseInt(expStr, 10);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) return null;

  const user = await getPerfilPorSlug(usuario);
  // Cuenta inexistente o desactivada (activo=false) ⇒ sin sesión válida.
  if (!user || !user.activo) return null;

  // Revocación por cambio de contraseña: la versión firmada debe seguir
  // vigente. Si la BD no responde (null) no se invalida — disponibilidad.
  const verActual = await obtenerVersionCredencial(usuario);
  if (verActual !== null && verActual !== ver) return null;

  const idDbPlanta = user.id_db ?? undefined;

  // Solo los técnicos filtran por sede. admin/comercial ven todo
  // (tieneAccesoGlobal); almacenero/subdealer no filtran casos por sucursal.
  let sucursales: number[] = [];
  let principal: number | undefined = idDbPlanta;
  let ciudad: string = user.ciudad;
  if (user.role === "tecnico") {
    const r = await resolverSucursales(usuario, idDbPlanta);
    sucursales = r.sucursales;
    principal = r.principal ?? idDbPlanta;
    // La ciudad "real" del técnico es la de su sede principal en BD, para
    // mantener coherencia con id_db cuando el admin lo mueve de sede en el maestro.
    if (r.ciudadPrincipal) ciudad = r.ciudadPrincipal;
  } else if (idDbPlanta) {
    sucursales = [idDbPlanta];
  }

  // El perfil viene de la tabla `usuarios` (sin PIN), así que nada sensible
  // viaja al navegador. Se arma el SessionUser explícitamente; `correo` y
  // `email` son alias del mismo correo (compat con componentes nuevos y viejos).
  return {
    usuario: user.usuario,
    ciudad,
    responsable: user.responsable,
    telefono: user.telefono ?? "",
    correo: user.email,
    role: user.role,
    maneja_stock: user.maneja_stock,
    email: user.email,
    id_db: principal,
    sucursales,
    es_tecnico_adicional: user.es_tecnico_adicional,
  };
});
