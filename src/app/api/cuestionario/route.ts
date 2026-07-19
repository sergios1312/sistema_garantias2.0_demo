import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { randomInt } from "crypto";

// ─── Configuración del segmento de ruta ────────────────────
export const maxDuration = 60;
export const dynamic = "force-dynamic";

import type { CloudinaryUploadResult } from "@/lib/cloudinary";
import { checkRateLimit } from "@/lib/rate-limit";
import { normalizarTexto } from "@/utils/normalizers";
import { clasificarTipoDocumento } from "@/lib/utils";
import {
  getClientIp,
  safeString,
  isValidEmail,
  isValidPhone,
  isValidDocumento,
  MAX_DESCRIPCION_LEN,
  MAX_ADICIONALES_LEN,
  MAX_NOMBRE_LEN,
  MAX_DOCUMENTO_LEN,
  MAX_TELEFONO_LEN,
  MAX_EMAIL_LEN,
  MAX_SERIE_LEN,
  MAX_MODELO_LEN,
  MAX_TIPO_LEN,
} from "@/lib/security";

// ============================================================
// POST /api/cuestionario
// Endpoint público que recibe el cuestionario de garantías.
//
// ARQUITECTURA ACTUALIZADA:
//   Los archivos ya NO pasan por este endpoint. Se suben
//   directamente desde el navegador a Cloudinary usando firmas
//   generadas por /api/cuestionario/sign-upload.
//   Este endpoint solo recibe JSON con los datos del formulario
//   y las URLs de los archivos ya subidos.
//
// Capas de protección aplicadas:
//   1. Rate-limit por IP (3 / 10 min y 15 / día)
//   2. Honeypot anti-bot
//   3. Validación estricta de campos y tipos
//   4. Validación de URLs de Cloudinary
// ============================================================

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Código de seguimiento de 6 caracteres, sin caracteres ambiguos (0/O, 1/I/L).
const ALFABETO_CODIGO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function generarCodigoSeguimiento(): string {
  let s = "";
  for (let i = 0; i < 6; i++) s += ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)];
  return s;
}

// ── Validación de archivos subidos a Cloudinary ──────────────
// El cliente sube directo a Cloudinary y aquí solo llegan las URLs.
// Antes se aceptaba cualquier URL que contuviera "cloudinary" (débil:
// "https://atacante.com/?x=cloudinary" pasaba). Ahora se valida host
// exacto, ruta de Cloudinary, tipo y un tope de tamaño por archivo.
const CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || "";
const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB (margen sobre el límite del cliente)

function esUrlCloudinary(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (u.hostname !== "res.cloudinary.com") return false;
    if (CLOUD_NAME && !u.pathname.startsWith(`/${CLOUD_NAME}/`)) return false;
    return /\/(image|video|raw)\/upload\//.test(u.pathname);
  } catch {
    return false;
  }
}

function sanitizarArchivoSubido(f: unknown): CloudinaryUploadResult | null {
  if (!f || typeof f !== "object") return null;
  const o = f as Record<string, unknown>;

  if (typeof o.url !== "string" || !esUrlCloudinary(o.url)) return null;

  if (o.tipo !== "image" && o.tipo !== "video" && o.tipo !== "raw") return null;
  const tipo = o.tipo as "image" | "video" | "raw";

  const tamaño = Number(o.tamaño_bytes);
  if (!Number.isFinite(tamaño) || tamaño < 0 || tamaño > MAX_FILE_BYTES) return null;

  return {
    url: o.url,
    public_id: safeString(o.public_id, 300, "") ?? "",
    tipo,
    nombre_original: safeString(o.nombre_original, 300, "") ?? "",
    tamaño_bytes: tamaño,
    formato: safeString(o.formato, 20, "") ?? "",
  };
}

