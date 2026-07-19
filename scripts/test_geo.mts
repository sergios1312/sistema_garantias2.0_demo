// scripts/test_geo.mts — verificación de la lógica pura de src/lib/geo.ts
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_geo.mts
import { calcularPuntos, nivelPorPuntos, distanciaHaversineKm, formatDistanciaKm } from "../src/lib/geo.ts";

let fails = 0;
function eq(actual: unknown, expected: unknown, msg: string) {
  if (actual === expected) { console.log(`✓ ${msg}`); }
  else { fails++; console.error(`✗ ${msg}: esperado ${expected}, obtuvo ${actual}`); }
}
function approx(actual: number, expected: number, tol: number, msg: string) {
  if (Math.abs(actual - expected) <= tol) { console.log(`✓ ${msg} (${actual.toFixed(1)})`); }
  else { fails++; console.error(`✗ ${msg}: esperado ~${expected}±${tol}, obtuvo ${actual}`); }
}

// Puntos (ingresado ×1, sin-ingresar ×0.5)
eq(calcularPuntos(7, 7), 10.5, "calcularPuntos(7,7)=10.5  (Chiclayo)");
eq(calcularPuntos(3, 6), 6, "calcularPuntos(3,6)=6  (Lima)");
eq(calcularPuntos(0, 0), 0, "calcularPuntos(0,0)=0");

// Niveles: cortes <3 verde, 3–<7 amarillo, ≥7 rojo (medios puntos en frontera)
eq(nivelPorPuntos(0), "verde", "0 → verde");
eq(nivelPorPuntos(2.5), "verde", "2.5 → verde (frontera)");
eq(nivelPorPuntos(3), "amarillo", "3 → amarillo");
eq(nivelPorPuntos(6.5), "amarillo", "6.5 → amarillo (frontera)");
eq(nivelPorPuntos(7), "rojo", "7 → rojo");
eq(nivelPorPuntos(10.5), "rojo", "10.5 → rojo");

// Haversine (línea recta, tolerancias amplias)
approx(distanciaHaversineKm(-12.1003997, -77.0189426, -6.76418679, -79.84177599), 630, 70, "Lima→Chiclayo");
approx(distanciaHaversineKm(-12.1003997, -77.0189426, -14.04311, -75.7553187), 245, 50, "Lima→Ica");
approx(distanciaHaversineKm(-12.1, -77.02, -12.1, -77.02), 0, 0.1, "misma coord = 0");

// Formato
eq(formatDistanciaKm(null), "", "formato(null)=''");
eq(formatDistanciaKm(7.3), "~7 km", "formato(7.3)=~7 km");

console.log(fails === 0 ? "\n✅ TODOS OK" : `\n❌ ${fails} fallos`);
process.exit(fails === 0 ? 0 : 1);
