// ============================================================
// scripts/probar_r2.mjs
// Prueba la conexión a Cloudflare R2: sube 1 imagen, la verifica,
// comprueba la URL pública y la borra. NO sube nada masivo.
//   & "C:\Program Files\nodejs\node.exe" scripts/probar_r2.mjs
// ============================================================

import { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

try { process.loadEnvFile(".env.local"); } catch {}

const need = ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL"];
const faltan = need.filter((k) => !process.env[k]);
if (faltan.length) { console.error(`❌ Faltan variables en .env.local: ${faltan.join(", ")}`); process.exit(1); }

const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, R2_PUBLIC_URL } = process.env;
console.log(`Bucket   : ${R2_BUCKET}`);
console.log(`Account  : ${R2_ACCOUNT_ID.slice(0, 6)}…  (endpoint https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com)`);
console.log(`URL públ.: ${R2_PUBLIC_URL}`);

const client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

// tomar una imagen de muestra ya generada
const dirWeb = path.resolve("images_webp/web");
const files = await readdir(dirWeb);
const sample = files.find((f) => f.toLowerCase().endsWith(".webp"));
if (!sample) { console.error("❌ No encuentro imágenes en images_webp/web"); process.exit(1); }
const body = await readFile(path.join(dirWeb, sample));
const key = "_prueba_conexion/test.webp";

try {
  console.log(`\n⏳ Subiendo imagen de prueba (${(body.length / 1024).toFixed(1)} KB)...`);
  await client.send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: body, ContentType: "image/webp", CacheControl: "public, max-age=31536000, immutable" }));
  console.log("✅ Subida OK");

  const head = await client.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  console.log(`✅ Verificada en el bucket (${head.ContentLength} bytes, ${head.ContentType})`);

  const urlPublica = `${R2_PUBLIC_URL.replace(/\/$/, "")}/${key}`;
  console.log(`\n🌐 URL pública de prueba: ${urlPublica}`);
  try {
    const resp = await fetch(urlPublica);
    console.log(`   fetch público -> HTTP ${resp.status} ${resp.ok ? "✅ (visible en internet)" : "(puede tardar unos minutos en propagar)"}`);
  } catch (e) { console.log(`   (no se pudo probar el fetch público ahora: ${e.message})`); }

  await client.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  console.log("\n🧹 Imagen de prueba borrada. Bucket limpio.");
  console.log("\n✅ CONEXIÓN A R2 CORRECTA. Listo para la subida masiva.");
} catch (e) {
  console.error("\n❌ Error de conexión a R2:", e.name, "-", e.message);
  console.error("   Revisa que R2_ACCOUNT_ID (solo el código, sin https), las llaves y el bucket sean correctos.");
  process.exit(1);
}
