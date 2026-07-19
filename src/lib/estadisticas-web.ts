// ============================================================
// src/lib/estadisticas-web.ts
// Cálculos para la pestaña "Estadísticas Web" (auditoría del sesgo de medición).
// PURO / client-safe: no importa nada de servidor. Reutiliza los campos que ya
// vienen calculados en cada Caso (sla, duracion, clasificacionSLA) + los plazos.
//
// Sesgo central auditado ("la vara del ×2"): un trabajo se cuenta como "cumplido"
// mientras caiga dentro del tiempo MÁXIMO (= el DOBLE del tiempo aceptable). Es
// decir, la métrica que se ha venido citando aprueba casos que tardaron hasta el
// doble de lo aceptable, escondiéndolos como APLAZADO en vez de contarlos como
// incumplimiento. Aquí se contrasta esa "vara inflada" contra la "vara real"
// (solo lo que cae dentro del tiempo aceptable).
// ============================================================
import { PLAZOS_IDEALES } from "@/types/casos.types";
import type { Caso, ClasificacionSLA } from "@/types/casos.types";
import { contarDiasHabilesSinDomingos } from "@/lib/rtat";
import { agruparEquipo } from "@/lib/utils";

const pct = (parte: number, total: number): number =>
  total > 0 ? parseFloat(((parte / total) * 100).toFixed(1)) : 0;

const round1 = (n: number): number => parseFloat(n.toFixed(1));

// ─── Tabla de referencia: tiempo aceptable vs máximo ──────────
export interface FilaPlazo {
  tipoTrabajo: string;
  aceptable: number; // días hábiles
  maximo: number;    // días hábiles (= aceptable × 2)
}

/** Todos los tipos de trabajo con su tiempo aceptable y máximo (× 2). */
export function tablaPlazos(): FilaPlazo[] {
  return Object.entries(PLAZOS_IDEALES)
    .map(([tipoTrabajo, aceptable]) => ({
      tipoTrabajo,
      aceptable,
      maximo: aceptable * 2,
    }))
    .sort((a, b) => a.tipoTrabajo.localeCompare(b.tipoTrabajo));
}

// ─── Universo de la auditoría ─────────────────────────────────
// Mismo criterio que el dashboard oficial: casos cerrados con SLA congelado
// (clasificacionSLA presente y fecha de salida). Así el contraste se hace sobre
// exactamente los mismos casos que alimentan el número que se ha venido citando.
export function casosAuditables(casos: Caso[]): Caso[] {
  return casos.filter((c) => c.clasificacionSLA && c.fechaSalida);
}

// ─── Contraste de la "vara del ×2" ────────────────────────────
export interface ContrasteVara {
  total: number;
  aTiempo: number;   // sla ≤ aceptable
  aplazado: number;  // aceptable < sla ≤ máximo  ← "zona gris" que infla el cumplimiento
  atrasado: number;  // sla > máximo
  efReal: number;    // % que cumple la vara REAL (solo dentro del aceptable)
  efInflada: number; // % que "cumple" la vara ACTUAL (hasta el máximo ×2)
  brecha: number;    // efInflada − efReal (puntos porcentuales inflados)
}

function contar(casos: Caso[]): ContrasteVara {
  let aTiempo = 0, aplazado = 0, atrasado = 0;
  for (const c of casos) {
    if (c.clasificacionSLA === "A TIEMPO") aTiempo++;
    else if (c.clasificacionSLA === "APLAZADO") aplazado++;
    else if (c.clasificacionSLA === "ATRASADO") atrasado++;
  }
  const total = aTiempo + aplazado + atrasado;
  const efReal = pct(aTiempo, total);
  const efInflada = pct(aTiempo + aplazado, total);
  return {
    total,
    aTiempo,
    aplazado,
    atrasado,
    efReal,
    efInflada,
    brecha: parseFloat((efInflada - efReal).toFixed(1)),
  };
}

/** Contraste global (todos los casos auditables). */
export function contrasteVaraGlobal(casos: Caso[]): ContrasteVara {
  return contar(casosAuditables(casos));
}

