export function normalizarTexto(texto: string | null | undefined): string {
  if (!texto) return "";
  return texto
    .toUpperCase()
    .normalize("NFD")
    .replace(/[\u0300-\u0302\u0304-\u036f]/g, "") // Remueve tildes pero mantiene la Ñ (\u0303)
    .replace(/\uFFFD/g, "") // Remueve caracteres de reemplazo si existían
    .trim();
}

/**
 * ¿Dos nombres de sede/sucursal son el mismo? Compara ignorando mayúsculas,
 * tildes y espacios extra. Úsalo SIEMPRE que compares nombres de sucursal por
 * texto (filtros, scoping por sede, "destino incorrecto", etc.): la BD guarda
 * "Jaen"/"Huanuco" sin tilde, pero un Excel/label/copy-paste puede traer
 * "Jaén"/"Huánuco" y un `===` directo fallaría en silencio.
 */
export function sedesIguales(a: string | null | undefined, b: string | null | undefined): boolean {
  return normalizarTexto(a) === normalizarTexto(b);
}

/**
 * Devuelve el nombre OFICIAL de la sede (tal como está en `sucursales.nombre_ciudad`)
 * que corresponde a `input`, comparando sin tildes ni mayúsculas. Si ninguno
 * coincide, devuelve el texto recortado original (no pierde el dato). Úsalo al
 * ESCRIBIR un nombre de sede que viene de una fuente libre (Excel) para que la
 * BD nunca quede con la forma acentuada.
 */
export function canonizarNombreSede(
  input: string | null | undefined,
  catalogo: string[]
): string {
  const limpio = (input ?? "").trim();
  if (!limpio) return limpio;
  const objetivo = normalizarTexto(limpio);
  const match = catalogo.find((c) => normalizarTexto(c) === objetivo);
  return match ?? limpio;
}

export function normalizarDocumento(doc: string | null | undefined): string {
  if (!doc) return "";
  let d = doc.trim();
  if (d.length > 11) {
    return d.substring(0, 11);
  }
  if (d.length > 0 && d.length < 8) {
    return d.padStart(8, "0");
  }
  return d;
}
