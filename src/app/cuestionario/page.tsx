import { headers } from "next/headers";
import Link from "next/link";
import { Search } from "lucide-react";
import { createAdminClient } from "@/utils/supabase/admin";
import { FormularioCuestionario } from "@/components/cuestionario/FormularioCuestionario";
import { calcularPuntos, nivelPorPuntos, type NivelCarga, type SucursalPublica } from "@/lib/geo";
import { getRastreoActivo } from "@/app/(dashboard)/inventario/config-actions";
import { getSession } from "@/lib/auth";

// ============================================================
// /cuestionario — Página pública del cuestionario de garantías
// Server Component: carga las sucursales (con nivel de carga +
// coords) y la ubicación aproximada por IP, y las pasa al
// formulario client-side.
//
// PRIVACIDAD:
//   · el conteo/puntos de casos NO se exponen al cliente; solo
//     viaja el NIVEL ya calculado (verde/amarillo/rojo).
//   · las tablas de clientes y equipos NO se envían al navegador:
//     el formulario busca al cliente por documento exacto vía
//     /api/cuestionario/buscar-cliente (con rate limit).
// ============================================================

export const dynamic = "force-dynamic";

interface UbicacionIp {
  lat: number;
  lng: number;
  ciudad: string | null;
}

interface SucursalRow {
  id: number;
  nombre_ciudad: string;
  direccion: string | null;
  referencia: string | null;
  telefono: string | null;
  url_maps: string | null;
  latitud: number | null;
  longitud: number | null;
  saturada: boolean | null;
  activa: boolean | null;
}

// Calcula el nivel de carga por sucursal a partir de los casos "en taller".
// Puntos: ingresado(sin salida) ×1 · sin-ingresar ×0.5.
// NOTA: una sola consulta; con el volumen actual (decenas de casos abiertos)
// está holgada bajo el límite de 1000 filas. Si algún día crece mucho, paginar.
async function calcularNiveles(
  supabase: ReturnType<typeof createAdminClient>
): Promise<Record<number, NivelCarga>> {
  const { data, error } = await supabase
    .from("casos")
    .select("sucursal_id, fecha_ingreso")
    .eq("estado_sistema", "activo")
    .is("fecha_salida", null);

  if (error) {
    console.error("Error calculando niveles de carga:", error.message);
    return {};
  }

  const agg: Record<number, { ing: number; sin: number }> = {};
  for (const c of (data ?? []) as { sucursal_id: number | null; fecha_ingreso: string | null }[]) {
    if (!c.sucursal_id) continue;
    if (!agg[c.sucursal_id]) agg[c.sucursal_id] = { ing: 0, sin: 0 };
    if (c.fecha_ingreso) agg[c.sucursal_id].ing++;
    else agg[c.sucursal_id].sin++;
  }

  const niveles: Record<number, NivelCarga> = {};
  for (const [id, { ing, sin }] of Object.entries(agg)) {
    niveles[Number(id)] = nivelPorPuntos(calcularPuntos(ing, sin));
  }
  return niveles;
}

async function cargarDatosReferencia() {
  const supabase = createAdminClient();

  let sucursales: SucursalPublica[] = [];

  try {
    const [sRes, niveles] = await Promise.all([
      // Solo sedes ACTIVAS aparecen en el formulario (las desactivadas se ocultan).
      supabase
        .from("sucursales")
        .select(
          "id, nombre_ciudad, direccion, referencia, telefono, url_maps, latitud, longitud, saturada, activa"
        )
        .eq("activa", true)
        .order("nombre_ciudad"),
      calcularNiveles(supabase),
    ]);

    const rows = (sRes.data ?? []) as SucursalRow[];
    sucursales = rows.map((s) => ({
      id: s.id,
      nombre_ciudad: s.nombre_ciudad,
      direccion: s.direccion,
      referencia: s.referencia,
      telefono: s.telefono,
      url_maps: s.url_maps,
      latitud: s.latitud,
      longitud: s.longitud,
      saturada: !!s.saturada,
      // "saturada" (manual) fuerza 🔴; si no, el nivel calculado por carga (o verde).
      nivel: s.saturada ? "rojo" : (niveles[s.id] ?? "verde"),
    }));
  } catch (err) {
    console.error("❌ Error cargando datos en cuestionario:", err);
  }

  return { sucursales };
}

// Ubicación aproximada por IP (la inyecta Vercel en los headers).
// En local estos headers no existen → null (el formulario usa orden alfabético
// hasta que el usuario active el GPS).
async function obtenerUbicacionIp(): Promise<UbicacionIp | null> {
  try {
    const h = await headers();
    const lat = parseFloat(h.get("x-vercel-ip-latitude") ?? "");
    const lng = parseFloat(h.get("x-vercel-ip-longitude") ?? "");
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    const ciudadRaw = h.get("x-vercel-ip-city");
    let ciudad: string | null = null;
    try {
      ciudad = ciudadRaw ? decodeURIComponent(ciudadRaw) : null;
    } catch {
      ciudad = ciudadRaw;
    }
    return { lat, lng, ciudad };
  } catch {
    return null;
  }
}

export default async function CuestionarioPage() {
  const [datos, ubicacionIp, rastreoActivo, session] = await Promise.all([
    cargarDatosReferencia(),
    obtenerUbicacionIp(),
    getRastreoActivo(),
    getSession(),
  ]);
  const { sucursales } = datos;
  // El admin siempre puede entrar al módulo de consulta (vista previa), aunque
  // esté apagado para el público; por eso ve el acceso al rastreo en todo momento.
  const esAdmin = session?.role === "admin";
  const mostrarRastreo = rastreoActivo || esAdmin;

  return (
    <div className="flex flex-col items-center py-8 px-4 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="text-center mb-8 max-w-2xl">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm font-medium mb-4">
          <svg
            className="w-4 h-4"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          Sistema de Garantías
        </div>
        <h1 className="text-2xl sm:text-4xl font-bold text-white mb-3 tracking-tight">
          Formulario de garantía
        </h1>
        <p className="text-slate-400 text-base sm:text-lg leading-relaxed">
          Complete el siguiente formulario para reportar una falla, colisión o
          solicitud de garantía. Adjunte las facturas y evidencias
          correspondientes.
        </p>

        {/* Acceso al módulo de consulta/rastreo desde la apertura del formulario.
            Visible para el público solo cuando la feature está activa; para el
            admin, siempre (vista previa). */}
        {mostrarRastreo && (
          <div className="mt-5">
            <Link
              href="/cuestionario/rastreo"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/5 text-emerald-300 hover:bg-emerald-500/10 hover:border-emerald-400/60 transition-colors text-sm font-medium"
            >
              <Search className="w-4 h-4" />
              Rastrear caso existente
            </Link>
          </div>
        )}
      </div>

      {/* Formulario */}
      <FormularioCuestionario
        sucursales={sucursales}
        ubicacionIp={ubicacionIp}
        rastreoActivo={rastreoActivo}
        esAdmin={esAdmin}
      />
    </div>
  );
}
