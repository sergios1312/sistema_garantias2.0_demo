// ============================================================
// src/components/inventario/historial/types.ts
// Tipos compartidos entre los sub-componentes de HistorialTab
// ============================================================
import type { HistorialPedido, EstadoPedido, TipoReporte, CasoReposicion, Transferencia } from "@/types/database.types";

export type MapaDuplicadosType = {
  duplicadosById: Map<number, string>;
  grupos: Map<string, HistorialPedido[]>;
};

export interface HistorialTabProps {
  historial: HistorialPedido[];
  casosReposicion?: CasoReposicion[];
  transferencias?: Transferencia[];
  isAdmin: boolean;
  ciudadUsuario: string;
  sucursales?: string[];
  catalogo?: import("@/types/database.types").RepuestoConStock[];
  tabType?: "envios" | "historial";
}

export const SUCURSAL_CODES: Record<string, string> = {
  "DJCST.01": "Chiclayo",
  "DICST.01": "Ica",
  "DJABT.01": "Bellavista",
  "DJCM.001": "Nueva Cajamarca",
  "DJAPU.01": "Pucallpa",
  "DJJST.01": "Jaen",
  "DHUST.01": "Huanuco",
  "DYUST-01": "Yurimaguas",
  "DSTPI.01": "Piura"
};

export type { HistorialPedido, EstadoPedido, TipoReporte, CasoReposicion, Transferencia };
