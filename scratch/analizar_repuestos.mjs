// scratch/analizar_repuestos.mjs
// Perfila docs/repuestos.xlsx SIN modificar nada. Solo lectura + diagnostico.
// Uso: & "C:\Program Files\nodejs\node.exe" scratch/analizar_repuestos.mjs

import ExcelJS from "exceljs";
import path from "node:path";

const ARCHIVO = path.resolve("docs/repuestos.xlsx");

function valorCelda(cell) {
  const v = cell?.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    if (v.hyperlink) return String(v.text || v.hyperlink);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return JSON.stringify(v);
  }
  return String(v);
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(ARCHIVO);

console.log("================ HOJAS ================");
wb.worksheets.forEach((ws, i) =>
  console.log(`  [${i}] "${ws.name}"   filasUsadas≈${ws.actualRowCount ?? ws.rowCount}   cols≈${ws.actualColumnCount ?? ws.columnCount}`)
);

const ws = wb.worksheets[0];
console.log(`\n================ HOJA "${ws.name}" ================`);

// ─── Encabezados ───
const headerRow = ws.getRow(1);
const headers = {}; // col index -> nombre
const maxCol = ws.actualColumnCount || ws.columnCount;
for (let c = 1; c <= maxCol; c++) {
  const name = valorCelda(headerRow.getCell(c)).trim();
  if (name) headers[c] = name;
}
const cols = Object.keys(headers).map(Number);
console.log(`Columnas (${cols.length}):`);
cols.forEach((c) => console.log(`   col ${c}: "${headers[c]}"`));

// ─── Recolectar datos ───
const maxRow = ws.actualRowCount || ws.rowCount;
const totalFilas = maxRow - 1;
console.log(`\nFilas de datos (sin encabezado): ${totalFilas}`);

const stats = {}; // col -> { noVacios, valores:Map(valor->count), ejemplos:[], conEspacios }
cols.forEach((c) => (stats[c] = { noVacios: 0, valores: new Map(), ejemplos: [], conEspacios: 0 }));

for (let r = 2; r <= maxRow; r++) {
  const row = ws.getRow(r);
  for (const c of cols) {
    const raw = valorCelda(row.getCell(c));
    const val = raw.trim();
    const s = stats[c];
    if (val !== "") {
      s.noVacios++;
      if (raw !== val) s.conEspacios++;
      s.valores.set(val, (s.valores.get(val) || 0) + 1);
      if (s.ejemplos.length < 5) s.ejemplos.push(val);
    }
  }
}

// ─── Perfil por columna ───
console.log("\n================ PERFIL POR COLUMNA ================");
for (const c of cols) {
  const s = stats[c];
  const unicos = s.valores.size;
  const pctLleno = ((s.noVacios / totalFilas) * 100).toFixed(1);
  const vacios = totalFilas - s.noVacios;
  console.log(`\n■ col ${c} "${headers[c]}"`);
  console.log(`   lleno: ${s.noVacios}/${totalFilas} (${pctLleno}%)   vacios: ${vacios}   unicos: ${unicos}` + (s.conEspacios ? `   ⚠ con espacios extra: ${s.conEspacios}` : ""));
  console.log(`   ejemplos: ${s.ejemplos.map((e) => `"${e.length > 40 ? e.slice(0, 40) + "…" : e}"`).join("  ")}`);
  // duplicados (valor repetido)
  const dups = [...s.valores.entries()].filter(([, n]) => n > 1);
  if (unicos > 0 && unicos <= totalFilas) {
    console.log(`   valores repetidos: ${dups.length}` + (dups.length ? `   (ej. ${dups.slice(0, 3).map(([v, n]) => `"${v}"×${n}`).join("  ")})` : ""));
  }
}

// ─── Heuristica: columna codigo (mas % unicos) y columna modelo (categorica) ───
function colMasUnica() {
  let best = null, bestRatio = -1;
  for (const c of cols) {
    const ratio = stats[c].valores.size / Math.max(1, stats[c].noVacios);
    if (ratio > bestRatio) { bestRatio = ratio; best = c; }
  }
  return best;
}
const colCodigo = colMasUnica();
console.log(`\n================ CANDIDATA A 'CODIGO' ================`);
console.log(`   col ${colCodigo} "${headers[colCodigo]}" (la mas unica)`);
{
  const s = stats[colCodigo];
  const dups = [...s.valores.entries()].filter(([, n]) => n > 1);
  console.log(`   DUPLICADOS: ${dups.length}`);
  dups.slice(0, 25).forEach(([v, n]) => console.log(`      "${v}" ×${n}`));
  if (dups.length > 25) console.log(`      ... y ${dups.length - 25} mas`);
  // puramente numericos (el sistema los filtra como codigos de barras)
  const numericos = [...s.valores.keys()].filter((v) => /^\d+$/.test(v));
  console.log(`   codigos PURAMENTE NUMERICOS: ${numericos.length}` + (numericos.length ? `   (ej. ${numericos.slice(0, 5).join(", ")})` : ""));
}

// ─── Columnas categoricas (posibles MODELOS): pocos unicos relativos ───
console.log(`\n================ COLUMNAS CATEGORICAS (posibles MODELOS) ================`);
for (const c of cols) {
  const s = stats[c];
  const unicos = s.valores.size;
  // categorica: muchos repetidos, pocos unicos
  if (unicos > 0 && unicos <= 200 && unicos < s.noVacios * 0.6) {
    console.log(`\n▶ col ${c} "${headers[c]}"  -> ${unicos} valores distintos:`);
    const ordenado = [...s.valores.entries()].sort((a, b) => b[1] - a[1]);
    ordenado.slice(0, 120).forEach(([v, n]) => console.log(`     ${String(n).padStart(5)}  ${v}`));
    if (ordenado.length > 120) console.log(`     ... y ${ordenado.length - 120} mas`);
  }
}

// ─── Muestra de primeras filas ───
console.log(`\n================ MUESTRA (primeras 8 filas) ================`);
for (let r = 2; r <= Math.min(9, maxRow); r++) {
  const row = ws.getRow(r);
  const obj = {};
  for (const c of cols) obj[headers[c]] = valorCelda(row.getCell(c)).trim();
  console.log(`\n— fila ${r}:`);
  for (const k of Object.keys(obj)) console.log(`     ${k}: ${obj[k]}`);
}

console.log("\n✅ Análisis terminado (no se modificó nada).");
