import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { DashboardChrome } from "@/components/layout/DashboardChrome";

/**
 * DashboardLayout — Server Component
 * Protege todas las rutas del dashboard verificando la sesión.
 * Delega la estructura visual (sidebar drawer + header + contenido) al
 * Client Component DashboardChrome, que gestiona el estado del menú móvil.
 */
export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getSession();

  if (!user) {
    redirect("/login");
  }

  return (
    <DashboardChrome userEmail={user.email} userRole={user.role}>
      {children}
    </DashboardChrome>
  );
}