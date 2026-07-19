// scratch/modelos_bd.mjs — SOLO LECTURA.
// 1) Modelos presentes en INVENTARIO (repuestos.modelos_compatibles).
// 2) Modelos de EQUIPOS (tabla equipos) con cantidad por cada uno.
// Genera CSVs en docs/. Uso: & "C:\Program Files\nodejs\node.exe" scratch/modelos_bd.mjs

import { createClient } from "@supabase/supabase-js";
import { writeFile } from "node:fs/promises";
import path from "node:path";

try { process.loadEnvFile(".env.local"); } catch {}
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

async function fetchAll(tabla, cols) {
  let all = [], from = 0; const step = 1000;
  while (true) {
    const { data, error } = await supabase.from(tabla).select(cols).order("id").range(from, from + step - 1);
    if (error) { console.error(`Error leyendo ${tabla}:`, error.message); break; }
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}

function toCSV(headers, filas) {
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  return "﻿" + [headers.join(","), ...filas.map((f) => f.map(esc).join(","))].join("\n");
}

// ════════ 1) INVENTARIO ════════
const reps = await fetchAll("repuestos", "id, modelos_compatibles");
const modInv = new Map();
let sinModelo = 0;
for (const r of reps) {
  const s = (r.modelos_compatibles || "").trim();
  if (!s) { sinModelo++; continue; }
  s.split(",").map((t) => t.trim()).filter(Boolean).forEach((t) => modInv.set(t, (modInv.get(t) || 0) + 1));
}
const invOrden = [...modInv.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
console.log(`\n═══════ INVENTARIO ═══════`);
console.log(`Repuestos: ${reps.length}   ·   repuestos sin modelo: ${sinModelo}`);
console.log(`Modelos únicos en 'modelos_compatibles': ${invOrden.length}`);
console.log("  #  | Cant | Modelo");
invOrden.forEach(([m, n], i) => console.log(`${String(i + 1).padStart(3)}  | ${String(n).padStart(4)} | ${m}`));
await writeFile(path.resolve("docs/modelos_inventario.csv"), toCSV(["Modelo", "Cantidad_Repuestos"], invOrden.map(([m, n]) => [m, n])), "utf8");

// ════════ 2) EQUIPOS ════════
const eqs = await fetchAll("equipos", "id, tipo, modelo, serie");
function conteo(campo) {
  const m = new Map(); let vacios = 0;
  for (const e of eqs) { const v = (e[campo] ?? "").toString().trim(); if (!v) { vacios++; continue; } m.set(v, (m.get(v) || 0) + 1); }
  return { lista: [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), vacios, size: m.size };
}
const porModelo = conteo("modelo");
const porTipo = conteo("tipo");
console.log(`\n═══════ EQUIPOS (módulo casos) ═══════`);
console.log(`Total equipos: ${eqs.length}`);
console.log(`\n── Por MODELO: ${porModelo.size} distintos (vacíos: ${porModelo.vacios}) ──`);
console.log("  #  | Cant | Modelo");
porModelo.lista.forEach(([m, n], i) => console.log(`${String(i + 1).padStart(3)}  | ${String(n).padStart(4)} | ${m}`));
console.log(`\n── Por TIPO: ${porTipo.size} distintos (vacíos: ${porTipo.vacios}) ──`);
console.log("  #  | Cant | Tipo");
porTipo.lista.forEach(([m, n], i) => console.log(`${String(i + 1).padStart(3)}  | ${String(n).padStart(4)} | ${m}`));
await writeFile(path.resolve("docs/modelos_equipos.csv"), toCSV(["Modelo", "Cantidad_Equipos"], porModelo.lista.map(([m, n]) => [m, n])), "utf8");

console.log(`\n📄 CSVs: docs/modelos_inventario.csv  ·  docs/modelos_equipos.csv`);
