// ============================================================
// src/lib/imagenes.ts
// URLs de las imágenes de repuestos servidas desde Cloudflare R2.
// La columna repuestos.imagenes guarda nombres-base (sin carpeta ni extensión).
// El bucket tiene:  web/<base>.webp (grande)  y  thumb/<base>.webp (miniatura).
// ============================================================

const BASE = (process.env.NEXT_PUBLIC_R2_IMAGES_URL || "").replace(/\/$/, "");

/** URL de la miniatura (≈2 KB) para listas y previsualización. */
export const urlThumb = (base: string) => `${BASE}/thumb/${encodeURIComponent(base)}.webp`;

/** URL de la imagen grande (≈40 KB) para el modal/lightbox. */
export const urlWeb = (base: string) => `${BASE}/web/${encodeURIComponent(base)}.webp`;

/** true si las imágenes están configuradas (env presente). */
export const imagenesHabilitadas = BASE.length > 0;
