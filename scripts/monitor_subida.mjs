// ============================================================
// scripts/monitor_subida.mjs
// Servidor local que muestra EN TIEMPO REAL el progreso de la subida a R2.
// Cuenta los objetos del bucket cada ~3 s (fuente real) y sirve un dashboard.
//   & "C:\Program Files\nodejs\node.exe" scripts/monitor_subida.mjs
//   Abre:  http://localhost:8787
// ============================================================

import { S3Client, ListObjectsV2Command } from "@aws-sdk/client-s3";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";

try { process.loadEnvFile(".env.local"); } catch {}
const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) {
  console.error("❌ Faltan credenciales R2 en .env.local"); process.exit(1);
}
const TOTAL = 13508;
const PORT = 8787;
const HTML_PATH = path.resolve("scratch/monitor.html");

const client = new S3Client({
  region: "auto",
  endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
});

let state = { uploaded: 0, total: TOTAL, web: 0, thumb: 0, done: false, rate: 0, etaSec: null, bucket: R2_BUCKET, lastUpdate: Date.now() };
const history = [];

async function contar() {
  let n = 0, web = 0, thumb = 0, token;
  do {
    const out = await client.send(new ListObjectsV2Command({ Bucket: R2_BUCKET, ContinuationToken: token, MaxKeys: 1000 }));
    for (const o of (out.Contents || [])) { n++; if (o.Key.startsWith("web/")) web++; else if (o.Key.startsWith("thumb/")) thumb++; }
    token = out.IsTruncated ? out.NextContinuationToken : undefined;
  } while (token);
  return { n, web, thumb };
}

async function loop() {
  try {
    const { n, web, thumb } = await contar();
    const now = Date.now();
    history.push({ t: now, n });
    while (history.length > 10) history.shift();
    let rate = 0, etaSec = null;
    if (history.length >= 2) {
      const a = history[0], b = history[history.length - 1];
      const dt = (b.t - a.t) / 1000;
      if (dt > 0) rate = (b.n - a.n) / dt;
      if (rate > 0.01) etaSec = Math.max(0, (TOTAL - n) / rate);
    }
    state = { uploaded: n, total: TOTAL, web, thumb, done: n >= TOTAL, rate, etaSec, bucket: R2_BUCKET, lastUpdate: now };
    process.stdout.write(`\r  R2: ${n}/${TOTAL} (${(n / TOTAL * 100).toFixed(1)}%)  web:${web} thumb:${thumb}  ${rate.toFixed(1)} img/s     `);
  } catch (e) { state.error = e.message; }
}
setInterval(loop, 3000); loop();

http.createServer(async (req, res) => {
  if (req.url.startsWith("/data")) {
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(state)); return;
  }
  try {
    const html = await readFile(HTML_PATH, "utf8");
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(html);
  } catch (e) { res.statusCode = 500; res.end("No encuentro scratch/monitor.html"); }
}).listen(PORT, () => console.log(`\n🌐 Monitor en tiempo real:  http://localhost:${PORT}\n`));
