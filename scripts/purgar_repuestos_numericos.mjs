// ============================================================
// scripts/purgar_repuestos_numericos.mjs
// Inspecciona / elimina los repuestos cuyo código es PURAMENTE NUMÉRICO
// (códigos de barras EAN/UPC) y sus referencias en las tablas relacionadas.
//
// DRY-RUN por defecto (solo cuenta, no borra). Para eliminar: --eliminar
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/purgar_repuestos_numericos.mjs            # inspección
//   & "C:\Program Files\nodejs\node.exe" scripts/purgar_repuestos_numericos.mjs --eliminar  # borra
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

const ELIMINAR = process.argv.includes("--eliminar");
const esSoloNumerico = (c) => { const s = (c ?? "").trim(); return s.length > 0 && /^\d+$/.test(s); };

// ── Traer todos los repuestos (paginando) y filtrar los numéricos ──
let all = [], from = 0; const step = 1000;
while (true) {
  const { data, error } = await supabase.from("repuestos").select("id, codigo").order("id").range(from, from + step - 1);
  if (error) { console.error("❌", error.message); process.exit(1); }
  all = all.concat(data || []);
  if (!data || data.length < step) break;
  from += step;
}
const numericos = all.filter((r) => esSoloNumerico(r.codigo));
const ids = numericos.map((r) => r.id);

console.log(`Total repuestos en la tabla: ${all.length}`);
console.log(`Repuestos con código numérico: ${numericos.length}`);
if (numericos.length) console.log(`  Códigos: ${numericos.map((r) => r.codigo).join(", ")}`);
if (!ids.length) { console.log("\nNada que eliminar."); process.exit(0); }

// ── Contar referencias en tablas que apuntan a repuestos ──
async function contar(tabla, col) {
  const { count, error } = await supabase.from(tabla).select("*", { count: "exact", head: true }).in(col, ids);
  if (error) { console.warn(`  (no se pudo contar ${tabla}: ${error.message})`); return null; }
  return count;
}
const refInv = await contar("inventario", "repuesto_id");
const refHist = await contar("historial_pedidos", "repuesto_id");
const refCaso = await contar("caso_repuestos", "repuesto_id");

console.log(`\nReferencias de esos repuestos:`);
console.log(`  inventario (stock):  ${refInv}`);
console.log(`  historial_pedidos:   ${refHist}`);
console.log(`  caso_repuestos:      ${refCaso}`);

if (!ELIMINAR) {
  console.log("\n🧪 DRY-RUN: no se eliminó nada. Para eliminar: --eliminar");
  process.exit(0);
}

// ── Eliminar en orden (hijos → padre) para respetar las FK ──
async function borrar(tabla, col, idsArg) {
  const { error, count } = await supabase.from(tabla).delete({ count: "exact" }).in(col, idsArg);
  if (error) { console.error(`  ❌ ${tabla}: ${error.message}`); return false; }
  console.log(`  ✅ ${tabla}: ${count ?? "?"} filas eliminadas`);
  return true;
}

console.log("\nEliminando (hijos → padre · los casos NO se tocan, solo sus líneas de repuesto)…");
await borrar("caso_repuestos", "repuesto_id", ids);          // líneas de repuesto en casos (NO la tabla casos)
await borrar("inventario", "repuesto_id", ids);              // stock
await borrar("historial_pedidos", "repuesto_id", ids);       // pedidos (incluye el #188)
await borrar("historial_pedidos_prueba", "repuesto_id", ids); // modo prueba (si existiera)
await borrar("repuestos", "id", ids);                        // los repuestos
console.log("\n✔ Listo.");
