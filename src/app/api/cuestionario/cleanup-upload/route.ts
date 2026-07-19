import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/security";

// ============================================================
// POST /api/cuestionario/cleanup-upload
// Borra de Cloudinary los archivos que el formulario público subió pero
// que NO llegaron a guardarse (envío fallido). Evita dejar media huérfana
// y el costo de almacenamiento asociado.
//
// Seguridad: es un endpoint público, por eso solo permite destruir
// public_ids DENTRO de las carpetas del cuestionario
// (cuestionario/facturas|evidencias). El public_id lo genera Cloudinary
// de forma aleatoria, así que un tercero solo podría borrar archivos cuyo
// id ya conoce (los suyos, recién subidos). Además va rate-limitado.
// ============================================================

export const dynamic = "force-dynamic";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
  api_key: process.env.CLOUDINARY_API_KEY!,
  api_secret: process.env.CLOUDINARY_API_SECRET!,
});

const PREFIJOS_PERMITIDOS = ["cuestionario/facturas/", "cuestionario/evidencias/"];
const TIPOS_VALIDOS = new Set(["image", "video", "raw"]);
const MAX_ARCHIVOS = 10;

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "cuestionario-cleanup",
    ip,
    limits: [
      { max: 20, windowSec: 600 },    // 20 limpiezas por 10 min
      { max: 100, windowSec: 86400 }, // 100 por día
    ],
    record: true,
  });
  if (!rl.ok) {
    return NextResponse.json({ error: rl.message }, { status: 429 });
  }

  try {
    const body = await request.json();
    const archivos: unknown = body?.archivos;
    if (!Array.isArray(archivos)) {
      return NextResponse.json({ error: "Formato inválido." }, { status: 400 });
    }

    let borrados = 0;
    for (const a of archivos.slice(0, MAX_ARCHIVOS)) {
      const publicId = a && typeof (a as { public_id?: unknown }).public_id === "string"
        ? (a as { public_id: string }).public_id
        : "";
      const tipo = a && typeof (a as { tipo?: unknown }).tipo === "string"
        ? (a as { tipo: string }).tipo
        : "";

      if (!publicId || !TIPOS_VALIDOS.has(tipo)) continue;
      // Solo carpetas del cuestionario: nunca borrar fuera de ese ámbito.
      if (!PREFIJOS_PERMITIDOS.some((p) => publicId.startsWith(p))) continue;

      try {
        // Solo archivos RECIÉN subidos (ventana de 1 h): el caso legítimo es
        // limpiar inmediatamente tras un envío fallido. El public_id viaja
        // dentro de la URL del archivo, así que sin esta ventana cualquiera
        // que viera una URL (p.ej. en un correo reenviado) podría borrar la
        // evidencia de un cuestionario ya registrado.
        const info = await cloudinary.api.resource(publicId, {
          resource_type: tipo as "image" | "video" | "raw",
        });
        const creadoMs = Date.parse((info as { created_at?: string }).created_at ?? "");
        if (!Number.isFinite(creadoMs) || Date.now() - creadoMs > 60 * 60 * 1000) {
          continue;
        }

        await cloudinary.uploader.destroy(publicId, {
          resource_type: tipo as "image" | "video" | "raw",
          invalidate: true,
        });
        borrados++;
      } catch (e) {
        console.error("Error borrando huérfano:", publicId, e);
      }
    }

    return NextResponse.json({ success: true, borrados });
  } catch (error) {
    console.error("Error en cleanup-upload:", error);
    return NextResponse.json({ error: "Error al limpiar archivos." }, { status: 500 });
  }
}
