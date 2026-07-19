/**
 * generar-pdf-casos.ts
 * Generación de PDFs para el módulo de Casos:
 *  - Registro de Ingreso
 *  - Reporte de Salida
 */
import type jsPDF from "jspdf";
import { AGRI_LOGO_BASE64 } from "./logo-base64";

// jspdf y jspdf-autotable (~500 KB) se cargan PEREZOSAMENTE la primera vez
// que se genera un PDF, para que no entren al chunk inicial de las páginas
// que importan este módulo (Casos, Inventario). `autoTable` se asigna dentro
// de cargarJsPDF(); los helpers que lo usan solo corren dentro de los
// generadores, siempre después de esa carga.
let autoTable: typeof import("jspdf-autotable").default;

export async function cargarJsPDF(): Promise<{
  JsPDF: typeof import("jspdf").default;
  autoTable: typeof import("jspdf-autotable").default;
}> {
  const [jspdfMod, autoTableMod] = await Promise.all([
    import("jspdf"),
    import("jspdf-autotable"),
  ]);
  autoTable = autoTableMod.default;
  return { JsPDF: jspdfMod.default, autoTable: autoTableMod.default };
}

// ─── Tipos ────────────────────────────────────────────────────

export interface DatosRegistroIngreso {
  numeroCaso: string;
  cliente: string;
  equipo: string;
  sucursal: string;
  fechaIngreso: string; // YYYY-MM-DD
  horaIngreso?: string; // HH:MM
  emisor: string;
  descripcion: string;
  clienteTelefono?: string | null;
  clienteCorreo?: string | null;
  equipoSerie?: string | null;
  equipoTipo?: string | null;
}

export interface DatosReporteSalida {
  numeroCaso: string;
  cliente: string;
  equipo: string;
  sucursal: string;
  tipoTrabajo: string;
  descripcion: string;
  descripcionTecnica: string | null;
  garantia: string;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  rtat: number | null;
  clasificacionSLA: string | null;
  estadoGeneral: string;
  emisor: string;
  // Ítems del caso. precioConIgv = precio unitario CON IGV.
  repuestos: { codigo: string; nombre: string; cantidad: number; precioConIgv: number }[];
  servicios: { codigo: string; nombre: string; cantidad: number; precioConIgv: number }[];
  descuentoPct?: number;   // descuento aplicado al total (0–100)
  clienteTelefono?: string | null;
  clienteCorreo?: string | null;
  equipoSerie?: string | null;
  equipoTipo?: string | null;
}

// ─── Helpers ──────────────────────────────────────────────────

function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Limpia texto antes de imprimirlo en el PDF. Algunos nombres del catálogo
// (nombre_traducido) llegan con caracteres de control / NUL —síntoma de un
// texto guardado con codificación UTF-16 mal interpretada— que insertan un
// separador entre cada carácter ("M ó d u l o") y, al no ser separables,
// desbordan la celda en una sola línea. También normaliza espacios especiales
// (NBSP, em/en, ideográfico…) a un espacio normal. Se usa código de carácter
// (no regex de controles) para no caer en la regla eslint no-control-regex.
export function limpiarTextoPdf(s: string | null | undefined): string {
  if (!s) return "";
  let out = "";
  for (const ch of String(s)) {
    const c = ch.codePointAt(0) ?? 0;
    // Controles/NUL y espacios de ancho cero → se eliminan
    if (c < 0x20 || c === 0x7f || c === 0x200b || c === 0x200c || c === 0x200d || c === 0xfeff) {
      continue;
    }
    // Espacios especiales → espacio normal
    if (c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x202f || c === 0x205f || c === 0x3000) {
      out += " ";
      continue;
    }
    out += ch;
  }
  return out.replace(/\s{2,}/g, " ").trim();
}

