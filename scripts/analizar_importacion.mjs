// SOLO LECTURA — cruza docs/clientes_equipos_limpio.xlsx con la BD actual.
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const txt = (v) => { if (v == null) return ""; if (typeof v === "object") return String(v.text ?? v.result ?? "").trim(); return String(v).trim(); };

// ── Excel limpio ──
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile("docs/clientes_equipos_limpio.xlsx");
const sheet = wb.worksheets[0];
const filas = [];
sheet.eachRow({ includeEmpty: false }, (row, n) => {
  if (n === 1) return;
  const f = { documento: txt(row.getCell(1).value), nombre: txt(row.getCell(2).value), tipo: txt(row.getCell(4).value), modelo: txt(row.getCell(5).value), sn: txt(row.getCell(6).value) };
  if (f.documento || f.sn) filas.push(f);
});

// ── BD (paginado) ──
async function fetchAll(tabla, cols) {
  let all = [], from = 0; const step = 1000;
  while (true) {
    const { data, error } = await supabase.from(tabla).select(cols).order(cols.split(",")[0].trim(), { ascending: true }).range(from, from + step - 1);
    if (error) { console.error(`Error ${tabla}: ${error.message}`); break; }
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}
const clientes = await fetchAll("clientes", "id, documento, nombre");
const equipos = await fetchAll("equipos", "id, serie, modelo, tipo");
const ce = await fetchAll("clientes_equipos", "cliente_id, equipo_id");

const docBD = new Map(clientes.map((c) => [String(c.documento).trim(), c]));
const eqBD = new Map(equipos.map((e) => [String(e.serie).trim(), e]));
const ceSet = new Set(ce.map((x) => `${x.cliente_id}|${x.equipo_id}`));
const eqAsociadoA = new Map(); // equipo_id -> [cliente_id...]
for (const x of ce) { if (!eqAsociadoA.has(x.equipo_id)) eqAsociadoA.set(x.equipo_id, []); eqAsociadoA.get(x.equipo_id).push(x.cliente_id); }

// ── Clientes ──
const docsExcel = new Set(filas.map((f) => f.documento).filter(Boolean));
let docNuevos = 0, docExist = 0, nombreCambia = 0;
for (const d of docsExcel) {
  const bd = docBD.get(d);
  if (!bd) docNuevos++;
  else { docExist++; if (String(bd.nombre).trim().toUpperCase() !== (filas.find((f) => f.documento === d)?.nombre || "").toUpperCase()) nombreCambia++; }
}

// ── Equipos (por serie) ──
const seriesExcel = new Map();
for (const f of filas) if (f.sn) seriesExcel.set(f.sn, f);
let snNuevas = 0, snExist = 0, difTipo = 0, difModelo = 0, coincide = 0;
for (const [sn, f] of seriesExcel) {
  const bd = eqBD.get(sn);
  if (!bd) { snNuevas++; continue; }
  snExist++;
  const dt = (bd.tipo || "").toUpperCase() !== (f.tipo || "").toUpperCase();
  const dm = (bd.modelo || "").toUpperCase() !== (f.modelo || "").toUpperCase();
  if (dt) difTipo++;
  if (dm) difModelo++;
  if (!dt && !dm) coincide++;
}

// ── Asociaciones cliente-equipo ──
let asocYaExiste = 0, asocNueva = 0, eqConOtroCliente = 0;
for (const f of filas) {
  if (!f.sn || !f.documento) continue;
  const cli = docBD.get(f.documento);
  const eq = eqBD.get(f.sn);
  if (!cli || !eq) { asocNueva++; continue; } // alguno es nuevo → asociación nueva
  if (ceSet.has(`${cli.id}|${eq.id}`)) asocYaExiste++;
  else {
    asocNueva++;
    const otros = (eqAsociadoA.get(eq.id) || []).filter((cid) => cid !== cli.id);
    if (otros.length > 0) eqConOtroCliente++;
  }
}

console.log("===== ESTADO ACTUAL DE LA BD =====");
console.log(`clientes:          ${clientes.length}`);
console.log(`equipos:           ${equipos.length}`);
console.log(`clientes_equipos:  ${ce.length}`);
console.log("\n===== EXCEL LIMPIO =====");
console.log(`filas:             ${filas.length}`);
console.log(`documentos únicos: ${docsExcel.size}`);
console.log(`series únicas:     ${seriesExcel.size}`);
console.log("\n===== CLIENTES (por documento) =====");
console.log(`nuevos:            ${docNuevos}`);
console.log(`ya existen:        ${docExist}   (de ellos, el nombre cambiaría en ${nombreCambia})`);
console.log("\n===== EQUIPOS (por serie) =====");
console.log(`series nuevas:     ${snNuevas}`);
console.log(`series existentes: ${snExist}`);
console.log(`   · tipo difiere del Excel:   ${difTipo}`);
console.log(`   · modelo difiere del Excel: ${difModelo}`);
console.log(`   · coinciden tipo y modelo:  ${coincide}`);
console.log("\n===== ASOCIACIONES cliente-equipo =====");
console.log(`ya existen:        ${asocYaExiste}`);
console.log(`nuevas a crear:    ${asocNueva}`);
console.log(`   · de ellas, equipo YA asociado a OTRO cliente en BD: ${eqConOtroCliente}`);
