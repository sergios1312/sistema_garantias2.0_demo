// scratch/tabla_modelos.mjs — tabla modelos x cantidad de repuestos. Solo lectura + genera CSV.
import ExcelJS from "exceljs";
import path from "node:path";
import { writeFile } from "node:fs/promises";

function valorCelda(cell) {
  const v = cell?.value;
  if (v == null) return "";
  if (typeof v === "object") {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join("");
    if (v.text != null) return String(v.text);
    if (v.result != null) return String(v.result);
    return JSON.stringify(v);
  }
  return String(v);
}

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve("docs/repuestos.xlsx"));
const ws = wb.worksheets[1]; // Modelo_Repuesto (relación normalizada)
const max = ws.actualRowCount;

// Detectar cuál columna es "Modelo"
const h1 = valorCelda(ws.getRow(1).getCell(1)).trim();
const h2 = valorCelda(ws.getRow(1).getCell(2)).trim();
const colModelo = h1.toLowerCase().includes("model") ? 1 : h2.toLowerCase().includes("model") ? 2 : 1;

const conteo = new Map();
for (let r = 2; r <= max; r++) {
  const m = valorCelda(ws.getRow(r).getCell(colModelo)).trim();
  if (m) conteo.set(m, (conteo.get(m) || 0) + 1);
}
const filas = [...conteo.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
const total = filas.reduce((a, [, n]) => a + n, 0);

console.log(`MODELOS: ${filas.length}    Total asociaciones modelo↔repuesto: ${total}`);
console.log("".padEnd(72, "─"));
console.log("  #  | Cant | Modelo");
console.log("".padEnd(72, "─"));
filas.forEach(([m, n], i) => {
  console.log(`${String(i + 1).padStart(3)}  | ${String(n).padStart(4)} | ${m}`);
});

// CSV (con BOM para que Excel respete acentos/UTF-8)
const csv = ["Modelo,Cantidad_Repuestos", ...filas.map(([m, n]) => `"${m.replace(/"/g, '""')}",${n}`)].join("\n");
await writeFile(path.resolve("docs/modelos_conteo.csv"), "﻿" + csv, "utf8");
console.log("\n📄 CSV generado: docs/modelos_conteo.csv");
