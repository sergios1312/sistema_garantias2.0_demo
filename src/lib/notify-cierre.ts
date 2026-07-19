// ============================================================
// src/lib/notify-cierre.ts — Notificación por correo del cierre de un caso
// SERVER ONLY. Se dispara cada vez que se registra la salida de un caso
// (registrarSalida / forzarCierreCaso). Informa a NOTIFY_CIERRE_EMAIL con los
// datos del cliente, del equipo, las fechas y el tiempo de demora (SLA y
// duración), calculados con la MISMA lógica que el resto del sistema.
//
// Diseño "fail-soft": cualquier error (datos faltantes, SMTP caído) se loguea
// y se traga; NUNCA debe tumbar el cierre del caso.
// ============================================================
import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { transporter, FROM } from "@/lib/mailer";
import { escapeHtml } from "@/lib/security";
import { contarDiasHabiles, diferenciaDiasCalendario } from "@/lib/rtat";

// Destinatario configurable; por defecto el solicitado por el negocio.
const DESTINATARIO_CIERRE =
  process.env.NOTIFY_CIERRE_EMAIL || "carolina.vargas@quetalcompra.com";

// "YYYY-MM-DD" → "DD/MM/YYYY" sin pasar por Date (evita corrimientos de TZ).
function fmtFecha(f: string | null | undefined): string {
  if (!f) return "—";
  const m = String(f).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(f);
}

function fila(etiqueta: string, valor: string): string {
  return `
    <tr>
      <td style="padding:6px 12px;border:1px solid #e2e8f0;background:#f8fafc;font-weight:bold;color:#334155;white-space:nowrap;">${escapeHtml(etiqueta)}</td>
      <td style="padding:6px 12px;border:1px solid #e2e8f0;color:#0f172a;">${valor}</td>
    </tr>`;
}

/**
 * Envía la notificación de cierre del caso `casoId`. No lanza: ante cualquier
 * error devuelve { ok:false } tras loguear. El caso ya debe tener fecha_salida.
 */
