// ============================================================
// scripts/estado_sucursales.mjs  (SOLO LECTURA — diagnóstico)
// Carga de cada sucursal por PUNTOS:
//   · caso sin ingresar (fecha_ingreso NULL, fecha_salida NULL)  = 0.5 pts
//   · caso ingresado    (fecha_ingreso NOT NULL, fecha_salida NULL) = 1 pt
//   (solo estado_sistema='activo')
// Semáforo:  🟢 pts < 3   ·   🟡 3 ≤ pts < 7   ·   🔴 pts ≥ 7
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/estado_sucursales.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

function semaforo(pts) {
  if (pts < 3) return "🟢 Disponible";
  if (pts < 7) return "🟡 Moderada  ";
  return "🔴 Saturada  ";
}

// Cuenta casos abiertos (sin salida, activos) aplicando un filtro extra.
async function contar(filtroExtra) {
  let q = supabase
    .from("casos")
    .select("id", { count: "exact", head: true })
    .eq("estado_sistema", "activo")
    .is("fecha_salida", null);
  q = filtroExtra(q);
  const { count, error } = await q;
  if (error) throw error;
  return count ?? 0;
}

const { data: sucursales, error: errSuc } = await supabase
  .from("sucursales")
  .select("id, nombre_ciudad")
  .order("id");
if (errSuc) { console.error("Error sucursales:", errSuc.message); process.exit(1); }

const filas = [];
for (const s of sucursales) {
  try {
    const ingresados  = await contar((q) => q.eq("sucursal_id", s.id).not("fecha_ingreso", "is", null));
    const sinIngresar = await contar((q) => q.eq("sucursal_id", s.id).is("fecha_ingreso", null));
    const puntos = ingresados * 1 + sinIngresar * 0.5;
    filas.push({ id: s.id, ciudad: s.nombre_ciudad, ingresados, sinIngresar, puntos });
  } catch (e) {
    console.error(`Error contando ${s.nombre_ciudad}:`, e.message);
  }
}

filas.sort((a, b) => b.puntos - a.puntos);

console.log("\n=== ESTADO DE SUCURSALES — por PUNTOS de carga ===");
console.log("sin ingresar ×0.5  ·  ingresado ×1   |   🟢<3   🟡 3–6   🔴 ≥7\n");
console.log("Estado          Pts   (ingr ×1 | sin-ingr ×0.5)   Sucursal");
console.log("─".repeat(70));
for (const f of filas) {
  const detalle = `(${f.ingresados} ing | ${f.sinIngresar} s/ing)`.padEnd(20);
  console.log(`${semaforo(f.puntos)}  ${String(f.puntos).padStart(4)}   ${detalle}  ${f.ciudad} (id ${f.id})`);
}

const totalPts = filas.reduce((s, f) => s + f.puntos, 0);
console.log("─".repeat(70));
console.log(`Total puntos en el sistema: ${totalPts}`);
