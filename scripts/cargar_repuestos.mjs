// ============================================================
// scripts/cargar_repuestos.mjs
// Carga/actualiza repuestos desde docs/repuestos.xlsx, enlazándolos a los
// modelos canónicos (vía modelo_alias) y poblando la tabla puente repuesto_modelos.
//
//   EXISTENTES (por código): UPDATE nombre + modelos_compatibles
//                            (NO toca precio_venta, codigo_sap ni nombre_traducido)
//   NUEVOS: INSERT con nombre (EN) + nombre_traducido (ES) + modelos_compatibles
//           (precio_venta y codigo_sap quedan null)
//   Traducción ES de los nuevos: reutilizada de la BD (mismo nombre EN) o tomada
//           de docs/traducciones_nuevas.csv.
//   Repuestos cuyos modelos son TODOS "NO" se OMITEN.
//
//   & "C:\Program Files\nodejs\node.exe" scripts/cargar_repuestos.mjs            -> DRY-RUN
//   & "C:\Program Files\nodejs\node.exe" scripts/cargar_repuestos.mjs --ejecutar -> escribe
// ============================================================

import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import path from "node:path";

const EJECUTAR = process.argv.includes("--ejecutar");

try { process.loadEnvFile(".env.local"); } catch {}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
const keyEN = (s) => (s || "").replace(/\s+/g, " ").trim().toLowerCase();
const valorCelda = (cell) => {
  const v = cell?.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    return JSON.stringify(v);
  }
  return String(v);
};
async function fetchAll(tabla, cols) {
  let all = [], from = 0; const step = 1000;
  while (true) {
    const { data, error } = await supabase.from(tabla).select(cols).order("id").range(from, from + step - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}
const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

// ── 1. Modelos + alias ──
const modelos = await fetchAll("modelos", "id, nombre");
const alias = await fetchAll("modelo_alias", "modelo_id, alias_norm");
if (!modelos.length) { console.error("❌ No hay modelos cargados. Ejecuta primero cargar_modelos.mjs"); process.exit(1); }
const idToNombre = new Map(modelos.map((m) => [m.id, m.nombre]));
const aliasToModelo = new Map(alias.map((a) => [a.alias_norm, a.modelo_id]));

// ── 1b. Traducciones (reutilizadas de la BD + CSV) ──
const repsBD = await fetchAll("repuestos", "codigo, nombre, nombre_traducido");
const codigosExist = new Set(repsBD.map((r) => r.codigo));
const tradBD = new Map();
for (const r of repsBD) { if (r.nombre && r.nombre_traducido) { const k = keyEN(r.nombre); if (!tradBD.has(k)) tradBD.set(k, r.nombre_traducido); } }
const tradCSV = new Map();
try {
  const txt = await readFile(path.resolve("docs/traducciones_nuevas.csv"), "utf8");
  for (const row of parse(txt, { delimiter: ";", columns: true, skip_empty_lines: true, bom: true })) {
    if (row.Nombre_EN && row.Nombre_ES) tradCSV.set(keyEN(row.Nombre_EN), row.Nombre_ES);
  }
} catch (e) { console.error("⚠ No pude leer docs/traducciones_nuevas.csv:", e.message); }
const traducir = (nombre) => tradCSV.get(keyEN(nombre)) || tradBD.get(keyEN(nombre)) || null;

// ── 2. Excel: procesar y separar existentes/nuevos ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve("docs/repuestos.xlsx"));
const ws = wb.worksheets[0];
const max = ws.actualRowCount;

const existentes = [], nuevos = [];
let omitidos = 0, sinTrad = 0;
for (let r = 2; r <= max; r++) {
  const row = ws.getRow(r);
  const codigo = valorCelda(row.getCell(1)).trim();
  const nombre = valorCelda(row.getCell(2)).trim();
  const mods = valorCelda(row.getCell(5)).trim();
  if (!codigo) continue;
  const tokens = mods ? mods.split(",").map((t) => t.trim()).filter(Boolean) : [];
  const modeloIds = new Set();
  for (const t of tokens) { const mid = aliasToModelo.get(norm(t)); if (mid) modeloIds.add(mid); }
  if (modeloIds.size === 0) { omitidos++; continue; }
  const canonicos = [...modeloIds].map((id) => idToNombre.get(id)).sort();
  const base = { codigo, nombre, modelos_compatibles: canonicos.join(", "), modeloIds: [...modeloIds] };
  if (codigosExist.has(codigo)) existentes.push(base);
  else { const t = traducir(nombre); if (!t) sinTrad++; nuevos.push({ ...base, nombre_traducido: t }); }
}

console.log(`A cargar (con modelo)    : ${existentes.length + nuevos.length}`);
console.log(`   - existentes (update) : ${existentes.length}  (solo nombre + modelos_compatibles)`);
console.log(`   - nuevos (insertar)   : ${nuevos.length}`);
console.log(`       con traducción ES : ${nuevos.length - sinTrad}`);
console.log(`       SIN traducción    : ${sinTrad}`);
console.log(`Omitidos (sin modelo SÍ) : ${omitidos}`);
const totalEnlaces = [...existentes, ...nuevos].reduce((a, r) => a + r.modeloIds.length, 0);
console.log(`Enlaces repuesto-modelo  : ${totalEnlaces}`);

if (!EJECUTAR) {
  console.log("\nMuestra de NUEVOS (código | nombre EN | nombre ES | modelos):");
  nuevos.slice(0, 8).forEach((r) => console.log(`   ${r.codigo} | ${r.nombre} | ${r.nombre_traducido} | ${r.modelos_compatibles}`));
  console.log("\n🔍 DRY-RUN: no se escribió nada. Repite con --ejecutar.");
  process.exit(0);
}

// ── 3. Verificar tabla puente ──
const chk = await supabase.from("repuesto_modelos").select("id", { count: "exact", head: true });
if (chk.error) { console.error(`\n❌ No puedo acceder a 'repuesto_modelos': ${chk.error.message}\n   ¿Aplicaste sql/repuesto_modelos.sql en Supabase?`); process.exit(1); }

// ── 4. Upsert existentes (nombre + modelos_compatibles) ──
console.log("\n⏳ Actualizando existentes...");
for (const c of chunk(existentes, 500)) {
  const rows = c.map((r) => ({ codigo: r.codigo, nombre: r.nombre, modelos_compatibles: r.modelos_compatibles }));
  const { error } = await supabase.from("repuestos").upsert(rows, { onConflict: "codigo" });
  if (error) { console.error("❌ Error actualizando existentes:", error.message); process.exit(1); }
}

// ── 5. Upsert nuevos (con nombre_traducido) ──
console.log("⏳ Insertando nuevos...");
for (const c of chunk(nuevos, 500)) {
  const rows = c.map((r) => ({ codigo: r.codigo, nombre: r.nombre, nombre_traducido: r.nombre_traducido, modelos_compatibles: r.modelos_compatibles }));
  const { error } = await supabase.from("repuestos").upsert(rows, { onConflict: "codigo" });
  if (error) { console.error("❌ Error insertando nuevos:", error.message); process.exit(1); }
}

// ── 6. Mapear codigo -> id y poblar puente ──
console.log("⏳ Poblando repuesto_modelos...");
const idDeCodigo = new Map((await fetchAll("repuestos", "id, codigo")).map((r) => [r.codigo, r.id]));
const enlaces = [];
for (const r of [...existentes, ...nuevos]) {
  const rid = idDeCodigo.get(r.codigo);
  if (!rid) continue;
  for (const mid of r.modeloIds) enlaces.push({ repuesto_id: rid, modelo_id: mid });
}
for (const c of chunk(enlaces, 1000)) {
  const { error } = await supabase.from("repuesto_modelos").upsert(c, { onConflict: "repuesto_id,modelo_id", ignoreDuplicates: true });
  if (error) { console.error("❌ Error poblando puente:", error.message); process.exit(1); }
}

const f1 = await supabase.from("repuestos").select("id", { count: "exact", head: true });
const f2 = await supabase.from("repuesto_modelos").select("id", { count: "exact", head: true });
console.log(`\n✅ Carga completa.  repuestos: ${f1.count}   ·   enlaces repuesto_modelos: ${f2.count}`);
