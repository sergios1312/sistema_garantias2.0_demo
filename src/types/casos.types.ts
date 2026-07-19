// ============================================================
// src/types/casos.types.ts — Tipos del módulo de casos/garantías
// Separados de casos.ts para evitar que el import de 'fs'
// contamine los Client Components.
// ============================================================

export type ClasificacionSLA = "A TIEMPO" | "APLAZADO" | "ATRASADO" | null;

export interface Caso {
  id: number;
  numeracionCaso: string;
  estadoGeneral: string;
  descripcion: string;
  sucursal: string;
  cliente: string;
  modelo: string;
  garantia: string;
  estadoCaso: string;
  tipoTrabajo: string;
  fechaIngreso: string | null;
  fechaInicio: string | null;
  fechaSalida: string | null;
  periodoMensual: string | null;
  // SLA: días hábiles entre fecha_inicio y fecha_salida (o hoy si abierto).
  // Solo cuenta el tiempo de trabajo del técnico. Null si falta fecha_inicio.
  sla: number | null;
  // Duración: días calendario entre fecha_ingreso (recepción) y fecha_salida
  // (o hoy si abierto). Null si falta fecha_ingreso.
  duracion: number | null;
  clasificacionSLA: ClasificacionSLA;
  serie: string;
  dni: string;
}

export interface CasoConEstado extends Caso {
  estadoCarga: "nuevo" | "modificado" | "sin_cambios" | "purgado";
}

export interface ResumenCarga {
  nuevos: number;
  modificados: number;
  sinCambios: number;
  purgados: number;
}

// Plazos ideales por tipo de trabajo, expresados en DÍAS HÁBILES (lunes a viernes).
export const PLAZOS_IDEALES: Record<string, number> = {
  "REPARACION ELECTRONICA": 5,
  "REPARACION DE GENERADOR": 10,
  "REPARACION COMPLEJA GENERADOR": 10,
  "REPARACION MECANICA": 5,
  "SCRAP BATERIA": 5,
  "REPARACION DE CONTROL REMOTO": 5,
  "REPARACION COMPLEJA RC": 10,
  "CASO CRASH": 10,
  "REPARACION DE CARGADOR": 5,
  "ACTIVACION": 1,
  "ACTUALIZACION DE FIRMWARE": 5,
  "MANTENIMIENTO DE CONTROL REMOTO": 5,
  // Unificado: antes coexistía con "MANTENIMIENTO GENERADOR" (sin "DE"); ahora
  // ambas grafías se consolidan en esta. Los datos viejos se migraron.
  "MANTENIMIENTO DE GENERADOR": 5,
  "MANTENIMIENTO DE DRON": 5,
  "REPOSICION": 10,
  // Casos sin tipo asignado (incluye los vacíos / "VENTA" migrados a "SIN TIPO").
  "SIN TIPO": 5,
};

export const SUCURSALES_BANEADAS = ["Arequipa", "Sullana"];

// Antes ocultaba los mantenimientos de las estadísticas. Ahora todos los tipos
// de mantenimiento se contabilizan, por lo que la lista queda vacía.
export const TRABAJOS_BANEADOS: string[] = [];

// ── Estados del caso (campo estado_caso) ──────────────────────
// Catálogo ÚNICO: lo usan el formulario de creación/edición, el detalle y el
// rastreo público. Agregar/cambiar estados se hace SOLO aquí.
//
//   · `valor` — lo que se guarda en la columna estado_caso (MAYÚSCULAS, sin
//     tildes). Es el dato; nunca se traduce al escribir en BD.
//   · `label` — la etiqueta formal que ve la persona. Desde jul-2026 es la MISMA
//     para el técnico y para el cliente: antes el detalle decía "EN CHEQUEO" y
//     el rastreo "En diagnóstico" para el mismo caso.
//
// El orden del array es el orden canónico del flujo.
export const ESTADOS_CASO = [
  { valor: "NO INGRESADO",                    label: "Registrado (pendiente de recepción)" },
  { valor: "INGRESADO",                       label: "Recibido en sucursal" },
  { valor: "EN REPARACION",                   label: "En diagnóstico / En reparación" },
  { valor: "EN COTIZACION",                   label: "Cotización / Esperando aprobación de cliente" },
  { valor: "ESPERANDO REPUESTO",              label: "Esperando repuesto" },
  { valor: "ESPERANDO RESPUESTA DE LA MARCA", label: "Esperando respuesta de la marca" },
  { valor: "CAMBIO DE EQUIPO",                label: "Cambio de equipo" },
  { valor: "DEVUELTO",                        label: "Devuelto sin reparar / sin aprobación" },
  { valor: "TERMINADO",                       label: "Terminado (listo para entrega)" },
  { valor: "ENTREGADO",                       label: "Entregado" },
] as const;

