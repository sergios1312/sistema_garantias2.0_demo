// scratch/impacto_modelos.mjs — SOLO LECTURA.
// Mide el impacto de excluir los modelos marcados NO:
//  - cuántos modelos finales únicos quedan (SI, normalizados)
//  - cuántos repuestos del Excel quedarían SIN ningún modelo considerado
import { readFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import ExcelJS from "exceljs";
import path from "node:path";

const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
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

// ── CSV de consolidación editado (delimitador ;) ──
const csvText = await readFile(path.resolve("docs/consolidacion_modelos.csv"), "utf8");
const rows = parse(csvText, { delimiter: ";", columns: true, skip_empty_lines: true, bom: true });

const considerarPorOficial = new Map(); // nombre oficial -> SI/NO
const finalesSI = new Set();
let nSI = 0, nNO = 0;
for (const r of rows) {
  const oficial = (r.Modelo_Oficial_Marca || "").trim();
  const cons = (r.Considerar || "").trim().toUpperCase();
  const repuestosCol = (r.Repuestos || "").trim();
  if (cons === "SI") { nSI++; finalesSI.add(norm(r.Nombre_Corto_Sugerido)); }
  else if (cons === "NO") nNO++;
  // mapa para impacto: solo filas oficiales reales (Repuestos no vacío)
  if (repuestosCol !== "") considerarPorOficial.set(oficial, cons);
}
console.log(`Filas SI: ${nSI}   ·   Filas NO: ${nNO}`);
console.log(`MODELOS FINALES ÚNICOS (SI, normalizados MAYÚS sin tildes): ${finalesSI.size}`);
console.log([...finalesSI].sort().join("  ·  "));

// ── Excel hoja Repuestos: impacto en repuestos ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve("docs/repuestos.xlsx"));
const ws = wb.worksheets[0];
const max = ws.actualRowCount;
let total = 0, conAlgunSI = 0, huerfanos = 0, sinModeloOrigen = 0;
const tokensNoMapeados = new Map();
const huerfanosEjemplos = [];
for (let r = 2; r <= max; r++) {
  const cod = valorCelda(ws.getRow(r).getCell(1)).trim();
  const mods = valorCelda(ws.getRow(r).getCell(5)).trim();
  total++;
  if (!mods) { sinModeloOrigen++; huerfanos++; continue; }
  const tokens = mods.split(",").map((t) => t.trim()).filter(Boolean);
  let algunSI = false;
  for (const t of tokens) {
    if (!considerarPorOficial.has(t)) tokensNoMapeados.set(t, (tokensNoMapeados.get(t) || 0) + 1);
    else if (considerarPorOficial.get(t) === "SI") algunSI = true;
  }
  if (algunSI) conAlgunSI++;
  else { huerfanos++; if (huerfanosEjemplos.length < 15) huerfanosEjemplos.push(`${cod}  ->  ${mods}`); }
}

console.log(`\n═══ IMPACTO EN REPUESTOS (Excel: ${total}) ═══`);
console.log(`Con al menos 1 modelo CONSIDERADO (SI): ${conAlgunSI}`);
console.log(`Quedarían SIN modelo válido: ${huerfanos}   (de los cuales ${sinModeloOrigen} ya venían sin modelo en el Excel)`);
console.log(`  -> por excluir NO: ${huerfanos - sinModeloOrigen}`);
if (tokensNoMapeados.size) {
  console.log(`\n⚠ Tokens del Excel que NO matchearon ningún nombre oficial del CSV: ${tokensNoMapeados.size}`);
  [...tokensNoMapeados.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([t, n]) => console.log(`   ${String(n).padStart(4)}  ${t}`));
}
console.log(`\nEjemplos de repuestos que quedarían huérfanos:`);
huerfanosEjemplos.forEach((e) => console.log(`   ${e}`));
