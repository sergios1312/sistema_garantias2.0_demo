// ============================================================
// src/lib/geo.ts
// Utilidades puras de geolocalización y carga de sucursales.
// CLIENT-SAFE: solo funciones puras, sin imports de servidor.
// Lo usan tanto el Server Component del cuestionario como el
// formulario client-side.
// ============================================================

export type NivelCarga = "verde" | "amarillo" | "rojo";

// ─── Carga por puntos ──────────────────────────────────────
// Caso en taller (ingresado, sin salida) = 1 punto.
// Caso sin ingresar (aún sin llegar)      = 0.5 puntos.
export function calcularPuntos(ingresados: number, sinIngresar: number): number {
  return ingresados * 1 + sinIngresar * 0.5;
}

// Cortes del semáforo: 🟢 <3 · 🟡 3–6 (3 ≤ p < 7) · 🔴 ≥7.
// (Medios puntos en frontera: 2.5 → verde, 6.5 → amarillo.)
export function nivelPorPuntos(puntos: number): NivelCarga {
  if (puntos >= 7) return "rojo";
  if (puntos >= 3) return "amarillo";
  return "verde";
}

// Metadatos de presentación por nivel (para la UI del cliente).
// El retraso es la estimación que se le muestra al cliente al elegir una sede cargada.
export const NIVEL_INFO: Record<
  NivelCarga,
  { etiqueta: string; color: string; retrasoSemanas: number }
> = {
  verde:    { etiqueta: "Disponible",      color: "#22c55e", retrasoSemanas: 0 },
  amarillo: { etiqueta: "Demora moderada", color: "#f59e0b", retrasoSemanas: 1 },
  rojo:     { etiqueta: "Saturada",        color: "#ef4444", retrasoSemanas: 2 },
};

// ─── Distancia ─────────────────────────────────────────────
// Haversine: km en línea recta entre dos coordenadas (aprox.).
export function distanciaHaversineKm(
  lat1: number, lng1: number, lat2: number, lng2: number
): number {
  const R = 6371; // radio terrestre km
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Formato amistoso: redondea para no aparentar precisión falsa.
export function formatDistanciaKm(km: number | null): string {
  if (km == null || !Number.isFinite(km)) return "";
  if (km < 10) return `~${km.toFixed(0)} km`;
  if (km < 100) return `~${Math.round(km / 5) * 5} km`;
  return `~${Math.round(km / 10) * 10} km`;
}

// Tiempo de viaje (segundos → "~24 min" / "~4 h 30 min").
export function formatDuracion(segundos: number | null): string {
  if (segundos == null || !Number.isFinite(segundos)) return "";
  const min = Math.round(segundos / 60);
  if (min < 60) return `~${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `~${h} h` : `~${h} h ${m} min`;
}

// ─── Tipo compartido: sucursal lista para el formulario ────
// OJO: nunca incluye el número de casos/puntos — solo el NIVEL ya calculado
// en el servidor (el conteo crudo no se expone al público).
export interface SucursalPublica {
  id: number;
  nombre_ciudad: string;
  direccion: string | null;
  referencia: string | null;
  telefono: string | null;
  url_maps: string | null;
  latitud: number | null;
  longitud: number | null;
  saturada: boolean;
  nivel: NivelCarga; // verde/amarillo/rojo (saturada ya viene forzada a rojo si aplica)
}
