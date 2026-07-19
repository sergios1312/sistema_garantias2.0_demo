// ============================================================
// src/lib/estadisticas-web-ediciones.ts
// Reconstrucción del sesgo por EDICIÓN de fechas del SLA.
// PURO / testeable: recibe filas ya leídas (casos + casos_historial) y no toca
// la BD ni imports de servidor. La server action hace la auth + el fetch.
//
// El SLA = díasHábiles(fecha_inicio → fecha_salida). Editar fecha_inicio hacia
// ADELANTE, o fecha_salida hacia ATRÁS, ENCOGE el tiempo reportado. El historial
// guarda el valor anterior→nuevo de cada edición, así que se puede reconstruir
// el SLA "original" (antes de editar) y contrastarlo con el "reportado" (actual).
//
// "Editado" = el caso tuvo al menos una edición de una fecha REAL a otra fecha
// REAL (una RE-edición). La primera asignación ("— → fecha") NO cuenta como
// manipulación (es registrar la fecha por primera vez).
// ============================================================
import { contarDiasHabiles } from "@/lib/rtat";
import type { Caso } from "@/types/casos.types";

export interface HistorialRow {
  caso_id: number;
  fecha_cambio: string;
  usuario: string;
  descripcion_cambio: string;
}

interface EventoFecha {
  caso_id: number;
  usuario: string;
  fecha_cambio: string;
  campo: "fecha_inicio" | "fecha_salida";
  anterior: string | null; // fecha real o null (si era "—")
  nuevo: string | null;
}

// Nombres conocidos para el desglose por editor (el resto queda con su correo).
const NOMBRES: Record<string, string> = {
  "jesus.tapia@quetalcompra.com": "Jesús Tapia",
  "sergio.araujo@quetalcompra.com": "Sergio Araujo",
};

// Fecha válida y dentro del rango operativo (descarta basura tipo año 0007).
function fechaValida(s: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s ?? "").trim());
  if (!m) return null;
  const y = Number(m[1]);
  if (y < 2018 || y > 2100) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

function diasCalendario(a: string, b: string): number {
  const da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const dbb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((dbb - da) / 86400000);
}

