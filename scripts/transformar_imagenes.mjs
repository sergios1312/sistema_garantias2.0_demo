// ============================================================
// scripts/transformar_imagenes.mjs
// Comprime y convierte a WebP las imagenes de repuestos de /images.
// Genera 2 tamanos por imagen:
//   - web/   version grande   (para el modal/lightbox)
//   - thumb/ miniatura         (para la previsualizacion en la tabla)
//
// NO toca la base de datos ni cruza codigos: SOLO transforma archivos,
// preservando el nombre original (cambiando la extension a .webp).
//
// El formato de entrada se detecta por CONTENIDO (magic bytes), no por
// la extension, para rescatar los ~838 archivos cuya extension es .01/.02/...
// pero que en realidad son JPEG/PNG validos.
//
// Uso en esta maquina (node no esta en PATH):
//   & "C:\Program Files\nodejs\node.exe" scripts/transformar_imagenes.mjs               -> procesa TODO
//   & "C:\Program Files\nodejs\node.exe" scripts/transformar_imagenes.mjs --limite 40   -> prueba con 40
//   ... --forzar              -> reprocesa aunque ya exista el .webp de salida
//   ... --concurrencia 8      -> nº de imagenes en paralelo (def. 10)
// ============================================================

import { readdir, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

// ─── Configuracion ───────────────────────────────────────────
const DIR_ENTRADA = path.resolve("images");
const DIR_SALIDA = path.resolve("images_webp");
const DIR_WEB = path.join(DIR_SALIDA, "web");
const DIR_THUMB = path.join(DIR_SALIDA, "thumb");

const WEB_MAX = 1200; // lado mayor de la version grande (px)
const WEB_QUALITY = 80; // calidad WebP grande
const THUMB_MAX = 220; // lado mayor de la miniatura (px)
const THUMB_QUALITY = 72; // calidad WebP miniatura

// ─── Argumentos ──────────────────────────────────────────────
const args = process.argv.slice(2);
const tieneFlag = (n) => args.includes(`--${n}`);
const opt = (n, def) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const LIMITE = parseInt(opt("limite", "0"), 10) || 0;
const FORZAR = tieneFlag("forzar");
const CONCURRENCIA = parseInt(opt("concurrencia", "10"), 10) || 10;

// ─── Utilidades ──────────────────────────────────────────────
// Quita la ultima extension (sea .jpg, .png, .01, .02...) y pone .webp.
// Como el codigo lleva puntos (BC.AG.PP000176.03_1), solo se descarta el
// ULTIMO segmento tras el ultimo punto, que siempre es la extension/cola.
function nombreSalida(nombreArchivo) {
  const ext = path.extname(nombreArchivo); // incluye el punto
  const base = ext ? nombreArchivo.slice(0, -ext.length) : nombreArchivo;
  return `${base}.webp`;
}

// Detecta por magic bytes si el contenido es una imagen soportada.
function esImagen(buf) {
  if (!buf || buf.length < 4) return false;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true; // JPEG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return true; // PNG
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return true; // GIF
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46) return true; // RIFF/WEBP
  if (buf[0] === 0x42 && buf[1] === 0x4d) return true; // BMP
  if ((buf[0] === 0x49 && buf[1] === 0x49) || (buf[0] === 0x4d && buf[1] === 0x4d)) return true; // TIFF
  return false;
}

function fmt(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + " GB";
  if (n >= 1e6) return (n / 1e6).toFixed(1) + " MB";
  if (n >= 1e3) return (n / 1e3).toFixed(1) + " KB";
  return n + " B";
}

// ─── Procesa un archivo: genera web + thumb ──────────────────
async function procesar(nombre) {
  const salida = nombreSalida(nombre);
  const rutaWeb = path.join(DIR_WEB, salida);
  const rutaThumb = path.join(DIR_THUMB, salida);

  // Reanudable: si ya existen ambas salidas y no se fuerza, saltar.
  if (!FORZAR && existsSync(rutaWeb) && existsSync(rutaThumb)) {
    return { estado: "saltado" };
  }

  const buf = await readFile(path.join(DIR_ENTRADA, nombre));
  if (!esImagen(buf)) return { estado: "no_imagen", nombre };

  try {
    const base = sharp(buf, { failOn: "none" }).rotate(); // auto-orienta por EXIF

    const web = await base
      .clone()
      .resize(WEB_MAX, WEB_MAX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: WEB_QUALITY })
      .toBuffer();

    const thumb = await base
      .clone()
      .resize(THUMB_MAX, THUMB_MAX, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: THUMB_QUALITY })
      .toBuffer();

    await writeFile(rutaWeb, web);
    await writeFile(rutaThumb, thumb);

    return { estado: "ok", bytesIn: buf.length, bytesWeb: web.length, bytesThumb: thumb.length };
  } catch (e) {
    return { estado: "error", nombre, error: e.message };
  }
}

// ─── Pool de concurrencia simple ─────────────────────────────
async function ejecutarPool(items, concurrencia, fn, onProgress) {
  let idx = 0;
  let done = 0;
  async function worker() {
    while (idx < items.length) {
      const r = await fn(items[idx++]);
      done++;
      onProgress(done, items.length, r);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrencia, items.length) }, worker)
  );
}

