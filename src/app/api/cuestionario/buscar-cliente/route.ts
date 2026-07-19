import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, safeString, MAX_DOCUMENTO_LEN } from "@/lib/security";

export const dynamic = "force-dynamic";

// ============================================================
// POST /api/cuestionario/buscar-cliente
// Búsqueda PUNTUAL de un cliente por documento EXACTO para el
// formulario público. Devuelve el cliente y sus equipos vinculados.
//
// Diseño de privacidad: la página pública ya NO descarga las tablas
// completas de clientes/equipos. Este endpoint:
//   · exige el documento COMPLETO (match exacto, sin ilike) para
//     impedir la enumeración por nombre o por prefijo,
//   · aplica rate-limit por IP (la enumeración por fuerza bruta de
//     documentos de 8-11 dígitos queda fuera de alcance),
//   · solo devuelve los datos que el formulario necesita prefillear.
// ============================================================

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Documento completo: DNI (8 dígitos), RUC (11 dígitos) o doc. extranjero
// alfanumérico de 6-20. Nada de prefijos ni patrones parciales.
function esDocumentoCompleto(doc: string): boolean {
  if (/^\d+$/.test(doc)) return doc.length === 8 || doc.length === 11;
  return /^[A-Za-z0-9\-]{6,20}$/.test(doc);
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "buscar-cliente",
    ip,
    limits: [
      { max: 10, windowSec: 600 },   // 10 búsquedas por 10 min
      { max: 40, windowSec: 86400 }, // 40 por día
    ],
  });
  if (!rl.ok) {
    return NextResponse.json(
      { error: rl.message },
      {
        status: 429,
        headers: rl.retryAfterSec ? { "Retry-After": String(rl.retryAfterSec) } : undefined,
      }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const documento = safeString(body?.documento, MAX_DOCUMENTO_LEN)?.trim() ?? "";

    if (!documento || !esDocumentoCompleto(documento)) {
      return NextResponse.json(
        { error: "Ingrese su N° de documento completo (DNI de 8 dígitos o RUC de 11)." },
        { status: 400 }
      );
    }

    // Privacidad: este endpoint es PÚBLICO (sin login) y el DNI/RUC no es un
    // secreto en Perú, así que NO se devuelven teléfono ni email en claro (PII
    // explotable para phishing/spam). El formulario solo necesita reconocer al
    // cliente (id, nombre, documento) y sus equipos para el prefill; al enviar
    // un cliente EXISTENTE solo viaja cliente_id, así que omitir el contacto no
    // afecta la funcionalidad (FormularioCuestionario solo persiste teléfono/
    // email para clientes NUEVOS escritos por el propio usuario).
    const { data: cliente, error } = await supabase
      .from("clientes")
      .select("id, nombre, documento, tipo_documento")
      .eq("documento", documento)
      .maybeSingle();

    if (error) {
      console.error("buscar-cliente: error BD:", error.message);
      return NextResponse.json(
        { error: "No se pudo realizar la búsqueda. Intente nuevamente." },
        { status: 500 }
      );
    }

    if (!cliente) {
      return NextResponse.json({ cliente: null, equipos: [] });
    }

    // Equipos vinculados al cliente (para preseleccionarlos en el formulario).
    const { data: vinculos, error: errVinculos } = await supabase
      .from("clientes_equipos")
      .select("equipos ( id, serie, modelo, tipo )")
      .eq("cliente_id", cliente.id)
      .limit(50);

    if (errVinculos) {
      console.error("buscar-cliente: error equipos:", errVinculos.message);
    }

    const equipos = (vinculos ?? [])
      .map((v: any) => v.equipos)
      .filter((e: any) => e && typeof e.id === "number");

    return NextResponse.json({ cliente, equipos });
  } catch (e) {
    console.error("buscar-cliente: excepción:", e);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}
