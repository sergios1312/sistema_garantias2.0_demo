// ============================================================
// src/lib/hitos-caso.ts
// "Hitos del caso" — reconstruye la línea de tiempo de UN caso concreto para
// mostrarla en el detalle: cuándo se creó, ingresó, empezó la reparación,
// terminó el trabajo y se entregó, más cuánto tiempo estuvo esperando a un
// tercero (repuesto / marca / aprobación de cotización).
//
// PURO / testeable: recibe filas ya leídas y el instante "ahora" por parámetro
// (nada de Date.now() dentro, para que los tests sean deterministas).
//
// Reutiliza el parseo y la clasificación de estados de estadisticas-etapas.ts
// (bucketDe / estadoDestino) a propósito: si un estado nuevo se clasificara de
// una forma en el gráfico de etapas y de otra aquí, los dos números se
// contradirían en pantalla sin que nadie supiera cuál creer.
//
// Diferencias deliberadas frente a estadisticas-etapas.ts:
//   · Devuelve TIMESTAMPS por hito, no solo duraciones agregadas.
//   · Cuenta el tramo ABIERTO (último cambio → ahora) en casos sin salida.
//     estadisticas-etapas lo omite porque promedia casos cerrados; aquí importa,
//     porque "lleva 12 días esperando repuesto" es justo el dato que se busca.
//   · Desglosa la espera POR ESTADO en vez de dar un único total.
// ============================================================

// Imports relativos CON extensión .ts (no alias "@/"): este módulo es lógica
// pura y scripts/test_hitos_caso.mts lo ejecuta con `node --experimental-strip-types`,
// que no resuelve los "paths" del tsconfig. Misma convención que rastreo.ts.
import { bucketDe, estadoDestino } from "./estadisticas-etapas.ts";
import { normalizarEstadoCaso } from "../types/casos.types.ts";

const MS_DIA = 86400000;

const ts = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Campos del caso que alimentan los hitos. */
export interface CasoHitos {
  created_at: string | null;
  fecha_ingreso: string | null;
  fecha_inicio: string | null;
  fecha_salida: string | null;
}

/**
 * Precisión de la fecha de un hito. Determina cómo hay que formatearla:
 *   · "dia"      — columna DATE (YYYY-MM-DD). Se formatea partiendo el string;
 *                  construir un Date la correría un día hacia atrás en Lima.
 *   · "instante" — timestamptz del historial o created_at. Lleva hora.
 */
export type PrecisionFecha = "dia" | "instante";

export interface Hito {
  fecha: string | null;
  precision: PrecisionFecha;
  /** true si el dato NO vino del historial sino de un campo del caso (menos fiable). */
  respaldo?: boolean;
}

export interface EsperaAcumulada {
  /** Estado tal cual quedó en el historial, ya normalizado (p. ej. "ESPERANDO REPUESTO"). */
  estado: string;
  dias: number;
  /** El caso sigue HOY en este estado: los días siguen corriendo. */
  enCurso: boolean;
}

export interface HitosCaso {
  creacion: Hito;
  ingreso: Hito;
  inicioReparacion: Hito;
  finTrabajo: Hito;
  entrega: Hito;
  esperas: EsperaAcumulada[];
  esperaTotalDias: number;
  /**
   * false = el caso no tiene NINGUNA transición de estado parseable en el
   * historial (importado masivamente, migrado de Lark, o anterior al log).
   * Los hitos derivados del historial serán null y la UI debe decir "sin
   * historial", no pintar un cero que se leería como "tardó 0 días".
   */
  reconstruible: boolean;
}

const HITO_VACIO: Hito = { fecha: null, precision: "instante" };

/** Convierte filas crudas de casos_historial en eventos de cambio de estado. */
export function eventosDesdeHistorial(
  filas: Array<{ fecha_cambio: string; descripcion_cambio: string }>
): Array<{ t: number; estado: string }> {
  const eventos: Array<{ t: number; estado: string }> = [];
  for (const f of filas) {
    const estado = estadoDestino(f.descripcion_cambio || "");
    if (!estado) continue;
    const t = ts(f.fecha_cambio);
    if (t === null) continue;
    eventos.push({ t, estado });
  }
  return eventos;
}

/** ¿Es trabajo activo del técnico? INGRESADO es recepción, no reparación. */
function esReparacion(estado: string): boolean {
  return bucketDe(estado) === "enProceso" && normalizarEstadoCaso(estado) !== "INGRESADO";
}

/**
 * Reconstruye los hitos de un caso.
 *
 * @param eventos transiciones de estado (en cualquier orden; se ordenan aquí)
 * @param ahoraMs instante actual en ms, para medir los tramos aún abiertos
 */
