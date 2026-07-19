// ============================================================
// scripts/subir_imagenes_r2.mjs
// Sube las imágenes WebP de images_webp/{web,thumb} a Cloudflare R2.
// Keys en R2:  web/<archivo>.webp  y  thumb/<archivo>.webp
// Idempotente: lista lo ya subido y salta esos (reanudable).
//
//   & "C:\Program Files\nodejs\node.exe" scripts/subir_imagenes_r2.mjs            -> DRY-RUN
//   & "C:\Program Files\nodejs\node.exe" scripts/subir_imagenes_r2.mjs --ejecutar -> sube
//   ... --concurrencia 16
// ============================================================

import { S3Client, PutObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const EJECUTAR = args.includes("--ejecutar");
const CONC = parseInt((args[args.indexOf("--concurrencia") + 1]) || "16", 10) || 16;

try { process.loadEnvFile(".env.local"); } catch {}
const need = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"];
const faltan = need.filter((k) => !process.env[k]);
if (faltan.length) { console.error(`❌ Faltan variables en .env.local: ${faltan.join(", ")}`); process.exit(1); }
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;

const client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

function fmt(n) { return n >= 1e9 ? (n / 1e9).toFixed(2) + " GB" : n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : (n / 1e3).toFixed(1) + " KB"; }

// ── 1. Lista de archivos locales (web + thumb) ──
const base = path.resolve("images_webp");
async function listarLocal(sub) {
  const dir = path.join(base, sub);
  const files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith(".webp"));
  return files.map((f) => ({ key: `${sub}/${f}`, ruta: path.join(dir, f) }));
}
const items = [...(await listarLocal("web")), ...(await listarLocal("thumb"))];
console.log(`Archivos locales: ${items.length} (web + thumb)`);

// ── 2. Keys ya existentes en R2 (para saltar) ──
console.log("⏳ Listando lo ya subido en R2...");
const existentes = new Set();
let token;
do {
  const out = await client.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, ContinuationToken: token, MaxKeys: 1000 }));
  (out.Contents || []).forEach((o) => existentes.add(o.Key));
  token = out.IsTruncated ? out.NextContinuationToken : undefined;
} while (token);
console.log(`Ya en R2: ${existentes.size}`);

const pendientes = items.filter((it) => !existentes.has(it.key));
console.log(`Pendientes de subir: ${pendientes.length}`);

if (!EJECUTAR) {
  console.log("\nMuestra de keys a subir:");
  pendientes.slice(0, 6).forEach((it) => console.log(`   ${it.key}`));
  console.log("\n🔍 DRY-RUN: no se subió nada. Repite con --ejecutar.");
  process.exit(0);
}

// ── 3. Subir con pool de concurrencia ──
let idx = 0, ok = 0, err = 0, bytes = 0;
const errores = [];
const t0 = Date.now();
async function worker() {
  while (idx < pendientes.length) {
    const it = pendientes[idx++];
    try {
      const body = await readFile(it.ruta);
      await client.send(new PutObjectCommand({
        Bucket: R2_BUCKET, Key: it.key, Body: body,
        ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable",
      }));
      ok++; bytes += body.length;
    } catch (e) { err++; errores.push(`${it.key}: ${e.message}`); }
    const done = ok + err;
    if (done % 200 === 0 || done === pendientes.length) {
      const pct = ((done / pendientes.length) * 100).toFixed(1);
      process.stdout.write(`\r  ${done}/${pendientes.length} (${pct}%)  ok:${ok} err:${err}  ${fmt(bytes)}     `);
    }
  }
}
console.log(`\n⏳ Subiendo con concurrencia ${CONC}...`);
await Promise.all(Array.from({ length: Math.min(CONC, pendientes.length) }, worker));
const segs = ((Date.now() - t0) / 1000).toFixed(0);

console.log(`\n\n✅ Subida terminada en ${segs}s.  OK: ${ok}   Errores: ${err}   Subido: ${fmt(bytes)}`);
if (errores.length) { console.log(`\nPrimeros errores:`); errores.slice(0, 15).forEach((e) => console.log(`   ${e}`)); }
const f = await client.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, MaxKeys: 1 }));
console.log(`\nTotal de objetos en el bucket ahora: (re-corre el dry-run para ver el conteo exacto)`);
