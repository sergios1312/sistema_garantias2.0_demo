// ============================================================
// src/lib/utils.ts — Utilidades genéricas compartidas
// ============================================================
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Fusiona clases de Tailwind de forma segura (elimina conflictos). */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Formatea una fecha ISO a formato local es-PE */
export function formatDate(isoString: string, includeTime: boolean = false): string {
  const options: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "America/Lima",
  };
  
  if (includeTime) {
    options.hour = "2-digit";
    options.minute = "2-digit";
  }

  return new Intl.DateTimeFormat("es-PE", options).format(new Date(isoString));
}

/** Formatea un número como moneda en Soles (PEN) */
export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
    minimumFractionDigits: 2,
  }).format(amount);
}

/** Verifica que un string sea exactamente 4 dígitos numéricos */
export function esNumeroCasoValido(valor: string): boolean {
  return /^\d{4}$/.test(valor.trim());
}

/**
 * Códigos de repuesto que se OCULTAN de los buscadores y listados de inventario:
 * los compuestos ÚNICAMENTE por dígitos (p. ej. códigos de barras EAN/UPC que se
 * cuelan en el maestro de repuestos). No se borran de la BD; solo se omiten del
 * catálogo, de Solicitudes y de cualquier otro buscador de repuestos.
 */
export function esCodigoSoloNumerico(codigo: string | null | undefined): boolean {
  const c = (codigo ?? "").trim();
  return c.length > 0 && /^\d+$/.test(c);
}

// ─── Tipo de documento del cliente ────────────────────────────
export type TipoDocumento = "DNI" | "RUC" | "D. EXT";

/**
 * Clasifica el tipo de documento por la cantidad de dígitos:
 *   · 8 dígitos  → DNI
 *   · 11 dígitos → RUC
 *   · cualquier otra cosa (otra longitud, letras, etc.) → D. EXT (extranjero)
 */
export function clasificarTipoDocumento(documento: string | null | undefined): TipoDocumento {
  const d = (documento ?? "").trim();
  if (/^\d{8}$/.test(d)) return "DNI";
  if (/^\d{11}$/.test(d)) return "RUC";
  return "D. EXT";
}

/**
 * Valida un documento contra el tipo seleccionado al crear/editar un cliente:
 *   · DNI    → exactamente 8 dígitos, error si no.
 *   · RUC    → exactamente 11 dígitos, error si no.
 *   · D. EXT → se permite cualquier valor, pero se devuelve una advertencia
 *              para que el usuario confirme que el documento es correcto.
 */
export function validarDocumentoPorTipo(
  tipo: TipoDocumento,
  documento: string | null | undefined
): { ok: boolean; error?: string; advertencia?: string } {
  const d = (documento ?? "").trim();
  if (!d) return { ok: false, error: "Ingresa el número de documento." };
  if (tipo === "DNI") {
    return /^\d{8}$/.test(d) ? { ok: true } : { ok: false, error: "El DNI debe tener exactamente 8 dígitos." };
  }
  if (tipo === "RUC") {
    return /^\d{11}$/.test(d) ? { ok: true } : { ok: false, error: "El RUC debe tener exactamente 11 dígitos." };
  }
  // D. EXT (documento extranjero): se acepta cualquier longitud, con advertencia.
  return { ok: true, advertencia: "Documento extranjero: verifica que el número sea correcto." };
}

/** Genera un ID temporal único para el carrito */
export function generarIdTemporal(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Clasifica un equipo en su categoría principal */
export function agruparEquipo(equipo: string | null | undefined): "Dron" | "Generador" | "Bateria" | "Otros" {
  if (!equipo) return "Otros";
  const e = equipo.toUpperCase();
  if (e.includes("D12000IE") || e.includes("D14000IE") || e.includes("D6000IE")) return "Generador";
  if (e.includes("DB1560") || e.includes("DB2160") || e.includes("DB800")) return "Bateria";
  if (e.includes("T100") || e.includes("T25") || e.includes("T40") || e.includes("T50") || e.includes("T70P")) return "Dron";
  return "Otros";
}
