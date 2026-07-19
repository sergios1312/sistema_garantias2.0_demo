// ============================================================
// scripts/backfill_tipo_documento.mjs
// Rellena clientes.tipo_documento según el documento existente:
//   8 dígitos → DNI · 11 dígitos → RUC · cualquier otra cosa → D. EXT
// Reporta cuántos hay de cada tipo.
//
// Requiere que la columna ya exista (ver sql/tipo_documento.sql).
//
//   --contar  → solo lee y cuenta (NO escribe; sirve de preview sin la columna)
//   (sin flag) → escribe la columna y reporta
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/backfill_tipo_documento.mjs --contar
//   & "C:\Program Files\nodejs\node.exe" scripts/backfill_tipo_documento.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const SOLO_CONTAR = process.argv.includes("--contar");
const clasificar = (doc) => { const d = (doc ?? "").trim(); if (/^\d{8}$/.test(d)) return "DNI"; if (/^\d{11}$/.test(d)) return "RUC"; return "D. EXT"; };

// ── Leer todos los clientes (paginando) ──
let all = [], from = 0; const step = 1000;
while (true) {
  const { data, error } = await supabase.from("clientes").select("id, documento").order("id").range(from, from + step - 1);
  if (error) { console.error("❌", error.message); process.exit(1); }
  all = all.concat(data || []);
  if (!data || data.length < step) break;
  from += step;
}

// ── Clasificar y agrupar ──
const grupos = { "DNI": [], "RUC": [], "D. EXT": [] };
for (const c of all) grupos[clasificar(c.documento)].push(c.id);

// ── Escribir (salvo --contar) ──
if (!SOLO_CONTAR) {
  for (const tipo of ["DNI", "RUC", "D. EXT"]) {
    const ids = grupos[tipo];
    for (let i = 0; i < ids.length; i += 500) {
      const lote = ids.slice(i, i + 500);
      const { error } = await supabase.from("clientes").update({ tipo_documento: tipo }).in("id", lote);
      if (error) {
        if (/tipo_documento|column .* does not exist|schema cache/i.test(error.message)) {
          console.error("\n⚠️  La columna 'tipo_documento' no existe todavía. Ejecuta primero el ALTER de sql/tipo_documento.sql en Supabase.");
        } else {
          console.error(`❌ ${tipo}: ${error.message}`);
        }
        process.exit(1);
      }
    }
  }
}

console.log(`Total clientes: ${all.length}`);
console.log(`  DNI    (8 díg.) : ${grupos["DNI"].length}`);
console.log(`  RUC    (11 díg.): ${grupos["RUC"].length}`);
console.log(`  D. EXT (otros)  : ${grupos["D. EXT"].length}`);
console.log(SOLO_CONTAR ? "\n🧪 Preview (no se escribió nada)." : "\n✅ Columna tipo_documento rellenada.");