// ─── Paleta de colores ────────────────────────────────────────
// Exportadas para reutilizarse en otros generadores (ej. cotización).
export const DARK: [number, number, number] = [30, 30, 40];
export const GRAY: [number, number, number] = [100, 100, 110];
export const LIGHT: [number, number, number] = [245, 245, 250];
export const WHITE: [number, number, number] = [255, 255, 255];
export const BORDER: [number, number, number] = [200, 200, 210];
export const GREEN: [number, number, number] = [124, 179, 66]; // lime DJI Agriculture (#7CB342)
const GREEN_HEADER: [number, number, number] = [230, 230, 230]; // Gray as per screenshot for table
const HEADER_BG: [number, number, number] = [241, 247, 235];    // verde muy claro (banda header)

// ─── Empresas emisoras (entidades legales) ────────────────────
// El sistema opera con dos razones sociales. Por defecto los documentos se
// emiten bajo GRUPO QTC S.A.C.; las cotizaciones de las sedes del grupo
// "QTC Amazonas" (ver esSedeAmazonas en constants.ts) usan QTC AMAZONAS SAC.
export interface EmpresaPDF {
  razon: string;                        // razón social — encabezado, "Emitido por" y términos
  ruc: string;                          // RUC mostrado en el encabezado
  footerNombre: string;                 // nombre tal cual aparece en el pie central
  cuentas: [string, string, string][];  // [Banco, Nro de Cuenta, Nro CCI]
}

export const EMPRESA_GRUPO_QTC: EmpresaPDF = {
  razon: "GRUPO QTC S.A.C.",
  ruc: "20601844916",
  footerNombre: "Grupo QTC S.A.C.",
  cuentas: [
    ["BCP S/", "193-2372882-0-03", "00219300237288200318"],
    ["BCP S/", "193-2501789-0-94", "00219300250178909415"],
    ["BCP US$", "193-2487371-1-68", "00219300248737116813"],
    ["BBVA S/", "0011-0616-01-00012617", "011-616-000100012617-05"],
    ["BBVA US$", "0011-0616-02-00124951", "011-616-000200124951-01"],
  ],
};

export const EMPRESA_QTC_AMAZONAS: EmpresaPDF = {
  razon: "QTC AMAZONAS SAC",
  ruc: "20613123408",
  footerNombre: "QTC AMAZONAS SAC",
  cuentas: [
    ["BCP S/", "390-7102393-0-35", "00239000710239303538"],
    ["BBVA S/", "0011-0301-0100174401", "011-301-000100174401-98"],
  ],
};

// Términos y condiciones. La razón social se inyecta para que las cotizaciones
// de QTC Amazonas referencien su propia entidad; el resto del texto es común.
// Se eliminaron en su día: la cláusula de retención de S/ 1,500 por desistimiento
// y la frase "Brindamos 12 meses de garantía o 1,500 ciclos…"; se conserva el
// enlace a las políticas de garantía.
function construirTerminos(razon: string): string[] {
  return [
    `Este documento es válido para ${razon}`,
    `${razon} no cuenta con políticas de devolución.`,
    "Vigencia según indica el documento.",
    "Toda cotización es válida según disponibilidad de stock.",
    "Los precios no incluyen gastos de envío.",
    "Soporte de servicio técnico oficial capacitado por DJI AGRICULTURE y cobertura en servicio técnico en nuestras sucursales con repuestos originales.",
    "Contamos con sucursales a nivel nacional: Sede Central (Lima), Piura, Chiclayo, Ica, Bellavista, Pucallpa, Nueva Cajamarca, Yurimaguas, Huánuco y Jaén.",
    "Para más información sobre periodos de garantía visitar: https://agras.dji.pe/politicas-de-servicio-postventa-de-dji-agricultura/",
  ];
}

export const soles = (n: number) =>
  "S/ " + n.toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Salto de página si no hay espacio suficiente. Devuelve la nueva Y.
export function asegurarEspacio(doc: jsPDF, y: number, alto: number): number {
  if (y + alto > doc.internal.pageSize.getHeight() - 22) {
    doc.addPage();
    return 24;
  }
  return y;
}

// ─── Header común ────────────────────────────────────────────

