// ============================================================
// scripts/vincular_imagenes.mjs
// Empareja las imágenes subidas a R2 (carpeta web/) con los repuestos de la BD
// por código, y guarda en repuestos.imagenes (JSONB) el array de nombres-base.
//   web/BC.AG.PP000176.03_1.webp  ->  base "BC.AG.PP000176.03_1", código "BC.AG.PP000176.03"
// Solo vincula códigos que existen EN R2 y EN la BD. Reporta huérfanos.
//
//   & "C:\Program Files\nodejs\node.exe" scripts/vincular_imagenes.mjs            -> DRY-RUN
//   & "C:\Program Files\nodejs\node.exe" scripts/vincular_imagenes.mjs --ejecutar -> escribe
// ============================================================

import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { createClient } from "@supabase/supabase-js";

const EJECUTAR = process.argv.includes("--ejecutar");
try { process.loadEnvFile(".env.local"); } catch {}
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET,
        NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
for (const [k, v] of Object.entries({ R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY }))
  if (!v) { console.error(`❌ Falta ${k} en .env.local`); process.exit(1); }

const s3 = new S3Client({ region: "auto", endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY } });
const supabase = createClient(NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const chunk = (arr, n) => { const o = []; for (let i = 0; i < arr.length; i += n) o.push(arr.slice(i, i + n)); return o; };

// ── 1. Listar imágenes web/ de R2 ──
console.log("⏳ Listando imágenes en R2 (web/)...");
const bases = []; // nombres-base (sin web/ ni .webp)
let token;
do {
  const out = await s3.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, Prefix: "web/", ContinuationToken: token, MaxKeys: 1000 }));
  for (const o of (out.Contents || [])) {
    const k = o.Key;
    if (!k.toLowerCase().endsWith(".webp")) continue;
    bases.push(k.slice("web/".length, -".webp".length)); // ej. BC.AG.PP000176.03_1
  }
  token = out.IsTruncated ? out.NextContinuationToken : undefined;
} while (token);
console.log(`Imágenes web en R2: ${bases.length}`);

// ── 2. Agrupar por código (separar el sufijo _N) ──
const reN = /^(.+)_(\d+)$/;
const porCodigo = new Map(); // codigo -> [{base, n}]
let sinSufijo = 0;
for (const base of bases) {
  const m = base.match(reN);
  let codigo, n;
  if (m) { codigo = m[1]; n = parseInt(m[2], 10); }
  else { codigo = base; n = 1; sinSufijo++; }
  if (!porCodigo.has(codigo)) porCodigo.set(codigo, []);
  porCodigo.get(codigo).push({ base, n });
}
for (const arr of porCodigo.values()) arr.sort((a, b) => a.n - b.n);
console.log(`Códigos distintos en imágenes: ${porCodigo.size}` + (sinSufijo ? `  (${sinSufijo} sin sufijo _N)` : ""));

// ── 3. Códigos de la BD ──
async function fetchAll(tabla, cols) {
  let all = [], from = 0; const step = 1000;
  while (true) {
    const { data, error } = await supabase.from(tabla).select(cols).order("id").range(from, from + step - 1);
    if (error) throw new Error(`${tabla}: ${error.message}`);
    all = all.concat(data || []);
    if (!data || data.length < step) break;
    from += step;
  }
  return all;
}
const repsBD = await fetchAll("repuestos", "codigo, nombre");
const codigosBD = new Set(repsBD.map((r) => r.codigo));
const nombreDe = new Map(repsBD.map((r) => [r.codigo, r.nombre])); // requerido: nombre es NOT NULL en upsert

// ── 4. Emparejar ──
const aVincular = []; // {codigo, bases:[...]}
const huerfanos = []; // códigos de imagen sin repuesto en BD
let totalImgVinculadas = 0;
for (const [codigo, arr] of porCodigo) {
  if (codigosBD.has(codigo)) {
    aVincular.push({ codigo, bases: arr.map((x) => x.base) });
    totalImgVinculadas += arr.length;
  } else {
    huerfanos.push({ codigo, n: arr.length });
  }
}

console.log(`\n═══ EMPAREJAMIENTO ═══`);
console.log(`Repuestos en BD              : ${codigosBD.size}`);
console.log(`Códigos de imagen           : ${porCodigo.size}`);
console.log(`✅ Con imagen Y en BD (vincular): ${aVincular.length} repuestos  (${totalImgVinculadas} imágenes)`);
console.log(`⚠ Imágenes sin repuesto en BD  : ${huerfanos.length} códigos  (${huerfanos.reduce((a, h) => a + h.n, 0)} imágenes)`);
console.log(`Repuestos en BD SIN imagen     : ${codigosBD.size - aVincular.length}`);
if (huerfanos.length) {
  console.log(`\nEjemplos de códigos de imagen que NO están en la BD:`);
  huerfanos.slice(0, 12).forEach((h) => console.log(`   ${h.codigo}  (${h.n} img)`));
}
console.log(`\nMuestra de vinculación:`);
aVincular.slice(0, 6).forEach((v) => console.log(`   ${v.codigo} -> ${JSON.stringify(v.bases)}`));

if (!EJECUTAR) {
  console.log("\n🔍 DRY-RUN: no se escribió nada. Repite con --ejecutar.");
  process.exit(0);
}

// ── 5. Verificar columna imagenes ──
const chk = await supabase.from("repuestos").select("imagenes").limit(1);
if (chk.error) { console.error(`\n❌ No existe la columna 'imagenes': ${chk.error.message}\n   ¿Aplicaste sql/repuestos_imagenes.sql en Supabase?`); process.exit(1); }

// ── 6. Guardar (upsert por código, solo la columna imagenes) ──
console.log("\n⏳ Vinculando imágenes a repuestos...");
let hechos = 0;
for (const c of chunk(aVincular, 500)) {
  const rows = c.map((v) => ({ codigo: v.codigo, nombre: nombreDe.get(v.codigo), imagenes: v.bases }));
  const { error } = await supabase.from("repuestos").upsert(rows, { onConflict: "codigo" });
  if (error) { console.error("❌ Error al vincular:", error.message); process.exit(1); }
  hechos += rows.length;
  process.stdout.write(`\r  ${hechos}/${aVincular.length}     `);
}
const { count } = await supabase.from("repuestos").select("id", { count: "exact", head: true }).neq("imagenes", "[]");
console.log(`\n\n✅ Vinculación completa. Repuestos con imágenes en BD: ${count}`);