export function hitosDeCaso(
  caso: CasoHitos,
  eventos: Array<{ t: number; estado: string }>,
  ahoraMs: number
): HitosCaso {
  const tIngreso = ts(caso.fecha_ingreso);
  const tSalida = ts(caso.fecha_salida);

  // ── ¿Es `created_at` una fecha de creación REAL? ────────────
  // En los casos importados (migración de Lark, abr-2026) created_at es el
  // instante en que la migración insertó la fila, no cuándo nació el caso: hay
  // casos recibidos en set-2025 con created_at de abr-2026. Pintar eso como
  // "Creación del caso" es peor que no pintar nada — parece un dato fiable y
  // deja la línea de tiempo en orden imposible (creado después de recibido).
  //
  // Se descarta solo si la creación va MÁS DE UN DÍA por detrás de la recepción.
  // El margen no es cosmético: created_at es un timestamptz UTC y fecha_ingreso
  // una fecha-día que se ancla a las 00:00 UTC, así que en un caso creado y
  // recibido el mismo día created_at queda "después" por unas horas. Sin el
  // margen se descartaría la fecha de creación de los casos normales del día.
  const tCreated = ts(caso.created_at);
  const creacionEsFiable =
    tCreated !== null && (tIngreso === null || tCreated - tIngreso <= MS_DIA);

  // ── Línea de tiempo ordenada ────────────────────────────────
  // Ancla en la recepción (el caso está INGRESADO desde que se recibe, aunque
  // ese cambio no siempre deje fila en el historial), luego los eventos, y
  // cierre en la salida o —si sigue abierto— en "ahora", para que el último
  // tramo también cuente.
  const pts: Array<{ t: number; estado: string }> = [];
  if (tIngreso !== null) pts.push({ t: tIngreso, estado: "INGRESADO" });
  for (const e of eventos) pts.push(e);
  pts.sort((a, b) => a.t - b.t);

  const tCierre = tSalida !== null ? tSalida + MS_DIA - 1000 : ahoraMs;
  pts.push({ t: tCierre, estado: "__FIN__" });

  // ── Hitos puntuales ─────────────────────────────────────────
  // Inicio de reparación: PRIMERA entrada a un estado de trabajo activo.
  const evReparacion = eventos
    .filter((e) => esReparacion(e.estado))
    .sort((a, b) => a.t - b.t)[0];

  // Fin de trabajo: ÚLTIMA vez que se marcó TERMINADO. Se usa la última y no la
  // primera porque un caso reabierto vuelve a repararse y a terminarse; la
  // primera dejaría congelada una fecha que ya no describe el trabajo real.
  const evTerminado = eventos
    .filter((e) => normalizarEstadoCaso(e.estado) === "TERMINADO")
    .sort((a, b) => a.t - b.t)
    .pop();

  const inicioReparacion: Hito = evReparacion
    ? { fecha: new Date(evReparacion.t).toISOString(), precision: "instante" }
    : caso.fecha_inicio
      // Respaldo: el campo que arranca el reloj del SLA. Se ingresa aparte y
      // puede no coincidir con el historial, por eso se marca como respaldo.
      ? { fecha: caso.fecha_inicio, precision: "dia", respaldo: true }
      : HITO_VACIO;

  // ── Esperas acumuladas por estado ───────────────────────────
  const acc = new Map<string, number>();
  let estadoActual: string | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    if (bucketDe(pts[i].estado) !== "enEspera") continue;
    const dur = (pts[i + 1].t - pts[i].t) / MS_DIA;
    if (dur <= 0) continue;
    const clave = normalizarEstadoCaso(pts[i].estado);
    acc.set(clave, (acc.get(clave) ?? 0) + dur);
  }
  // El caso sigue en espera si el último punto real (antes del centinela) lo es
  // y todavía no tiene salida.
  const ultimoReal = pts.length >= 2 ? pts[pts.length - 2] : null;
  if (tSalida === null && ultimoReal && bucketDe(ultimoReal.estado) === "enEspera") {
    estadoActual = normalizarEstadoCaso(ultimoReal.estado);
  }

  const esperas: EsperaAcumulada[] = [...acc.entries()]
    .map(([estado, dias]) => ({ estado, dias: r1(dias), enCurso: estado === estadoActual }))
    .filter((e) => e.dias > 0)
    .sort((a, b) => b.dias - a.dias);

  return {
    creacion: creacionEsFiable
      ? { fecha: caso.created_at, precision: "instante" }
      : HITO_VACIO,
    ingreso: caso.fecha_ingreso
      ? { fecha: caso.fecha_ingreso, precision: "dia" }
      : HITO_VACIO,
    inicioReparacion,
    finTrabajo: evTerminado
      ? { fecha: new Date(evTerminado.t).toISOString(), precision: "instante" }
      : HITO_VACIO,
    entrega: caso.fecha_salida
      ? { fecha: caso.fecha_salida, precision: "dia" }
      : HITO_VACIO,
    esperas,
    esperaTotalDias: r1(esperas.reduce((s, e) => s + e.dias, 0)),
    reconstruible: eventos.length > 0,
  };
}
