import "server-only";
import exceljs from "exceljs";
import { SUCURSALES_DATA, SUCURSALES_MAESTRAS } from "@/lib/constants";
import { createAdminClient } from "@/utils/supabase/admin";
import { transporter, FROM } from "@/lib/mailer";
import { fechaHoyLima } from "@/lib/timezone";
import { normalizarTexto } from "@/utils/normalizers";
import { escapeHtml } from "@/lib/security";
import type { Caso } from "@/types/casos.types";

// Re-export para que los consumidores del módulo (cron route) puedan
// seguir importándola desde aquí sin tocar las imports.
export { SUCURSALES_MAESTRAS };

const ADMIN_EMAIL_SERGIO   = SUCURSALES_DATA.find(s => s.usuario === "admin")?.correo ?? process.env.EMAIL_USER;
const ADMIN_EMAIL_JESUS    = SUCURSALES_DATA.find(s => s.usuario === "admin_oficina")?.correo ?? process.env.EMAIL_USER;
const ADMIN_EMAIL_EDWIN    = "edwin.portilla@quetalcompra.com";
const ADMIN_EMAIL_FERNANDO = "fernando.chung@quetalcompra.com";

// Mapa nombre_ciudad(normalizado) → correos de los técnicos VIGENTES de esa
// sede, leídos de la tabla puente `sucursal_tecnicos` (join a usuarios.email).
// Así, al mover un técnico desde el maestro, las notificaciones cambian de
// destinatario al instante. Fallback robusto: si la BD falla, devuelve vacío
// y getDestinatarios cae a un destinatario administrativo.
export async function obtenerCorreosTecnicosVigentes(): Promise<Map<string, string[]>> {
  const mapa = new Map<string, string[]>();
  try {
    const db = createAdminClient() as any;
    const { data, error } = await db
      .from("sucursal_tecnicos")
      .select("sucursales(nombre_ciudad), usuarios(email)");
    if (error) {
      console.error("obtenerCorreosTecnicosVigentes:", error.message);
      return mapa;
    }
    for (const row of (data ?? []) as any[]) {
      const ciudad = row.sucursales?.nombre_ciudad;
      const email = row.usuarios?.email;
      if (!ciudad || !email) continue;
      const key = normalizarTexto(ciudad);
      if (!mapa.has(key)) mapa.set(key, []);
      const arr = mapa.get(key)!;
      if (!arr.includes(email)) arr.push(email);
    }
  } catch (e) {
    console.error("obtenerCorreosTecnicosVigentes (excepción):", e);
  }
  return mapa;
}

export function getDestinatarios(
  sucursal: string,
  modoPrueba: boolean,
  mapaCorreos: Map<string, string[]>
) {
  const tecnicos = mapaCorreos.get(normalizarTexto(sucursal)) ?? [];
  // Si la sede no tiene técnico vigente (p. ej. está sin cubrir), el TO va a
  // Sergio (admin) para que el reporte no quede sin destinatario.
  const correoTecnico = tecnicos.length > 0 ? tecnicos.join(", ") : ADMIN_EMAIL_SERGIO!;
  const to = modoPrueba ? ADMIN_EMAIL_SERGIO! : correoTecnico;
  const cc = modoPrueba
    ? [ADMIN_EMAIL_EDWIN, ADMIN_EMAIL_FERNANDO]
    : [ADMIN_EMAIL_SERGIO!, ADMIN_EMAIL_JESUS!, ADMIN_EMAIL_EDWIN, ADMIN_EMAIL_FERNANDO];
  return { to, cc };
}

/**
 * Calculo de días calendario (incluye día de ingreso + 1)
 */
function calcularDiasCalendario(fechaIngreso: string | null): number {
  if (!fechaIngreso) return 0;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const ingreso = new Date(fechaIngreso);
  ingreso.setHours(0, 0, 0, 0);
  const diffTime = hoy.getTime() - ingreso.getTime();
  return Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
}

// Ya no necesitamos esSucursalMaestra() porque las sucursales vienen en targets

