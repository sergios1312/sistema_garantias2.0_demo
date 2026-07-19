// scripts/test_rastreo.mts — valida la lógica pura del rastreo (lib/rastreo.ts)
//   & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_rastreo.mts
import { randomInt } from "crypto";
import { normalizarCodigo, esCodigoValido, estadoARastreo, ALFABETO_CODIGO } from "../src/lib/rastreo.ts";
import { etiquetaEstadoCaso } from "../src/types/casos.types.ts";

let fails = 0;
const eq = (a: unknown, e: unknown, m: string) => {
  if (a === e) console.log(`✓ ${m}`);
  else { fails++; console.error(`✗ ${m}: obtuvo ${JSON.stringify(a)}, esperaba ${JSON.stringify(e)}`); }
};

// ── Validación / normalización de código ──
eq(esCodigoValido("ABC234"), true, "código válido");
eq(esCodigoValido("abc234"), true, "acepta minúsculas (se normaliza)");
eq(esCodigoValido("ABC23"), false, "5 caracteres → inválido");
eq(esCodigoValido("ABC0I1"), false, "caracteres ambiguos (0/I/1) → inválido");
eq(normalizarCodigo("  abc-234 "), "ABC234", "normaliza espacios/guiones y mayúsculas");

// ── Mapeo estado → etapa (catálogo jul-2026) ──
eq(estadoARastreo(null, false, false).etiqueta, "Solicitud recibida", "sin caso aún");
eq(estadoARastreo("NO INGRESADO", false, true).progreso, 10, "NO INGRESADO = 10%");
eq(estadoARastreo("INGRESADO", false, true).progreso, 25, "INGRESADO = 25%");
eq(estadoARastreo("EN COTIZACION", false, true).progreso, 45, "EN COTIZACION = 45%");
eq(estadoARastreo("ESPERANDO REPUESTO", false, true).progreso, 50, "ESPERANDO REPUESTO = 50%");
eq(estadoARastreo("ESPERANDO RESPUESTA DE LA MARCA", false, true).progreso, 55, "ESPERANDO RESPUESTA MARCA = 55%");
eq(estadoARastreo("EN REPARACION", false, true).progreso, 60, "EN REPARACION = 60%");
eq(estadoARastreo("EN REPARACION", false, true).etiqueta, "En diagnóstico / En reparación", "EN REPARACION → etiqueta unificada");
eq(estadoARastreo("TERMINADO", false, true).progreso, 100, "TERMINADO = 100%");
eq(estadoARastreo("ENTREGADO", false, true).progreso, 100, "ENTREGADO = 100%");
eq(estadoARastreo("DEVUELTO", false, true).progreso, 100, "DEVUELTO = 100%");
eq(estadoARastreo("CAMBIO DE EQUIPO", false, true).progreso, 100, "CAMBIO DE EQUIPO = 100%");
eq(estadoARastreo("EN REPARACION", true, true).etiqueta, "Entregado / Cerrado", "cerrado tiene prioridad");

// El detalle del técnico y el rastreo del cliente deben decir LO MISMO: es el
// problema que originó la unificación de jul-2026.
eq(
  estadoARastreo("EN REPARACION", false, true).etiqueta,
  etiquetaEstadoCaso("EN REPARACION"),
  "rastreo y catálogo comparten etiqueta"
);

// ── Estados retirados: siguen leyéndose (red de seguridad) ──
// Si quedara una fila sin migrar, o un CSV reintrodujera la nomenclatura vieja,
// el cliente NO debe ver su barra retroceder al genérico del `default`.
eq(estadoARastreo("EN CHEQUEO", false, true).progreso, 60, "legacy EN CHEQUEO → EN REPARACION");
eq(estadoARastreo("EN PROCESO", false, true).progreso, 60, "legacy EN PROCESO → EN REPARACION");
// Los dos estados nuevos llevan tilde en su forma natural: no deben caer al default.
eq(estadoARastreo("en reparación", false, true).progreso, 60, "tolera minúsculas y tildes");
eq(estadoARastreo("  EN COTIZACIÓN  ", false, true).progreso, 45, "tolera espacios y tildes");
eq(estadoARastreo("ESTADO INVENTADO", false, true).etiqueta, "En atención", "desconocido → etiqueta neutra");

// ── Generación de código (réplica de la del endpoint) ──
const gen = () => { let s = ""; for (let i = 0; i < 6; i++) s += ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)]; return s; };
let todosValidos = true;
const set = new Set<string>();
for (let i = 0; i < 2000; i++) { const c = gen(); if (!esCodigoValido(c)) todosValidos = false; set.add(c); }
eq(todosValidos, true, "2000 códigos generados son válidos");
eq(set.size >= 1995, true, `unicidad alta (${set.size}/2000 distintos)`);

console.log(fails === 0 ? "\n✅ TODOS OK" : `\n❌ ${fails} fallos`);
process.exit(fails === 0 ? 0 : 1);
