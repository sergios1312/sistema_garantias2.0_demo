// ============================================================
// src/lib/rtat.ts — Cálculo de RTAT en días hábiles (lunes a viernes)
// Excluye sábados y domingos. Usa cálculo O(1) basado en semanas completas.
// ============================================================

const MS_DIA = 1000 * 60 * 60 * 24;

/**
 * Normaliza una fecha a la MEDIANOCHE UTC de su día calendario.
 * Las fechas del sistema son strings "YYYY-MM-DD": parsearlas con `new Date`
 * y luego usar getDay()/setHours() LOCALES hacía que el resultado dependiera
 * de la zona horaria del runtime — el servidor (UTC) contaba bien, pero un
 * navegador en Perú (UTC−5) corría el día una posición y excluía lunes en
 * lugar de domingos (SLA ±1 día distinto al del servidor).
 * Devuelve null si la fecha es inválida.
 */
function aDiaUtc(fecha: string | Date): number | null {
  if (typeof fecha === "string") {
    const m = fecha.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      return Number.isNaN(t) ? null : t;
    }
  }
  const d = new Date(fecha);
  if (isNaN(d.getTime())) return null;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/**
 * Cuenta los días hábiles entre dos fechas (lunes a viernes; excluye sábados
 * y domingos). Incluye el día de inicio y el día de fin SALVO que caigan en
 * fin de semana (un inicio en sábado o domingo simplemente no suma).
 * Determinista: mismo resultado en servidor y navegador (cómputo en UTC).
 * @param fechaInicio - Fecha de inicio (string ISO o Date)
 * @param fechaFin    - Fecha de fin (string ISO o Date)
 * @returns Número de días hábiles (lun-vie). -1 si las fechas son inválidas.
 */
export function contarDiasHabiles(
  fechaInicio: string | Date,
  fechaFin: string | Date
): number {
  const inicioMs = aDiaUtc(fechaInicio);
  const finMs = aDiaUtc(fechaFin);

  if (inicioMs === null || finMs === null) return -1;
  if (inicioMs > finMs) return 0;

  // Cálculo O(1): contar días totales, restar sábados y domingos completos.
  const totalDias = Math.floor((finMs - inicioMs) / MS_DIA) + 1;

  // dayOfWeek: 0=Dom, 1=Lun, ... 6=Sáb
  const diaInicio = new Date(inicioMs).getUTCDay();

  // Cuántos domingos caen en el rango [inicio, fin]: un domingo cae cada 7 días;
  // el primer domingo relativo al inicio está a (7 - diaInicio) % 7 días.
  const diasHastaPrimerDomingo = (7 - diaInicio) % 7;
  let domingos = 0;
  if (diasHastaPrimerDomingo < totalDias) {
    domingos = 1 + Math.floor((totalDias - diasHastaPrimerDomingo - 1) / 7);
  }

  // Cuántos sábados caen en el rango [inicio, fin]: el primer sábado relativo
  // al inicio está a (6 - diaInicio + 7) % 7 días.
  const diasHastaPrimerSabado = (6 - diaInicio + 7) % 7;
  let sabados = 0;
  if (diasHastaPrimerSabado < totalDias) {
    sabados = 1 + Math.floor((totalDias - diasHastaPrimerSabado - 1) / 7);
  }

  return totalDias - domingos - sabados;
}

/**
 * Cuenta los días hábiles con semana de SEIS días (lunes a sábado; excluye solo
 * los domingos). Misma lógica inclusiva y determinista que contarDiasHabiles,
 * pero sin descontar los sábados. Usado por el RTAT de la auditoría web
 * (fecha_ingreso → fecha_salida, 6 días/semana).
 * @returns Número de días hábiles (lun-sáb). -1 si las fechas son inválidas.
 */
export function contarDiasHabilesSinDomingos(
  fechaInicio: string | Date,
  fechaFin: string | Date
): number {
  const inicioMs = aDiaUtc(fechaInicio);
  const finMs = aDiaUtc(fechaFin);

  if (inicioMs === null || finMs === null) return -1;
  if (inicioMs > finMs) return 0;

  const totalDias = Math.floor((finMs - inicioMs) / MS_DIA) + 1;
  const diaInicio = new Date(inicioMs).getUTCDay(); // 0=Dom … 6=Sáb

  const diasHastaPrimerDomingo = (7 - diaInicio) % 7;
  let domingos = 0;
  if (diasHastaPrimerDomingo < totalDias) {
    domingos = 1 + Math.floor((totalDias - diasHastaPrimerDomingo - 1) / 7);
  }

  return totalDias - domingos;
}

/**
 * Cuenta días calendario entre dos fechas (resta simple, sin excluir nada).
 * Usado para la "Duración" del caso (fecha_ingreso → fecha_salida).
 * Si las fechas son iguales devuelve 0 (mismo día = 0 días transcurridos).
 * Devuelve -1 si las fechas son inválidas, 0 si inicio > fin.
 */
export function diferenciaDiasCalendario(
  fechaInicio: string | Date,
  fechaFin: string | Date
): number {
  const inicioMs = aDiaUtc(fechaInicio);
  const finMs = aDiaUtc(fechaFin);
  if (inicioMs === null || finMs === null) return -1;
  if (inicioMs > finMs) return 0;
  return Math.floor((finMs - inicioMs) / MS_DIA);
}

/**
 * Calcula el RTAT promedio de un array de objetos con fecha_apertura y fecha_cierre.
 * Devuelve null si el array está vacío o todos los valores son inválidos.
 */
export function calcularRtatPromedio(
  casos: Array<{ fecha_apertura: string; fecha_cierre: string | null }>
): number | null {
  const validos = casos
    .filter((c) => c.fecha_cierre !== null)
    .map((c) => contarDiasHabiles(c.fecha_apertura, c.fecha_cierre!))
    .filter((d) => d >= 0);

  if (validos.length === 0) return null;
  return validos.reduce((a, b) => a + b, 0) / validos.length;
}

/**
 * Agrupa casos por nombre de sucursal y calcula el RTAT promedio por grupo.
 */
export function rtatPorSucursal(
  casos: Array<{
    sucursal: string;
    fecha_apertura: string;
    fecha_cierre: string | null;
  }>
): Record<string, number | null> {
  const grupos: Record<
    string,
    Array<{ fecha_apertura: string; fecha_cierre: string | null }>
  > = {};

  for (const caso of casos) {
    if (!grupos[caso.sucursal]) grupos[caso.sucursal] = [];
    grupos[caso.sucursal].push({
      fecha_apertura: caso.fecha_apertura,
      fecha_cierre: caso.fecha_cierre,
    });
  }

  const resultado: Record<string, number | null> = {};
  for (const [sucursal, grupo] of Object.entries(grupos)) {
    resultado[sucursal] = calcularRtatPromedio(grupo);
  }
  return resultado;
}
