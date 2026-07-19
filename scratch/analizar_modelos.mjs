// scratch/analizar_modelos.mjs — modelos, prefijos, precios. Solo lectura.
import ExcelJS from "exceljs";
import path from "node:path";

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

// ── Hoja 2: Modelo_Repuesto ──
const ws2 = wb.worksheets[1];
const max2 = ws2.actualRowCount;
const h2 = ws2.getRow(1);
console.log(`HOJA 2 "${ws2.name}"  encabezados: ["${valorCelda(h2.getCell(1))}", "${valorCelda(h2.getCell(2))}"]  filas:${max2 - 1}`);
const cA = new Map(), cB = new Map();
for (let r = 2; r <= max2; r++) {
  const a = valorCelda(ws2.getRow(r).getCell(1)).trim();
  const b = valorCelda(ws2.getRow(r).getCell(2)).trim();
  if (a) cA.set(a, (cA.get(a) || 0) + 1);
  if (b) cB.set(b, (cB.get(b) || 0) + 1);
}
console.log(`   col1 unicos:${cA.size}   col2 unicos:${cB.size}`);
const modelos = cA.size < cB.size ? cA : cB;
console.log(`\n=== MODELOS UNICOS (hoja normalizada): ${modelos.size} ===`);
[...modelos.entries()].sort((a, b) => b[1] - a[1]).forEach(([m, n]) => console.log(`  ${String(n).padStart(5)}  ${m}`));

// ── Hoja 1: tokenizar col "Modelos" ──
const ws1 = wb.worksheets[0];
const max1 = ws1.actualRowCount;
const tokens = new Map();
const prefijos = new Map();
const precios = [];
let preciosNoNum = 0;
for (let r = 2; r <= max1; r++) {
  const row = ws1.getRow(r);
  const mods = valorCelda(row.getCell(5)).trim();
  if (mods) mods.split(",").map((t) => t.trim()).filter(Boolean).forEach((t) => tokens.set(t, (tokens.get(t) || 0) + 1));
  // prefijo del codigo: primeros 2 segmentos
  const cod = valorCelda(row.getCell(1)).trim();
  const pref = cod.split(".").slice(0, 2).join(".");
  if (pref) prefijos.set(pref, (prefijos.get(pref) || 0) + 1);
  // precio
  const p = valorCelda(row.getCell(3)).trim().replace(",", ".");
  const num = parseFloat(p);
  if (Number.isFinite(num)) precios.push(num);
  else preciosNoNum++;
}

console.log(`\n=== MODELOS individuales (tokenizando col "Modelos" hoja 1): ${tokens.size} ===`);
[...tokens.entries()].sort((a, b) => b[1] - a[1]).forEach(([m, n]) => console.log(`  ${String(n).padStart(5)}  ${m}`));

console.log(`\n=== PREFIJOS DE CODIGO (primeros 2 segmentos): ${prefijos.size} ===`);
[...prefijos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).forEach(([p, n]) => console.log(`  ${String(n).padStart(5)}  ${p}`));

precios.sort((a, b) => a - b);
const sum = precios.reduce((a, b) => a + b, 0);
console.log(`\n=== PRECIOS ===`);
console.log(`  validos:${precios.length}  no-numericos:${preciosNoNum}`);
console.log(`  min:${precios[0]}  max:${precios[precios.length - 1]}  prom:${(sum / precios.length).toFixed(2)}  mediana:${precios[Math.floor(precios.length / 2)]}`);
console.log(`  precios = 0: ${precios.filter((x) => x === 0).length}   negativos: ${precios.filter((x) => x < 0).length}`);
console.log(`  top 5 mas altos: ${precios.slice(-5).join(", ")}`);

// ── Verificacion: suma N_Imagenes ──
let sumImgs = 0;
for (let r = 2; r <= max1; r++) {
  const n = parseInt(valorCelda(ws1.getRow(r).getCell(7)).trim(), 10);
  if (Number.isFinite(n)) sumImgs += n;
}
console.log(`\n=== VERIFICACION ===`);
console.log(`  Suma de N_Imágenes en Excel: ${sumImgs}   (imagenes WebP generadas: 6754)`);

console.log("\n✅ Listo.");
