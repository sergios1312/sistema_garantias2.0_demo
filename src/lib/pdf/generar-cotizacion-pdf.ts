import {
  GREEN, DARK, GRAY, BORDER, WHITE,
  soles, dibujarHeader, footerPaginas, dibujarMetodosPago, dibujarTerminos,
  tituloSeccion, asegurarEspacio, limpiarTextoPdf, cargarJsPDF,
  EMPRESA_GRUPO_QTC, EMPRESA_QTC_AMAZONAS,
} from "./generar-pdf-casos";

export interface ItemCotizacionPDF {
  tipo: "Repuesto" | "Servicio";
  codigo: string;
  nombre: string;
  cantidad: number;
  precio_unitario: number; // precio CON IGV (en repuestos: precio_venta; en servicios: precio_sin_igv × 1.18)
  descuento_individual: number; // % 0-100
}

export interface DatosClienteCotizacion {
  nombre: string;
  dni: string;
  telefono: string;
  email: string;
}

export interface GenerarCotizacionPDFProps {
  items: ItemCotizacionPDF[];
  descuento_total: number; // % 0-100 aplicado sobre el subtotal ya descontado por ítem
  cliente: DatosClienteCotizacion;
  fecha?: string; // ISO string; si no se pasa se usa la fecha actual
  // true → la cotización se emite como QTC AMAZONAS SAC (sedes del grupo
  // Amazonas). Por defecto (false) se emite como GRUPO QTC S.A.C.
  esAmazonas?: boolean;
}

/** Calcula los totales de una cotización. */
export function calcularTotalesCotizacion(
  items: ItemCotizacionPDF[],
  descuento_total: number
) {
  // Saneo numérico: un input vacío/no numérico (cantidad o precio) producía NaN
  // y contaminaba TODOS los totales del documento. Se trata como 0.
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  const dtoTotal = Math.min(100, Math.max(0, num(descuento_total)));

  const subtotalBruto = items.reduce(
    (acc, it) => acc + num(it.precio_unitario) * num(it.cantidad),
    0
  );

  const subtotalConDescuentosIndividuales = items.reduce((acc, it) => {
    const subPrecio = num(it.precio_unitario) * num(it.cantidad);
    const factor = 1 - Math.min(100, Math.max(0, num(it.descuento_individual))) / 100;
    return acc + subPrecio * factor;
  }, 0);

  const descuentoGlobal =
    subtotalConDescuentosIndividuales * (dtoTotal / 100);
  const totalFinal = subtotalConDescuentosIndividuales - descuentoGlobal;

  return {
    subtotalBruto,
    subtotalConDescuentosIndividuales,
    descuentoGlobal,
    totalFinal,
  };
}

export async function generarCotizacionPDF({
  items,
  descuento_total,
  cliente,
  fecha,
  esAmazonas = false,
}: GenerarCotizacionPDFProps): Promise<void> {
  // Entidad legal emisora: QTC Amazonas para sus sedes, Grupo QTC para el resto.
  const empresa = esAmazonas ? EMPRESA_QTC_AMAZONAS : EMPRESA_GRUPO_QTC;

  // jspdf se carga perezosamente (no entra al chunk inicial de la página).
  const { JsPDF, autoTable } = await cargarJsPDF();
  const doc = new JsPDF();
  const w = doc.internal.pageSize.getWidth();

  const fechaStr = fecha
    ? new Date(fecha).toLocaleDateString("es-PE")
    : new Date().toLocaleDateString("es-PE");
  const codigo = `COT-${Date.now().toString().slice(-6)}`;

  // ── Encabezado (logo + verde + GRUPO QTC), mismo estilo que los reportes ──
  dibujarHeader(doc, "COTIZACIÓN", "Cotización de productos y servicios", codigo, fechaStr, empresa);

  let y = 40;

  // ── Datos del cliente ──
  y = tituloSeccion(doc, "DATOS DEL CLIENTE", y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...DARK);
  const c2 = w / 2 + 4;
  doc.text(`Nombre: ${cliente.nombre || "—"}`, 14, y);
  doc.text(`DNI/RUC: ${cliente.dni || "—"}`, c2, y);
  y += 5;
  doc.text(`Teléfono: ${cliente.telefono || "—"}`, 14, y);
  doc.text(`Correo: ${cliente.email || "—"}`, c2, y);
  y += 10;

  // ── Tabla de ítems ──
  const tableBody = items.map((it, i) => {
    const subBruto = it.precio_unitario * it.cantidad;
    const factor = 1 - (it.descuento_individual ?? 0) / 100;
    const subNeto = subBruto * factor;
    return [
      String(i + 1),
      it.tipo,
      limpiarTextoPdf(it.codigo),
      limpiarTextoPdf(it.nombre),
      String(it.cantidad),
      soles(it.precio_unitario),
      it.descuento_individual > 0 ? `${it.descuento_individual}%` : "—",
      soles(subNeto),
    ];
  });

  autoTable(doc, {
    startY: y,
    head: [["#", "Tipo", "Código", "Descripción", "Cant.", "P. Unit.", "Dto.", "Subtotal"]],
    body: tableBody,
    theme: "grid",
    headStyles: { fillColor: GREEN, textColor: 255, fontStyle: "bold", fontSize: 8, halign: "center" },
    styles: { fontSize: 8, cellPadding: 2, textColor: DARK, lineColor: BORDER, overflow: "linebreak", valign: "middle" },
    columnStyles: {
      0: { cellWidth: 8, halign: "center" },
      1: { cellWidth: 16, halign: "center" },
      2: { cellWidth: 24, fontSize: 7 },
      3: { cellWidth: "auto", halign: "left" },
      4: { cellWidth: 12, halign: "center" },
      5: { cellWidth: 22, halign: "right" },
      6: { cellWidth: 14, halign: "center" },
      7: { cellWidth: 24, halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14 },
  });
  y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 5;

  // ── Totales ──
  const { subtotalConDescuentosIndividuales, descuentoGlobal, totalFinal } =
    calcularTotalesCotizacion(items, descuento_total);
  const lblX = w - 74;
  const valX = w - 14;
  y = asegurarEspacio(doc, y, 30);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...GRAY);
  doc.text("Subtotal:", lblX, y);
  doc.text(soles(subtotalConDescuentosIndividuales), valX, y, { align: "right" });
  y += 5;
  if (descuento_total > 0) {
    doc.setTextColor(220, 38, 38);
    doc.text(`Descuento total (${descuento_total}%):`, lblX, y);
    doc.text("− " + soles(descuentoGlobal), valX, y, { align: "right" });
    y += 5;
  }
  doc.setFillColor(...GREEN);
  doc.roundedRect(lblX - 4, y - 1, valX - lblX + 8, 9, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...WHITE);
  doc.text("TOTAL:", lblX, y + 5);
  doc.text(soles(totalFinal), valX, y + 5, { align: "right" });
  y += 16;

  // ── Métodos de pago + términos legales + tiempo de garantía ──
  y = dibujarMetodosPago(doc, y, empresa.cuentas);
  y = dibujarTerminos(doc, y, empresa);

  footerPaginas(doc, empresa.razon, empresa.footerNombre);

  const today = new Date().toISOString().slice(0, 10);
  doc.save(`cotizacion_${today}.pdf`);
}
