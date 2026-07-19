import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { getSession } from "@/lib/auth";
import { puedeEditarCasos } from "@/lib/permisos";

// ============================================================
// POST /api/casos/sign-upload
// Endpoint AUTENTICADO que genera firmas para subir archivos
// directamente desde el navegador a Cloudinary (sin pasar por Vercel).
//
// Diferencias con /api/cuestionario/sign-upload:
//   · Requiere sesión (no es público).
//   · Carpetas permitidas: "casos/facturas" y "casos/evidencias".
//   · Videos: aplica compresión MÁS AGRESIVA al subir (el doble de
//     reducción que el formulario público). Cuestionario no comprime
//     videos al subir; aquí los limitamos a 1280×720 con q_auto:eco.
//   · Imágenes: misma transformación que el cuestionario.
// ============================================================

export const dynamic = "force-dynamic";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
  api_key: process.env.CLOUDINARY_API_KEY!,
  api_secret: process.env.CLOUDINARY_API_SECRET!,
});

const ALLOWED_FOLDERS = new Set(["casos/facturas", "casos/evidencias"]);

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }
  // Subir archivos a un caso es edición → solo admin/sucursal.
  if (!puedeEditarCasos(session.role)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 403 });
  }

  try {
    const body = await request.json();
    const { folder, resourceType } = body as {
      folder: string;
      resourceType: "image" | "video" | "raw";
    };

    if (!ALLOWED_FOLDERS.has(folder)) {
      return NextResponse.json({ error: "Carpeta no permitida." }, { status: 400 });
    }

    const timestamp = Math.round(Date.now() / 1000);
    const paramsToSign: Record<string, string | number> = { timestamp, folder };

    if (resourceType === "image") {
      // Misma compresión que el cuestionario público
      paramsToSign.transformation = "w_1920,h_1920,c_limit,q_auto:good,f_auto";
    } else if (resourceType === "video") {
      // Compresión "el doble" para videos subidos desde el detalle del caso:
      // 1280×720 + q_auto:eco (frente a sin transformación del cuestionario).
      paramsToSign.transformation = "w_1280,h_720,c_limit,q_auto:eco";
    }

    const signature = cloudinary.utils.api_sign_request(
      paramsToSign,
      process.env.CLOUDINARY_API_SECRET!
    );

    return NextResponse.json({
      signature,
      timestamp,
      cloudName: process.env.CLOUDINARY_CLOUD_NAME,
      apiKey: process.env.CLOUDINARY_API_KEY,
      folder,
      transformation: paramsToSign.transformation ?? null,
    });
  } catch (error) {
    console.error("Error generando firma de upload (casos):", error);
    return NextResponse.json(
      { error: "Error generando firma de upload." },
      { status: 500 }
    );
  }
}
