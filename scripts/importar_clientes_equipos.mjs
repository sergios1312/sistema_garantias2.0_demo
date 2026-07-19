// ============================================================
// scripts/importar_clientes_equipos.mjs
// Importa docs/clientes_equipos_limpio.xlsx a la BD.
//   · Clientes (clave: documento TAL CUAL): upsert nombre + tipo_documento.
//   · Equipos (clave: serie): upsert; tipo+modelo SIEMPRE del Excel.
//   · Asociaciones clientes_equipos: vincular; equipo ya asociado a OTRO
//     cliente → REASIGNAR al del Excel (se borra el vínculo anterior).
//
// DRY-RUN por defecto (no escribe). Para escribir: --ejecutar
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/importar_clientes_equipos.mjs
//   & "C:\Program Files\nodejs\node.exe" scripts/importar_clientes_equipos.mjs --ejecutar
// ============================================================

import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const EJECUTAR = process.argv.includes("--ejecutar");

const txt = (v) => { if (v == null) return ""; if (typeof v === "object") return String(v.text ?? v.result ?? "").trim(); return String(v).trim(); };
const normNombre = (s) => (s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[.,:;()\[\]{}"'¿?¡!]/g, "").toUpperCase().trim();
const clasificarTipo = (d) => { const s = (d ?? "").trim(); if (/^\d{8}$/.test(s)) return "DNI"; if (/^\d{11}$/.test(s)) return "RUC"; return "D. EXT"; };

async function fetchAll(tabla, cols) {
  let all = [], from = 0; const step = 1000;
  while (true) {
    const { data, error } = await supabase.from(tabla).select(cols).order(cols.split(",")[0].trim()).range(from, from + step - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}
function chunk(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out; }

// ── Excel ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile("docs/clientes_equipos_limpio.xlsx");
const sheet = wb.worksheets[0];
const filas = [];
sheet.eachRow({ includeEmpty: false }, (row, n) => {
  if (n === 1) return;
  const f = { documento: txt(row.getCell(1).value), nombre: txt(row.getCell(2).value), tipo: txt(row.getCell(4).value), modelo: txt(row.getCell(5).value), sn: txt(row.getCell(6).value) };
  if (f.documento || f.sn) filas.push(f);
});

const clientesMap = new Map();   // documento -> nombre normalizado (último gana)
const equiposMap = new Map();    // serie -> { tipo, modelo }
for (const f of filas) {
  if (f.documento) clientesMap.set(f.documento, normNombre(f.nombre));
  if (f.sn) equiposMap.set(f.sn, { tipo: f.tipo || null, modelo: f.modelo || null });
}
const asociaciones = filas.filter((f) => f.documento && f.sn).map((f) => ({ documento: f.documento, sn: f.sn }));

// ── BD ──
const clientesBD = await fetchAll("clientes", "id, documento");
const equiposBD = await fetchAll("equipos", "id, serie");
const ceBD = await fetchAll("clientes_equipos", "cliente_id, equipo_id");
const docToId = new Map(clientesBD.map((c) => [String(c.documento).trim(), c.id]));
const serieToId = new Map(equiposBD.map((e) => [String(e.serie).trim(), e.id]));
const ceSet = new Set(ceBD.map((x) => `${x.cliente_id}|${x.equipo_id}`));
const eqDuenos = new Map();
for (const x of ceBD) { if (!eqDuenos.has(x.equipo_id)) eqDuenos.set(x.equipo_id, new Set()); eqDuenos.get(x.equipo_id).add(x.cliente_id); }

// ===== FASE 1: CLIENTES =====
const cliNuevos = [...clientesMap.keys()].filter((d) => !docToId.has(d)).length;
const cliActualiz = clientesMap.size - cliNuevos;
if (EJECUTAR) {
  const rows = [...clientesMap.entries()].map(([documento, nombre]) => ({ documento, nombre, tipo_documento: clasificarTipo(documento) }));
  for (const lote of chunk(rows, 500)) {
    const { data, error } = await supabase.from("clientes").upsert(lote, { onConflict: "documento" }).select("id, documento");
    if (error) { console.error("❌ Clientes:", error.message); process.exit(1); }
    for (const d of data) docToId.set(String(d.documento).trim(), d.id);
  }
}

// ===== FASE 2: EQUIPOS =====
const eqNuevos = [...equiposMap.keys()].filter((s) => !serieToId.has(s)).length;
const eqActualiz = equiposMap.size - eqNuevos;
if (EJECUTAR) {
  const rows = [...equiposMap.entries()].map(([serie, v]) => ({ serie, tipo: v.tipo, modelo: v.modelo }));
  for (const lote of chunk(rows, 500)) {
    const { data, error } = await supabase.from("equipos").upsert(lote, { onConflict: "serie" }).select("id, serie");
    if (error) { console.error("❌ Equipos:", error.message); process.exit(1); }
    for (const e of data) serieToId.set(String(e.serie).trim(), e.id);
  }
}

// ===== FASE 3: ASOCIACIONES =====
let asocExisten = 0, asocNuevas = 0;
const reasignarEquipos = new Map(); // equipo_id BD -> cliente_id Excel (solo conflictos)
for (const a of asociaciones) {
  const cid = docToId.get(a.documento);
  const eid = serieToId.get(a.sn);
  if (cid && eid && ceSet.has(`${cid}|${eid}`)) { asocExisten++; continue; }
  asocNuevas++;
  if (eid && eqDuenos.has(eid)) {
    const otros = [...eqDuenos.get(eid)].filter((c) => c !== cid);
    if (otros.length) reasignarEquipos.set(eid, cid);
  }
}
if (EJECUTAR) {
  // Reasignar: quitar vínculos viejos de equipos en conflicto
  for (const [eid, cid] of reasignarEquipos) {
    const { error } = await supabase.from("clientes_equipos").delete().eq("equipo_id", eid).neq("cliente_id", cid);
    if (error) console.error(`⚠️ reasignar equipo ${eid}: ${error.message}`);
  }
  // Vincular (dedup + upsert)
  const pares = asociaciones.map((a) => ({ cliente_id: docToId.get(a.documento), equipo_id: serieToId.get(a.sn) })).filter((p) => p.cliente_id && p.equipo_id);
  const uniq = [...new Map(pares.map((p) => [`${p.cliente_id}|${p.equipo_id}`, p])).values()];
  for (const lote of chunk(uniq, 500)) {
    const { error } = await supabase.from("clientes_equipos").upsert(lote, { onConflict: "cliente_id,equipo_id" });
    if (error) { console.error("❌ Asociaciones:", error.message); process.exit(1); }
  }
}

console.log(EJECUTAR ? "===== EJECUCIÓN REAL =====" : "===== DRY-RUN (no se escribió nada) =====");
console.log(`\nCLIENTES:     nuevos ${cliNuevos} · actualizar nombre ${cliActualiz}  (total ${clientesMap.size})`);
console.log(`EQUIPOS:      nuevos ${eqNuevos} · sobrescribir ${eqActualiz}  (total ${equiposMap.size})`);
console.log(`ASOCIACIONES: nuevas ${asocNuevas} · ya existían ${asocExisten}  ·  equipos a reasignar ${reasignarEquipos.size}`);
if (!EJECUTAR) console.log("\nPara escribir de verdad:  --ejecutar");
