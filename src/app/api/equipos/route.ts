import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { normalizarTexto } from "@/utils/normalizers";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSession } from "@/lib/auth";
import { puedeEditarCasos } from "@/lib/permisos";
import {
  getClientIp,
  safeString,
  MAX_SERIE_LEN,
  MAX_MODELO_LEN,
  MAX_TIPO_LEN,
} from "@/lib/security";

// ============================================================
// /api/equipos
// POST: Crear equipo nuevo + vincular a cliente (si se provee)
// PUT:  Actualizar equipo existente
// Endpoints públicos: rate-limit por IP + validaciones.
// ============================================================

// Usa service-role: las tablas `equipos` / `clientes_equipos` tienen RLS
// cerrado (la anon key no tiene acceso). La protección de este endpoint
// público es el rate-limit + las validaciones. NUNCA exponer esta key al cliente.
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } }
);

// ─── POST: Crear equipo ───────────────────────────────────────
export async function POST(request: NextRequest) {
  // Endpoint interno: solo usuarios con sesión Y permiso de edición de casos.
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!puedeEditarCasos(session.role)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "equipos-post",
    ip,
    limits: [
      { max: 10, windowSec: 60 },
      { max: 60, windowSec: 3600 },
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
    const serie = safeString(body.serie, MAX_SERIE_LEN);
    const modelo = body.modelo !== undefined ? safeString(body.modelo, MAX_MODELO_LEN) : undefined;
    const tipo = body.tipo !== undefined ? safeString(body.tipo, MAX_TIPO_LEN) : undefined;
    const cliente_id = typeof body.cliente_id === "number" ? body.cliente_id : null;

    if (!serie) {
      return NextResponse.json(
        { error: "La serie del equipo es obligatoria." },
        { status: 400 }
      );
    }

    const normalizedSerie = normalizarTexto(serie);

    // Verificar si ya existe un equipo con esa serie
    const { data: existente } = await supabase
      .from("equipos")
      .select("id")
      .eq("serie", normalizedSerie)
      .maybeSingle();

    let equipoId: number;

    if (existente) {
      // Equipo ya existe, actualizar si hay datos nuevos
      equipoId = existente.id;
      const updates: Record<string, string | null> = {};
      if (modelo !== undefined) updates.modelo = modelo ? normalizarTexto(modelo) : null;
      if (tipo !== undefined) updates.tipo = tipo ? normalizarTexto(tipo) : null;

      if (Object.keys(updates).length > 0) {
        await supabase.from("equipos").update(updates).eq("id", equipoId);
      }
    } else {
      // Crear equipo nuevo
      const { data, error } = await supabase
        .from("equipos")
        .insert({
          serie: normalizedSerie,
          modelo: modelo ? normalizarTexto(modelo) : null,
          tipo: tipo ? normalizarTexto(tipo) : null,
        })
        .select("id")
        .single();

      if (error) {
        console.error("Error al crear equipo:", error);
        return NextResponse.json(
          { error: "Error al guardar el equipo." },
          { status: 500 }
        );
      }
      equipoId = data.id;
    }

    // Vincular a cliente si se proporcionó
    if (cliente_id && cliente_id > 0) {
      await supabase
        .from("clientes_equipos")
        .upsert(
          { cliente_id, equipo_id: equipoId },
          { onConflict: "cliente_id,equipo_id" }
        );
    }

    return NextResponse.json({ success: true, id: equipoId });
  } catch (error) {
    console.error("Error en API equipos POST:", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}

// ─── PUT: Actualizar equipo existente ─────────────────────────
export async function PUT(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });
  if (!puedeEditarCasos(session.role)) return NextResponse.json({ error: "No autorizado." }, { status: 403 });

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "equipos-put",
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
    const id = typeof body.id === "number" ? body.id : null;
    const modelo = body.modelo !== undefined ? safeString(body.modelo, MAX_MODELO_LEN) : undefined;
    const tipo = body.tipo !== undefined ? safeString(body.tipo, MAX_TIPO_LEN) : undefined;
    const serie = body.serie !== undefined ? safeString(body.serie, MAX_SERIE_LEN) : undefined;
    const cliente_id = typeof body.cliente_id === "number" ? body.cliente_id : null;

    if (!id || id <= 0) {
      return NextResponse.json(
        { error: "Se requiere un ID válido del equipo." },
        { status: 400 }
      );
    }

    const updates: Record<string, string | null> = {};
    if (modelo !== undefined) updates.modelo = modelo ? normalizarTexto(modelo) : null;
    if (tipo   !== undefined) updates.tipo   = tipo   ? normalizarTexto(tipo)   : null;
    if (serie  !== undefined) updates.serie  = serie  ? normalizarTexto(serie)  : null;

    if (Object.keys(updates).length > 0) {
      const { error } = await supabase
        .from("equipos")
        .update(updates)
        .eq("id", id);

      if (error) {
        // 23505 = violación de unique constraint sobre `serie`
        if (error.code === "23505") {
          return NextResponse.json(
            { error: "Ya existe otro equipo con esa serie." },
            { status: 409 }
          );
        }
        console.error("Error al actualizar equipo:", error);
        return NextResponse.json(
          { error: "Error al actualizar el equipo." },
          { status: 500 }
        );
      }
    }

    // Vincular a cliente si se proporcionó
    if (cliente_id && cliente_id > 0) {
      await supabase
        .from("clientes_equipos")
        .upsert(
          { cliente_id, equipo_id: id },
          { onConflict: "cliente_id,equipo_id" }
        );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error en API equipos PUT:", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}

// ─── GET: Obtener equipos de un cliente ───────────────────────
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "No autorizado." }, { status: 401 });

  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "equipos-get",
    ip,
    limits: [
      { max: 60, windowSec: 60 },     // 60 / min (lectura, más permisivo)
      { max: 600, windowSec: 3600 },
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
    const clienteId = request.nextUrl.searchParams.get("cliente_id");

    if (!clienteId) {
      return NextResponse.json(
        { error: "Se requiere cliente_id." },
        { status: 400 }
      );
    }
    const clienteIdNum = parseInt(clienteId, 10);
    if (Number.isNaN(clienteIdNum) || clienteIdNum <= 0) {
      return NextResponse.json(
        { error: "cliente_id inválido." },
        { status: 400 }
      );
    }

    const { data, error } = await supabase
      .from("clientes_equipos")
      .select("equipo_id")
      .eq("cliente_id", clienteIdNum);

    if (error) {
      console.error("Error al obtener equipos del cliente:", error);
      return NextResponse.json(
        { error: "Error al consultar equipos." },
        { status: 500 }
      );
    }

    const ids = (data ?? []).map((row: any) => row.equipo_id);
    return NextResponse.json({ equipoIds: ids });
  } catch (error) {
    console.error("Error en API equipos GET:", error);
    return NextResponse.json(
      { error: "Error interno del servidor." },
      { status: 500 }
    );
  }
}