export async function notificarCierreCaso(
  casoId: number
): Promise<{ ok: boolean }> {
  try {
    const db = createAdminClient() as any;

    const { data: caso, error } = await db
      .from("casos")
      .select(
        "id, numeracion_caso, numero_caso_dealer, estado_caso, tipo_trabajo, garantia, " +
          "descripcion, descripcion_tecnica, fecha_ingreso, fecha_inicio, fecha_salida, " +
          "cliente, dni, serie, modelo, " +
          "clientes ( nombre, documento, tipo_documento, telefono, email ), " +
          "equipos ( modelo, serie, tipo ), " +
          "sucursales ( nombre_ciudad )"
      )
      .eq("id", casoId)
      .single();

    if (error || !caso) {
      console.error("[notify-cierre] Caso no encontrado:", casoId, error?.message);
      return { ok: false };
    }

    if (!caso.fecha_salida) {
      // Sin fecha de salida no hay cierre que notificar.
      console.warn("[notify-cierre] Caso sin fecha_salida, se omite:", casoId);
      return { ok: false };
    }

    // ── Tiempo de demora (misma lógica que src/lib/casos.ts) ──────────
    // SLA: días hábiles (lun–vie) desde el inicio de trabajo (fecha_inicio, o
    // fecha_ingreso para casos históricos) hasta la salida.
    const inicioSla = caso.fecha_inicio || caso.fecha_ingreso;
    const slaRaw = inicioSla
      ? contarDiasHabiles(inicioSla, caso.fecha_salida)
      : null;
    const sla = slaRaw !== null && slaRaw >= 0 ? slaRaw : null;

    // Duración: días calendario desde la recepción (fecha_ingreso) hasta la salida.
    const durRaw = caso.fecha_ingreso
      ? diferenciaDiasCalendario(caso.fecha_ingreso, caso.fecha_salida)
      : null;
    const duracion = durRaw !== null && durRaw >= 0 ? durRaw : null;

    // ── Datos del cliente (FK clientes, con respaldo en el snapshot textual) ──
    const cli = caso.clientes || null;
    const clienteNombre = cli?.nombre || caso.cliente || "—";
    const documentoNum = cli?.documento || caso.dni || "";
    const documento = documentoNum
      ? `${cli?.tipo_documento ? cli.tipo_documento + " " : ""}${documentoNum}`.trim()
      : "—";
    const telefono = cli?.telefono || "—";
    const email = cli?.email || null;

    // ── Datos del equipo (FK equipos, con respaldo en el snapshot textual) ──
    const eq = caso.equipos || null;
    const equipoModelo = eq?.modelo || caso.modelo || "—";
    const equipoSerie = eq?.serie || caso.serie || "—";
    const equipoTipo = eq?.tipo || "—";

    const sucursal = caso.sucursales?.nombre_ciudad || "Sin sucursal";
    const numeracion = caso.numeracion_caso || String(caso.id);

    const slaTxt =
      sla !== null
        ? `${sla} día(s) hábil(es) <span style="color:#64748b;">(lun–vie)</span>`
        : "No disponible";
    const durTxt =
      duracion !== null ? `${duracion} día(s) calendario` : "No disponible";

    const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;">
    <div style="background:#4f46e5;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;">
      <h2 style="margin:0;font-size:18px;">Reporte de salida registrado</h2>
      <p style="margin:4px 0 0;font-size:13px;opacity:.9;">Caso ${escapeHtml(numeracion)} · ${escapeHtml(sucursal)}</p>
    </div>
    <div style="border:1px solid #e2e8f0;border-top:none;padding:18px 20px;border-radius:0 0 10px 10px;">

      <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.5px;color:#6366f1;">Tiempos</h3>
      <table style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:16px;">
        ${fila("Fecha de ingreso", escapeHtml(fmtFecha(caso.fecha_ingreso)))}
        ${fila("Fecha de salida", escapeHtml(fmtFecha(caso.fecha_salida)))}
        ${fila("Tiempo de demora (SLA)", slaTxt)}
        ${fila("Duración total", durTxt)}
      </table>

      <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.5px;color:#6366f1;">Cliente</h3>
      <table style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:16px;">
        ${fila("Nombre", escapeHtml(clienteNombre))}
        ${fila("Documento", escapeHtml(documento))}
        ${fila("Teléfono", escapeHtml(telefono))}
        ${email ? fila("Correo", escapeHtml(email)) : ""}
      </table>

      <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.5px;color:#6366f1;">Equipo</h3>
      <table style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:16px;">
        ${fila("Modelo", escapeHtml(equipoModelo))}
        ${fila("Serie", escapeHtml(equipoSerie))}
        ${fila("Tipo", escapeHtml(equipoTipo))}
      </table>

      <h3 style="margin:0 0 8px;font-size:13px;text-transform:uppercase;letter-spacing:.5px;color:#6366f1;">Detalles</h3>
      <table style="border-collapse:collapse;width:100%;font-size:13px;">
        ${fila("N° de caso", escapeHtml(numeracion))}
        ${fila("N° caso DealerSysteam", escapeHtml(caso.numero_caso_dealer || "—"))}
        ${fila("Tipo de trabajo", escapeHtml(caso.tipo_trabajo || "—"))}
        ${fila("Garantía", escapeHtml(caso.garantia || "—"))}
        ${fila("Estado del caso", escapeHtml(caso.estado_caso || "—"))}
        ${fila("Descripción", escapeHtml(caso.descripcion || "—"))}
        ${fila("Detalle de trabajo", escapeHtml(caso.descripcion_tecnica || "—"))}
      </table>

      <p style="margin:18px 0 0;font-size:11px;color:#94a3b8;">
        Correo automático del Sistema de Garantías QTC. SLA en días hábiles (lunes a viernes); duración en días calendario.
      </p>
    </div>
  </div>`;

    await transporter.sendMail({
      from: FROM,
      to: DESTINATARIO_CIERRE,
      cc: "sergio.araujo@quetalcompra.com",
      subject: `[Garantías QTC] Salida registrada · Caso ${numeracion} · ${sucursal}`,
      html,
    });

    return { ok: true };
  } catch (err) {
    console.error("[notify-cierre] Error enviando notificación de cierre:", err);
    return { ok: false };
  }
}
