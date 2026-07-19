// ============================================================
// scripts/debug_periodos.mjs  (SOLO LECTURA — diagnóstico)
// Por qué Estadísticas solo muestra un período. Cruza el período de
// SALIDA con la presencia de fecha_inicio y tipo_trabajo (necesarios
// para clasificacionSLA, que es el filtro de los gráficos de evolución).
// ============================================================

import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("Faltan credenciales."); process.exit(1); }

const supabase = createClient(url, key, { auth: { persistSession: false } });

let all = [];
let from = 0;
const step = 1000;
while (true) {
  const { data, error } = await supabase
    .from("casos")
    .select("numeracion_caso, fecha_ingreso, fecha_salida, fecha_inicio, tipo_trabajo, estado_general, estado_sistema")
    .eq("estado_sistema", "activo")
    .order("id", { ascending: true })
    .range(from, from + step - 1);
  if (error) { console.error("Error:", error.message); break; }
  if (!data || data.length === 0) break;
  all = all.concat(data);
  if (data.length < step) break;
  from += step;
}

all = all.filter((c) => c.numeracion_caso !== "0000");
const conSalida = all.filter((c) => c.fecha_salida);

console.log(`Total casos activos (sin 0000): ${all.length}  |  con fecha_salida: ${conSalida.length}\n`);

// Cruce: por período de SALIDA → total, con fecha_inicio, con tipo_trabajo, con AMBOS
const cruce = {};
for (const c of conSalida) {
  const p = String(c.fecha_salida).slice(0, 7);
  if (!cruce[p]) cruce[p] = { total: 0, conInicio: 0, conTipo: 0, conAmbos: 0 };
  cruce[p].total++;
  const tieneInicio = !!c.fecha_inicio;
  const tieneTipo = !!c.tipo_trabajo && c.tipo_trabajo !== "SIN TIPO" && c.tipo_trabajo !== "NAN";
  if (tieneInicio) cruce[p].conInicio++;
  if (tieneTipo) cruce[p].conTipo++;
  if (tieneInicio && tieneTipo) cruce[p].conAmbos++;
}

console.log("Período SALIDA | total | c/fecha_inicio | c/tipo_trabajo | c/AMBOS (→ candidatos a SLA)");
for (const p of Object.keys(cruce).sort()) {
  const g = cruce[p];
  console.log(`  ${p}  |  ${String(g.total).padStart(4)}  |  ${String(g.conInicio).padStart(4)}  |  ${String(g.conTipo).padStart(4)}  |  ${String(g.conAmbos).padStart(4)}`);
}

// Tipos de trabajo presentes (para cruzar con PLAZOS_IDEALES)
const tipos = {};
for (const c of conSalida) tipos[c.tipo_trabajo || "(null)"] = (tipos[c.tipo_trabajo || "(null)"] || 0) + 1;
console.log("\nTipos de trabajo en casos cerrados:");
for (const t of Object.keys(tipos).sort((a, b) => tipos[b] - tipos[a])) console.log(`  ${tipos[t]}x  "${t}"`);