export type EstadoCaso = (typeof ESTADOS_CASO)[number]["valor"];

/** Solo los valores guardables, en orden canónico. */
export const VALORES_ESTADO_CASO: readonly string[] = ESTADOS_CASO.map((e) => e.valor);

// ── Estados retirados y su equivalente vigente ────────────────
// jul-2026: "EN CHEQUEO" se renombró a "EN REPARACION" y "EN PROCESO" se fusionó
// dentro de ese mismo estado (ver sql/migrar_estados_caso_v2.sql).
//
// Estos alias son PERMANENTES, no transitorios. NO los borres en una limpieza de
// código muerto, porque:
//   · casos_historial.descripcion_cambio guarda los nombres como TEXTO LIBRE y NO
//     se migra: las filas viejas dirán "EN CHEQUEO"/"EN PROCESO" para siempre, y
//     son la única fuente del gráfico de demora por etapa; y
//   · la carga masiva de CSV puede reintroducir la nomenclatura vieja en cualquier
//     momento (el Excel de origen sigue exportándola).
export const ALIAS_ESTADOS_LEGACY: Record<string, string> = {
  "EN CHEQUEO": "EN REPARACION",
  "EN PROCESO": "EN REPARACION",
};

/**
 * Normaliza un estado para COMPARAR: recorta, pasa a mayúsculas y quita tildes.
 * Hace falta quitar tildes porque los dos estados nuevos son los primeros del
 * catálogo cuya forma natural en español las lleva ("reparación", "cotización"),
 * así que es cuestión de tiempo que entre un "EN REPARACIÓN" por CSV o a mano.
 */
export function normalizarEstadoCaso(valor: string | null | undefined): string {
  return (valor ?? "")
    .toString()
    .trim()
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/**
 * Lleva cualquier grafía de estado al valor vigente del catálogo.
 * Devuelve null si no se reconoce; el llamador decide si rechazar o conservar.
 */
export function canonizarEstadoCaso(valor: string | null | undefined): string | null {
  const e = normalizarEstadoCaso(valor);
  if (!e) return null;
  if (VALORES_ESTADO_CASO.includes(e)) return e;
  return ALIAS_ESTADOS_LEGACY[e] ?? null;
}

/** Etiqueta formal para mostrar. Cae al valor crudo si el estado no es del catálogo. */
export function etiquetaEstadoCaso(valor: string | null | undefined): string {
  const canon = canonizarEstadoCaso(valor);
  const hit = ESTADOS_CASO.find((e) => e.valor === canon);
  return hit ? hit.label : (valor ?? "").toString();
}

/**
 * Siembra un <select> de estado con un valor que EXISTA en el catálogo.
 * Un <select> al que se le pasa un value ausente de sus <option> NO da error:
 * muestra la primera opción, y al guardar persiste ese retroceso en silencio.
 * Sigue haciendo falta aunque la migración SQL ya haya corrido, porque la carga
 * masiva de CSV puede reintroducir estados retirados en cualquier momento.
 */
export function estadoParaFormulario(valor: string | null | undefined): string {
  return canonizarEstadoCaso(valor) ?? "NO INGRESADO";
}

// Estados que cierran el ciclo del caso. Se usan al REABRIR, para degradar un
// estado terminal que contradiría estado_general = ABIERTO.
export const ESTADOS_FINALES: readonly string[] = [
  "TERMINADO",
  "ENTREGADO",
  "DEVUELTO",
  "CAMBIO DE EQUIPO",
];

/** Estado al que se degrada un caso reabierto (el técnico ajusta el fino después). */
export const ESTADO_AL_REABRIR = "EN REPARACION";

// Estados desde los que se permite registrar la salida/cierre. Los cierres
// especiales (ESTADOS_SIN_SLA) van por su propia vía y no pasan por aquí.
// ENTREGADO se admite porque el técnico puede seleccionarlo a mano antes de
// generar el reporte de salida.
export const ESTADOS_QUE_PERMITEN_CIERRE: readonly string[] = ["TERMINADO", "ENTREGADO"];

// Estados "especiales" de cierre: el caso se cierra por motivos AJENOS a la
// reparación (equipo devuelto al cliente o reemplazado). Para estos:
//   · el caso se cierra automáticamente al seleccionarlos (relajando las
//     exigencias de completitud del cierre normal),
//   · su SLA NO se calcula ni cuenta para estadísticas (se deja en null para
//     no contaminar los promedios).
export const ESTADOS_SIN_SLA = ["DEVUELTO", "CAMBIO DE EQUIPO"];