export function dibujarHeader(
  doc: jsPDF,
  titulo: string,
  subtitulo: string,
  codigo: string,
  fecha: string,
  empresa: EmpresaPDF = EMPRESA_GRUPO_QTC
) {
  const w = doc.internal.pageSize.getWidth();
  const H = 28; // alto del header (antes 40) — más delgado

  // Fondo del header
  doc.setFillColor(...HEADER_BG);
  doc.rect(0, 0, w, H, "F");

  // Franja de color izquierda
  doc.setFillColor(...GREEN);
  doc.rect(0, 0, 3, H, "F");

  // Logo — se respeta su proporción natural para que no se vea estirado.
  const logoH = 8;
  let logoW = 28; // fallback si no se pueden leer las dimensiones
  try {
    const props = doc.getImageProperties(AGRI_LOGO_BASE64);
    if (props?.width && props?.height) logoW = (props.width / props.height) * logoH;
  } catch { /* usa el fallback */ }
  doc.addImage(AGRI_LOGO_BASE64, "PNG", 12, 5, logoW, logoH);

  // Título empresa
  doc.setFontSize(7);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...DARK);
  doc.text(`${empresa.razon}  |  RUC: ${empresa.ruc}`, 12, 20);

  // Tipo de documento (derecha) — letras más pequeñas
  doc.setFontSize(11);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...GREEN);
  doc.text(titulo, w - 12, 10, { align: "right" });

  doc.setFontSize(6.5);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...GRAY);
  doc.text(subtitulo, w - 12, 14.5, { align: "right" });
  doc.text(`Código: ${codigo}`, w - 12, 19, { align: "right" });
  doc.text(`Emitido: ${fecha}`, w - 12, 23.5, { align: "right" });

  // Línea decorativa inferior
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.8);
  doc.line(0, H + 1, w, H + 1);
}

// ─── Sección de datos en 2 columnas ──────────────────────────

function dibujarTablaInformacionCentral(
  doc: jsPDF,
  datos: {
    cliente: string;
    telefono?: string | null;
    correo?: string | null;
    equipo: string;
    equipoTipo?: string | null;
    equipoSerie?: string | null;
    fechaIngreso: string | null;
    horaIngreso?: string;
    trabajo: string;
  },
  startY: number
) {
  const fh = formatFecha(datos.fechaIngreso);
  const infoFecha = datos.horaIngreso ? `${fh} ${datos.horaIngreso}` : fh;

  const tableData = [
    [
      `Cliente: ${datos.cliente}\nTeléfono: ${datos.telefono || "—"}\nCorreo: ${datos.correo || "—"}`,
      `Marca: DJI AGRAS Modelo: ${datos.equipo}\nTipo: ${datos.equipoTipo || "—"} Serie/IMEI: ${datos.equipoSerie || "—"}\nFecha ingreso: ${infoFecha}`
    ],
    [
      { content: `Trabajo: ${limpiarTextoPdf(datos.trabajo)}`, colSpan: 2 }
    ]
  ];

  autoTable(doc, {
    startY,
    head: [["DATOS DEL CLIENTE", "DATOS DEL EQUIPO"]],
    body: tableData,
    theme: "grid",
    headStyles: {
      fillColor: GREEN_HEADER,
      textColor: DARK,
      fontStyle: "bold",
      fontSize: 8,
    },
    styles: { fontSize: 8, cellPadding: 3, textColor: DARK, lineColor: BORDER },
    margin: { left: 14, right: 14 },
  });

  return (doc as any).lastAutoTable.finalY + 10;
}

export function footerPaginas(doc: jsPDF, emisor: string, razonFooter: string = "Grupo QTC S.A.C.") {
  const pageCount = doc.getNumberOfPages();
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(6.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(160, 160, 170);
    doc.text(
      `Soporte técnico oficial DJI AGRICULTURE  |  ${razonFooter}`,
      w / 2,
      h - 8,
      { align: "center" }
    );
    doc.setFont("helvetica", "italic");
    doc.text(`Emitido por: ${emisor} - Página ${i} de ${pageCount}`, 12, h - 8);

    doc.setDrawColor(...BORDER);
    doc.setLineWidth(0.3);
    doc.line(12, h - 12, w - 12, h - 12);
  }
}

