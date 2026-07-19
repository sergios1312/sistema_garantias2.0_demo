import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { CambiarPasswordForm } from "@/components/cuenta/CambiarPasswordForm";
import { User, Mail, Phone, MapPin, Shield } from "lucide-react";

// La info de la cuenta depende de la sesión (cookies) → siempre dinámica.
export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = {
  admin: "Administrador",
  tecnico: "Técnico",
  subdealer: "Subdealer",
  almacenero: "Almacenero",
  comercial: "Comercial",
};

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-slate-800/70 last:border-0">
      <div className="text-slate-500 mt-0.5">{icon}</div>
      <div className="min-w-0">
        <p className="text-xs text-slate-500 uppercase tracking-wider">{label}</p>
        <p className="text-sm text-slate-200 mt-0.5 break-words">{value || "—"}</p>
      </div>
    </div>
  );
}

export default async function CuentaPage() {
  const user = await getSession();
  if (!user) redirect("/login");

  const roleLabel = ROLE_LABEL[user.role] ?? user.role;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-white">Mi cuenta</h1>
        <p className="text-sm text-slate-400 mt-1">
          Información de tu cuenta y cambio de contraseña.
        </p>
      </div>

      {/* Información de la cuenta (solo lectura) */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-slate-300 mb-2">Información</h2>
        <InfoRow icon={<User className="w-4 h-4" />} label="Responsable" value={user.responsable} />
        <InfoRow icon={<Mail className="w-4 h-4" />} label="Correo (usuario de acceso)" value={user.correo} />
        <InfoRow icon={<Phone className="w-4 h-4" />} label="Teléfono" value={user.telefono} />
        <InfoRow icon={<MapPin className="w-4 h-4" />} label="Sede" value={user.ciudad} />
        <InfoRow icon={<Shield className="w-4 h-4" />} label="Rol" value={roleLabel} />
      </section>

      {/* Cambio de contraseña (opcional) */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <h2 className="text-sm font-semibold text-slate-300 mb-1">Cambiar contraseña</h2>
        <p className="text-xs text-slate-500 mb-4">
          Opcional. Si no la cambias, puedes seguir usando la contraseña que recibiste por correo.
        </p>
        <CambiarPasswordForm />
      </section>
    </div>
  );
}
