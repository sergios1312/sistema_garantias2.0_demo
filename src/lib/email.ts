// ============================================================
// src/lib/email.ts — Motor de envío de correos (Nodemailer SMTP)
// SERVER ONLY — usa credenciales de .env.local
// ============================================================
import "server-only";
import type { ItemCarrito } from "@/types/database.types";
import {
  agruparPorSucursal,
  resolverReceptorPedido,
  generarCuerpoEmailHTML,
  getTransferType
} from "@/lib/transferencias";
import { SUCURSALES_DATA } from "@/lib/constants";
import { transporter, FROM } from "@/lib/mailer";
import { escapeHtml } from "@/lib/security";

// Correo del administrador principal (Sergio) — destino en modo prueba
const ADMIN_EMAIL =
  SUCURSALES_DATA.find((s) => s.usuario === "admin")?.correo ??
  (process.env.EMAIL_USER as string);

/**
 * Normaliza una lista de correos:
 *  - filtra null/vacíos
 *  - trim + lowercase para comparar
 *  - elimina duplicados (Fernando aparecía 2 veces en transferencias)
 * Mantiene el ORDEN de la primera aparición.
 */
function dedupeEmails(emails: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of emails) {
    if (!e) continue;
    const limpio = e.trim();
    if (!limpio) continue;
    const key = limpio.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(limpio);
  }
  return out;
}

/**
 * Elimina del CC cualquier correo que ya esté en el TO,
 * evitando que el mismo destinatario reciba dos copias.
 * Útil cuando `to` es una lista "a, b" combinada.
 */
function filtrarCcContraTo(to: string, cc: string[]): string[] {
  const toSet = new Set(
    to.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean)
  );
  return cc.filter((e) => !toSet.has(e.trim().toLowerCase()));
}

/**
 * enviarNotificacionPedido()
 *
 * Implementa el motor inteligente de correos descrito en la spec:
 * 1. Agrupa los ítems del carrito por sucursal_destino (batching)
 * 2. Para cada grupo → resuelve TO + CC con resolverReceptorPedido()
 * 3. Si modoPrueba=true → redirige TODO solo a ADMIN_EMAIL
 * 4. Genera el HTML del email y lo envía
 * 5. Errores de email son silenciados (NO bloquean el pedido)
 */
export async function enviarNotificacionPedido(
  solicitante: string,
  sedeDestinoFisico: string,
  carrito: ItemCarrito[],
  esSinStock: boolean,
  modoPrueba: boolean = false
): Promise<void> {
  try {
    const grupos = agruparPorSucursal(carrito);

    const envios = [...grupos.entries()].map(async ([destino, items]) => {
      const { to, cc } = resolverReceptorPedido(destino || null, sedeDestinoFisico, modoPrueba);

      // Override táctico: modo prueba → solo al admin
      const toFinal = modoPrueba ? ADMIN_EMAIL : to;
      // Dedupe + filtrar contra TO para que nadie reciba dos copias
      const ccFinal = modoPrueba
        ? []
        : filtrarCcContraTo(toFinal, dedupeEmails(cc));

      const grupoEsSinStock = esSinStock || !destino;
      const html = generarCuerpoEmailHTML(
        sedeDestinoFisico.charAt(0).toUpperCase() + sedeDestinoFisico.slice(1),
        destino || null,
        items,
        grupoEsSinStock,
        modoPrueba ? { to, cc } : null
      );

      const asunto = modoPrueba
        ? `[PRUEBA] Envío de repuestos — ${destino || "Sin Stock"} → ${sedeDestinoFisico} (${items.length} ítems)`
        : `📦 Envío de repuestos — ${destino || "Sin Stock"} → ${sedeDestinoFisico} (${items.length} ítems)`;

      await transporter.sendMail({
        from: FROM,
        to: toFinal,
        cc: ccFinal.length > 0 ? ccFinal.join(", ") : undefined,
        subject: asunto,
        html,
      });

      if (modoPrueba) {
        console.log(
          `[EMAIL PRUEBA] Destino real: ${to} → redirigido a ${ADMIN_EMAIL} | ${items.length} ítems para "${destino || "Sin Stock"}"`
        );
      }
    });

    // allSettled nunca rechaza: inspeccionar los resultados para que un fallo
    // de envío quede al menos LOGUEADO (antes se tragaba en silencio).
    const resultados = await Promise.allSettled(envios);
    for (const r of resultados) {
      if (r.status === "rejected") {
        console.error("[EMAIL ERROR] Falló un envío de notificación de pedido:", r.reason);
      }
    }
  } catch (err) {
    // El error de email nunca bloquea el flujo del pedido
    console.error("[EMAIL ERROR]", err);
  }
}

