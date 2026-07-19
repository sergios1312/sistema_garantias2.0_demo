// scratch/generar_consolidacion.mjs — genera docs/consolidacion_modelos.csv (borrador para revisión).
// Lee los 63 modelos oficiales del Excel (orden por cantidad desc) y aplica el mapeo manual de abajo.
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

// ── Mapeo manual, EN EL MISMO ORDEN que la tabla (cantidad desc) ──
// cnt = cantidad esperada (para verificar alineación); inv/eq = equivalencia; corto = sugerencia; rev; cons.
const MAP = [
  { cnt: 480, corto: "T30", inv: "", eq: "", rev: "Dron base sin presencia en inventario/equipos (solo existe 'CARGADOR T30')", cons: "SI" },
  { cnt: 446, corto: "T10", inv: "", eq: "T10", rev: "", cons: "SI" },
  { cnt: 416, corto: "T100", inv: "T100", eq: "T100", rev: "", cons: "SI" },
  { cnt: 399, corto: "T50", inv: "T50", eq: "T50", rev: "", cons: "SI" },
  { cnt: 375, corto: "T55", inv: "", eq: "", rev: "Dron; no aparece en inventario ni equipos", cons: "SI" },
  { cnt: 372, corto: "T70P", inv: "T70P", eq: "T70P", rev: "Oficial agrupa T70/T70P; el sistema usa T70P", cons: "SI" },
  { cnt: 366, corto: "T70S/T100S", inv: "", eq: "", rev: "¿Separar en T70S y T100S? No aparece en inv/equipos", cons: "REVISAR" },
  { cnt: 337, corto: "T25", inv: "T25", eq: "T25", rev: "", cons: "SI" },
  { cnt: 333, corto: "T20", inv: "", eq: "", rev: "Dron base; en equipos solo existe 'BATERIA T20'", cons: "SI" },
  { cnt: 329, corto: "T40", inv: "T40", eq: "T40", rev: "", cons: "SI" },
  { cnt: 324, corto: "T25P", inv: "T25P", eq: "T25P", rev: "", cons: "SI" },
  { cnt: 323, corto: "T16", inv: "", eq: "", rev: "Dron; no aparece en inv/equipos", cons: "SI" },
  { cnt: 287, corto: "T20P", inv: "T20P", eq: "T20P", rev: "", cons: "SI" },
  { cnt: 244, corto: "T60", inv: "", eq: "", rev: "Dron; no aparece en inv/equipos", cons: "SI" },
  { cnt: 220, corto: "MG-1P", inv: "", eq: "", rev: "Modelo antiguo; ¿sigue con soporte?", cons: "REVISAR" },
  { cnt: 184, corto: "RC PLUS (T40/T20P/T50/T25)", inv: "RC(T20, T50)", eq: "RC PLUS", rev: "Control remoto; mapeo aproximado, confirmar a qué RC corresponde", cons: "REVISAR" },
  { cnt: 162, corto: "RC PLUS 2 (T70.../T55)", inv: "RC(T70, T100)", eq: "RC PLUS 2", rev: "Control remoto; mapeo aproximado, confirmar", cons: "REVISAR" },
  { cnt: 152, corto: "D14000IE", inv: "D14000IE", eq: "D14000IE", rev: "Variante (ZS); el sistema NO distingue ZS/RT (se consolidan en uno)", cons: "SI" },
  { cnt: 147, corto: "D12000IEP", inv: "D12000IEP", eq: "D12000IEP", rev: "'P2' -> 'P'; consolida ZS/RT", cons: "SI" },
  { cnt: 138, corto: "D12000IE", inv: "D12000IE", eq: "D12000IE", rev: "Oficial 'D12000i (RT)'; confirmar que = D12000IE", cons: "SI" },
  { cnt: 138, corto: "D6000IE", inv: "D6000", eq: "D6000IE", rev: "Inventario lo llama 'D6000' y equipos 'D6000IE' (hay que unificar)", cons: "SI" },
  { cnt: 130, corto: "D12500IE (T60)", inv: "", eq: "", rev: "Inversor D12500iE; NO está en inventario ni equipos", cons: "REVISAR" },
  { cnt: 125, corto: "D12000IE", inv: "D12000IE", eq: "D12000IE", rev: "Variante (ZS) de D12000i; consolida con la fila de D12000IE", cons: "SI" },
  { cnt: 125, corto: "D12500IE (T70)", inv: "", eq: "", rev: "Inversor D12500iE (ZS); no está en inv/equipos", cons: "REVISAR" },
  { cnt: 122, corto: "D14000IE", inv: "D14000IE", eq: "D14000IE", rev: "Variante (ZS) T100S; consolida con D14000IE", cons: "SI" },
  { cnt: 117, corto: "D12000IEP", inv: "D12000IEP", eq: "D12000IEP", rev: "P2 (RT); consolida con D12000IEP", cons: "SI" },
  { cnt: 111, corto: "D9000I", inv: "", eq: "", rev: "Inversor D9000i; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 107, corto: "D8000IE", inv: "", eq: "", rev: "Inversor D8000iE (RT); no está en inv/equipos", cons: "REVISAR" },
  { cnt: 102, corto: "D9000IP", inv: "", eq: "", rev: "Inversor D9000iP; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 86, corto: "D12500IE (T60)", inv: "", eq: "", rev: "Variante (RT); no está en inv/equipos", cons: "REVISAR" },
  { cnt: 82, corto: "D12500IE (T70)", inv: "", eq: "", rev: "Variante (RT); no está en inv/equipos", cons: "REVISAR" },
  { cnt: 66, corto: "T100 SOLIDOS", inv: "T100(SS)", eq: "T100 TANQUE DE SOLIDOS", rev: "'Spreading System' = tanque de sólidos", cons: "SI" },
  { cnt: 62, corto: "T25P SOLIDOS", inv: "T25P(SS)", eq: "T25P TANQUE DE SOLIDOS", rev: "", cons: "SI" },
  { cnt: 61, corto: "Spreading System 3.0", inv: "", eq: "", rev: "Sistema de esparcido genérico (sin modelo asociado); ¿se usa?", cons: "REVISAR" },
  { cnt: 60, corto: "T70P SOLIDOS", inv: "T70P(SS)", eq: "T70P TANQUE DE SOLIDOS", rev: "", cons: "SI" },
  { cnt: 58, corto: "T60 SOLIDOS", inv: "", eq: "", rev: "No hay T60(SS) en inv ni 'T60 tanque' en equipos", cons: "REVISAR" },
  { cnt: 57, corto: "Spreading System 1.0", inv: "", eq: "", rev: "Genérico; ¿se usa?", cons: "REVISAR" },
  { cnt: 54, corto: "D14000IE", inv: "D14000IE", eq: "D14000IE", rev: "Variante (RT) T100; consolida con D14000IE", cons: "SI" },
  { cnt: 52, corto: "D14000IE", inv: "D14000IE", eq: "D14000IE", rev: "Variante (RT) T100S; consolida con D14000IE", cons: "SI" },
  { cnt: 52, corto: "Spreading System 2.0", inv: "", eq: "", rev: "Genérico; ¿se usa?", cons: "REVISAR" },
  { cnt: 49, corto: "D-RTK3 AG", inv: "", eq: "", rev: "Antena RTK; no está en inv/equipos; ¿se considera?", cons: "REVISAR" },
  { cnt: 45, corto: "T25 SOLIDOS", inv: "T25(SS)", eq: "T25 TANQUE DE SOLIDOS", rev: "", cons: "SI" },
  { cnt: 45, corto: "T40/T20P SOLIDOS", inv: "T40(SS) / T20P(SS)", eq: "T40 TANQUE DE SOLIDOS / T20P TANQUE DE SOLIDOS", rev: "Oficial agrupa T40+T20P; inv/equipos los SEPARAN -> quizá 2 modelos", cons: "REVISAR" },
  { cnt: 36, corto: "T50 SOLIDOS", inv: "T50(SS)", eq: "T50 TANQUE DE SOLIDOS", rev: "", cons: "SI" },
  { cnt: 28, corto: "DB1050", inv: "", eq: "", rev: "Batería; equipos tiene DB800/DB1560/DB2160, NO DB1050", cons: "REVISAR" },
  { cnt: 24, corto: "D8000IE", inv: "", eq: "", rev: "Variante (ZS) de D8000iE; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 23, corto: "Dongle Celular", inv: "", eq: "", rev: "Módulo celular; ¿es un 'modelo' o accesorio menor?", cons: "REVISAR" },
  { cnt: 21, corto: "DB2212", inv: "", eq: "", rev: "Batería DB2212 (T100S); no está en equipos", cons: "REVISAR" },
  { cnt: 16, corto: "C7000", inv: "", eq: "", rev: "Cargador; equipos tiene C8000/C10000/C12000, NO C7000", cons: "REVISAR" },
  { cnt: 16, corto: "C12000", inv: "", eq: "C12000", rev: "Ejemplo: el oficial larguísimo = simplemente 'C12000'", cons: "SI" },
  { cnt: 8, corto: "D-RTK 2", inv: "", eq: "", rev: "Antena RTK; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 8, corto: "Mavic 3 Multispectral", inv: "", eq: "", rev: "Dron de otra línea (no Agras); ¿pertenece al catálogo?", cons: "REVISAR" },
  { cnt: 6, corto: "O4 Relay", inv: "", eq: "", rev: "Módulo de transmisión; ¿se considera?", cons: "REVISAR" },
  { cnt: 6, corto: "T100S/T70S SOLIDOS", inv: "", eq: "", rev: "Spreading System T100S/T70S; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 5, corto: "T55 SOLIDOS", inv: "", eq: "", rev: "T55 Spreading System; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 4, corto: "DB2100", inv: "", eq: "", rev: "Batería DB2100 (T60); no está en equipos", cons: "REVISAR" },
  { cnt: 4, corto: "DB1580", inv: "", eq: "DB1560", rev: "Oficial 'DB1580'; equipos tiene 'DB1560' (¿mismo modelo? ¿typo?)", cons: "REVISAR" },
  { cnt: 3, corto: "RC (T60/T25P)", inv: "", eq: "", rev: "Control remoto T60/T25P; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 3, corto: "C5000", inv: "", eq: "", rev: "Cargador C5000; no está en equipos", cons: "REVISAR" },
  { cnt: 3, corto: "D4500I", inv: "", eq: "", rev: "Inversor D4500i; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 2, corto: "DB2160", inv: "", eq: "DB2160", rev: "Batería DB2160; coincide con equipos", cons: "SI" },
  { cnt: 1, corto: "CC15000", inv: "", eq: "", rev: "Cargador de auto; no está en inv/equipos", cons: "REVISAR" },
  { cnt: 1, corto: "RC Mini AG", inv: "", eq: "", rev: "Control remoto mini; no está en inv/equipos", cons: "REVISAR" },
];

// ── Filas extra: modelos que SOLO existen en EQUIPOS (no están en los 63 oficiales) ──
const EXTRA_EQUIPOS = [
  { corto: "DB800", eq: "DB800", n: 663 },
  { corto: "Batería T40", eq: "BATERIA T40", n: 130 },
  { corto: "T25 Aspersores", eq: "T25 ASPERSORES ADICIONALES", n: 80 },
  { corto: "Cargador T30", eq: "CARGADOR T30", n: 78 },
  { corto: "C8000", eq: "C8000", n: 74 },
  { corto: "Batería T20", eq: "BATERIA T20", n: 55 },
  { corto: "T50 Aspersores", eq: "T50 ASPERSORES ADICIONALES", n: 53 },
  { corto: "C10000", eq: "C10000", n: 40 },
  { corto: "T100 Líquidos", eq: "T100 TANQUE DE LIQUIDOS", n: 39 },
  { corto: "T25P Aspersores", eq: "T25P ASPERSORES ADICIONALES", n: 20 },
  { corto: "Cargador T10", eq: "CARGADOR T10", n: 16 },
  { corto: "T100 Aspersores", eq: "T100 ASPERSORES ADICIONALES", n: 15 },
  { corto: "T70P Aspersores", eq: "T70P ASPERSORES ADICIONALES", n: 14 },
  { corto: "T100 Sistema de Carga", eq: "T100 SISTEMA DE CARGA", n: 1 },
];

// ── Leer los 63 oficiales del Excel ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(path.resolve("docs/repuestos.xlsx"));
const ws = wb.worksheets[1]; // Modelo_Repuesto
const max = ws.actualRowCount;
const conteo = new Map();
for (let r = 2; r <= max; r++) {
  const m = valorCelda(ws.getRow(r).getCell(1)).trim();
  if (m) conteo.set(m, (conteo.get(m) || 0) + 1);
}
const oficiales = [...conteo.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

// ── Verificar alineación por conteo ──
if (oficiales.length !== MAP.length) { console.error(`❌ Desalineación: ${oficiales.length} oficiales vs ${MAP.length} en MAP`); process.exit(1); }
let warns = 0;
oficiales.forEach(([nombre, n], i) => {
  if (n !== MAP[i].cnt) { console.error(`⚠ fila ${i + 1}: conteo Excel=${n} ≠ MAP=${MAP[i].cnt}  ("${nombre}")`); warns++; }
});
console.log(warns ? `\n❌ ${warns} desalineaciones — revisar antes de usar el CSV` : "✅ Alineación verificada (63 filas, conteos coinciden)");

// ── Construir CSV ──
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const headers = ["N", "Modelo_Oficial_Marca", "Repuestos", "Equiv_Inventario", "Equiv_Equipos", "Nombre_Corto_Sugerido", "Revisar", "Considerar"];
const filas = [];
oficiales.forEach(([nombre, n], i) => {
  const m = MAP[i];
  filas.push([i + 1, nombre, n, m.inv, m.eq, m.corto, m.rev, m.cons]);
});
let k = oficiales.length;
EXTRA_EQUIPOS.forEach((e) => {
  k++;
  filas.push([k, "(no está en los 63 oficiales)", "", "", e.eq, e.corto, "SOLO en equipos; no existe en catálogo oficial DJI ni inventario", "REVISAR"]);
});

const csv = "﻿" + [headers.join(","), ...filas.map((f) => f.map(esc).join(","))].join("\n");
await writeFile(path.resolve("docs/consolidacion_modelos.csv"), csv, "utf8");
console.log(`\n📄 Generado: docs/consolidacion_modelos.csv  (${filas.length} filas: ${oficiales.length} oficiales + ${EXTRA_EQUIPOS.length} solo-equipos)`);

// Resumen de "Considerar"
const cuenta = filas.reduce((a, f) => { a[f[7]] = (a[f[7]] || 0) + 1; return a; }, {});
console.log(`Considerar -> ${JSON.stringify(cuenta)}`);
