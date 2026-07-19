// ============================================================
// scripts/fix_estado_ingresado.mjs
// Corrige casos que YA tienen fecha de ingreso (recepción registrada) pero
// siguen con estado_caso "NO INGRESADO" / "SIN ESTADO" / vacío → "INGRESADO".
// (Datos afectados por el bug previo en registrarIngreso.)
//
// DRY-RUN por defecto. Para aplicar: --ejecutar
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/fix_estado_ingresado.mjs
//   & "C:\Program Files\nodejs\node.exe" scripts/fix_estado_ingresado.mjs --ejecutar
// ============================================================

import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const EJECUTAR = process.argv.includes("--ejecutar");

let all = [], from = 0; const step = 1000;
while (true) {
  const { data, error } = await supabase
    .from("casos")
    .select("id, numeracion_caso, fecha_ingreso, estado_caso, estado_general")
    .not("fecha_ingreso", "is", null)
    .order("id", { ascending: true })
    .range(from, from + step - 1);
  if (error) { console.error("❌", error.message); process.exit(1); }
  all = all.concat(data || []);
  if (!data || data.length < step) break;
  from += step;
}

const aCorregir = all.filter((c) => {
  const e = String(c.estado_caso ?? "").trim().toUpperCase();
  return e === "" || e === "NO INGRESADO" || e === "SIN ESTADO";
});
const abiertos = aCorregir.filter((c) => c.estado_general !== "CERRADO");
const cerrados = aCorregir.filter((c) => c.estado_general === "CERRADO");

console.log(`Casos con fecha de ingreso: ${all.length}`);
console.log(`A corregir → INGRESADO:     ${aCorregir.length}`);
console.log(`   · abiertos: ${abiertos.length}`);
console.log(`   · cerrados: ${cerrados.length}`);
if (cerrados.length) {
  console.log(`     (cerrados que se corregirían: ${cerrados.map((c) => "#" + c.numeracion_caso).join(", ")})`);
}

if (!EJECUTAR) {
  console.log("\n🧪 DRY-RUN: no se escribió nada. Para aplicar: --ejecutar");
  process.exit(0);
}

const ids = aCorregir.map((c) => c.id);
let ok = 0;
for (let i = 0; i < ids.length; i += 500) {
  const lote = ids.slice(i, i + 500);
  const { error } = await supabase.from("casos").update({ estado_caso: "INGRESADO" }).in("id", lote);
  if (error) { console.error("❌", error.message); process.exit(1); }
  ok += lote.length;
}
console.log(`\n✅ ${ok} casos actualizados a INGRESADO.`);
