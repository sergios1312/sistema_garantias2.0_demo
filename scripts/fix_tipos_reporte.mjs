// ============================================================
// scripts/fix_tipos_reporte.mjs
// Revisa historial_pedidos y corrige los pedidos cuyo `tipo_reporte` no coincide
// con su `sucursal_origen` (bug: al editar el origen no se recalculaba el tipo).
//
// Regla (igual que la app): el tipo deriva del ORIGEN del repuesto:
//   · vacío / "SIN_STOCK" / "Oficina Central" (fallback de sin stock) → Reposición
//   · contiene "lima"                                                  → Abastecimiento
//   · cualquier otra sede                                              → Envío Interno
//
// DRY-RUN por defecto (no modifica nada). Para corregir: --corregir
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/fix_tipos_reporte.mjs            # inspección
//   & "C:\Program Files\nodejs\node.exe" scripts/fix_tipos_reporte.mjs --corregir  # aplica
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

const CORREGIR = process.argv.includes("--corregir");

function tipoCorrecto(origen) {
  const o = (origen ?? "").trim();
  const d = o.toLowerCase();
  if (!o || o === "SIN_STOCK" || d === "oficina central") return "Reposición";
  if (d.includes("lima")) return "Abastecimiento";
  return "Envío Interno";
}

// ── Leer todos los pedidos (paginando sobre el límite de 1000) ──
let all = [];
let from = 0;
const step = 1000;
while (true) {
  const { data, error } = await supabase
    .from("historial_pedidos")
    .select("id, sucursal_origen, tipo_reporte")
    .order("id", { ascending: true })
    .range(from, from + step - 1);
  if (error) { console.error("❌", error.message); process.exit(1); }
  all = all.concat(data || []);
  if (!data || data.length < step) break;
  from += step;
}

const inconsistentes = all.filter((p) => tipoCorrecto(p.sucursal_origen) !== p.tipo_reporte);

console.log(`Total pedidos en historial_pedidos: ${all.length}`);
console.log(`Inconsistentes (tipo ≠ el que corresponde al origen): ${inconsistentes.length}\n`);

// Agrupar por patrón: "origen | actual → correcto" : count
const grupos = new Map();
for (const p of inconsistentes) {
  const k = `${p.sucursal_origen ?? "(null)"}  |  ${p.tipo_reporte} → ${tipoCorrecto(p.sucursal_origen)}`;
  grupos.set(k, (grupos.get(k) || 0) + 1);
}
if (grupos.size > 0) {
  console.log("Patrones (origen | tipo actual → tipo correcto : cantidad):");
  for (const [k, n] of [...grupos.entries()].sort((a, b) => b[1] - a[1])) {
    console.log(`  ${k}  :  ${n}`);
  }
}

if (!CORREGIR) {
  console.log("\n🧪 DRY-RUN: no se modificó nada. Para aplicar la corrección:  --corregir");
  process.exit(0);
}

// ── Corregir ──
let ok = 0, fail = 0;
for (const p of inconsistentes) {
  const { error } = await supabase
    .from("historial_pedidos")
    .update({ tipo_reporte: tipoCorrecto(p.sucursal_origen) })
    .eq("id", p.id);
  if (error) { fail++; console.error(`❌ #${p.id}: ${error.message}`); } else ok++;
}
console.log(`\n✅ Corregidos: ${ok}  ·  Fallidos: ${fail}`);