// ─── Helpers de secciones (reutilizables) ─────────────────────

export function tituloSeccion(doc: jsPDF, texto: string, y: number): number {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(...LIGHT);
  doc.rect(12, y, w - 24, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...GREEN);
  doc.text(texto, 16, y + 5.5);
  return y + 13;
}

// Tabla unificada de productos (repuestos) y servicios + totales con IGV/descuento.
function dibujarProductosServicios(
  doc: jsPDF,
  repuestos: { codigo: string; nombre: string; cantidad: number; precioConIgv: number }[],
  servicios: { codigo: string; nombre: string; cantidad: number; precioConIgv: number }[],
  descuentoPct: number,
  startY: number
): number {
  const w = doc.internal.pageSize.getWidth();
  const items = [
    ...repuestos.map((r) => ({ ...r, tipo: "Repuesto" })),
    ...servicios.map((s) => ({ ...s, tipo: "Servicio" })),
  ];

  let y = asegurarEspacio(doc, startY, 30);
  y = tituloSeccion(doc, "DETALLE DE PRODUCTOS Y SERVICIOS", y);

  if (items.length === 0) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(...GRAY);
    doc.text("No se registraron repuestos ni servicios para este caso.", 16, y);
    return y + 10;
  }

  let subSinIgv = 0;
  let igvTotal = 0;
  let subConIgv = 0;

  const body = items.map((it, i) => {
    const lineConIgv = it.precioConIgv * it.cantidad;
    const lineSinIgv = lineConIgv / 1.18;
    subSinIgv += lineSinIgv;
    igvTotal += lineConIgv - lineSinIgv;
    subConIgv += lineConIgv;
    return [
      String(i + 1),
      limpiarTextoPdf(it.tipo),
      limpiarTextoPdf(it.nombre),
      limpiarTextoPdf(it.codigo),
      String(it.cantidad),
      soles(it.precioConIgv / 1.18),
      soles(lineConIgv - lineSinIgv),
      soles(lineConIgv),
    ];
  });

  autoTable(doc, {
    startY: y,
    head: [["#", "TIPO", "DESCRIPCIÓN", "CÓDIGO", "CANT.", "P. UNIT.", "IGV", "TOTAL"]],
    body,
    theme: "grid",
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: "bold", fontSize: 7.5, halign: "center" },
    styles: { fontSize: 7.5, cellPadding: 2, textColor: DARK, lineColor: BORDER, overflow: "linebreak", valign: "middle" },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 16 },
      2: { cellWidth: "auto", halign: "left" },
      3: { cellWidth: 24, fontSize: 6.5 },
      4: { cellWidth: 12, halign: "center" },
      5: { cellWidth: 20, halign: "right" },
      6: { cellWidth: 16, halign: "right" },
      7: { cellWidth: 22, halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14 },
  });
  y = (doc as any).lastAutoTable.finalY + 5;

  // ── Totales alineados a la derecha ──
  const descuentoMonto = subConIgv * (descuentoPct / 100);
  const total = subConIgv - descuentoMonto;
  const lblX = w - 74;
  const valX = w - 14;
  y = asegurarEspacio(doc, y, 28);

  const filaTotal = (label: string, val: string, color: [number, number, number] = DARK) => {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...color);
    doc.text(label, lblX, y);
    doc.text(val, valX, y, { align: "right" });
    y += 5;
  };
  filaTotal("Subtotal:", soles(subSinIgv));
  filaTotal("IGV (18%):", soles(igvTotal));
  if (descuentoPct > 0) filaTotal(`Descuento (${descuentoPct}%):`, "− " + soles(descuentoMonto), [220, 38, 38]);

  doc.setFillColor(...GREEN);
  doc.roundedRect(lblX - 4, y - 1, valX - lblX + 8, 9, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...WHITE);
  doc.text("TOTAL:", lblX, y + 5);
  doc.text(soles(total), valX, y + 5, { align: "right" });
  return y + 16;
}

