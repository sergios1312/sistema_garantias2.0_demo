import { v2 as cloudinary } from "cloudinary";

// ============================================================
// src/lib/cloudinary.ts — Helper de upload a Cloudinary
// Configuración singleton y función de subida de archivos.
// Solo para uso en Server Components / API Routes.
// ============================================================

// Función para asegurar que Cloudinary esté configurado
function asegurarConfiguracion() {
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    throw new Error("Configuración de Cloudinary incompleta. Verifique el archivo .env.");
  }
  
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}


export interface CloudinaryUploadResult {
  url: string;
  public_id: string;
  tipo: "image" | "video" | "raw";
  nombre_original: string;
  tamaño_bytes: number;
  formato: string;
}

export interface UploadOptions {
  /** Aplica transformaciones de Cloudinary al momento del upload. */
  eager?: Array<Record<string, unknown>>;
  /** Calidad de imagen (1-100 o "auto"). Solo para images. */
  quality?: number | "auto";
  /** Nivel de compresión para video (1-100 o "auto"). */
  video_quality?: number | "auto";
}

/**
 * subirArchivoCloudinary()
 * Sube un archivo a Cloudinary desde un Buffer.
 * Detecta automáticamente si es imagen, video o documento.
 * Acepta opciones de transformación para compresión automática.
 */
export async function subirArchivoCloudinary(
  buffer: Buffer,
  nombreOriginal: string,
  mimeType: string,
  carpeta: string = "cuestionario",
  opciones: UploadOptions = {}
): Promise<CloudinaryUploadResult> {
  asegurarConfiguracion();

  let resourceType: "image" | "video" | "raw" = "raw";
  if (mimeType.startsWith("image/")) resourceType = "image";
  else if (mimeType.startsWith("video/")) resourceType = "video";

  const uploadParams: Record<string, unknown> = {
    folder: carpeta,
    resource_type: resourceType,
    public_id: `${Date.now()}_${nombreOriginal
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-zA-Z0-9_-]/g, "_")}`,
  };

  // ── Optimización al subir (reduce almacenamiento permanente) ──
  // Imagen: limita 1920px de lado mayor + calidad auto + WebP/AVIF
  if (resourceType === "image") {
    uploadParams.transformation = [
      {
        width: 1920,
        height: 1920,
        crop: "limit",                 // solo reduce si excede, nunca agranda
        quality: opciones.quality ?? "auto:good",
        fetch_format: "auto",
      },
    ];
  }
  // Video: limita 1280px + códec moderno + bitrate adaptativo
  if (resourceType === "video") {
    uploadParams.transformation = [
      {
        width: 1280,
        crop: "limit",
        quality: opciones.video_quality ?? "auto:good",
        video_codec: "auto",            // h.264/h.265 según target
        audio_codec: "aac",
        bit_rate: "1500k",              // techo de bitrate
      },
    ];
    // Cloudinary genera el archivo final ya optimizado
    uploadParams.eager = [{ format: "mp4" }];
    uploadParams.eager_async = true;
  }
  // Transformaciones eager (procesado asíncrono al subir)
  if (opciones.eager) {
    uploadParams.eager = opciones.eager;
    uploadParams.eager_async = true;
  }

  const result = await new Promise<any>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      uploadParams,
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      }
    );
    uploadStream.end(buffer);
  });

  return {
    url: result.secure_url,
    public_id: result.public_id,
    tipo: resourceType,
    nombre_original: nombreOriginal,
    tamaño_bytes: result.bytes,
    formato: result.format,
  };
}

export default cloudinary;