// ─── Correo de credenciales de acceso (alta de usuario) ───────
// Enviado desde el Maestro de Usuarios cuando el admin da de alta una cuenta.
// El login es por CORREO + contraseña temporal (el usuario la cambia luego
// desde el módulo "Cuenta"). Devuelve true si el correo salió, false si falló
// (el llamador decide mostrar la contraseña en pantalla como respaldo).
const ROLE_LABEL: Record<string, string> = {
  admin: "administrador",
  tecnico: "técnico",
  almacenero: "encargado de almacén",
  comercial: "usuario comercial (solo lectura)",
  subdealer: "subdealer",
};

export async function enviarCredencialesUsuario(datos: {
  email: string;
  nombre: string;
  password: string;
  role: string;
  ciudad?: string | null;
}): Promise<boolean> {
  const WEB_URL =
    process.env.WEB_URL || process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || "";
  const nombreCorto = escapeHtml((datos.nombre || "").split(" ")[0] || datos.nombre || "");
  const rol = ROLE_LABEL[datos.role] ?? escapeHtml(datos.role);
  const sede =
    datos.role === "tecnico" && datos.ciudad ? ` de la sucursal ${escapeHtml(datos.ciudad)}` : "";
  const boton = WEB_URL
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(WEB_URL)}" style="background:#059669;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">Ingresar al sistema</a></p>`
    : "";

  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:520px;margin:0 auto;line-height:1.5;">
    <h2 style="color:#059669;margin-bottom:8px;">Bienvenido(a) al Sistema de Garantías QTC</h2>
    <p>Hola ${nombreCorto},</p>
    <p>Se ha creado tu acceso como <b>${rol}${sede}</b>. El ingreso es con tu
       <b>correo electrónico</b> y una <b>contraseña temporal</b>:</p>
    <table style="border-collapse:collapse;margin:16px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
      <tr><td style="padding:10px 16px;color:#64748b;">Usuario (correo):</td><td style="padding:10px 16px;font-weight:bold;">${escapeHtml(datos.email)}</td></tr>
      <tr><td style="padding:10px 16px;color:#64748b;border-top:1px solid #e2e8f0;">Contraseña:</td><td style="padding:10px 16px;font-weight:bold;border-top:1px solid #e2e8f0;font-family:monospace;">${escapeHtml(datos.password)}</td></tr>
    </table>
    <p>Por seguridad, cambia tu contraseña al ingresar desde el módulo <b>“Cuenta”</b>.</p>
    ${boton}
    <p style="color:#94a3b8;font-size:12px;margin-top:24px;">Estas credenciales son personales: no las compartas. Si no esperabas este correo, ignóralo o contáctanos.</p>
  </div>`;

  const text = [
    `Hola ${(datos.nombre || "").split(" ")[0] || datos.nombre || ""},`,
    "",
    `Se ha creado tu acceso como ${ROLE_LABEL[datos.role] ?? datos.role}${
      datos.role === "tecnico" && datos.ciudad ? ` de la sucursal ${datos.ciudad}` : ""
    } en el Sistema de Garantías QTC.`,
    "El ingreso es con tu correo electrónico y una contraseña temporal:",
    "",
    `  Usuario (correo): ${datos.email}`,
    `  Contraseña: ${datos.password}`,
    "",
    'Por seguridad, cambia tu contraseña al ingresar desde el módulo "Cuenta".',
    WEB_URL ? `\nIngresar: ${WEB_URL}` : "",
    "",
    "Estas credenciales son personales: no las compartas.",
  ].join("\n");

  try {
    await transporter.sendMail({
      from: FROM,
      to: datos.email,
      subject: "Acceso al Sistema de Garantías QTC",
      text,
      html,
    });
    return true;
  } catch (err) {
    console.error("[EMAIL ERROR] Credenciales de usuario:", err);
    return false;
  }
}

export async function enviarCorreoTransferencia(datos: {
  sucursalDestino: string;
  identifier: string;
  bultos: string;
  empresa: string;
  ordenVenta: string;
  factura: string;
  pdfFileName: string;
  replyToMessageId?: string | null;
}) {
  const { to, cc: ccOriginal } = resolverReceptorPedido("Lima", datos.sucursalDestino, false);

  // ccOriginal ya incluye [JESUS, SERGIO, FERNANDO]. Agregamos Edson y volvemos
  // a pasar Fernando explícitamente por trazabilidad; el dedupe se encarga de
  // que cada destinatario aparezca UNA sola vez. Esto soluciona el bug donde
  // Fernando llegaba duplicado en cada transferencia.
  const cc = filtrarCcContraTo(
    to,
    dedupeEmails([
      ...ccOriginal,
      "edson.quispe@quetalcompra.com",
      "fernando.chung@quetalcompra.com",
    ])
  );

  let asunto = `Envío a ${datos.sucursalDestino || 'Varias'} - ${datos.identifier}`;
  if (datos.replyToMessageId) {
    asunto = `Re: ${asunto}`;
  }
  
  const pdfUrl = datos.pdfFileName
      ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/transferencias_pdfs/${datos.pdfFileName}${datos.pdfFileName.endsWith('.pdf') ? '' : '.pdf'}`
      : undefined;

  const tipo = getTransferType(datos.sucursalDestino);
  const isNormal = tipo === "Transferencia";

  const html = `
    <div style="font-family: sans-serif; color: #333;">
      <p>Estimados,</p>
      <p>Se ha procedido con el despacho de la transferencia con destino a <b>${escapeHtml(datos.sucursalDestino || 'Varias')}</b>.</p>
      
      <p><b>Detalles del Envío:</b></p>
      <ul>
        <li><b>Empresa de Transportes:</b> ${escapeHtml(datos.empresa || "No especificado")}</li>
        <li><b>Cantidad de Bultos:</b> ${escapeHtml(datos.bultos || "No especificado")}</li>
        ${!isNormal ? `
        <li><b>Número de Orden de Venta:</b> ${escapeHtml(datos.ordenVenta || "No especificado")}</li>
        <li><b>Código de Factura:</b> ${escapeHtml(datos.factura || "No especificado")}</li>
        ` : ''}
      </ul>
      
      ${pdfUrl ? `<p>Se ha adjuntado el documento PDF con el comprobante de despacho.</p>` : ''}
    </div>
  `;

  let attachmentContent: Buffer | undefined = undefined;
  if (pdfUrl) {
    try {
      // Timeout: el fetch global de Node (undici) no tiene límite de tiempo
      // total, así que un Supabase Storage lento/colgado dejaría la promesa
      // pendiente y bloquearía la acción de despacho que await-ea este envío.
      // Ante AbortError el catch degrada a enviar el correo SIN adjunto.
      const res = await fetch(pdfUrl, { signal: AbortSignal.timeout(8000) });
      if (res.ok) {
        const arrayBuffer = await res.arrayBuffer();
        attachmentContent = Buffer.from(arrayBuffer);
      } else {
        console.warn(`[EMAIL WARNING] PDF no encontrado o error en Supabase: ${pdfUrl} (Status: ${res.status})`);
      }
    } catch (err) {
      console.warn(`[EMAIL WARNING] Error descargando PDF para adjuntar:`, err);
    }
  }

  try {
    const info = await transporter.sendMail({
      from: FROM,
      to,
      cc: cc.length > 0 ? cc.join(", ") : undefined,
      subject: asunto,
      html,
      attachments: attachmentContent ? [
        {
          filename: datos.pdfFileName.endsWith('.pdf') ? datos.pdfFileName : `${datos.pdfFileName}.pdf`,
          content: attachmentContent,
        }
      ] : [],
      inReplyTo: datos.replyToMessageId || undefined,
      references: datos.replyToMessageId ? [datos.replyToMessageId] : undefined,
    });
    console.log(`[EMAIL TRANSFERENCIA] Enviado a ${to} (CC: ${cc.join(", ")}) para transferencia ${datos.identifier}`);
    return { messageId: info.messageId };
  } catch (err) {
    console.error("[EMAIL ERROR] Transferencia:", err);
    return { messageId: null };
  }
}
