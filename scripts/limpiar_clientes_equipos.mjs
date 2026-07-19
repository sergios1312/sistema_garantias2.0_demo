// ============================================================
// scripts/limpiar_clientes_equipos.mjs
// Genera docs/clientes_equipos_limpio.xlsx a partir de clientes_equipos.xlsx:
//   · Series (SN) repetidas con el MISMO documento  → se conserva 1 (dedup).
//   · Series (SN) repetidas con DISTINTO documento  → se eliminan TODAS.
// El archivo original NO se modifica.
// ============================================================

import ExcelJS from "exceljs";

const ENTRADA = "docs/clientes_equipos.xlsx";
const SALIDA = "docs/clientes_equipos_limpio.xlsx";

const txt = (v) => {
  if (v == null) return "";
  if (typeof v === "object") return String(v.text ?? v.result ?? v.hyperlink ?? "").trim();
  return String(v).trim();
};

const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(ENTRADA);
const sheet = wb.worksheets[0];

const filas = [];
sheet.eachRow({ includeEmpty: false }, (row, n) => {
  if (n === 1) return; // header
  const f = {
    n,
    documento: txt(row.getCell(1).value),
    nombre: txt(row.getCell(2).value),
    codigo_sap: txt(row.getCell(3).value),
    tipo: txt(row.getCell(4).value),
    modelo: txt(row.getCell(5).value),
    sn: txt(row.getCell(6).value),
  };
  if (f.documento || f.sn) filas.push(f);
});

// Agrupar por SN (las filas sin SN se tratan como únicas)
const porSN = new Map();
for (const f of filas) {
  const key = f.sn || `__SINSN__${f.n}`;
  if (!porSN.has(key)) porSN.set(key, []);
  porSN.get(key).push(f);
}

const quedan = [];
let elimA = 0, elimB = 0;
const seriesB = [], seriesA = [];
for (const [sn, arr] of porSN) {
  if (arr.length === 1) { quedan.push(arr[0]); continue; }
  const docs = new Set(arr.map((f) => f.documento));
  if (docs.size === 1) {
    quedan.push(arr[0]);          // Grupo A: conservar la primera
    elimA += arr.length - 1;
    seriesA.push(sn);
  } else {
    elimB += arr.length;          // Grupo B: eliminar todas
    seriesB.push(sn);
  }
}

quedan.sort((a, b) => a.n - b.n); // mantener el orden original

// Escribir el Excel limpio. Los documentos/series van como TEXTO para no
// perder ceros a la izquierda ni convertir a notación científica.
const out = new ExcelJS.Workbook();
const os = out.addWorksheet("Sheet1");
os.addRow(["DOCUMENTO", "NOMBRE", "codigo_sap", "TIPO", "modelo", "SN"]);
for (const f of quedan) {
  const r = os.addRow([f.documento, f.nombre, f.codigo_sap, f.tipo, f.modelo, f.sn]);
  r.getCell(1).numFmt = "@";
  r.getCell(6).numFmt = "@";
}
await out.xlsx.writeFile(SALIDA);

console.log(`Filas con datos (original):           ${filas.length}`);
console.log(`Grupo A (dedup mismo cliente) elim.:  ${elimA}   sobre ${seriesA.length} series`);
console.log(`Grupo B (conflicto, eliminadas todas):${elimB}   sobre ${seriesB.length} series`);
console.log(`Filas finales en el limpio:           ${quedan.length}`);
console.log(`\nSeries del Grupo B eliminadas por completo:`);
seriesB.forEach((s) => console.log(`  · ${s}`));
console.log(`\nArchivo generado: ${SALIDA} (el original quedó intacto)`);