// ─── Contraste desglosado por tipo de trabajo ─────────────────
export interface FilaVaraTipo extends ContrasteVara {
  tipoTrabajo: string;
  aceptable: number;
  maximo: number;
}

export function contrasteVaraPorTipo(casos: Caso[]): FilaVaraTipo[] {
  const aud = casosAuditables(casos);
  const grupos: Record<string, Caso[]> = {};
  for (const c of aud) {
    const t = c.tipoTrabajo || "SIN TIPO";
    (grupos[t] ??= []).push(c);
  }
  return Object.entries(grupos)
    .filter(([t]) => PLAZOS_IDEALES[t] !== undefined)
    .map(([tipoTrabajo, lista]) => {
      const base = contar(lista);
      const aceptable = PLAZOS_IDEALES[tipoTrabajo];
      return { tipoTrabajo, aceptable, maximo: aceptable * 2, ...base };
    })
    // Ordenar por la zona gris (lo que más infla) descendente.
    .sort((a, b) => b.aplazado - a.aplazado);
}

// ─── Comparativa de 3 tiempos: SLA vs RTAT vs Duración ─────────
// · SLA      = díasHábiles 5/sem (fecha_inicio → salida). Campo `sla` (el más bajo).
// · RTAT     = díasHábiles 6/sem, sin domingos (fecha_ingreso → salida). Recalculado.
// · Duración = días calendario (fecha_ingreso → salida). Campo `duracion` (el real).
export interface TriTiempo {
  n: number;
  sla: number;
  rtat: number;
  duracion: number;
}
export interface TriTiempoGrupo extends TriTiempo {
  grupo: string;
}

/** RTAT (6 días/sem) de un caso; null si faltan las fechas. */
export function rtatCaso(c: Caso): number | null {
  if (!c.fechaIngreso || !c.fechaSalida) return null;
  const r = contarDiasHabilesSinDomingos(c.fechaIngreso, c.fechaSalida);
  return r >= 0 ? r : null;
}

// Casos donde los TRES tiempos son calculables (comparación manzana con manzana).
export function casosComparables(casos: Caso[]): Caso[] {
  return casos.filter(
    (c) => c.sla !== null && c.duracion !== null && !!c.fechaIngreso && !!c.fechaSalida
  );
}

function promediarTiempos(casos: Caso[]): TriTiempo {
  let sla = 0, rtat = 0, dur = 0, n = 0;
  for (const c of casos) {
    const r = rtatCaso(c);
    if (c.sla === null || c.duracion === null || r === null) continue;
    sla += c.sla;
    rtat += r;
    dur += c.duracion;
    n++;
  }
  return n === 0
    ? { n: 0, sla: 0, rtat: 0, duracion: 0 }
    : { n, sla: round1(sla / n), rtat: round1(rtat / n), duracion: round1(dur / n) };
}

/** Promedios globales de los 3 tiempos. */
export function comparativaTiemposGlobal(casos: Caso[]): TriTiempo {
  return promediarTiempos(casosComparables(casos));
}

function comparativaPorClave(casos: Caso[], clave: (c: Caso) => string): TriTiempoGrupo[] {
  const comp = casosComparables(casos);
  const grupos: Record<string, Caso[]> = {};
  for (const c of comp) {
    const k = clave(c);
    (grupos[k] ??= []).push(c);
  }
  return Object.entries(grupos)
    .map(([grupo, lista]) => ({ grupo, ...promediarTiempos(lista) }))
    // Ordenar por la brecha SLA→Duración (donde más difiere lo reportado de lo real).
    .sort((a, b) => (b.duracion - b.sla) - (a.duracion - a.sla));
}

/** Comparativa de los 3 tiempos por tipo de trabajo. */
export function comparativaTiemposPorTipo(casos: Caso[]): TriTiempoGrupo[] {
  return comparativaPorClave(casos, (c) => c.tipoTrabajo || "SIN TIPO")
    .filter((f) => PLAZOS_IDEALES[f.grupo] !== undefined);
}

