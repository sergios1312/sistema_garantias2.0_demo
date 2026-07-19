import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { normalizarTexto, normalizarDocumento } from "@/utils/normalizers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/auth";
import { puedeEditarCasos } from "@/lib/permisos";
import { clasificarTipoDocumento } from "@/lib/utils";
import {
  getClientIp,
  safeString,
  isValidEmail,
  isValidPhone,
  isValidDocumento,
  MAX_NOMBRE_LEN,
  MAX_DOCUMENTO_LEN,
  MAX_TELEFONO_LEN,
  MAX_EMAIL_LEN,
} from "@/lib/security";

// ============================================================
// /api/clientes
// POST: Crea un nuevo cliente en la tabla `clientes`.
// PUT:  Actualiza un cliente existente por ID.
// Endpoints públicos: rate-limit por IP + validaciones estrictas.
// ============================================================

// Usa service-role: la tabla `clientes` tiene RLS cerrado (la anon key no
// tiene acceso). La protección de este endpoint público es el rate-limit +
// las validaciones estrictas de más abajo. NUNCA exponer esta key al cliente.
const supabasePublic = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// ─── POST: Crear cliente ──────────────────────────────────────
export async function POST(request: NextRequest) {
  // Endpoint interno: solo usuarios con sesión Y permiso de edición de casos
  // (admin/sucursal). El formulario público crea clientes vía /api/cuestionario.
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!puedeEditarCasos(session.role)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "clientes-post",
    ip,
    limits: [
      { max: 10, windowSec: 60 },     // 10 / min
      { max: 60, windowSec: 3600 },   // 60 / hora
    ],
  });
  if (!rl.ok) {
    return NextResponse.json(
      { error: rl.message },
      {
        status: 429,
        headers: rl.retryAfterSec
          ? { "Retry-After": String(rl.retryAfterSec) }
          : undefined,
      }
    );
  }

  try {
    const body = await request.json();
    const nombre = safeString(body.nombre, MAX_NOMBRE_LEN);
    const documento = safeString(body.documento, MAX_DOCUMENTO_LEN);
    const telefono = safeString(body.telefono, MAX_TELEFONO_LEN);
    const email = safeString(body.email, MAX_EMAIL_LEN);

    if (!nombre || !documento) {
      return NextResponse.json(
        { error: "El nombre y DNI/RUC son obligatorios." },
        { status: 400 }
      );
    }
    if (!isValidDocumento(documento)) {
      return NextResponse.json(
        { error: "Documento (DNI/RUC) inválido." },
        { status: 400 }
      );
    }
    if (telefono && !isValidPhone(telefono)) {
      return NextResponse.json({ error: "Teléfono inválido." }, { status: 400 });
    }
    if (email && !isValidEmail(email)) {
      return NextResponse.json({ error: "Email inválido." }, { status: 400 });
    }

    const documentoNorm = normalizarDocumento(documento);
    const { data, error } = await supabasePublic
      .from("clientes")
      .insert({
        nombre: normalizarTexto(nombre),
        documento: documentoNorm,
        tipo_documento: clasificarTipoDocumento(documentoNorm),
        telefono: telefono?.trim() || null,
        email: email?.trim() || null,
      })
      .select("id")
      .single();

    if (error) {
      if (error.code === "23505") {
        // Documento ya registrado: devolver el cliente existente (idempotente)
        // para que el llamador obtenga un id válido en lugar de fallar con 409.
        // Evita que un caso quede con cliente_id basura cuando se reutiliza un
        // cliente fijo (p.ej. "GRUPO QTC") aún no presente en la lista local.
        const { data: existing } = await supabasePublic
          .from("clientes")
          .select("id")
          .eq("documento", normalizarDocumento(documento))
          .maybeSingle();
        if (existing?.id) {
          return NextResponse.json({ success: true, id: existing.id, existing: true });
        }
        return NextResponse.json(
          { error: `El DNI/RUC ${documento} ya está registrado.` },
          { status: 409 }
        );
      }
      console.error("Error al crear cliente:", error);
      return NextResponse.json(
        { error: "Error al guardar el cliente." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, id: data.id });
  } catch (error) {
    console.error("Error en API clientes POST:", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}

// ─── PUT: Actualizar cliente existente ────────────────────────
export async function PUT(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!puedeEditarCasos(session.role)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "clientes-put",
    ip,
    limits: [
      { max: 20, windowSec: 60 },
      { max: 100, windowSec: 3600 },
    ],
  });
  if (!rl.ok) {
    return NextResponse.json(
      { error: rl.message },
      {
        status: 429,
        headers: rl.retryAfterSec
          ? { "Retry-After": String(rl.retryAfterSec) }
          : undefined,
      }
    );
  }

  try {
    const body = await request.json();
    const { id } = body;

    if (!id || typeof id !== "number" || id <= 0) {
      return NextResponse.json(
        { error: "Se requiere un ID válido del cliente." },
        { status: 400 }
      );
    }

    const nombre = body.nombre !== undefined ? safeString(body.nombre, MAX_NOMBRE_LEN) : undefined;
    const telefono = body.telefono !== undefined ? safeString(body.telefono, MAX_TELEFONO_LEN) : undefined;
    const email = body.email !== undefined ? safeString(body.email, MAX_EMAIL_LEN) : undefined;

    if (telefono && !isValidPhone(telefono)) {
      return NextResponse.json({ error: "Teléfono inválido." }, { status: 400 });
    }
    if (email && !isValidEmail(email)) {
      return NextResponse.json({ error: "Email inválido." }, { status: 400 });
    }

    const updates: Record<string, string | null> = {};
    if (nombre !== undefined) updates.nombre = nombre ? normalizarTexto(nombre) : null;
    if (telefono !== undefined) updates.telefono = telefono || null;
    if (email !== undefined) updates.email = email || null;
    // DNI/RUC no se puede editar

    if (Object.keys(updates).length === 0) {
      return NextResponse.json(
        { error: "No se proporcionaron campos para actualizar." },
        { status: 400 }
      );
    }

    const { error } = await supabasePublic
      .from("clientes")
      .update(updates)
      .eq("id", id);

    if (error) {
      console.error("Error al actualizar cliente:", error);
      return NextResponse.json(
        { error: "Error al actualizar el cliente." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error en API clientes PUT:", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}
