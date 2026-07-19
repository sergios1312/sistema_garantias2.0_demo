import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { rutaInicialParaRol } from "@/lib/permisos";

/**
 * Raíz del sitio: redirige automáticamente según la sesión activa.
 * Con sesión → al primer módulo disponible del rol; sin sesión → login.
 */
export default async function Home() {
  const user = await getSession();

  if (user) {
    redirect(rutaInicialParaRol(user.role));
  }

  redirect("/login");
}