/** Comparativa de los 3 tiempos por sucursal. */
export function comparativaTiemposPorSucursal(casos: Caso[]): TriTiempoGrupo[] {
  return comparativaPorClave(casos, (c) => c.sucursal || "Sin sucursal");
}

/** Comparativa de los 3 tiempos por periodo mensual (mes de cierre), ascendente. */
export function comparativaTiemposPorPeriodo(casos: Caso[]): TriTiempoGrupo[] {
  return comparativaPorClave(casos, (c) => c.periodoMensual || "")
    .filter((f) => f.grupo !== "")
    .sort((a, b) => a.grupo.localeCompare(b.grupo));
}

// ─── Clasificación usando un tiempo arbitrario (RTAT) ─────────
// Misma vara que clasificarSLA (PLAZOS_IDEALES), pero aplicada al tiempo que se
// le pase. Se usa para reclasificar la eficiencia con el RTAT (tiempo real) en
// vez del SLA. IMPORTANTE: acá "RTAT" = el tiempo NUEVO (6 días/sem desde
// ingreso), NO el `sla` que antes se llamaba RTAT.
export function clasificarPorTiempo(dias: number | null, tipoTrabajo: string): ClasificacionSLA {
  if (dias === null) return null;
  const plazo = PLAZOS_IDEALES[tipoTrabajo];
  if (!plazo) return null;
  if (dias <= plazo) return "A TIEMPO";
  if (dias <= plazo * 2) return "APLAZADO";
  return "ATRASADO";
}

type CatEquipo = "Dron" | "Generador" | "Bateria" | "Otros";

// ─── Eficiencia y volumen por equipo, con líneas SLA + RTAT ───
// Copia de la lógica del dashboard (volumen por equipo + eficiencia ETD/TAT con
// SLA) y AÑADE la eficiencia ETD/TAT recalculada con el RTAT real.
export interface EvolucionEquipoRowRtat {
  periodo?: string;
  sucursal?: string;
  Dron: number;
  Generador: number;
  Bateria: number;
  Otros: number;
  eficienciaETD: number;      // SLA (antes RTAT)
  eficienciaTAT: number;      // SLA (antes RTAT)
  eficienciaETDrtat: number;  // RTAT real
  eficienciaTATrtat: number;  // RTAT real
  totalCasos: number;
  rtatPromedio: number | null;      // promedio del SLA (demora "antigua"), para el label superior
  rtatRealPromedio: number | null;  // promedio del RTAT real
}

interface AccEquipo {
  Dron: number; Generador: number; Bateria: number; Otros: number;
  total: number; aTiempo: number; aplazado: number; slaSum: number; slaCount: number;
  totalRtat: number; aTiempoRtat: number; aplazadoRtat: number; rtatSum: number; rtatCount: number;
}

function nuevoAcc(): AccEquipo {
  return { Dron: 0, Generador: 0, Bateria: 0, Otros: 0, total: 0, aTiempo: 0, aplazado: 0, slaSum: 0, slaCount: 0, totalRtat: 0, aTiempoRtat: 0, aplazadoRtat: 0, rtatSum: 0, rtatCount: 0 };
}

function acumularEquipos(casos: Caso[], clave: (c: Caso) => string | null): Map<string, AccEquipo> {
  const map = new Map<string, AccEquipo>();
  for (const c of casos) {
    if (!c.clasificacionSLA) continue; // mismo universo que el dashboard oficial
    const k = clave(c);
    if (!k) continue;
    let a = map.get(k);
    if (!a) { a = nuevoAcc(); map.set(k, a); }
    a.total++;
    a[agruparEquipo(c.modelo) as CatEquipo]++;
    if (c.clasificacionSLA === "A TIEMPO") a.aTiempo++;
    else if (c.clasificacionSLA === "APLAZADO") a.aplazado++;
    if (c.sla !== null) { a.slaSum += c.sla; a.slaCount++; }
    const r = rtatCaso(c);
    const rc = clasificarPorTiempo(r, c.tipoTrabajo || "SIN TIPO");
    if (r !== null && rc !== null) {
      a.totalRtat++;
      if (rc === "A TIEMPO") a.aTiempoRtat++;
      else if (rc === "APLAZADO") a.aplazadoRtat++;
      a.rtatSum += r; a.rtatCount++;
    }
  }
  return map;
}