/**
 * Genera un buffer Excel usando exceljs con el styling exacto de la spec
 */
async function generarExcelSucursalBuffer(casos: Caso[]): Promise<Buffer> {
  const workbook = new exceljs.Workbook();
  const worksheet = workbook.addWorksheet("RTAT Duración");

  // Definir columnas (orden estricto)
  worksheet.columns = [
    { header: "Numeración", key: "numeracion", width: 15 },
    { header: "Cliente", key: "cliente", width: 30 },
    { header: "Fecha de ingreso", key: "fechaIngreso", width: 18 },
    { header: "SLA (días hábiles)", key: "sla", width: 18 },
    { header: "Estado", key: "estado", width: 20 },
    { header: "Tipo de Trabajo", key: "tipo", width: 25 },
    { header: "Motivo", key: "motivo", width: 25 },
    { header: "Observaciones", key: "obs", width: 35 },
  ];

  // Insertar título (fila 1) y combinar celdas
  worksheet.spliceRows(1, 0, ["LISTA DE CASOS ABIERTOS - GARANTÍAS"]);
  worksheet.mergeCells("A1:H1");
  const titleCell = worksheet.getCell("A1");
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1A4FA0" } };
  titleCell.font = { color: { argb: "FFFFFFFF" }, bold: true, size: 14 };
  titleCell.alignment = { vertical: "middle", horizontal: "center" };
  worksheet.getRow(1).height = 30;

  // Insertar una fila vacía (fila 2)
  worksheet.spliceRows(2, 0, []);

  // Fila 3 es el Header real de la tabla (fue movido por los splices, ahora es la fila 3)
  const headerRow = worksheet.getRow(3);
  headerRow.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF2E75B6" } };
    cell.font = { color: { argb: "FFFFFFFF" }, bold: true };
    cell.alignment = { vertical: "middle", horizontal: "center" };
  });

  // Data rows empiezan en la fila 4
  casos.forEach((c) => {
    worksheet.addRow({
      numeracion: c.numeracionCaso,
      cliente: c.cliente,
      fechaIngreso: c.fechaIngreso ?? "NO INGRESADO",
      sla: c.sla !== null ? `${c.sla} días` : "N/A",
      estado: c.estadoCaso,
      tipo: c.tipoTrabajo,
      motivo: "", // Intencionalmente vacío
      obs: "",    // Intencionalmente vacío
    });
  });

  // Striped Columns (Zebra) en filas pares de datos
  // La data empieza en rowIndex = 4. Las filas pares de data son 5, 7, 9...
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber > 3) {
      // rowNumber 4 es la data[0], 5 es data[1].
      if (rowNumber % 2 !== 0) { // Fila impar de excel (fila par de datos 0-indexed)
        row.eachCell((cell) => {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F7FB" } };
        });
      }
    }
  });

  // Retornar buffer
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

/**
 * Genera el diccionario para la vista previa de las tablas (Front-End)
 */
export async function obtenerVistaPrevia(
  casosTotales: Caso[],
  targetSucursales: string[],
  modoPrueba: boolean
): Promise<Record<string, { casos: Caso[], recipients: { to: string, cc: string[] } }>> {
  const result: Record<string, { casos: Caso[], recipients: { to: string, cc: string[] } }> = {};
  const mapaCorreos = await obtenerCorreosTecnicosVigentes();

  // Normalizamos los nombres de sucursal para tolerar diferencias de tildes
  // entre lo almacenado en BD ("Jaén") y constants.ts ("Jaen").
  const targetsNorm = targetSucursales.map(normalizarTexto);
  const abiertos = casosTotales.filter((c) =>
    c.estadoGeneral === "ABIERTO" && targetsNorm.includes(normalizarTexto(c.sucursal))
  );

  for (const c of abiertos) {
    if (!result[c.sucursal]) {
      result[c.sucursal] = {
        casos: [],
        recipients: getDestinatarios(c.sucursal, modoPrueba, mapaCorreos)
      };
    }
    result[c.sucursal].casos.push(c);
  }

  // Ordenamos para UX (de mayor edad a menor, ignorando los nulos temporalmente)
  for (const suc in result) {
    result[suc].casos.sort((a, b) => {
      const d1 = calcularDiasCalendario(a.fechaIngreso);
      const d2 = calcularDiasCalendario(b.fechaIngreso);
      return d2 - d1;
    });
  }

  return result;
}

