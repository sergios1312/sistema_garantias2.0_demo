// ============================================================
// src/lib/estadisticas-envios.ts
// Cálculos para las estadísticas del historial de envíos (historial_pedidos).
// PURO / client-safe. Trabaja sobre el array HistorialPedido que ya viaja al
// cliente. Excluye datos de prueba (is_test) y envíos "de la misma sede"
// (origen == destino), que no son envíos reales.
//
// Fases de un envío:  Pedido → Aprobación → Envío → Recepción.
//   · aprobacion = fecha_pedido → fecha_aprobacion
//   · despacho   = fecha_aprobacion → fecha_envio
//   · transito   = fecha_envio → fecha_recepcion
// Demora total  = fecha_pedido → fecha_recepcion.
// ============================================================
import type { HistorialPedido } from "@/types/database.types";
import { normalizarTexto, sedesIguales, canonizarNombreSede } from "@/utils/normalizers";

const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Días (calendario, con decimales) entre dos timestamps ISO. null si falta o es negativo. */
export function diasEntreISO(aISO?: string | null, bISO?: string | null): number | null {
  if (!aISO || !bISO) return null;
  const a = Date.parse(aISO), b = Date.parse(bISO);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const d = (b - a) / 86400000;
  return d >= 0 ? d : null;
}

const mes = (iso?: string | null): string | null => (iso ? iso.slice(0, 7) : null); // YYYY-MM

const promedio = (arr: number[]): number | null =>
  arr.length ? round1(arr.reduce((a, b) => a + b, 0) / arr.length) : null;

const mediana = (arr: number[]): number | null => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return round1(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
};

/** Envíos reales: sin datos de prueba y con origen ≠ destino. */
export function enviosReales(historial: HistorialPedido[]): HistorialPedido[] {
  return historial.filter(
    (p) => !p.is_test && !sedesIguales(p.sucursal_origen, p.tecnico_destino)
  );
}

// ─── 1. Envíos totales por sucursal (destino), apilado por tipo ──
export interface EnviosSucursalRow {
  sucursal: string;
  total: number;
  Abastecimiento: number;
  Reposicion: number;
  EnvioInterno: number;
}

function tipoKey(tipo: string | null | undefined): keyof Omit<EnviosSucursalRow, "sucursal" | "total"> | null {
  const n = normalizarTexto(tipo);
  if (n === "ABASTECIMIENTO") return "Abastecimiento";
  if (n === "REPOSICION") return "Reposicion";
  if (n === "ENVIO INTERNO") return "EnvioInterno";
  return null;
}

export function enviosPorSucursal(historial: HistorialPedido[], sucursales: string[]): EnviosSucursalRow[] {
  const map = new Map<string, EnviosSucursalRow>();
  for (const p of enviosReales(historial)) {
    const sede = canonizarNombreSede(p.tecnico_destino, sucursales) || (p.tecnico_destino ?? "").trim() || "—";
    let row = map.get(sede);
    if (!row) { row = { sucursal: sede, total: 0, Abastecimiento: 0, Reposicion: 0, EnvioInterno: 0 }; map.set(sede, row); }
    row.total++;
    const k = tipoKey(p.tipo_reporte);
    if (k) row[k]++;
  }
  return [...map.values()].sort((a, b) => b.total - a.total);
}

// ─── 2. Demora total (Pedido→Recepción) por periodo (mes de pedido) ──
export interface DemoraPeriodoRow {
  periodo: string;
  envios: number;            // con demora computable
  demoraProm: number | null;
  demoraMediana: number | null;
}

export function demoraPorPeriodo(historial: HistorialPedido[]): DemoraPeriodoRow[] {
  const grupos = new Map<string, number[]>();
  for (const p of enviosReales(historial)) {
    const periodo = mes(p.fecha_pedido);
    const d = diasEntreISO(p.fecha_pedido, p.fecha_recepcion);
    if (!periodo || d === null) continue;
    const arr = grupos.get(periodo);
    if (arr) arr.push(d); else grupos.set(periodo, [d]);
  }
  return [...grupos.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([periodo, arr]) => ({
      periodo,
      envios: arr.length,
      demoraProm: promedio(arr),
      demoraMediana: mediana(arr),
    }));
}

// ─── 3. Demora por fase (cada fase con lo disponible) ──────────
export interface FaseGlobal {
  fase: string;
  clave: "aprobacion" | "despacho" | "transito";
  dias: number | null;
  n: number;
}
export interface FasePeriodoRow {
  periodo: string;
  aprobacion: number | null;
  despacho: number | null;
  transito: number | null;
  n: number; // envíos del periodo con al menos una fase
}

function faseDe(p: HistorialPedido) {
  return {
    aprobacion: diasEntreISO(p.fecha_pedido, p.fecha_aprobacion),
    despacho: diasEntreISO(p.fecha_aprobacion, p.fecha_envio),
    transito: diasEntreISO(p.fecha_envio, p.fecha_recepcion),
  };
}

/** Promedio global de cada fase (cada una sobre los envíos que tengan ese par). */
export function demoraFasesGlobal(historial: HistorialPedido[]): FaseGlobal[] {
  const acc = { aprobacion: [] as number[], despacho: [] as number[], transito: [] as number[] };
  for (const p of enviosReales(historial)) {
    const f = faseDe(p);
    if (f.aprobacion !== null) acc.aprobacion.push(f.aprobacion);
    if (f.despacho !== null) acc.despacho.push(f.despacho);
    if (f.transito !== null) acc.transito.push(f.transito);
  }
  return [
    { fase: "Pedido → Aprobación", clave: "aprobacion", dias: promedio(acc.aprobacion), n: acc.aprobacion.length },
    { fase: "Aprobación → Envío", clave: "despacho", dias: promedio(acc.despacho), n: acc.despacho.length },
    { fase: "Envío → Recepción", clave: "transito", dias: promedio(acc.transito), n: acc.transito.length },
  ];
}

/** Promedio de cada fase por periodo (mes de pedido). */
export function demoraFasesPorPeriodo(historial: HistorialPedido[]): FasePeriodoRow[] {
  const grupos = new Map<string, { aprobacion: number[]; despacho: number[]; transito: number[]; ids: Set<number> }>();
  for (const p of enviosReales(historial)) {
    const periodo = mes(p.fecha_pedido);
    if (!periodo) continue;
    const f = faseDe(p);
    if (f.aprobacion === null && f.despacho === null && f.transito === null) continue;
    let g = grupos.get(periodo);
    if (!g) { g = { aprobacion: [], despacho: [], transito: [], ids: new Set() }; grupos.set(periodo, g); }
    if (f.aprobacion !== null) g.aprobacion.push(f.aprobacion);
    if (f.despacho !== null) g.despacho.push(f.despacho);
    if (f.transito !== null) g.transito.push(f.transito);
    g.ids.add(p.id);
  }
  return [...grupos.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([periodo, g]) => ({
      periodo,
      aprobacion: promedio(g.aprobacion),
      despacho: promedio(g.despacho),
      transito: promedio(g.transito),
      n: g.ids.size,
    }));
}