function filaEquipo(a: AccEquipo): Omit<EvolucionEquipoRowRtat, "periodo" | "sucursal"> {
  return {
    Dron: a.Dron, Generador: a.Generador, Bateria: a.Bateria, Otros: a.Otros,
    eficienciaETD: pct(a.aTiempo, a.total),
    eficienciaTAT: pct(a.aTiempo + a.aplazado, a.total),
    eficienciaETDrtat: pct(a.aTiempoRtat, a.totalRtat),
    eficienciaTATrtat: pct(a.aTiempoRtat + a.aplazadoRtat, a.totalRtat),
    totalCasos: a.total,
    rtatPromedio: a.slaCount > 0 ? round1(a.slaSum / a.slaCount) : null,
    rtatRealPromedio: a.rtatCount > 0 ? round1(a.rtatSum / a.rtatCount) : null,
  };
}

export function evolucionEquiposRtat(casos: Caso[]): EvolucionEquipoRowRtat[] {
  const map = acumularEquipos(casos, (c) => c.periodoMensual);
  return [...map.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([periodo, a]) => ({ periodo, ...filaEquipo(a) }));
}

export function sucursalEquiposRtat(casos: Caso[]): EvolucionEquipoRowRtat[] {
  const map = acumularEquipos(casos.filter((c) => c.fechaSalida), (c) => c.sucursal || "Sin sucursal");
  return [...map.entries()]
    .sort((x, y) => {
      const px = x[1].total > 0 ? x[1].aTiempo / x[1].total : 0;
      const py = y[1].total > 0 ? y[1].aTiempo / y[1].total : 0;
      return py - px;
    })
    .map(([sucursal, a]) => ({ sucursal, ...filaEquipo(a) }));
}

// ─── Semáforo: barras SLA + RTAT por periodo ──────────────────
export interface SemaforoRtatRow {
  periodo: string;
  // SLA (antes RTAT)
  slaAT: number; slaAP: number; slaAR: number;
  cSlaAT: number; cSlaAP: number; cSlaAR: number; totalSla: number;
  // RTAT real
  rtatAT: number; rtatAP: number; rtatAR: number;
  cRtatAT: number; cRtatAP: number; cRtatAR: number; totalRtat: number;
}

export function semaforoEvolucionRtat(casos: Caso[]): SemaforoRtatRow[] {
  const map = new Map<string, { sat: number; sap: number; sar: number; rat: number; rap: number; rar: number }>();
  for (const c of casos) {
    if (!c.clasificacionSLA || !c.periodoMensual) continue;
    let g = map.get(c.periodoMensual);
    if (!g) { g = { sat: 0, sap: 0, sar: 0, rat: 0, rap: 0, rar: 0 }; map.set(c.periodoMensual, g); }
    if (c.clasificacionSLA === "A TIEMPO") g.sat++;
    else if (c.clasificacionSLA === "APLAZADO") g.sap++;
    else if (c.clasificacionSLA === "ATRASADO") g.sar++;
    const rc = clasificarPorTiempo(rtatCaso(c), c.tipoTrabajo || "SIN TIPO");
    if (rc === "A TIEMPO") g.rat++;
    else if (rc === "APLAZADO") g.rap++;
    else if (rc === "ATRASADO") g.rar++;
  }
  return [...map.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([periodo, g]) => {
      const ts = g.sat + g.sap + g.sar;
      const tr = g.rat + g.rap + g.rar;
      return {
        periodo,
        slaAT: pct(g.sat, ts), slaAP: pct(g.sap, ts), slaAR: pct(g.sar, ts),
        cSlaAT: g.sat, cSlaAP: g.sap, cSlaAR: g.sar, totalSla: ts,
        rtatAT: pct(g.rat, tr), rtatAP: pct(g.rap, tr), rtatAR: pct(g.rar, tr),
        cRtatAT: g.rat, cRtatAP: g.rap, cRtatAR: g.rar, totalRtat: tr,
      };
    });
}
