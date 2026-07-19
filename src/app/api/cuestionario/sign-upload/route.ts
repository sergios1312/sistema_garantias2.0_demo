import { NextRequest, NextResponse } from "next/server";
import { v2 as cloudinary } from "cloudinary";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/security";

// ============================================================
// POST /api/cuestionario/sign-upload
// Genera una firma (signature) para que el navegador pueda
// subir archivos directamente a Cloudinary sin exponer el
// API_SECRET. Esto evita que los archivos pasen por el servidor
// de Vercel, eliminando el límite de 4.5 MB del body.
// ============================================================

export const dynamic = "force-dynamic";

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
  api_key: process.env.CLOUDINARY_API_KEY!,
  api_secret: process.env.CLOUDINARY_API_SECRET!,
});

export async function POST(request: NextRequest) {
  // Rate-limit ligero para evitar abuso de firmas
  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "cuestionario-sign",
    ip,
    limits: [
      // El cliente reutiliza una firma por tipo (raw/imagen/video) por envío,
      // así que un envío completo consume como máximo 3 firmas (no una por archivo).
      // 30/10 min da holgura para ~10 envíos con reintentos.
      { max: 30, windowSec: 600 },
      { max: 150, windowSec: 86400 },
    ],
    record: true,
  });
  if (!rl.ok) {
    return NextResponse.json(
      { error: rl.message },
      { status: 429 }
    );
  }

  try {
    const body = await request.json();
    const { folder, resourceType } = body as {
      folder: string;
      resourceType: "image" | "video" | "raw";
    };

    // Solo permitir carpetas esperadas
    const allowedFolders = ["cuestionario/facturas", "cuestionario/evidencias"];
    if (!allowedFolders.includes(folder)) {
      return NextResponse.json({ error: "Carpeta no permitida." }, { status: 400 });
    }

    // Solo permitir tipos de recurso conocidos (el cliente no puede pedir uno
    // arbitrario). resource_type viaja en la URL del upload, no en la firma.
    const allowedResourceTypes = ["image", "video", "raw"] as const;
    if (!allowedResourceTypes.includes(resourceType)) {
      return NextResponse.json({ error: "Tipo de recurso no permitido." }, { status: 400 });
    }

    const timestamp = Math.round(Date.now() / 1000);

    // NOTA: no firmar "max_file_size". No es un parámetro del Upload API
    // (es del upload widget): Cloudinary lo EXCLUYE de su string-to-sign,
    // así que cualquier firma que lo incluya es rechazada con
    // "Invalid Signature" y rompe TODAS las subidas del formulario.
    // Las barreras de este endpoint público son: rate-limit por IP,
    // allowlist de carpetas y las transformaciones entrantes firmadas
    // que recomprimen lo almacenado.

    // Parámetros que se firman (deben coincidir exactamente con los del upload)
    const paramsToSign: Record<string, string | number> = {
      timestamp,
      folder,
    };

    // Generar transformaciones según tipo (se aplican al subir, reduciendo
    // el almacenamiento permanente). DEBEN coincidir con lo que envía el cliente.
    if (resourceType === "image") {
      paramsToSign.transformation = "w_1920,h_1920,c_limit,q_auto:good,f_auto";
    } else if (resourceType === "video") {
      // Antes los videos del formulario público se guardaban SIN comprimir.
      // Se limita a 1280×720 con q_auto:eco para reducir tamaño y acelerar
      // la entrega (mismo criterio agresivo que el detalle de caso).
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
    console.error("Error generando firma de upload:", error);
    return NextResponse.json(
      { error: "Error generando firma de upload." },
      { status: 500 }
    );
  }
}
