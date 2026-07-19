// ============================================================
// scripts/cargar_modelos.mjs
// Carga el catálogo canónico de modelos en Supabase (tablas modelos + modelo_alias)
// a partir de docs/consolidacion_modelos.csv (solo filas Considerar=SI).
// NO toca repuestos ni equipos. Idempotente (upsert ignore duplicates).
//
// Uso (node no está en PATH en esta máquina):
//   & "C:\Program Files\nodejs\node.exe" scripts/cargar_modelos.mjs              -> DRY-RUN (no escribe)
//   & "C:\Program Files\nodejs\node.exe" scripts/cargar_modelos.mjs --ejecutar   -> escribe en Supabase
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import path from "node:path";

const EJECUTAR = process.argv.includes("--ejecutar");

try { process.loadEnvFile(".env.local"); } catch {}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

function categoria(nombre) {
  const n = nombre.toUpperCase();
  if (n.startsWith("DB") || n.includes("BATERIA")) return "BATERIA";
  if (n.includes("CARGADOR") || /^C\d/.test(n)) return "CARGADOR";
  if (n.startsWith("RC") || n.includes("RTK")) return "ACCESORIO";
  if (n.includes("SOLIDOS") || n.includes("LIQUIDOS") || n.includes("ASPERSORES") || n.includes("SISTEMA DE CARGA")) return "ACCESORIO";
  if (/^D\d/.test(n)) return "GENERADOR";
  if (n.includes("MAVIC") || /^(T\d|MG)/.test(n)) return "DRON";
  return "REVISAR";
}

const splitAlias = (val) => String(val || "").split(" / ").map((v) => v.trim()).filter(Boolean);

// ── 1. Leer y procesar CSV ──
const csvText = await readFile(path.resolve("docs/consolidacion_modelos.csv"), "utf8");
const rows = parse(csvText, { delimiter: ";", columns: true, skip_empty_lines: true, bom: true });

const modelosMap = new Map(); // canonico -> { categoria, aliases:[{texto,origen}] }
for (const r of rows) {
  if ((r.Considerar || "").trim().toUpperCase() !== "SI") continue;
  const canon = norm(r.Nombre_Corto_Sugerido);
  if (!canon) continue;
  if (!modelosMap.has(canon)) modelosMap.set(canon, { categoria: categoria(canon), aliases: [] });
  const m = modelosMap.get(canon);
  m.aliases.push({ texto: canon, origen: "canonico" });
  splitAlias(r.Modelo_Oficial_Marca).forEach((a) => m.aliases.push({ texto: a, origen: "oficial" }));
  splitAlias(r.Equiv_Inventario).forEach((a) => m.aliases.push({ texto: a, origen: "inventario" }));
  splitAlias(r.Equiv_Equipos).forEach((a) => m.aliases.push({ texto: a, origen: "equipos" }));
}

// ── 2. Alias globales + detección de conflictos ──
const aliasGlobal = new Map(); // alias_norm -> {canonico, texto, origen}
const conflictos = [];
for (const [canon, m] of modelosMap) {
  for (const a of m.aliases) {
    const an = norm(a.texto);
    if (!an) continue;
    const prev = aliasGlobal.get(an);
    if (prev) { if (prev.canonico !== canon) conflictos.push({ an, texto: a.texto, a: prev.canonico, b: canon }); }
    else aliasGlobal.set(an, { canonico: canon, texto: a.texto, origen: a.origen });
  }
}

const porCat = {};
for (const [, m] of modelosMap) porCat[m.categoria] = (porCat[m.categoria] || 0) + 1;
console.log(`Modelos a cargar : ${modelosMap.size}`);
console.log(`Alias únicos     : ${aliasGlobal.size}`);
console.log(`Categorías       : ${JSON.stringify(porCat)}`);

const sinCat = [...modelosMap.entries()].filter(([, m]) => m.categoria === "REVISAR");
if (sinCat.length) console.log(`⚠ ${sinCat.length} modelos sin categoría clara: ${sinCat.map((x) => x[0]).join(", ")}`);

if (conflictos.length) {
  console.error(`\n❌ ${conflictos.length} CONFLICTO(S) de alias (un nombre apunta a 2 modelos):`);
  conflictos.forEach((c) => console.error(`   "${c.texto}" -> ${c.a}  VS  ${c.b}`));
  console.error("   Resolver en el CSV antes de cargar. No se escribió nada.");
  process.exit(1);
}

// ── 3. Verificar que las tablas existen ──
const chk = await supabase.from("modelos").select("id", { count: "exact", head: true });
if (chk.error) { console.error(`\n❌ No puedo acceder a 'modelos': ${chk.error.message}\n   ¿Aplicaste sql/modelos.sql en Supabase?`); process.exit(1); }
const chk2 = await supabase.from("modelo_alias").select("id", { count: "exact", head: true });
if (chk2.error) { console.error(`\n❌ No puedo acceder a 'modelo_alias': ${chk2.error.message}`); process.exit(1); }
console.log(`\nEn BD ahora -> modelos: ${chk.count ?? 0}   modelo_alias: ${chk2.count ?? 0}`);

// ── 4. Dry-run o ejecutar ──
if (!EJECUTAR) {
  console.log("\n🔍 DRY-RUN: no se escribió nada. Vuelve a correr con --ejecutar para cargar.");
  console.log("\nMuestra (modelo [categoría] nº alias):");
  [...modelosMap.entries()].slice(0, 10).forEach(([c, m]) => {
    const nAlias = new Set(m.aliases.map((a) => norm(a.texto))).size;
    console.log(`   ${c.padEnd(24)} [${m.categoria}]  ${nAlias} alias`);
  });
  process.exit(0);
}

console.log("\n⏳ Insertando modelos...");
const modelosRows = [...modelosMap.entries()].map(([nombre, m]) => ({ nombre, categoria: m.categoria }));
const up1 = await supabase.from("modelos").upsert(modelosRows, { onConflict: "nombre", ignoreDuplicates: true });
if (up1.error) { console.error("❌ Error insertando modelos:", up1.error.message); process.exit(1); }

const { data: modelosDb, error: e2 } = await supabase.from("modelos").select("id, nombre");
if (e2) { console.error("❌ Error leyendo modelos:", e2.message); process.exit(1); }
const idDe = new Map(modelosDb.map((m) => [m.nombre, m.id]));

console.log("⏳ Insertando alias...");
const aliasRows = [];
for (const [an, info] of aliasGlobal) {
  const mid = idDe.get(info.canonico);
  if (!mid) { console.error(`⚠ sin id para modelo ${info.canonico}`); continue; }
  aliasRows.push({ modelo_id: mid, alias: info.texto, alias_norm: an, origen: info.origen });
}
const up2 = await supabase.from("modelo_alias").upsert(aliasRows, { onConflict: "alias_norm", ignoreDuplicates: true });
if (up2.error) { console.error("❌ Error insertando alias:", up2.error.message); process.exit(1); }

const f1 = await supabase.from("modelos").select("id", { count: "exact", head: true });
const f2 = await supabase.from("modelo_alias").select("id", { count: "exact", head: true });
console.log(`\n✅ Carga completa.  modelos: ${f1.count}   ·   modelo_alias: ${f2.count}`);
