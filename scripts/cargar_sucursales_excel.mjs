// ============================================================
// scripts/cargar_sucursales_excel.mjs   (Fase A)
// Carga dirección / referencia / teléfono / url_maps / lat / lng
// desde docs/Sucursales.xlsx a la tabla `sucursales`, haciendo
// match por nombre de ciudad (normalizado). Solo UPDATE (no crea).
//
// Requiere haber ejecutado antes la PARTE 1 de sql/sucursales_v2.sql.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/cargar_sucursales_excel.mjs
// ============================================================
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

const EXCEL_PATH = "docs/Sucursales.xlsx";

// Normaliza para hacer match (minúsculas, sin tildes, sin espacios extra).
const norm = (s) => (s ?? "").toString().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// Extrae texto plano de una celda que puede ser string, hyperlink u objeto fórmula.
function celdaTexto(v) {
  if (v == null) return null;
  if (typeof v === "object") {
    if ("text" in v) return String(v.text).trim() || null;
    if ("hyperlink" in v) return String(v.hyperlink).trim() || null;
    if ("result" in v) return String(v.result).trim() || null;
  }
  const s = String(v).trim();
  return s || null;
}
function celdaNumero(v) {
  if (v == null) return null;
  const n = typeof v === "object" && "result" in v ? Number(v.result) : Number(v);
  return Number.isFinite(n) ? n : null;
}

// 1. Leer Excel
const wb = new ExcelJS.Workbook();
await wb.xlsx.readFile(EXCEL_PATH);
const sheet = wb.worksheets[0];

// Columnas (fila 1 = header): Sucursal, Dirección, Referencia, Teléfono, URL Google Maps, Latitud, Longitud
const filas = [];
sheet.eachRow({ includeEmpty: false }, (row, n) => {
  if (n === 1) return; // header
  const v = row.values; // índice 1-based
  const sucursal = norm(v[1]);
  if (!sucursal) return;
  filas.push({
    sucursal,
    direccion:  celdaTexto(v[2]),
    referencia: celdaTexto(v[3]),
    telefono:   celdaTexto(v[4]),
    url_maps:   celdaTexto(v[5]),
    latitud:    celdaNumero(v[6]),
    longitud:   celdaNumero(v[7]),
  });
});
console.log(`Leídas ${filas.length} filas del Excel.`);

// 2. Mapa nombre_ciudad(normalizado) → id
const { data: sucursales, error: errSuc } = await supabase.from("sucursales").select("id, nombre_ciudad");
if (errSuc) { console.error("Error leyendo sucursales:", errSuc.message); process.exit(1); }
const mapa = new Map(sucursales.map((s) => [norm(s.nombre_ciudad), s.id]));

// 3. UPDATE por match
let ok = 0, sinMatch = [];
for (const f of filas) {
  const id = mapa.get(f.sucursal);
  if (!id) { sinMatch.push(f.sucursal); continue; }
  const { error } = await supabase.from("sucursales").update({
    direccion: f.direccion, referencia: f.referencia, telefono: f.telefono,
    url_maps: f.url_maps, latitud: f.latitud, longitud: f.longitud,
  }).eq("id", id);
  if (error) console.error(`❌ ${f.sucursal} (id ${id}):`, error.message);
  else { ok++; console.log(`✓ ${f.sucursal} → id ${id}  (${f.latitud}, ${f.longitud})`); }
}

console.log(`\nActualizadas: ${ok}/${filas.length}`);
if (sinMatch.length) console.warn("⚠️ Sin match en BD:", sinMatch.join(", "));