// ─── Main ────────────────────────────────────────────────────
async function main() {
  console.log("=== Transformacion de imagenes de repuestos -> WebP ===");
  console.log(`Entrada : ${DIR_ENTRADA}`);
  console.log(`Salida  : ${DIR_SALIDA}  (web/ + thumb/)`);
  console.log(`Web     : max ${WEB_MAX}px  q${WEB_QUALITY}`);
  console.log(`Thumb   : max ${THUMB_MAX}px  q${THUMB_QUALITY}`);
  console.log(
    `Modo    : concurrencia ${CONCURRENCIA}` +
      (FORZAR ? "  [FORZAR]" : "") +
      (LIMITE ? `  [LIMITE ${LIMITE}]` : "")
  );
  console.log("");

  await mkdir(DIR_WEB, { recursive: true });
  await mkdir(DIR_THUMB, { recursive: true });

  let archivos = (await readdir(DIR_ENTRADA, { withFileTypes: true }))
    .filter((d) => d.isFile())
    .map((d) => d.name);

  // Detectar colisiones: dos archivos distintos que producen el mismo .webp.
  const mapa = new Map();
  for (const n of archivos) {
    const s = nombreSalida(n).toLowerCase();
    if (!mapa.has(s)) mapa.set(s, []);
    mapa.get(s).push(n);
  }
  const colisiones = [...mapa.entries()].filter(([, v]) => v.length > 1);

  if (LIMITE) archivos = archivos.slice(0, LIMITE);
  console.log(`Archivos en /images: ${mapa.size === archivos.length ? archivos.length : (LIMITE ? archivos.length + " (de " + [...mapa.values()].reduce((a, v) => a + v.length, 0) + ")" : archivos.length)}`);
  if (colisiones.length) {
    console.log(`\n⚠️  ${colisiones.length} colision(es) de nombre de salida (se sobrescriben entre si):`);
    colisiones.slice(0, 15).forEach(([s, v]) => console.log(`   ${s}  <-  ${v.join("  ,  ")}`));
    if (colisiones.length > 15) console.log(`   ... y ${colisiones.length - 15} mas`);
  }
  console.log("");

  let ok = 0, saltados = 0, noImagen = 0, errores = 0;
  let sumIn = 0, sumWeb = 0, sumThumb = 0;
  const noImagenList = [], erroresList = [];

  const t0 = Date.now();
  await ejecutarPool(archivos, CONCURRENCIA, procesar, (d, total, r) => {
    if (r.estado === "ok") {
      ok++; sumIn += r.bytesIn; sumWeb += r.bytesWeb; sumThumb += r.bytesThumb;
    } else if (r.estado === "saltado") saltados++;
    else if (r.estado === "no_imagen") { noImagen++; noImagenList.push(r.nombre); }
    else if (r.estado === "error") { errores++; erroresList.push(`${r.nombre}  ->  ${r.error}`); }

    if (d % 100 === 0 || d === total) {
      const pct = ((d / total) * 100).toFixed(1);
      process.stdout.write(`\r  ${d}/${total} (${pct}%)  ok:${ok} saltados:${saltados} no-img:${noImagen} err:${errores}      `);
    }
  });
  const segs = ((Date.now() - t0) / 1000).toFixed(1);

  console.log("\n\n=== RESUMEN ===");
  console.log(`Procesados OK : ${ok}`);
  console.log(`Saltados      : ${saltados} (ya existian)`);
  console.log(`No-imagen     : ${noImagen}`);
  console.log(`Errores       : ${errores}`);
  console.log(`Tiempo        : ${segs}s`);
  if (ok > 0) {
    const totalOut = sumWeb + sumThumb;
    const ratio = (100 * (1 - totalOut / sumIn)).toFixed(1);
    console.log("");
    console.log(`Peso original (solo procesados): ${fmt(sumIn)}`);
    console.log(`WebP web   : ${fmt(sumWeb)}   (prom ${fmt(sumWeb / ok)}/img)`);
    console.log(`WebP thumb : ${fmt(sumThumb)}   (prom ${fmt(sumThumb / ok)}/img)`);
    console.log(`WebP total : ${fmt(totalOut)}`);
    console.log(`Reduccion  : ${ratio}%   (${fmt(sumIn)} -> ${fmt(totalOut)})`);
  }

  // Guardar reporte de problemas para revision manual.
  if (noImagenList.length || erroresList.length || colisiones.length) {
    const lineas = [];
    lineas.push("=== REPORTE DE PROBLEMAS - transformar_imagenes ===", "");
    if (colisiones.length) {
      lineas.push(`COLISIONES DE NOMBRE (${colisiones.length}):`);
      colisiones.forEach(([s, v]) => lineas.push(`  ${s}  <-  ${v.join("  ,  ")}`));
      lineas.push("");
    }
    if (noImagenList.length) {
      lineas.push(`NO-IMAGEN (${noImagenList.length}):`);
      noImagenList.forEach((n) => lineas.push(`  ${n}`));
      lineas.push("");
    }
    if (erroresList.length) {
      lineas.push(`ERRORES (${erroresList.length}):`);
      erroresList.forEach((n) => lineas.push(`  ${n}`));
    }
    const rep = path.join(DIR_SALIDA, "_reporte_problemas.txt");
    await writeFile(rep, lineas.join("\n"), "utf8");
    console.log(`\n📝 Reporte de problemas: ${rep}`);
  }
  console.log("\n✅ Listo.");
}

main().catch((e) => {
  console.error("\n❌ Error fatal:", e);
  process.exit(1);
});
