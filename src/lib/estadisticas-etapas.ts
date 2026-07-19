// ============================================================
// src/lib/estadisticas-etapas.ts
// "Demora media por etapa" — reconstruye, desde casos_historial, cuánto tiempo
// pasó cada caso en cada etapa (agrupación de estados) y promedia por sucursal.
// PURO / testeable: recibe filas ya leídas (casos + historial de estados).
//
// Etapas (buckets de estado_caso, definidos abajo en ESTADOS_EN_PROCESO / etc.):
//   · NO INGRESADO = created_at (formulario) → fecha_ingreso (recepción).
//   · EN REPARACION = trabajo activo del técnico (INGRESADO / EN REPARACION y las
//     grafías retiradas EN CHEQUEO / EN PROCESO, que siguen vivas en el historial).
//   · EN ESPERA    = espera de un tercero: ESPERANDO * (repuesto / marca) y
//     EN COTIZACION (aprobación del cliente).
//   Terminales (cierran la línea, sin duración): TERMINADO/ENTREGADO/DEVUELTO/CAMBIO DE EQUIPO.
//
// Solo se incluyen casos con ≥1 transición de estado registrada en el historial
// (los únicos con línea de tiempo reconstruible). Tiempos en días con decimales.
// ============================================================

export interface CasoEtapa {
  id: number;
  sucursal: string;
  created_at: string | null;
  fecha_ingreso: string | null;
  fecha_salida: string | null;
}

export interface HistorialEstadoRow {
  caso_id: number;
  fecha_cambio: string;
  descripcion_cambio: string;
}

const norm = (s: string | null | undefined): string =>
  (s ?? "").toString().trim().toUpperCase().normalize("NFD").replace(/[̀-̂̄-ͯ]/g, "");

export type Bucket = "noIngresado" | "enProceso" | "enEspera" | "terminal";

// Trabajo activo del técnico.
// OJO: incluye los estados RETIRADOS del catálogo ("EN CHEQUEO", "EN PROCESO",
// jul-2026) y grafías históricas ("EN REVISION", "REPARADO"). casos_historial
// guarda los estados como TEXTO LIBRE y NO se migra con la tabla `casos`, así que
// esos nombres seguirán llegando aquí desde filas viejas para siempre.
// Quitarlos "por limpieza" vaciaría retroactivamente la serie histórica.
const ESTADOS_EN_PROCESO = new Set([
  "INGRESADO",
  "EN REPARACION", // catálogo actual (absorbió EN CHEQUEO + EN PROCESO)
  "EN CHEQUEO",    // retirado — solo llega desde historial antiguo
  "EN PROCESO",    // retirado — solo llega desde historial antiguo
  "EN REVISION",   // grafía histórica
  "REPARADO",      // grafía histórica
]);

// Cierran la línea de tiempo: no acumulan duración.
const ESTADOS_TERMINALES = new Set([
  "TERMINADO",
  "ENTREGADO",
  "DEVUELTO",
  "CAMBIO DE EQUIPO",
  "__FIN__", // centinela de fecha_salida que inserta etapasDeCaso()
]);

export function bucketDe(estado: string): Bucket {
  const e = norm(estado);
  if (e === "" || e === "NO INGRESADO" || e === "SIN ESTADO") return "noIngresado";
  if (ESTADOS_EN_PROCESO.has(e)) return "enProceso";
  // EN COTIZACION es espera de un TERCERO (aprobación del cliente), igual que los
  // ESPERANDO*. No lleva ese prefijo, así que hay que listarlo explícitamente o
  // caería en terminal y su tiempo se perdería.
  if (e === "EN COTIZACION" || e.startsWith("ESPERANDO")) return "enEspera";
  if (!ESTADOS_TERMINALES.has(e) && process.env.NODE_ENV !== "production") {
    // Un estado sin clasificar no se reparte mal: DESAPARECE, porque el bucket
    // terminal no acumula duración (ver el bucle de etapasDeCaso). El gráfico
    // seguiría pintando, solo que con medias más bajas de lo real. Avisar es la
    // única forma de enterarse.
    console.warn(
      `[estadisticas-etapas] estado sin clasificar: "${estado}" → terminal (su tiempo NO se contabiliza)`
    );
  }
  return "terminal";
}

