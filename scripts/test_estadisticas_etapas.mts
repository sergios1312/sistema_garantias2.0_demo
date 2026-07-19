// scripts/test_estadisticas_etapas.mts — valida la reconstrucción de etapas
//   & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_estadisticas_etapas.mts
//
// Este módulo no tenía tests y es el único donde un error NO produce excepción
// sino números silenciosamente bajos: un estado que no se clasifica cae al bucket
// "terminal", que no acumula duración, y el gráfico sigue pintando como si nada.
import { etapasDeCaso, estadoDestino } from "../src/lib/estadisticas-etapas.ts";

let fails = 0;
const eq = (a: unknown, e: unknown, m: string) => {
  if (a === e) console.log(`✓ ${m}`);
  else { fails++; console.error(`✗ ${m}: obtuvo ${JSON.stringify(a)}, esperaba ${JSON.stringify(e)}`); }
};

// Día D del 2026-01 al mediodía UTC (evita saltos de día por zona horaria).
const D = (d: number) => new Date(Date.UTC(2026, 0, d, 12, 0, 0)).toISOString();
const T = (d: number) => Date.parse(D(d));

// Caso base: creado el 1, recibido el 3, sin cerrar.
//   → NO INGRESADO = 2 días (creación → recepción)
const caso = { id: 1, sucursal: "Lima", created_at: D(1), fecha_ingreso: D(3), fecha_salida: null };

// Línea de tiempo: INGRESADO (ancla en la recepción) → estado → estado → terminal.
// El último punto no acumula duración (no hay punto siguiente que lo cierre).
const linea = (estadoTrabajo: string) => [
  { t: T(4), estado: estadoTrabajo }, // D4→D6 = 2 días
  { t: T(6), estado: "EN COTIZACION" }, // D6→D9 = 3 días
  { t: T(9), estado: "TERMINADO" },
];

// ── Catálogo vigente ──
{
  const r = etapasDeCaso(caso, linea("EN REPARACION"))!;
  eq(r.noIngresado, 2, "NO INGRESADO = creación → recepción");
  // INGRESADO D3→D4 (1) + EN REPARACION D4→D6 (2)
  eq(r.enProceso, 3, "EN REPARACION cuenta como trabajo activo");
  // Si EN COTIZACION cayera al bucket terminal, esto sería 0: es el bug que
  // habría hecho que las demoras medias mejorasen solas.
  eq(r.enEspera, 3, "EN COTIZACION cuenta como espera (aprobación del cliente)");
}

// ── Estados retirados: el historial viejo los sigue conteniendo ──
// casos_historial es texto libre y NO se migra, así que estos literales llegan
// aquí para siempre. Si alguien los borra de la whitelist, la serie histórica
// del gráfico se degrada sin previo aviso.
for (const legacy of ["EN CHEQUEO", "EN PROCESO"]) {
  const r = etapasDeCaso(caso, linea(legacy))!;
  eq(r.enProceso, 3, `legacy ${legacy} sigue contando como trabajo activo`);
}

// Tolerancia a tildes/minúsculas (los estados nuevos las llevan en su forma natural).
{
  const r = etapasDeCaso(caso, linea("en reparación"))!;
  eq(r.enProceso, 3, "tolera minúsculas y tildes en el estado");
}

// ── Terminales no acumulan duración ──
{
  const r = etapasDeCaso(caso, [
    { t: T(4), estado: "ENTREGADO" },
    { t: T(9), estado: "ENTREGADO" },
  ])!;
  eq(r.enProceso, 1, "solo cuenta INGRESADO D3→D4; ENTREGADO no acumula");
  eq(r.enEspera, 0, "un terminal no suma espera");
}

// ── Sin eventos no hay línea reconstruible ──
eq(etapasDeCaso(caso, []), null, "sin eventos → null");

// ── Parseo del texto del historial ──
// Estos dos formatos los escribe casos-actions.ts. Si cambian allí, el gráfico
// se queda mudo sin ningún error.
eq(estadoDestino('Estado del caso: "EN REPARACION" → "TERMINADO"'), "TERMINADO", "formato de edición");
eq(estadoDestino("Cierre y salida registrados: 2026-07-19 · estado → ENTREGADO"), "ENTREGADO", "formato de cierre");
eq(estadoDestino("Apertura FORZADA (caso reabierto, fecha_salida limpiada) · estado → EN REPARACION"), "EN REPARACION", "formato de reapertura");
eq(estadoDestino("Se actualizó el cliente"), null, "sin cambio de estado → null");

console.log(fails === 0 ? "\n✅ TODOS OK" : `\n❌ ${fails} fallos`);
process.exit(fails === 0 ? 0 : 1);
