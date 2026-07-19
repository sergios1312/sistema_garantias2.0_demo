import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/security";

// ============================================================
// POST /api/cuestionario/distancias
// Endpoint público que calcula, vía Mapbox Matrix API, el tiempo y
// la distancia por carretera desde la ubicación del cliente hacia
// cada sucursal activa. Devuelve { distancias: { [id]: {duracionSeg, distanciaM} } }.
//
// El token de Mapbox vive SOLO en el servidor (MAPBOX_TOKEN, sin
// NEXT_PUBLIC_). Si no hay token o Mapbox falla, responde con error y
// el cliente cae a Haversine (línea recta). Nunca rompe el formulario.
// ============================================================

export const dynamic = "force-dynamic";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const MAPBOX_TOKEN = process.env.MAPBOX_TOKEN || "";

export async function POST(request: NextRequest) {
  // Rate-limit: protege la API externa (de pago) frente a abuso.
  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "distancias",
    ip,
    limits: [
      { max: 30, windowSec: 60 },
      { max: 300, windowSec: 3600 },
    ],
    record: true,
  });
  if (!rl.ok) {
    return NextResponse.json({ error: rl.message }, { status: 429 });
  }

  if (!MAPBOX_TOKEN) {
    // Sin token configurado → el cliente usará Haversine.
    return NextResponse.json({ error: "Servicio de rutas no disponible." }, { status: 503 });
  }

  let lat: number, lng: number;
  try {
    const body = await request.json();
    lat = Number(body.lat);
    lng = Number(body.lng);
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400 });
  }
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return NextResponse.json({ error: "Coordenadas inválidas." }, { status: 400 });
  }

  // Sedes activas con coordenadas.
  const { data: sedes, error } = await supabase
    .from("sucursales")
    .select("id, latitud, longitud")
    .eq("activa", true)
    .not("latitud", "is", null)
    .not("longitud", "is", null)
    .order("id");

  if (error || !sedes || sedes.length === 0) {
    return NextResponse.json({ distancias: {} });
  }

  // Mapbox: máx. 25 coords por petición (1 origen + sedes). Recortamos por seguridad.
  const sedesUsadas = sedes.slice(0, 24) as { id: number; latitud: number; longitud: number }[];

  // Mapbox usa orden lng,lat. El origen va primero (sources=0).
  const coords = [
    `${lng},${lat}`,
    ...sedesUsadas.map((s) => `${s.longitud},${s.latitud}`),
  ].join(";");

  const url =
    `https://api.mapbox.com/directions-matrix/v1/mapbox/driving/${coords}` +
    `?sources=0&annotations=duration,distance&access_token=${MAPBOX_TOKEN}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Mapbox HTTP ${res.status}`);
    const json = await res.json();
    if (json.code !== "Ok") throw new Error(`Mapbox code ${json.code}`);

    const dur: (number | null)[] = json.durations?.[0] ?? [];
    const dist: (number | null)[] = json.distances?.[0] ?? [];

    const distancias: Record<number, { duracionSeg: number; distanciaM: number }> = {};
    sedesUsadas.forEach((s, i) => {
      const d = dur[i + 1]; // i+1: el índice 0 es el origen→origen
      const km = dist[i + 1];
      if (typeof d === "number" && typeof km === "number") {
        distancias[s.id] = { duracionSeg: d, distanciaM: km };
      }
    });

    return NextResponse.json({ distancias });
  } catch (e) {
    console.error("Error Mapbox Matrix:", e);
    return NextResponse.json({ error: "No se pudo calcular la ruta." }, { status: 502 });
  }
}