// ─── Parseo del texto de historial a eventos de fecha ─────────
const RE_NORMAL = /Fecha de (inicio|salida): "([^"]*)" → "([^"]*)"/g;
const RE_FORZ_SALIDA = /Fecha de salida FORZADA: (\S+) → (\S+)/;

export function parsearEventos(rows: HistorialRow[]): EventoFecha[] {
  const eventos: EventoFecha[] = [];
  for (const row of rows) {
    const d = row.descripcion_cambio || "";
    let m: RegExpExecArray | null;
    RE_NORMAL.lastIndex = 0;
    while ((m = RE_NORMAL.exec(d)) !== null) {
      eventos.push({
        caso_id: row.caso_id,
        usuario: row.usuario,
        fecha_cambio: row.fecha_cambio,
        campo: m[1] === "inicio" ? "fecha_inicio" : "fecha_salida",
        anterior: fechaValida(m[2]),
        nuevo: fechaValida(m[3]),
      });
    }
    const f = RE_FORZ_SALIDA.exec(d);
    if (f) {
      eventos.push({
        caso_id: row.caso_id,
        usuario: row.usuario,
        fecha_cambio: row.fecha_cambio,
        campo: "fecha_salida",
        anterior: fechaValida(f[1]),
        nuevo: fechaValida(f[2]),
      });
    }
  }
  return eventos;
}

// ─── Tipos de salida ──────────────────────────────────────────
export interface EditorResumen {
  usuario: string;
  nombre: string;
  eventos: number;         // total eventos de edición de fecha
  inicioAdelante: number;  // fecha_inicio movida a fecha posterior (encoge)
  salidaAtras: number;     // fecha_salida movida a fecha anterior (encoge)
  diasEncogidos: number;   // días calendario restados en total (aprox., nivel evento)
}

export interface EjemploEdicion {
  casoId: number;
  numeracionCaso: string;
  tipoTrabajo: string;
  sucursal: string;
  slaReportado: number;
  slaOriginal: number;
  diasOcultos: number;
}

export interface ContrasteEdiciones {
  totalHistorial: number;
  nEditados: number;         // casos con re-edición real de fecha y SLA computable
  nNoEditados: number;       // casos cerrados con SLA y sin edición
  avgReportadoEditados: number | null; // SLA promedio que se muestra hoy (editados)
  avgOriginalEditados: number | null;  // SLA promedio reconstruido (sin editar)
  medOriginalEditados: number | null;  // SLA MEDIANA reconstruida (robusta a outliers)
  avgOcultosEditados: number | null;   // días hábiles ocultos por caso (promedio)
  medOcultosEditados: number | null;   // días hábiles ocultos por caso (mediana)
  totalDiasOcultos: number;            // suma de días hábiles ocultos
  avgSlaNoEditados: number | null;     // SLA promedio de los no editados
  editores: EditorResumen[];
  ejemplos: EjemploEdicion[];          // top casos por días ocultos
}

const avg = (arr: number[]): number | null =>
  arr.length ? parseFloat((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1)) : null;

const mediana = (arr: number[]): number | null => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : parseFloat(((s[mid - 1] + s[mid]) / 2).toFixed(1));
};

// Casos-ruido: errores de tipeo del técnico (ej. una fecha_inicio absurda) que
// generan "días ocultos" imposibles y distorsionan totales, promedios y el
// conteo por editor. Se excluyen por completo. Curado a mano (por numeracionCaso).
//   · "0954" → error de tipeo (reportado 1 → "real" 261; +260 ficticios).
const CASOS_EXCLUIDOS_RUIDO = new Set<string>(["0954"]);

// ─── Reconstrucción principal ─────────────────────────────────
export function reconstruirContrasteEdiciones(
  casos: Caso[],
  historial: HistorialRow[]
): ContrasteEdiciones {
  const mapCaso = new Map(casos.map((c) => [c.id, c]));
  const eventos = parsearEventos(historial);

  // IDs de los casos-ruido, para sacarlos de la reconstrucción y del conteo por editor.
  const excluidos = new Set<number>(
    casos.filter((c) => CASOS_EXCLUIDOS_RUIDO.has(c.numeracionCaso)).map((c) => c.id)
  );

  // ── Desglose por editor (nivel evento, días calendario) ──
  const editorMap = new Map<string, EditorResumen>();
  const getEditor = (u: string): EditorResumen => {
    let e = editorMap.get(u);
    if (!e) {
      e = { usuario: u, nombre: NOMBRES[u] ?? u, eventos: 0, inicioAdelante: 0, salidaAtras: 0, diasEncogidos: 0 };
      editorMap.set(u, e);
    }
    return e;
  };
  for (const ev of eventos) {
    if (excluidos.has(ev.caso_id)) continue; // caso-ruido: no cuenta para el editor
    const ed = getEditor(ev.usuario);
    ed.eventos++;
    if (ev.anterior && ev.nuevo) {
      const delta = diasCalendario(ev.anterior, ev.nuevo);
      if (ev.campo === "fecha_inicio" && delta > 0) { ed.inicioAdelante++; ed.diasEncogidos += delta; }
      if (ev.campo === "fecha_salida" && delta < 0) { ed.salidaAtras++; ed.diasEncogidos += -delta; }
    }
  }

  // ── Reconstrucción por caso ──
  const porCaso = new Map<number, EventoFecha[]>();
  for (const ev of eventos) {
    const arr = porCaso.get(ev.caso_id);
    if (arr) arr.push(ev); else porCaso.set(ev.caso_id, [ev]);
  }

  const editadosIds = new Set<number>();
  const ejemplos: EjemploEdicion[] = [];
  const repVals: number[] = [];
  const origVals: number[] = [];
  const ocultosVals: number[] = [];

  for (const [casoId, evs] of porCaso) {
    if (excluidos.has(casoId)) continue; // caso-ruido: fuera de la reconstrucción
    const ordenar = (a: EventoFecha, b: EventoFecha) => a.fecha_cambio.localeCompare(b.fecha_cambio);
    // Solo re-ediciones reales (fecha real → fecha real).
    const inicioReal = evs.filter((e) => e.campo === "fecha_inicio" && e.anterior && e.nuevo).sort(ordenar);
    const salidaReal = evs.filter((e) => e.campo === "fecha_salida" && e.anterior && e.nuevo).sort(ordenar);
    if (!inicioReal.length && !salidaReal.length) continue;
    editadosIds.add(casoId);

    const caso = mapCaso.get(casoId);
    if (!caso || caso.sla === null || !caso.fechaSalida) continue; // sin SLA computable
    const startActual = caso.fechaInicio || caso.fechaIngreso;
    if (!startActual) continue;
    const endActual = caso.fechaSalida;
    const startOrig = inicioReal.length ? inicioReal[0].anterior! : startActual;
    const endOrig = salidaReal.length ? salidaReal[0].anterior! : endActual;

    const slaRep = contarDiasHabiles(startActual, endActual);
    const slaOrig = contarDiasHabiles(startOrig, endOrig);
    if (slaRep < 0 || slaOrig < 0) continue;
    const ocultos = slaOrig - slaRep;

    repVals.push(slaRep);
    origVals.push(slaOrig);
    ocultosVals.push(ocultos);
    ejemplos.push({
      casoId,
      numeracionCaso: caso.numeracionCaso,
      tipoTrabajo: caso.tipoTrabajo,
      sucursal: caso.sucursal,
      slaReportado: slaRep,
      slaOriginal: slaOrig,
      diasOcultos: ocultos,
    });
  }

  // No editados: cerrados con SLA y sin ninguna edición registrada (excluye ruido).
  const noEd = casos.filter((c) => c.sla !== null && c.fechaSalida && !editadosIds.has(c.id) && !excluidos.has(c.id));

  const editores = [...editorMap.values()]
    .filter((e) => e.inicioAdelante > 0 || e.salidaAtras > 0)
    .sort((a, b) => b.diasEncogidos - a.diasEncogidos);

  ejemplos.sort((a, b) => b.diasOcultos - a.diasOcultos);

  return {
    totalHistorial: historial.length,
    nEditados: repVals.length,
    nNoEditados: noEd.length,
    avgReportadoEditados: avg(repVals),
    avgOriginalEditados: avg(origVals),
    medOriginalEditados: mediana(origVals),
    avgOcultosEditados: avg(ocultosVals),
    medOcultosEditados: mediana(ocultosVals),
    totalDiasOcultos: ocultosVals.reduce((a, b) => a + b, 0),
    avgSlaNoEditados: avg(noEd.map((c) => c.sla as number)),
    editores,
    ejemplos: ejemplos.slice(0, 12),
  };
}
