// scratch/verificar_modelos.mjs — SOLO LECTURA. Comprueba el catálogo cargado.
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: modelos } = await supabase.from("modelos").select("id, nombre, categoria");
const { data: alias } = await supabase.from("modelo_alias").select("modelo_id, alias, origen");

const aliasDe = new Map();
for (const a of alias) { if (!aliasDe.has(a.modelo_id)) aliasDe.set(a.modelo_id, []); aliasDe.get(a.modelo_id).push(a.alias); }

// conteo por categoría
const porCat = {};
for (const m of modelos) porCat[m.categoria] = (porCat[m.categoria] || 0) + 1;
console.log(`Total modelos: ${modelos.length}   ·   total alias: ${alias.length}`);
console.log(`Por categoría: ${JSON.stringify(porCat)}\n`);

// detalle de casos clave
const ver = ["C12000", "D14000IE", "DB1560", "DB1580", "T100 SOLIDOS", "RC PLUS 2"];
for (const nombre of ver) {
  const m = modelos.find((x) => x.nombre === nombre);
  if (!m) { console.log(`❌ NO existe modelo "${nombre}"`); continue; }
  const al = (aliasDe.get(m.id) || []).filter((a) => a !== nombre);
  console.log(`■ ${m.nombre}  [${m.categoria}]`);
  console.log(`    alias (${al.length}): ${al.join("  |  ") || "(solo el canónico)"}`);
}

// verificar que DB1560 y DB1580 NO comparten alias
const db1560 = modelos.find((x) => x.nombre === "DB1560");
const db1580 = modelos.find((x) => x.nombre === "DB1580");
if (db1560 && db1580) {
  const a1 = new Set((aliasDe.get(db1560.id) || []));
  const a2 = (aliasDe.get(db1580.id) || []);
  const comparten = a2.filter((x) => a1.has(x));
  console.log(`\nDB1560 vs DB1580 comparten alias: ${comparten.length === 0 ? "NO ✅ (correcto, son distintas)" : "SÍ ⚠ " + comparten.join(",")}`);
}
