// scratch/verificar_repuestos.mjs — SOLO LECTURA. Comprueba la carga de repuestos.
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { count: total } = await supabase.from("repuestos").select("id", { count: "exact", head: true });
const { count: conMod } = await supabase.from("repuestos").select("id", { count: "exact", head: true }).not("modelos_compatibles", "is", null);
const { count: conTrad } = await supabase.from("repuestos").select("id", { count: "exact", head: true }).not("nombre_traducido", "is", null);
const { count: enlaces } = await supabase.from("repuesto_modelos").select("id", { count: "exact", head: true });
console.log(`Repuestos totales        : ${total}`);
console.log(`  con modelos_compatibles: ${conMod}`);
console.log(`  con nombre_traducido   : ${conTrad}`);
console.log(`Enlaces repuesto_modelos : ${enlaces}\n`);

for (const c of ["YC.JG.MY001377.05", "BC.AG.SS001282.01", "BC.RC.SS000052.02"]) {
  const { data: rep } = await supabase.from("repuestos").select("id, codigo, nombre, nombre_traducido, precio_venta, codigo_sap, modelos_compatibles").eq("codigo", c).single();
  if (!rep) { console.log(`❌ ${c} no encontrado`); continue; }
  const { data: enl } = await supabase.from("repuesto_modelos").select("modelos(nombre, categoria)").eq("repuesto_id", rep.id);
  console.log(`■ ${rep.codigo}`);
  console.log(`    nombre      : ${rep.nombre}`);
  console.log(`    traducido   : ${rep.nombre_traducido}`);
  console.log(`    precio/sap  : ${rep.precio_venta} / ${rep.codigo_sap}`);
  console.log(`    modelos(txt): ${rep.modelos_compatibles}`);
  console.log(`    modelos(FK) : ${(enl || []).map((e) => `${e.modelos.nombre} [${e.modelos.categoria}]`).join("  ·  ")}`);
}
