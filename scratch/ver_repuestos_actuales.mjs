// scratch/ver_repuestos_actuales.mjs — SOLO LECTURA. Inspecciona el patrón de datos actual.
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { count } = await supabase.from("repuestos").select("id", { count: "exact", head: true });
console.log(`Total repuestos en BD: ${count}\n`);

const { data } = await supabase
  .from("repuestos")
  .select("codigo, nombre, nombre_traducido, codigo_sap, precio_venta, modelos_compatibles")
  .limit(8);

for (const r of data) {
  console.log(`■ ${r.codigo}`);
  console.log(`    nombre            : ${JSON.stringify(r.nombre)}`);
  console.log(`    nombre_traducido  : ${JSON.stringify(r.nombre_traducido)}`);
  console.log(`    codigo_sap        : ${JSON.stringify(r.codigo_sap)}`);
  console.log(`    precio_venta      : ${JSON.stringify(r.precio_venta)}`);
  console.log(`    modelos_compatibles: ${JSON.stringify(r.modelos_compatibles)}`);
}

// ¿cuántos tienen nombre_traducido?
const { count: conTrad } = await supabase.from("repuestos").select("id", { count: "exact", head: true }).not("nombre_traducido", "is", null);
const { count: conPrecio } = await supabase.from("repuestos").select("id", { count: "exact", head: true }).not("precio_venta", "is", null);
console.log(`\nCon nombre_traducido (no null): ${conTrad} / ${count}`);
console.log(`Con precio_venta (no null)     : ${conPrecio} / ${count}`);
