// Verificación de calcularEstimacion (lógica pura del rastreo).
// Ejecutar: node --experimental-strip-types scripts/test_estimacion.mts
import { calcularEstimacion } from "../src/lib/rastreo.ts";

const casos = [
  { nombre: "0937 (60%, ingreso 26-may, hoy 19-jun)", progreso: 60, cerrado: false, inicioISO: "2026-05-26", ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "0937 re-consultado 1 semana después (sigue 60%)", progreso: 60, cerrado: false, inicioISO: "2026-05-26", ahora: new Date("2026-06-26T12:00:00") },
  { nombre: "rápido (80%, ingresó hace 3 días)", progreso: 80, cerrado: false, inicioISO: "2026-06-16", ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "recién recibido (10%, hoy)", progreso: 10, cerrado: false, inicioISO: "2026-06-19", ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "atascado (25%, 30 días)", progreso: 25, cerrado: false, inicioISO: "2026-05-20", ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "cerrado", progreso: 100, cerrado: true, inicioISO: "2026-05-26", ahora: new Date("2026-06-19T12:00:00") },
  // Pre-recepción: sin fecha_ingreso → NO debe estimar.
  { nombre: "solicitud recibida (5%, sin ingreso)", progreso: 5, cerrado: false, inicioISO: null, ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "NO INGRESADO (10%, sin ingreso)", progreso: 10, cerrado: false, inicioISO: null, ahora: new Date("2026-06-19T12:00:00") },
  { nombre: "solicitud abandonada (5%, sin ingreso)", progreso: 5, cerrado: false, inicioISO: null, ahora: new Date("2026-06-19T12:00:00") },
];

for (const c of casos) {
  const r = calcularEstimacion({ progreso: c.progreso, cerrado: c.cerrado, inicioISO: c.inicioISO, ahora: c.ahora });
  console.log(`${c.nombre.padEnd(48)} → ${r ?? "(sin estimación)"}`);
}
