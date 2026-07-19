// ============================================================
// src/lib/equipos-catalog.ts
// Catálogo oficial de equipos: Tipo → lista de Modelos.
// Fuente única de verdad para BuscadorEquipos y ModalCrearEditarCaso.
// ============================================================

export const CATALOGO_EQUIPOS: Record<string, string[]> = {
  DRON: ["T20P", "T25", "T25P", "T50", "T70P", "T100"],
  CARGADOR: ["C8000", "C10000", "C12000"],
  GENERADOR: ["D6000IE", "D12000IE", "D12000IEP", "D14000IE"],
  BATERÍA: ["DB800", "DB1560", "DB2160"],
  "CONTROL REMOTO": ["RC PLUS", "RC PLUS 2"],
  ACCESORIOS: [
    "T25 TANQUE DE SOLIDOS",
    "T25P TANQUE DE SOLIDOS",
    "T50 TANQUE DE SOLIDOS",
    "T70P TANQUE DE SOLIDOS",
    "T100 TANQUE DE SOLIDOS",
  ],
};

/** Lista ordenada de tipos de equipo. */
export const TIPOS_EQUIPO = Object.keys(CATALOGO_EQUIPOS);

/**
 * Devuelve los modelos para el tipo dado.
 * Si el tipo no existe en el catálogo retorna [].
 */
export function modelosPorTipo(tipo: string): string[] {
  return CATALOGO_EQUIPOS[tipo] ?? [];
}