export async function POST(request: NextRequest) {
  // ── 1. Rate-limit por IP ───────────────────────────
  const ip = getClientIp(request);
  const rl = await checkRateLimit({
    endpoint: "cuestionario",
    ip,
    limits: [
      { max: 3, windowSec: 600 },     // 3 envíos por 10 min
      { max: 15, windowSec: 86400 },  // 15 envíos por día
    ],
    record: false,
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

    // ── 2. Honeypot ────────────────────────────────────
    if (body.website && String(body.website).trim()) {
      return NextResponse.json({ success: true, id: null });
    }

    // ── 3. Extraer y sanitizar campos ──────────────────
    const sucursal_id = body.sucursal_id as string | null;
    const cliente_id = body.cliente_id as string | null;
    const equipo_id = body.equipo_id as string | null;
    const fecha_evento_raw = body.fecha_evento as string | null;
    const descripcion_raw = body.descripcion as string | null;
    const adicionales_raw = body.adicionales as string | null;

    const descripcion = safeString(descripcion_raw, MAX_DESCRIPCION_LEN);
    const adicionales = safeString(adicionales_raw, MAX_ADICIONALES_LEN);
    const link_videos = safeString(body.link_videos as string | null, 1000);
    const fecha_evento = safeString(fecha_evento_raw, 10);

    if (!fecha_evento || !descripcion) {
      return NextResponse.json(
        { error: "La fecha del evento y la descripción son obligatorios." },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha_evento)) {
      return NextResponse.json(
        { error: "Formato de fecha inválido." },
        { status: 400 }
      );
    }

    if (!sucursal_id) {
      return NextResponse.json(
        { error: "La sucursal es obligatoria." },
        { status: 400 }
      );
    }
    const sucursalIdNum = parseInt(sucursal_id, 10);
    if (Number.isNaN(sucursalIdNum) || sucursalIdNum <= 0) {
      return NextResponse.json(
        { error: "Sucursal inválida." },
        { status: 400 }
      );
    }

    // ── 4. Validar archivos (URLs de Cloudinary) ───────
    const facturas: CloudinaryUploadResult[] = Array.isArray(body.facturas)
      ? body.facturas.map(sanitizarArchivoSubido).filter((f: CloudinaryUploadResult | null): f is CloudinaryUploadResult => f !== null)
      : [];
    const evidencias: CloudinaryUploadResult[] = Array.isArray(body.evidencias)
      ? body.evidencias.map(sanitizarArchivoSubido).filter((f: CloudinaryUploadResult | null): f is CloudinaryUploadResult => f !== null)
      : [];

    if (facturas.length > 2) {
      return NextResponse.json(
        { error: "Máximo 2 facturas permitidas." },
        { status: 400 }
      );
    }
    if (evidencias.length > 5) {
      return NextResponse.json(
        { error: "Máximo 5 evidencias permitidas." },
        { status: 400 }
      );
    }

    // ── 5. Validar/parsear cliente y equipo nuevos ─────
    let nuevoCliente:
      | { nombre: string; documento: string; telefono: string | null; email: string | null; tipo_documento: string }
      | null = null;

    if (body.nuevo_cliente) {
      const nc = body.nuevo_cliente;
      const nombre = safeString(nc.nombre, MAX_NOMBRE_LEN);
      const documento = safeString(nc.documento, MAX_DOCUMENTO_LEN);
      if (!nombre || !documento) {
        return NextResponse.json(
          { error: "Nombre y documento son obligatorios para nuevos clientes." },
          { status: 400 }
        );
      }
      if (!isValidDocumento(documento)) {
        return NextResponse.json(
          { error: "Documento (DNI/RUC) inválido." },
          { status: 400 }
        );
      }
      const telefono = safeString(nc.telefono, MAX_TELEFONO_LEN);
      if (telefono && !isValidPhone(telefono)) {
        return NextResponse.json(
          { error: "Teléfono inválido." },
          { status: 400 }
        );
      }
      const email = safeString(nc.email, MAX_EMAIL_LEN);
      if (email && !isValidEmail(email)) {
        return NextResponse.json(
          { error: "Email inválido." },
          { status: 400 }
        );
      }
      nuevoCliente = { nombre, documento, telefono, email, tipo_documento: clasificarTipoDocumento(documento) };
    }

    let nuevoEquipo:
      | { serie: string; modelo: string | null; tipo: string | null }
      | null = null;

    if (body.nuevo_equipo) {
      const ne = body.nuevo_equipo;
      const serie = safeString(ne.serie, MAX_SERIE_LEN);
      if (!serie) {
        return NextResponse.json(
          { error: "La serie es obligatoria para nuevos equipos." },
          { status: 400 }
        );
      }
      nuevoEquipo = {
        // La serie SIEMPRE en MAYÚSCULAS (consistente con /api/equipos y el dashboard).
        serie: normalizarTexto(serie),
        modelo: safeString(ne.modelo, MAX_MODELO_LEN),
        tipo: safeString(ne.tipo, MAX_TIPO_LEN),
      };
    }

    // ── 6. Insertar cliente / equipo / respuesta ───────
    let finalClienteId: number | null = cliente_id ? parseInt(cliente_id, 10) : null;
    let finalEquipoId: number | null = equipo_id ? parseInt(equipo_id, 10) : null;
    if (finalClienteId !== null && (Number.isNaN(finalClienteId) || finalClienteId <= 0)) {
      finalClienteId = null;
    }
    if (finalEquipoId !== null && (Number.isNaN(finalEquipoId) || finalEquipoId <= 0)) {
      finalEquipoId = null;
    }

    // Los ids vienen del cuerpo (endpoint PÚBLICO) y NO son de confianza: validar
    // que correspondan a una fila real. Si no existen, se descartan (evita errores
    // de FK y atribuir la respuesta a un id inexistente provisto por el cliente).
    if (finalClienteId) {
      const { data: existe } = await supabase
        .from("clientes").select("id").eq("id", finalClienteId).maybeSingle();
      if (!existe) finalClienteId = null;
    }
    if (finalEquipoId) {
      const { data: existe } = await supabase
        .from("equipos").select("id").eq("id", finalEquipoId).maybeSingle();
      if (!existe) finalEquipoId = null;
    }

    // ¿Se creó un registro NUEVO en esta solicitud? Solo entonces es legítimo
    // crear automáticamente el vínculo cliente-equipo (ver guard más abajo).
    let clienteCreadoAqui = false;
    let equipoCreadoAqui = false;

    if (!finalClienteId && nuevoCliente) {
      try {
        const { data: clienteInsert, error: clienteErr } = await supabase
          .from("clientes")
          .insert(nuevoCliente)
          .select("id")
          .single();
        if (clienteErr && clienteErr.code !== "23505") throw clienteErr;
        if (clienteInsert) {
          finalClienteId = clienteInsert.id;
          clienteCreadoAqui = true;
        } else if (clienteErr?.code === "23505") {
          // El documento ya existe: vincular al cliente EXISTENTE en vez de
          // guardar la respuesta sin cliente_id (antes quedaba desvinculada).
          const { data: existente } = await supabase
            .from("clientes")
            .select("id")
            .eq("documento", nuevoCliente.documento)
            .maybeSingle();
          if (existente) finalClienteId = existente.id;
        }
      } catch (err) {
        console.error("Error creando cliente:", err);
      }
    }

    if (!finalEquipoId && nuevoEquipo) {
      try {
        const { data: eqInsert, error: eqErr } = await supabase
          .from("equipos")
          .insert(nuevoEquipo)
          .select("id")
          .single();
        if (eqErr && eqErr.code !== "23505") throw eqErr;
        if (eqInsert) {
          finalEquipoId = eqInsert.id;
          equipoCreadoAqui = true;
        } else if (eqErr?.code === "23505") {
          // La serie ya existe: vincular al equipo EXISTENTE.
          const { data: existente } = await supabase
            .from("equipos")
            .select("id")
            .eq("serie", nuevoEquipo.serie)
            .maybeSingle();
          if (existente) finalEquipoId = existente.id;
        }
      } catch (err) {
        console.error("Error creando equipo:", err);
      }
    }

    // Vínculo cliente-equipo: SOLO si en esta solicitud se creó un cliente o un
    // equipo NUEVO. Antes se insertaba para cualquier par cliente_id+equipo_id del
    // cuerpo, permitiendo a un anónimo añadir un equipo arbitrario al perfil de un
    // cliente ajeno (los ids no prueban pertenencia). Para registros ya existentes
    // el vínculo legítimo ya existe o lo gestiona el personal en el dashboard.
    if (finalClienteId && finalEquipoId && (clienteCreadoAqui || equipoCreadoAqui)) {
      // Best-effort. Un fallo aquí (p. ej. el par ya existe) no debe abortar el
      // envío del cuestionario.
      try {
        const { error: ceErr } = await supabase
          .from("clientes_equipos")
          .insert({ cliente_id: finalClienteId, equipo_id: finalEquipoId });
        if (ceErr && ceErr.code !== "23505") {
          console.error("Error vinculando cliente-equipo (no crítico):", ceErr);
        }
      } catch (e) {
        console.error("Excepción vinculando cliente-equipo (no crítico):", e);
      }
    }

    const baseRespuesta = {
      sucursal_id: sucursalIdNum,
      cliente_id: finalClienteId,
      equipo_id: finalEquipoId,
      fecha_evento,
      descripcion,
      adicionales: adicionales || null,
      link_videos: link_videos || null,
      facturas,
      evidencias,
      metadata: {
        user_agent: request.headers.get("user-agent") || "unknown",
        ip,
        timestamp: new Date().toISOString(),
      },
    };

    // Inserta con un código de seguimiento único. Reintenta si colisiona (23505).
    // Defensivo: si la columna aún no existe en BD (42703, SQL no aplicado),
    // inserta SIN código para no romper el envío del formulario.
    let data: { id: number } | null = null;
    let error: { message: string; code?: string } | null = null;
    let codigoSeguimiento = "";
    for (let intento = 0; intento < 4; intento++) {
      codigoSeguimiento = generarCodigoSeguimiento();
      const res = await supabase
        .from("respuestas_cuestionario")
        .insert({ ...baseRespuesta, codigo_seguimiento: codigoSeguimiento })
        .select("id")
        .single();
      if (!res.error) { data = res.data; error = null; break; }
      if (res.error.code === "23505") { error = res.error; continue; }
      if (res.error.code === "42703") {
        const res2 = await supabase
          .from("respuestas_cuestionario")
          .insert(baseRespuesta)
          .select("id")
          .single();
        data = res2.data; error = res2.error; codigoSeguimiento = "";
        break;
      }
      error = res.error; break;
    }

    if (error || !data) {
      // Los detalles (mensaje/código de Postgres) solo van al log del servidor:
      // exponerlos en un endpoint público filtra estructura interna de la BD.
      console.error("Error al insertar respuesta:", error ?? "data nulo sin error");
      return NextResponse.json(
        { error: "Error al guardar la respuesta. Intente nuevamente." },
        { status: 500 }
      );
    }

    // ── 7. Registrar el envío exitoso en el rate-limit ─
    // El cuestionario YA está guardado. Este registro es best-effort:
    // un fallo aquí jamás debe convertir el envío exitoso en un 500.
    try {
      await checkRateLimit({
        endpoint: "cuestionario",
        ip,
        limits: [{ max: 99999, windowSec: 86400 }],
        record: true,
      });
    } catch (e) {
      console.error("Error registrando rate-limit post-envío (no crítico):", e);
    }

    return NextResponse.json({
      success: true,
      mensaje: "Respuesta enviada exitosamente.",
      id: data?.id,
      codigo_seguimiento: codigoSeguimiento || null,
    });
  } catch (error) {
    console.error("Error en API cuestionario:", error);
    return NextResponse.json(
      { error: "Error interno del servidor. Intente nuevamente." },
      { status: 500 }
    );
  }
}