// ─── Parseo de la transición de estado desde el texto del historial ──
const RE_ESTADO = /Estado del caso: "([^"]*)" → "([^"]*)"/;
const RE_ARROW = /estado → ([^·\n]+)/; // "…· estado → INGRESADO" (ingreso/salida)

/** Devuelve el estado DESTINO de una entrada de historial, o null si no cambia estado. */
export function estadoDestino(descripcion: string): string | null {
  const m = RE_ESTADO.exec(descripcion);
  if (m) return m[2];
  const a = RE_ARROW.exec(descripcion);
  if (a) return a[1].trim();
  return null;
}

const MS_DIA = 86400000;
const ts = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
};

export interface EtapasCaso {
  noIngresado: number;
  enProceso: number;
  enEspera: number;
}

/**
 * Reconstruye la duración por etapa de un caso.
 * `eventos` = transiciones de estado del historial (con timestamp), en cualquier orden.
 * Devuelve null si el caso no tiene línea de tiempo reconstruible (0 eventos).
 */
export function etapasDeCaso(
  caso: CasoEtapa,
  eventos: Array<{ t: number; estado: string }>
): EtapasCaso | null {
  if (eventos.length === 0) return null;

  // Etapa 1: NO INGRESADO = formulario → ingreso (directo).
  let noIngresado = 0;
  const tCreated = ts(caso.created_at);
  const tIngreso = ts(caso.fecha_ingreso);
  if (tCreated !== null && tIngreso !== null && tIngreso > tCreated) {
    noIngresado = (tIngreso - tCreated) / MS_DIA;
  }

  // Puntos de la línea de tiempo post-ingreso: ancla en ingreso (INGRESADO),
  // luego cada evento del historial, y cierre en fecha_salida.
  const pts: Array<{ t: number; estado: string }> = [];
  if (tIngreso !== null) pts.push({ t: tIngreso, estado: "INGRESADO" });
  for (const e of eventos) pts.push(e);
  const tSalida = ts(caso.fecha_salida);
  if (tSalida !== null) pts.push({ t: tSalida + MS_DIA - 1000, estado: "__FIN__" }); // fin del día de salida
  pts.sort((a, b) => a.t - b.t);

  let enProceso = 0;
  let enEspera = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const dur = (pts[i + 1].t - pts[i].t) / MS_DIA;
    if (dur <= 0) continue;
    const b = bucketDe(pts[i].estado);
    if (b === "enProceso") enProceso += dur;
    else if (b === "enEspera") enEspera += dur;
    // noIngresado (ya contado aparte) y terminal → sin duración
  }

  return { noIngresado: r1(noIngresado), enProceso: r1(enProceso), enEspera: r1(enEspera) };
}

const r1 = (n: number): number => Math.round(n * 10) / 10;

// ─── Agregación ───────────────────────────────────────────────
export interface DemoraEtapaRow {
  sucursal: string;
  noIngresado: number;
  enProceso: number;
  enEspera: number;
  n: number; // casos reconstruibles en la sucursal
}

export interface DemoraEtapaPeriodoRow {
  periodo: string;
  noIngresado: number;
  enProceso: number;
  enEspera: number;
  n: number;
}

export interface DemoraEtapaResultado {
  porSucursal: DemoraEtapaRow[];
  porPeriodo: DemoraEtapaPeriodoRow[];
  nCasos: number;       // total de casos reconstruibles usados
  nCasosTotal: number;  // total de casos considerados (para el aviso de cobertura)
}

const mesDe = (iso: string | null): string | null => (iso ? iso.slice(0, 7) : null); // YYYY-MM

export function reconstruirDemoraPorEtapa(
  casos: CasoEtapa[],
  historial: HistorialEstadoRow[]
): DemoraEtapaResultado {
  // Agrupar transiciones por caso.
  const porCaso = new Map<number, Array<{ t: number; estado: string }>>();
  for (const h of historial) {
    const estado = estadoDestino(h.descripcion_cambio || "");
    if (!estado) continue;
    const t = ts(h.fecha_cambio);
    if (t === null) continue;
    const arr = porCaso.get(h.caso_id);
    if (arr) arr.push({ t, estado });
    else porCaso.set(h.caso_id, [{ t, estado }]);
  }

  // Acumular por sucursal y por periodo (mes de cierre, o de creación si sigue abierto).
  const acc = new Map<string, { ni: number; pr: number; es: number; n: number }>();
  const accPer = new Map<string, { ni: number; pr: number; es: number; n: number }>();
  const sumar = (map: Map<string, { ni: number; pr: number; es: number; n: number }>, k: string, e: EtapasCaso) => {
    let g = map.get(k);
    if (!g) { g = { ni: 0, pr: 0, es: 0, n: 0 }; map.set(k, g); }
    g.ni += e.noIngresado; g.pr += e.enProceso; g.es += e.enEspera; g.n++;
  };

  let nCasos = 0;
  for (const caso of casos) {
    const eventos = porCaso.get(caso.id);
    if (!eventos || eventos.length === 0) continue; // no reconstruible
    const e = etapasDeCaso(caso, eventos);
    if (!e) continue;
    nCasos++;
    sumar(acc, caso.sucursal || "Sin sucursal", e);
    const periodo = mesDe(caso.fecha_salida) ?? mesDe(caso.created_at);
    if (periodo) sumar(accPer, periodo, e);
  }

  const media = <T extends { sucursal?: string; periodo?: string }>(
    entries: Array<[string, { ni: number; pr: number; es: number; n: number }]>,
    clave: "sucursal" | "periodo"
  ): T[] =>
    entries.map(([k, g]) => ({
      [clave]: k,
      noIngresado: r1(g.ni / g.n),
      enProceso: r1(g.pr / g.n),
      enEspera: r1(g.es / g.n),
      n: g.n,
    })) as unknown as T[];

  const porSucursal = media<DemoraEtapaRow>([...acc.entries()], "sucursal")
    // Ordenar por demora total (suma de etapas) descendente.
    .sort((a, b) => (b.noIngresado + b.enProceso + b.enEspera) - (a.noIngresado + a.enProceso + a.enEspera));

  const porPeriodo = media<DemoraEtapaPeriodoRow>([...accPer.entries()], "periodo")
    // Descartar meses con muy pocos casos (ruido: 1-2 casos sueltos que
    // aparecen antes de que el historial tuviera cobertura real).
    .filter((r) => r.n >= 3)
    // Orden cronológico ascendente.
    .sort((a, b) => a.periodo.localeCompare(b.periodo));

  return { porSucursal, porPeriodo, nCasos, nCasosTotal: casos.length };
}
