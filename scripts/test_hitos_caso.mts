// scripts/test_hitos_caso.mts — valida la reconstrucción de hitos de un caso
//   & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_hitos_caso.mts
//
// Igual que estadisticas-etapas, aquí un error NO lanza excepción: un hito mal
// derivado se pinta como una fecha plausible, o como "—" que se lee igual que
// "no ocurrió". Por eso se prueban también los casos de dato ausente.
import { hitosDeCaso, eventosDesdeHistorial } from "../src/lib/hitos-caso.ts";

let fails = 0;
const eq = (a: unknown, e: unknown, m: string) => {
  if (a === e) console.log(`✓ ${m}`);
  else { fails++; console.error(`✗ ${m}: obtuvo ${JSON.stringify(a)}, esperaba ${JSON.stringify(e)}`); }
};

const D = (d: number) => new Date(Date.UTC(2026, 0, d, 12, 0, 0)).toISOString();
const T = (d: number) => Date.parse(D(d));
const DIA = (d: number) => `2026-01-${String(d).padStart(2, "0")}`; // columna DATE
const AHORA = T(20);

// ── Caso completo y cerrado ──────────────────────────────────
{
  const caso = {
    created_at: D(1),
    fecha_ingreso: DIA(3),
    fecha_inicio: null,
    fecha_salida: DIA(12),
  };
  const eventos = [
    { t: T(4), estado: "EN REPARACION" },
    { t: T(6), estado: "ESPERANDO REPUESTO" },   // D6→D9 = 3 días
    { t: T(9), estado: "EN REPARACION" },
    { t: T(10), estado: "TERMINADO" },
  ];
  const h = hitosDeCaso(caso, eventos, AHORA);

  eq(h.creacion.fecha, D(1), "creación = created_at");
  eq(h.ingreso.fecha, DIA(3), "ingreso = fecha_ingreso");
  eq(h.ingreso.precision, "dia", "ingreso es fecha-día (no lleva hora)");
  eq(h.inicioReparacion.fecha, D(4), "inicio reparación = 1ª transición a EN REPARACION");
  eq(h.inicioReparacion.precision, "instante", "inicio reparación viene del historial");
  eq(h.inicioReparacion.respaldo, undefined, "no es respaldo: vino del historial");
  eq(h.finTrabajo.fecha, D(10), "fin de trabajo = transición a TERMINADO");
  eq(h.entrega.fecha, DIA(12), "entrega = fecha_salida");
  eq(h.reconstruible, true, "hay transiciones → reconstruible");

  eq(h.esperas.length, 1, "una sola espera acumulada");
  eq(h.esperas[0].estado, "ESPERANDO REPUESTO", "espera identificada por estado");
  eq(h.esperas[0].dias, 3, "espera de repuesto = 3 días");
  eq(h.esperas[0].enCurso, false, "caso cerrado → la espera no sigue corriendo");
}

// ── Fin de trabajo y entrega SON fechas distintas ────────────
// Es el punto que motivó todo el bloque: el técnico marca TERMINADO días antes
// de que se genere el reporte de salida. Si alguna vez vuelven a colapsar, este
// test lo detecta.
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: DIA(12) },
    [{ t: T(10), estado: "TERMINADO" }],
    AHORA
  );
  eq(h.finTrabajo.fecha, D(10), "fin de trabajo el día 10");
  eq(h.entrega.fecha, DIA(12), "entrega el día 12 — dos días después");
}

// ── Caso reabierto: vale el ÚLTIMO TERMINADO, no el primero ──
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: null },
    [
      { t: T(8), estado: "TERMINADO" },
      { t: T(9), estado: "EN REPARACION" }, // reapertura: se vuelve a trabajar
      { t: T(14), estado: "TERMINADO" },
    ],
    AHORA
  );
  eq(h.finTrabajo.fecha, D(14), "tras reabrir, fin de trabajo = último TERMINADO");
  eq(h.inicioReparacion.fecha, D(9), "inicio reparación = 1ª entrada a reparación");
}

// ── Espera EN CURSO en un caso abierto ───────────────────────
// estadisticas-etapas no cuenta el tramo abierto (promedia casos cerrados).
// Aquí sí debe contarlo: "lleva N días esperando" es el dato que se busca.
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: null },
    [
      { t: T(5), estado: "EN REPARACION" },
      { t: T(14), estado: "ESPERANDO RESPUESTA DE LA MARCA" }, // D14 → AHORA(D20) = 6
    ],
    AHORA
  );
  eq(h.esperas.length, 1, "la espera abierta se contabiliza");
  eq(h.esperas[0].dias, 6, "espera abierta = último cambio → ahora");
  eq(h.esperas[0].enCurso, true, "marcada como en curso");
  eq(h.entrega.fecha, null, "sin salida → sin hito de entrega");
  eq(h.finTrabajo.fecha, null, "nunca se marcó TERMINADO → sin fin de trabajo");
}

// ── Varias esperas de distinto tipo se suman por separado ────
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: DIA(16) },
    [
      { t: T(4), estado: "ESPERANDO REPUESTO" },        // 2 días
      { t: T(6), estado: "EN REPARACION" },
      { t: T(8), estado: "EN COTIZACION" },             // 4 días
      { t: T(12), estado: "ESPERANDO REPUESTO" },       // 2 días más → 4 total
      { t: T(14), estado: "TERMINADO" },
    ],
    AHORA
  );
  const porEstado = Object.fromEntries(h.esperas.map((e) => [e.estado, e.dias]));
  eq(porEstado["ESPERANDO REPUESTO"], 4, "dos tramos de repuesto se acumulan");
  eq(porEstado["EN COTIZACION"], 4, "EN COTIZACION cuenta como espera");
  eq(h.esperaTotalDias, 8, "total en espera = suma de tipos");
}

