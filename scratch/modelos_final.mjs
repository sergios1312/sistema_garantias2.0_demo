// scratch/modelos_final.mjs — SOLO LECTURA. Construye el catálogo final de modelos (SÍ),
// con categoría (auto) y alias recolectados. Genera docs/modelos_final.csv.
import { readFile, writeFile } from "node:fs/promises";
import { parse } from "csv-parse/sync";
import path from "node:path";

const norm = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

function categoria(nombre) {
  const n = nombre.toUpperCase();
  if (n.startsWith("DB") || n.includes("BATERIA")) return "BATERIA";
  if (n.includes("CARGADOR") || /^C\d/.test(n)) return "CARGADOR";
  // Control remoto (RC) y RTK son ACCESORIOS (decisión del usuario)
  if (n.startsWith("RC") || n.includes("RTK")) return "ACCESORIO";
  if (n.includes("SOLIDOS") || n.includes("LIQUIDOS") || n.includes("ASPERSORES") || n.includes("SISTEMA DE CARGA")) return "ACCESORIO";
  if (/^D\d/.test(n)) return "GENERADOR";
  if (n.includes("MAVIC") || /^(T\d|MG)/.test(n)) return "DRON";
  return "REVISAR";
}

const addAlias = (set, val) => {
  if (!val) return;
  String(val).split(" / ").forEach((v) => { const t = v.trim(); if (t) set.add(t); });
};

const csvText = await readFile(path.resolve("docs/consolidacion_modelos.csv"), "utf8");
const rows = parse(csvText, { delimiter: ";", columns: true, skip_empty_lines: true, bom: true });

// Agrupar filas SÍ por nombre canónico normalizado
const modelos = new Map(); // canon -> { alias:Set }
for (const r of rows) {
  if ((r.Considerar || "").trim().toUpperCase() !== "SI") continue;
  const canon = norm(r.Nombre_Corto_Sugerido);
  if (!canon) continue;
  if (!modelos.has(canon)) modelos.set(canon, new Set());
  const set = modelos.get(canon);
  addAlias(set, r.Modelo_Oficial_Marca);
  addAlias(set, r.Equiv_Inventario);
  addAlias(set, r.Equiv_Equipos);
}

// Construir filas finales
const finales = [...modelos.entries()].map(([canon, aliasSet]) => {
  // el propio nombre canónico no hace falta repetirlo como alias
  const alias = [...aliasSet].filter((a) => norm(a) !== canon);
  return { modelo: canon, categoria: categoria(canon), alias };
});
finales.sort((a, b) => a.categoria.localeCompare(b.categoria) || a.modelo.localeCompare(b.modelo));

// Reporte en consola por categoría
const porCat = {};
finales.forEach((f) => { (porCat[f.categoria] ||= []).push(f.modelo); });
console.log(`MODELOS FINALES: ${finales.length}\n`);
for (const cat of Object.keys(porCat).sort()) {
  console.log(`■ ${cat} (${porCat[cat].length}): ${porCat[cat].join(" · ")}`);
}

// CSV
const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const headers = ["N", "Modelo", "Categoria", "N_Alias", "Alias (nombres viejos que se reconocerán)"];
const lineas = [headers.join(";")];
finales.forEach((f, i) => lineas.push([i + 1, f.modelo, f.categoria, f.alias.length, f.alias.join(" | ")].map(esc).join(";")));
await writeFile(path.resolve("docs/modelos_final.csv"), "﻿" + lineas.join("\n"), "utf8");
console.log(`\n📄 Generado: docs/modelos_final.csv (${finales.length} modelos)`);
