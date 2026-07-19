import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { hashPassword, verifyPassword } from "@/lib/password";

// ============================================================
// src/lib/usuarios.ts
// Acceso a credenciales de login (tabla `usuarios`, RLS cerrado).
// SOLO servidor: usa el service-role para leer/escribir la tabla.
// ============================================================

export const MIN_PASSWORD_LEN = 6;

interface UsuarioRow {
  password_hash: string;
}

/**
 * Verifica que `password` coincida con el hash guardado para `usuario` (slug).
 * Devuelve false ante cualquier problema (usuario inexistente, error de BD).
 */
export async function verificarCredenciales(
  usuario: string,
  password: string
): Promise<boolean> {
  if (!usuario || !password) return false;

  const db = createAdminClient() as any;
  const { data, error } = await db
    .from("usuarios")
    .select("password_hash")
    .eq("usuario", usuario)
    .maybeSingle();

  if (error || !data) return false;
  return verifyPassword(password, (data as UsuarioRow).password_hash);
}

/**
 * Cambia la contraseña de un usuario tras validar la actual.
 * Reglas (deliberadamente permisivas): nueva de mínimo MIN_PASSWORD_LEN
 * caracteres, sin requisitos de complejidad. Opcional para el usuario.
 */
export async function cambiarPassword(
  usuario: string,
  actual: string,
  nueva: string,
  confirmacion: string
): Promise<{ ok?: true; error?: string }> {
  if (!usuario) return { error: "Sesión no válida." };
  if (!actual || !nueva) return { error: "Completa todos los campos." };
  if (nueva !== confirmacion) {
    return { error: "La nueva contraseña y su confirmación no coinciden." };
  }
  if (nueva.length < MIN_PASSWORD_LEN) {
    return { error: `La nueva contraseña debe tener al menos ${MIN_PASSWORD_LEN} caracteres.` };
  }

  const db = createAdminClient() as any;
  const { data, error } = await db
    .from("usuarios")
    .select("password_hash")
    .eq("usuario", usuario)
    .maybeSingle();

  if (error || !data) return { error: "No se encontró el usuario." };

  const actualOk = await verifyPassword(actual, (data as UsuarioRow).password_hash);
  if (!actualOk) return { error: "La contraseña actual es incorrecta." };

  const nuevoHash = await hashPassword(nueva);
  const { error: upErr } = await db
    .from("usuarios")
    .update({ password_hash: nuevoHash, updated_at: new Date().toISOString() })
    .eq("usuario", usuario);

  if (upErr) return { error: "No se pudo actualizar la contraseña. Intenta de nuevo." };
  return { ok: true };
}
