import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { puedeAdministrarInventario } from "@/lib/permisos";
import { createAdminClient } from "@/utils/supabase/admin";

export const dynamic = "force-dynamic";

// ============================================================
// POST /api/transferencias/upload-pdf
// Sube el PDF de una transferencia al bucket `transferencias_pdfs`
// usando el service-role, tras validar la sesión.
//
// Antes el navegador subía DIRECTO al bucket con la anon key, lo
// que exigía una policy de escritura abierta en Storage: cualquiera
// con la anon key (pública) podía subir o SOBRESCRIBIR los PDFs.
// Ver sql/storage_transferencias_pdfs.sql para cerrar esa policy.
// ============================================================

// Por debajo del límite de ~4.5 MB de body de Vercel; los PDFs de
// transferencia generados pesan muy por debajo de esto.
const MAX_PDF_BYTES = 4 * 1024 * 1024;

export async function POST(request: NextRequest) {
  const user = await getSession();
  // Misma facultad que el resto de la gestión de transferencias.
  if (!user || !puedeAdministrarInventario(user.role)) {
    return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  }

  try {
    const form = await request.formData();
    const file = form.get("file");
    const codigo = String(form.get("codigo") ?? "").trim();

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Falta el archivo PDF." }, { status: 400 });
    }
    // El nombre del objeto sale SOLO del código saneado (sin rutas ni "..").
    if (!/^[A-Za-z0-9._\-]{1,80}$/.test(codigo) || codigo.includes("..")) {
      return NextResponse.json({ error: "Código de transferencia inválido." }, { status: 400 });
    }
    if (file.type !== "application/pdf") {
      return NextResponse.json({ error: "Solo se aceptan archivos PDF." }, { status: 400 });
    }
    if (file.size > MAX_PDF_BYTES) {
      return NextResponse.json({ error: "El PDF supera el límite de 4 MB." }, { status: 400 });
    }

    const fileName = codigo.toLowerCase().endsWith(".pdf") ? codigo : `${codigo}.pdf`;
    const supabase = createAdminClient();
    const { error } = await supabase.storage
      .from("transferencias_pdfs")
      .upload(fileName, Buffer.from(await file.arrayBuffer()), {
        upsert: true,
        contentType: "application/pdf",
      });

    if (error) {
      console.error("upload-pdf transferencias:", error.message);
      return NextResponse.json({ error: "No se pudo subir el PDF. Intenta de nuevo." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, fileName });
  } catch (e) {
    console.error("upload-pdf transferencias: excepción:", e);
    return NextResponse.json({ error: "Error interno del servidor." }, { status: 500 });
  }
}