// Tabla de cuentas bancarias (métodos de pago).
export function dibujarMetodosPago(
  doc: jsPDF,
  startY: number,
  cuentas: [string, string, string][] = EMPRESA_GRUPO_QTC.cuentas
): number {
  let y = asegurarEspacio(doc, startY, 40);
  y = tituloSeccion(doc, "MÉTODOS DE PAGO", y);
  // Cuadro compacto: fuente y padding reducidos + anchos fijos (no ocupa
  // todo el ancho de página), ~35-40% más pequeño que la versión anterior.
  autoTable(doc, {
    startY: y,
    head: [["Banco", "Nro de Cuenta", "Nro CCI"]],
    body: cuentas.map((c) => [...c]),
    theme: "grid",
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: "bold", fontSize: 6.5 },
    styles: { fontSize: 6.5, cellPadding: 1.4, textColor: DARK, lineColor: BORDER },
    columnStyles: {
      0: { cellWidth: 20, fontStyle: "bold" },
      1: { cellWidth: 40 },
      2: { cellWidth: 52 },
    },
    margin: { left: 14, right: 14 },
  });
  return (doc as any).lastAutoTable.finalY + 8;
}

// Términos y condiciones (un solo bloque; incluye lo que antes estaba en
// la sección "Tiempo de Garantía").
export function dibujarTerminos(doc: jsPDF, startY: number, empresa: EmpresaPDF = EMPRESA_GRUPO_QTC): number {
  const w = doc.internal.pageSize.getWidth();
  let y = asegurarEspacio(doc, startY, 40);
  y = tituloSeccion(doc, "TÉRMINOS Y CONDICIONES", y);

  const terminos = construirTerminos(empresa.razon);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRAY);
  for (const t of terminos) {
    const lines = doc.splitTextToSize("•  " + t, w - 32);
    y = asegurarEspacio(doc, y, lines.length * 3.4 + 2);
    doc.text(lines, 16, y);
    y += lines.length * 3.4 + 1.8;
  }
  return y + 4;
}

// ════════════════════════════════════════════════════════════
// PDF 1: REGISTRO DE INGRESO
// ════════════════════════════════════════════════════════════

export async function generarPDFRegistroIngreso(datos: DatosRegistroIngreso): Promise<Blob> {
  const { JsPDF } = await cargarJsPDF();
  const doc = new JsPDF();
  const w = doc.internal.pageSize.getWidth();
  const codigo = `ING-${datos.numeroCaso}-${Date.now().toString().slice(-4)}`;
  const ahora = new Date().toLocaleDateString("es-PE");

  dibujarHeader(doc, "REPORTE DE INGRESO", "Recepción y Diagnóstico Inicial", codigo, ahora);

  let y = 40;

  y = dibujarTablaInformacionCentral(doc, {
    cliente: datos.cliente,
    telefono: datos.clienteTelefono,
    correo: datos.clienteCorreo,
    equipo: datos.equipo,
    equipoTipo: datos.equipoTipo,
    equipoSerie: datos.equipoSerie,
    fechaIngreso: datos.fechaIngreso,
    horaIngreso: datos.horaIngreso,
    trabajo: datos.descripcion
  }, y);

  // ── Términos legales (sin repuestos ni cuentas) ──
  y = dibujarTerminos(doc, y);

  // Firma del técnico y cliente
  if (y > doc.internal.pageSize.getHeight() - 40) {
    doc.addPage();
    y = 30;
  }
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.4);

  const col1 = 14;
  const col2 = w / 2 + 4;
  const fw = (w - 28 - 10) / 2;
  doc.line(col1, y + 20, col1 + fw, y + 20);
  doc.line(col2, y + 20, col2 + fw, y + 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRAY);
  doc.text("Firma del Técnico Receptor", col1, y + 25);
  doc.text("Firma del Cliente", col2, y + 25);

  footerPaginas(doc, datos.emisor);

  return doc.output("blob");
}