// ── Caso SIN historial: no se inventa una línea de tiempo ────
// Importados en masa / migrados de Lark. Deben quedar en null y avisar, no en 0.
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: DIA(12) },
    [],
    AHORA
  );
  eq(h.reconstruible, false, "sin transiciones → no reconstruible");
  eq(h.inicioReparacion.fecha, null, "sin historial ni fecha_inicio → sin inicio");
  eq(h.finTrabajo.fecha, null, "sin historial → sin fin de trabajo");
  eq(h.esperas.length, 0, "sin historial → sin esperas inventadas");
  eq(h.ingreso.fecha, DIA(3), "las fechas propias del caso sí se muestran");
  eq(h.entrega.fecha, DIA(12), "la entrega sale de fecha_salida, no del historial");
}

// ── Respaldo: sin historial de reparación pero con fecha_inicio ──
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: DIA(5), fecha_salida: null },
    [{ t: T(10), estado: "TERMINADO" }],
    AHORA
  );
  eq(h.inicioReparacion.fecha, DIA(5), "cae a fecha_inicio si no hay transición");
  eq(h.inicioReparacion.respaldo, true, "se marca como respaldo (dato menos fiable)");
  eq(h.inicioReparacion.precision, "dia", "fecha_inicio es fecha-día");
}

// ── INGRESADO no es "inicio de reparación" ───────────────────
// bucketDe mete INGRESADO en el bucket de trabajo activo; para los hitos hay que
// distinguirlo, porque recibir el equipo no es empezar a repararlo.
{
  const h = hitosDeCaso(
    { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: null },
    [
      { t: T(3), estado: "INGRESADO" },
      { t: T(7), estado: "EN REPARACION" },
    ],
    AHORA
  );
  eq(h.inicioReparacion.fecha, D(7), "INGRESADO no cuenta como inicio de reparación");
}

// ── Grafías retiradas del historial viejo ────────────────────
// casos_historial no se migra: "EN CHEQUEO"/"EN PROCESO" seguirán llegando.
{
  for (const legacy of ["EN CHEQUEO", "EN PROCESO"]) {
    const h = hitosDeCaso(
      { created_at: D(1), fecha_ingreso: DIA(3), fecha_inicio: null, fecha_salida: null },
      [{ t: T(6), estado: legacy }],
      AHORA
    );
    eq(h.inicioReparacion.fecha, D(6), `"${legacy}" (retirado) cuenta como inicio de reparación`);
  }
}

// ── created_at que NO es una creación real (caso importado) ──
// La migración de Lark insertó filas en abr-2026 para casos recibidos en 2025:
// created_at queda MESES después de la recepción. Pintarlo como "creación"
// dejaría la línea de tiempo en orden imposible.
{
  const h = hitosDeCaso(
    {
      created_at: "2026-04-16T00:34:35.826Z", // fecha de la migración
      fecha_ingreso: "2025-09-08",            // recepción real, 7 meses ANTES
      fecha_inicio: null,
      fecha_salida: "2025-09-08",
    },
    [],
    AHORA
  );
  eq(h.creacion.fecha, null, "created_at posterior a la recepción se descarta");
  eq(h.ingreso.fecha, "2025-09-08", "la recepción real sí se conserva");
  eq(h.entrega.fecha, "2025-09-08", "la entrega real sí se conserva");
}

// ── ...pero NO descartar el mismo día (desfase UTC vs fecha-día) ──
// created_at es timestamptz UTC y fecha_ingreso se ancla a las 00:00 UTC, así
// que en un caso creado y recibido el mismo día created_at queda unas horas
// "después". Sin margen se perdería la creación de los casos normales.
{
  const h = hitosDeCaso(
    { created_at: "2026-01-13T20:25:00.000Z", fecha_ingreso: "2026-01-13", fecha_inicio: null, fecha_salida: null },
    [{ t: T(14), estado: "EN REPARACION" }],
    AHORA
  );
  eq(h.creacion.fecha, "2026-01-13T20:25:00.000Z", "creado y recibido el mismo día → se conserva");
}

// ── Sin recepción no hay con qué comparar: se conserva ───────
{
  const h = hitosDeCaso(
    { created_at: D(2), fecha_ingreso: null, fecha_inicio: null, fecha_salida: null },
    [],
    AHORA
  );
  eq(h.creacion.fecha, D(2), "sin fecha_ingreso no se puede descartar la creación");
}

// ── Parseo del texto libre del historial ─────────────────────
{
  const filas = [
    { fecha_cambio: D(4), descripcion_cambio: 'Estado del caso: "INGRESADO" → "EN REPARACION"' },
    { fecha_cambio: D(3), descripcion_cambio: "Ingreso registrado: 2026-01-03 · estado → INGRESADO" },
    { fecha_cambio: D(5), descripcion_cambio: "Se agregaron 2 archivos desde el detalle del caso." },
  ];
  const ev = eventosDesdeHistorial(filas);
  eq(ev.length, 2, "solo las filas que cambian estado producen eventos");
  eq(ev.some((e) => e.estado === "EN REPARACION"), true, "parsea el formato de edición");
  eq(ev.some((e) => e.estado === "INGRESADO"), true, "parsea el formato de ingreso");
}

console.log(fails === 0 ? "\nTODO OK" : `\n${fails} FALLO(S)`);
process.exit(fails === 0 ? 0 : 1);
