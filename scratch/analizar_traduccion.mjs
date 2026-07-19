// scratch/analizar_traduccion.mjs — SOLO LECTURA.
// Identifica los repuestos NUEVOS (con modelo SÍ, no en BD), reutiliza
// traducciones existentes por nombre EN idéntico, y lista las que faltan traducir.
import { createClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import path from "node:path";
import { writeFile } from "node:fs/promises";

try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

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
    const { data } = await supabase.from(tabla).select(cols).order("id").range(from, from + step - 1);
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}

// alias para resolver modelo SÍ
const alias = await fetchAll("modelo_alias", "alias_norm");
const aliasSet = new Set(alias.map((a) => a.alias_norm));

// BD: codigos existentes + mapa nombre_en -> nombre_traducido
const reps = await fetchAll("repuestos", "codigo, nombre, nombre_traducido");
const codigosExist = new Set(reps.map((r) => r.codigo));
const tradDeNombre = new Map();
for (const r of reps) {
  if (r.nombre && r.nombre_traducido) {
    const k = keyEN(r.nombre);
    if (!tradDeNombre.has(k)) tradDeNombre.set(k, r.nombre_traducido);
  }
}
console.log(`Traducciones disponibles en BD (nombres EN únicos): ${tradDeNombre.size}`);

// Excel: nuevos con modelo SÍ
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve("docs/repuestos.xlsx"));
const ws = wb.worksheets[0];
const max = ws.actualRowCount;

const nuevos = [];
for (let r = 2; r <= max; r++) {
  const row = ws.getRow(r);
  const codigo = valorCelda(row.getCell(1)).trim();
  const nombre = valorCelda(row.getCell(2)).trim();
  const mods = valorCelda(row.getCell(5)).trim();
  if (!codigo || codigosExist.has(codigo)) continue;
  const tokens = mods ? mods.split(",").map((t) => t.trim()).filter(Boolean) : [];
  const tieneModelo = tokens.some((t) => aliasSet.has(norm(t)));
  if (!tieneModelo) continue; // omitido
  nuevos.push({ codigo, nombre });
}

let reutilizados = 0;
const faltanMap = new Map(); // keyEN -> nombre original (para traducir, únicos)
for (const n of nuevos) {
  const k = keyEN(n.nombre);
  if (tradDeNombre.has(k)) { n.nombre_es = tradDeNombre.get(k); reutilizados++; }
  else { n.nombre_es = ""; if (!faltanMap.has(k)) faltanMap.set(k, n.nombre); }
}

console.log(`\nNuevos a insertar           : ${nuevos.length}`);
console.log(`  - traducción reutilizada  : ${reutilizados}`);
console.log(`  - faltan traducir (filas) : ${nuevos.length - reutilizados}`);
console.log(`  - faltan traducir (ÚNICOS): ${faltanMap.size}`);

// CSV con todos los nuevos (codigo, nombre_en, nombre_es) — los reutilizados ya vienen llenos
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const filas = nuevos.map((n) => [n.codigo, n.nombre, n.nombre_es].map(esc).join(";"));
await writeFile(path.resolve("docs/nuevos_repuestos_traduccion.csv"), "﻿" + ["Codigo;Nombre_EN;Nombre_ES", ...filas].join("\n"), "utf8");

// archivo SOLO con los que faltan (nombres únicos en inglés) para traducir
const faltan = [...faltanMap.values()].sort();
await writeFile(path.resolve("docs/faltan_traducir.txt"), faltan.join("\n"), "utf8");
console.log(`\n📄 docs/nuevos_repuestos_traduccion.csv (todos los nuevos)`);
console.log(`📄 docs/faltan_traducir.txt (${faltan.length} nombres EN únicos por traducir)`);
console.log(`\nMuestra de los que faltan:`);
faltan.slice(0, 20).forEach((n) => console.log(`   ${n}`));