// ════════════════════════════════════════════════════════════
// PDF 2: REPORTE DE SALIDA
// ════════════════════════════════════════════════════════════

export async function generarPDFReporteSalida(datos: DatosReporteSalida): Promise<Blob> {
  const { JsPDF } = await cargarJsPDF();
  const doc = new JsPDF();
  const w = doc.internal.pageSize.getWidth();
  const codigo = `SAL-${datos.numeroCaso}-${Date.now().toString().slice(-4)}`;
  const ahora = new Date().toLocaleDateString("es-PE");

  dibujarHeader(doc, "REPORTE DE SALIDA", "Cierre y Detalles del Trabajo", codigo, ahora);

  let y = 40;

  y = dibujarTablaInformacionCentral(doc, {
    cliente: datos.cliente,
    telefono: datos.clienteTelefono,
    correo: datos.clienteCorreo,
    equipo: datos.equipo,
    equipoTipo: datos.equipoTipo,
    equipoSerie: datos.equipoSerie,
    fechaIngreso: datos.fechaIngreso,
    trabajo: datos.descripcion
  }, y);

  const col1 = 14;
  const col2 = w / 2 + 4;

  // ── Reporte de salida: detalle del trabajo finalizado (en cuadro) ──
  // Antes: barra + texto plano y, debajo, un recuadro vacío de "Notas de
  // trabajo realizado". Se unifica en un solo cuadro con borde (tamaño normal)
  // que muestra el detalle del trabajo (descripcion_tecnica).
  autoTable(doc, {
    startY: y,
    head: [["REPORTE DE SALIDA (DETALLES DEL TRABAJO FINALIZADO)"]],
    body: [[limpiarTextoPdf(datos.descripcionTecnica) || "No registrado"]],
    theme: "grid",
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: "bold", fontSize: 8 },
    styles: {
      fontSize: 8,
      cellPadding: 2.5,
      textColor: DARK,
      lineColor: BORDER,
      overflow: "linebreak",
      halign: "left",
      valign: "top",
    },
    margin: { left: 14, right: 14 },
  });
  y = (doc as any).lastAutoTable.finalY + 10;

  // ── Productos y servicios (repuestos + servicios) + totales ──
  y = dibujarProductosServicios(
    doc,
    datos.repuestos ?? [],
    datos.servicios ?? [],
    datos.descuentoPct ?? 0,
    y
  );

  // ── Sección: Registro Temporal ───────────────────────────
  if (y > doc.internal.pageSize.getHeight() - 60) {
    doc.addPage();
    y = 30;
  }

  doc.setFillColor(...LIGHT);
  doc.rect(12, y, w - 24, 8, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...GREEN);
  doc.text("REGISTRO TEMPORAL OFICIAL", 16, y + 5.5);
  y += 14;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(...GRAY);
  doc.text("FECHA DE INGRESO", col1, y);
  doc.text("FECHA DE SALIDA", col2, y);
  y += 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...DARK);
  doc.text(formatFecha(datos.fechaIngreso), col1, y);
  doc.text(formatFecha(datos.fechaSalida), col2, y);
  y += 12;

  // ── Métodos de pago + términos legales ──
  y = dibujarMetodosPago(doc, y);
  y = dibujarTerminos(doc, y);

  if (y > doc.internal.pageSize.getHeight() - 40) {
    doc.addPage();
    y = 30;
  }

  // Firma
  doc.setDrawColor(...BORDER);
  doc.setLineWidth(0.4);
  const fw2 = (w - 28 - 10) / 2;
  doc.line(col1, y + 20, col1 + fw2, y + 20);
  doc.line(col2, y + 20, col2 + fw2, y + 20);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(...GRAY);
  doc.text("Firma del Técnico Responsable", col1, y + 25);
  doc.text("Conformidad del Cliente", col2, y + 25);

  footerPaginas(doc, datos.emisor);

  return doc.output("blob");
}
