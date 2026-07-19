// ============================================================
// src/lib/rastreo.ts
// Lógica pura del rastreo público de casos. CLIENT-SAFE (sin imports
// de servidor): la usan el endpoint /api/rastreo y la UI de rastreo.
// La GENERACIÓN del código (crypto) vive en el server (api/cuestionario).
// ============================================================

// Import RELATIVO y con extensión (no el alias "@/") a propósito: este módulo lo
// ejecutan directamente los tests de scripts/ con `node --experimental-strip-types`,
// que no resuelve los alias de tsconfig.
import { canonizarEstadoCaso, etiquetaEstadoCaso } from "../types/casos.types.ts";

// Alfabeto sin caracteres ambiguos (sin 0/O, 1/I/L) para dictar por teléfono.
export const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const RE_CODIGO = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/;

export function normalizarCodigo(c: string): string {
  return (c ?? "").toString().toUpperCase().replace(/[^A-Z0-9]/g, "").trim();
}

export function esCodigoValido(c: string): boolean {
  return RE_CODIGO.test(normalizarCodigo(c));
}

// ─── Mapeo de estado del caso → etiqueta amigable + progreso ──
export interface EtapaRastreo {
  etiqueta: string;
  progreso: number; // 0–100
}

// Avance (0–100) por estado. Aquí SOLO vive el porcentaje: la etiqueta se toma
// del catálogo (ESTADOS_CASO) para que el rastreo del cliente y el detalle del
// técnico no puedan divergir nunca — que es exactamente lo que pasaba cuando el
// detalle decía "EN CHEQUEO" y el rastreo "En diagnóstico" para el mismo caso.
//
// Nota: los porcentajes NO son monótonos respecto al orden del catálogo. Las
// esperas puntúan por debajo de la reparación activa (50/55 vs 60) por decisión
// de negocio, así que un caso que pasa de reparación a esperar repuesto hace
// RETROCEDER la barra del cliente. Es intencional.
const PROGRESO_POR_ESTADO: Record<string, number> = {
  "NO INGRESADO": 10,
  "INGRESADO": 25,
  "EN COTIZACION": 45,
  "ESPERANDO REPUESTO": 50,
  "ESPERANDO RESPUESTA DE LA MARCA": 55,
  "EN REPARACION": 60,
  "CAMBIO DE EQUIPO": 100,
  "DEVUELTO": 100,
  "TERMINADO": 100,
  "ENTREGADO": 100,
};

export function estadoARastreo(
  estadoCaso: string | null | undefined,
  cerrado: boolean,
  tieneCaso: boolean
): EtapaRastreo {
  // El CIERRE manda sobre el estado: un caso con fecha_salida se muestra siempre
  // como entregado, sea cual sea su estado_caso. Por eso el case "ENTREGADO" de
  // abajo casi nunca se alcanza (solo si alguien lo marca a mano sin cerrar).
  if (cerrado) return { etiqueta: "Entregado / Cerrado", progreso: 100 };
  if (!tieneCaso) return { etiqueta: "Solicitud recibida", progreso: 5 };

  // canonizar absorbe los estados retirados (EN CHEQUEO / EN PROCESO) por si
  // quedara alguna fila sin migrar, y las grafías con tilde.
  const canon = canonizarEstadoCaso(estadoCaso);
  const progreso = canon === null ? undefined : PROGRESO_POR_ESTADO[canon];
  if (canon === null || progreso === undefined) {
    // Etiqueta deliberadamente neutra: no debe coincidir con el nombre de ningún
    // estado del catálogo, o un estado sin mapear pasaría desapercibido al depurar.
    return { etiqueta: "En atención", progreso: 20 };
  }
  return { etiqueta: etiquetaEstadoCaso(canon), progreso };
}

// ─── Estimación de término (fecha aproximada) ────────────────
// Tiempo IDEAL de reparación de referencia (2 semanas). Es el ciclo completo
// 0→100% en condiciones normales; se usa para proyectar lo que falta.
export const DIAS_IDEAL_REPARACION = 14;

function parseFechaLocal(f: string): Date {
  // Las fechas "YYYY-MM-DD" se anclan al mediodía para no saltar de día por TZ.
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(f) ? f + "T12:00:00" : f);
}

function frasePlazo(dias: number): string {
  if (dias <= 4) return "dentro de unos días";
  if (dias <= 9) return "dentro de ~1 semana";
  if (dias <= 16) return "dentro de ~2 semanas";
  return "más de 2 semanas";
}

/**
 * Estima la fecha aproximada de término del caso y devuelve una frase amigable,
 * o null cuando NO aplica: caso cerrado, ya al 100%, o —importante— el equipo
 * AÚN NO se ha recibido en el taller (sin `inicioISO`/fecha de ingreso). No se
 * promete un plazo de reparación antes de tener el equipo: el reloj arranca en
 * la recepción física, no en el envío de la solicitud.
 *
 * Se RECALCULA en cada consulta porque depende de `ahora` y del avance actual:
 * si el caso sigue abierto una semana después, la estimación se refresca sola.
 *
 * Cálculo (aproximado, en función del AVANCE y el TIEMPO TRANSCURRIDO):
 *   · base = porción restante del ciclo ideal → DIAS_IDEAL * (100−progreso)/100.
 *   · se toma la estimación MÁS CORTA entre esa base y la proyección por ritmo
 *     real (progreso/díasTranscurridos). Así un caso adelantado entrega antes, y
 *     uno atascado/atrasado se ancla al ideal en vez de prometer plazos absurdos.
 *     Ej.: 60% tras 3 semanas → ~1 semana restante.
 */
export function calcularEstimacion(args: {
  progreso: number;
  cerrado: boolean;
  inicioISO: string | null;
  ahora: Date;
}): string | null {
  const { progreso, cerrado, inicioISO, ahora } = args;
  // Sin equipo recibido (sin fecha de ingreso), ya terminado o cerrado → no se
  // muestra estimación de término.
  if (cerrado || progreso >= 100 || !inicioISO) return null;

  const restanteFrac = Math.min(Math.max((100 - progreso) / 100, 0), 1);
  let diasRestantes = DIAS_IDEAL_REPARACION * restanteFrac;

  if (progreso > 0) {
    const diasTranscurridos = (ahora.getTime() - parseFechaLocal(inicioISO).getTime()) / 86_400_000;
    if (Number.isFinite(diasTranscurridos) && diasTranscurridos > 0) {
      const diasPorRitmo = (diasTranscurridos * (100 - progreso)) / progreso;
      diasRestantes = Math.min(diasRestantes, diasPorRitmo);
    }
  }

  // Nunca prometer "hoy" si no está terminado; redondeo amigable.
  diasRestantes = Math.max(3, Math.round(diasRestantes));
  const fecha = new Date(ahora.getTime() + diasRestantes * 86_400_000);
  const fechaTxt = fecha.toLocaleDateString("es-PE", { day: "numeric", month: "short", year: "numeric" });
  return `${frasePlazo(diasRestantes)} (aprox. ${fechaTxt})`;
}

// ─── Forma de respuesta del endpoint de rastreo ──────────────
export interface HitoRastreo {
  fecha: string;       // ISO o YYYY-MM-DD
  titulo: string;
}
export interface ResultadoRastreo {
  encontrado: boolean;
  // Datos NO sensibles (sin nombre/DNI/teléfono/descripción interna):
  modelo: string | null;
  numeracionCaso: string | null;
  etapa: EtapaRastreo;
  hitos: HitoRastreo[];
  // Placeholder para la estimación de cierre (a definir):
  estimacion: string | null;
}