/**
 * Envía notificaciones a cada sucursal con sus casos ABIERTOS
 */
export async function procesarCorreosCasosAbiertos(
  casosTotales: Caso[],
  targetSucursales: string[],
  modoPrueba: boolean
): Promise<{
  success: boolean;
  notificados: number;
  megaReporte: string[];
  error?: string;
}> {
  try {
    const mapaCorreos = await obtenerCorreosTecnicosVigentes();

    // 1. Filtrar solo los ABIERTOS correspondientes
    // Normalizamos ambos lados: la BD puede traer "Jaén" y constants tener "Jaen".
    const targetsNorm = targetSucursales.map(normalizarTexto);
    const abiertos = casosTotales.filter((c) =>
      c.estadoGeneral === "ABIERTO" && targetsNorm.includes(normalizarTexto(c.sucursal))
    );

    // 2. Agrupar por sucursal
    const porSucursal = new Map<string, Caso[]>();
    for (const c of abiertos) {
      if (!porSucursal.has(c.sucursal)) porSucursal.set(c.sucursal, []);
      porSucursal.get(c.sucursal)!.push(c);
    }

    const megaReporteText: string[] = [];
    let notificados = 0;

    // 3. Iterar por cada sucursal
    for (const [sucursal, casos] of porSucursal.entries()) {
      // Clasificación Multi-Bucket
      const sin_fecha = casos.filter(c => !c.fechaIngreso);
      const sin_tipo = casos.filter(c => c.fechaIngreso && (!c.tipoTrabajo || c.tipoTrabajo === "SIN TIPO" || c.tipoTrabajo === "NAN"));
      
      let completos = casos.filter(c => c.fechaIngreso && c.tipoTrabajo && c.tipoTrabajo !== "SIN TIPO" && c.tipoTrabajo !== "NAN");
      
      // Ordenar completos de mayor antigüedad a menor
      completos.sort((a, b) => {
        const d1 = calcularDiasCalendario(a.fechaIngreso);
        const d2 = calcularDiasCalendario(b.fechaIngreso);
        return d2 - d1;
      });

      // Generar HTML
      let html = `<div style="font-family: Arial, sans-serif;">
        <h2 style="color:#1e293b;">Resumen de Casos Abiertos - ${escapeHtml(sucursal)}</h2>
        <p>Tienes <strong>${casos.length}</strong> casos pendientes.</p>
        <p>Se adjunta un Excel con el detalle. Las columnas "Motivo" y "Observaciones" deben ser completadas.</p>
      `;

      if (sin_fecha.length > 0) {
        html += `<div style="background:#fee2e2; border:1px solid #ef4444; padding:10px; border-radius:5px; margin-bottom:15px;">
          <h3 style="color:#991b1b; margin-top:0;">⚠️ Casos Sin Fecha de Ingreso (${sin_fecha.length})</h3>
          <ul>`;
        for (const c of sin_fecha) {
          html += `<li><strong>${escapeHtml(c.numeracionCaso)}</strong> - ${escapeHtml(c.cliente)}</li>`;
        }
        html += `</ul></div>`;
      }

      if (sin_tipo.length > 0) {
        html += `<div style="background:#ffedd5; border:1px solid #f97316; padding:10px; border-radius:5px; margin-bottom:15px;">
          <h3 style="color:#9a3412; margin-top:0;">⚠️ Casos Sin Tipo de Trabajo (${sin_tipo.length})</h3>
          <ul>`;
        for (const c of sin_tipo) {
          const dias = calcularDiasCalendario(c.fechaIngreso);
          html += `<li><strong>${escapeHtml(c.numeracionCaso)}</strong> - ${escapeHtml(c.cliente)} (${dias} días)</li>`;
        }
        html += `</ul></div>`;
      }

      if (completos.length > 0) {
        html += `<h3>Casos Abiertos Normales (${completos.length})</h3><ul>`;
        for (const c of completos) {
          const dias = calcularDiasCalendario(c.fechaIngreso);
          const flagUrgente = dias > 30 ? " <b><span style='color:red;'>⚠️ URGENTE</span></b>" : "";
          html += `<li><strong>${escapeHtml(c.numeracionCaso)}</strong> - ${escapeHtml(c.cliente)}: ${dias} días en proceso${flagUrgente}</li>`;
        }
        html += `</ul>`;
      }

      html += `<br/><p style="color:#64748b; font-size:12px;">Sistema de Garantías 2.0</p></div>`;

      // El envío de CADA sucursal va en su propio try/catch: antes, un solo
      // fallo de sendMail abortaba TODO el bucle (las sucursales restantes no
      // se notificaban y el mega-reporte nunca se enviaba). Ahora se registra
      // el fallo y se continúa con la siguiente.
      try {
        const excelBuffer = await generarExcelSucursalBuffer(casos);

        const { to, cc } = getDestinatarios(sucursal, modoPrueba, mapaCorreos);

        const asunto = `📋 Reporte de Casos Retrasados — DJI AGRAS ${sucursal} (${casos.length} ABIERTOS)`;

        await transporter.sendMail({
          from: FROM,
          to,
          cc: cc.length > 0 ? cc.join(",") : undefined,
          subject: modoPrueba ? `[PRUEBA] ${asunto}` : asunto,
          html,
          attachments: [
            {
              filename: `Casos_Abiertos_${sucursal}_${fechaHoyLima()}.xlsx`,
              content: excelBuffer,
              contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            }
          ]
        });

        notificados++;
        megaReporteText.push(`✅ ${sucursal}: ${casos.length} abiertos, ${sin_fecha.length} sin fecha`);
      } catch (errEnvio) {
        const msg = errEnvio instanceof Error ? errEnvio.message : String(errEnvio);
        console.error(`[notify-casos] Falló el envío a ${sucursal}:`, msg);
        megaReporteText.push(`❌ ${sucursal}: FALLÓ el envío (${msg})`);
      }

      // Evasión Rate Limit: Sleep aleatorio 2 a 5 segundos
      const pausa = Math.random() * (5000 - 2000) + 2000;
      await new Promise((resolve) => setTimeout(resolve, pausa));
    }

    // 4. Enviar Mega-Reporte final al Admin (en su propio try/catch: que un
    // fallo aquí no tumbe el resultado de las notificaciones ya enviadas).
    if (megaReporteText.length > 0) {
      try {
        const htmlMega = `<div style="font-family: Arial, sans-serif;">
          <h2 style="color:#1e293b;">Mega-Reporte Generado</h2>
          <p>Estado de los reportes por sucursal (✅ enviado / ❌ falló):</p>
          <ul>${megaReporteText.map(t => `<li>${escapeHtml(t)}</li>`).join("")}</ul>
        </div>`;

        await transporter.sendMail({
          from: FROM,
          to: [ADMIN_EMAIL_JESUS!, ADMIN_EMAIL_EDWIN, ADMIN_EMAIL_FERNANDO],
          cc: ADMIN_EMAIL_SERGIO!,
          subject: `📊 Mega-Reporte: Status de Correos Enviados`,
          html: htmlMega,
        });
      } catch (errMega) {
        console.error("[notify-casos] Falló el envío del mega-reporte:", errMega);
      }
    }

    return {
      success: true,
      notificados,
      megaReporte: megaReporteText,
    };
  } catch (error: any) {
    console.error("Error al procesar correos:", error);
    return {
      success: false,
      notificados: 0,
      megaReporte: [],
      error: error.message,
    };
  }
}
