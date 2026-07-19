"use server";

import { cookies } from "next/headers";
import { getSession, crearValorSesion, SESSION_COOKIE, SESSION_DURACION_SEG } from "@/lib/auth";
import { cambiarPassword } from "@/lib/usuarios";

export interface CuentaState {
  error: string | null;
  success: string | null;
}

export async function cambiarPasswordAction(
  _prevState: CuentaState | null,
  formData: FormData
): Promise<CuentaState> {
  const user = await getSession();
  if (!user) {
    return { error: "Tu sesión expiró. Vuelve a iniciar sesión.", success: null };
  }

  const actual = (formData.get("actual") as string) || "";
  const nueva = (formData.get("nueva") as string) || "";
  const confirmacion = (formData.get("confirmacion") as string) || "";

  const res = await cambiarPassword(user.usuario, actual, nueva, confirmacion);
  if (res.error) {
    return { error: res.error, success: null };
  }

  // El cambio de contraseña invalida TODAS las sesiones del usuario (la firma
  // incluye la versión de credencial). Re-emitimos la cookie de ESTA sesión
  // para que el usuario que cambió su contraseña no sea expulsado.
  try {
    const valorSesion = await crearValorSesion(user.usuario);
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, valorSesion, {
      maxAge: SESSION_DURACION_SEG,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      path: "/",
      sameSite: "lax",
    });
  } catch (e) {
    console.error("cambiarPasswordAction: no se pudo re-emitir la sesión:", e);
  }

  return { error: null, success: "✅ Contraseña actualizada correctamente." };
}
