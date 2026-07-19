"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getPerfilPorCorreo } from "@/lib/usuarios-data";
import { crearValorSesion, SESSION_COOKIE, SESSION_DURACION_SEG } from "@/lib/auth";
import { verificarCredenciales } from "@/lib/usuarios";
import { verifyPassword } from "@/lib/password";
import { rutaInicialParaRol } from "@/lib/permisos";
import { checkRateLimit, registrarIntento } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/security";

export interface AuthState {
  error: string | null;
}

// Hash de relleno con formato válido (<salt_hex>:<key_hex>, 16 + 64 bytes) para
// ejecutar scrypt incluso cuando el correo NO existe. Iguala el tiempo de
// respuesta del camino feliz y cierra el oráculo de timing que permitiría
// enumerar correos registrados. El resultado de la verificación se descarta.
const DUMMY_PASSWORD_HASH =
  "00000000000000000000000000000000:" +
  "0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000";

export async function signIn(
  _prevState: AuthState | null,
  formData: FormData
): Promise<AuthState> {
  const email = ((formData.get("email") as string) || "").trim().toLowerCase();
  const password = (formData.get("password") as string) || "";

  if (!email || !password) {
    return { error: "Ingresa tu correo y contraseña." };
  }

  // ── Anti fuerza bruta: límite por IP y por cuenta ANTES de verificar ──
  // Solo se REGISTRAN los intentos fallidos (record:false aquí + insert tras
  // el fallo), para que varios logins legítimos desde la misma IP de oficina
  // no se bloqueen entre sí. checkRateLimit falla abierto si la BD no responde.
  const ip = getClientIp({ headers: await headers() });
  const [rlIp, rlUser] = await Promise.all([
    checkRateLimit({
      endpoint: "login-ip",
      ip,
      limits: [{ max: 10, windowSec: 300 }, { max: 50, windowSec: 3600 }],
      record: false,
    }),
    checkRateLimit({
      endpoint: "login-user",
      ip: email, // bucket por cuenta: un atacante distribuido no lo evade cambiando de IP
      limits: [{ max: 5, windowSec: 300 }, { max: 20, windowSec: 3600 }],
      record: false,
    }),
  ]);
  if (!rlIp.ok || !rlUser.ok) {
    return {
      error: rlUser.message ?? rlIp.message ?? "Demasiados intentos. Intenta nuevamente más tarde.",
    };
  }

  // El correo identifica al usuario; perfil y credenciales viven ambos en
  // la tabla `usuarios`.
  const userData = await getPerfilPorCorreo(email);

  let credencialesOk = false;
  if (userData) {
    credencialesOk = await verificarCredenciales(userData.usuario, password);
  } else {
    // Correo inexistente: ejecutar un scrypt "dummy" para igualar el costo
    // computacional del camino feliz y no revelar (por tiempo de respuesta) si
    // el correo está registrado. El resultado se descarta a propósito.
    await verifyPassword(password, DUMMY_PASSWORD_HASH);
  }

  // Mensaje genérico: no revelamos si el correo existe o no.
  if (!userData || !credencialesOk) {
    // Contar el intento fallido en ambos buckets (mejor esfuerzo, no bloquea).
    await Promise.all([
      registrarIntento("login-ip", ip),
      registrarIntento("login-user", email),
    ]);
    return { error: "Correo o contraseña incorrectos." };
  }

  // Cuenta desactivada: credenciales correctas pero el admin la deshabilitó.
  if (!userData.activo) {
    return { error: "Esta cuenta está desactivada. Contacta al administrador." };
  }

  // Firmar la sesión. Si SESSION_SECRET no está configurado, devolvemos un
  // mensaje claro en lugar de una pantalla de error 500.
  let valorSesion: string;
  try {
    valorSesion = await crearValorSesion(userData.usuario);
  } catch {
    return { error: "Error de configuración del servidor. Contacta al administrador." };
  }

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, valorSesion, {
    maxAge: SESSION_DURACION_SEG, // 30 días; la firma incluye la expiración
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    sameSite: "lax",
  });

  revalidatePath("/", "layout");
  // Cada rol entra a su primer módulo disponible (no todos ven Solicitudes).
  redirect(rutaInicialParaRol(userData.role));
}

export async function signOut() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
  revalidatePath("/", "layout");
  redirect("/login");
}
