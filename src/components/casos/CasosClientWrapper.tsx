"use client";

import { useState, useMemo, useTransition, useEffect, useCallback, Fragment } from "react";
import { useRouter } from "next/navigation";
import type { ClienteDB } from "@/components/ui/BuscadorClientes";
import type { EquipoDB } from "@/components/ui/BuscadorEquipos";
import {
  Search,
  Filter,
  Plus,
  Trash2,
  PanelRightOpen,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Loader2,
  AlertTriangle,
  X,
  Download,
} from "lucide-react";
import { eliminarCaso, obtenerCuestionariosPendientes } from "@/app/(dashboard)/casos/casos-actions";
import { ModalDetalleCaso } from "./ModalDetalleCaso";
import { ModalCrearEditarCaso } from "./ModalCrearEditarCaso";
import { ModalCuestionariosPendientes } from "./ModalCuestionariosPendientes";
import { FormularioDropdown } from "./FormularioDropdown";
import { agruparEquipo } from "@/lib/utils";
import { contarDiasHabiles, diferenciaDiasCalendario } from "@/lib/rtat";
import { PLAZOS_IDEALES, ESTADOS_SIN_SLA } from "@/types/casos.types";
import { normalizarTexto, sedesIguales } from "@/utils/normalizers";

// ─── Tipo compartido ──────────────────────────────────────────
export interface CasoUI {
  id: number;
  numeracionCaso: string;
  estadoGeneral: string;
  descripcion: string;
  sucursal: string;
  sucursalId: number | null;
  cliente: string;
  modelo: string;
  garantia: string;
  numeroCasoDealer: string | null;
  estadoCaso: string;
  tipoTrabajo: string;
  fechaIngreso: string | null;
  fechaInicio: string | null;
  fechaSalida: string | null;
  periodoMensual: string | null;
  // SLA: días hábiles (fecha_inicio → fecha_salida o hoy). Tiempo del técnico.
  sla: number | null;
  // Duración: días calendario (fecha_ingreso → fecha_salida o hoy). Total en taller.
  duracion: number | null;
  clasificacionSLA: "A TIEMPO" | "APLAZADO" | "ATRASADO" | null;
  descripcionTecnica: string | null;
  serie: string;
  dni: string;
  clienteId: number | null;
  clienteTelefono: string;
  clienteCorreo: string;
  equipoId: number | null;
  equipoTipo: string;
}

// Caso de reposición (tabla casos_reposicion) para la pestaña homónima
export interface CasoReposicionUI {
  id: number;
  codigo_caso: string;
  serie_equipo: string;
  tipo_equipo: string | null;
  ubicacion: string;
  fecha: string;
  repuestos?: { codigo: string; nombre: string; cantidad: number }[];
}

interface Sucursal {
  id: number;
  nombre_ciudad: string;
}

export interface RepuestoCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  nombre_traducido: string | null;
  codigo_sap: string | null;
  modelos_compatibles: string | null;
  precio_venta: number | null;
}

export interface ServicioCatalogo {
  id: number;
  codigo: string;
  nombre: string;
  marca: string | null;
  precio_sin_igv: number | null;
}

interface Props {
  casos: CasoUI[];
  sucursales: Sucursal[];
  clientes: ClienteDB[];
  equipos: EquipoDB[];
  clientesEquipos: { cliente_id: number; equipo_id: number }[];
  repuestos: RepuestoCatalogo[];
  servicios: ServicioCatalogo[];
  isAdmin: boolean;
  userSucursal: string;
  userSucursalesNombres?: string[];
  userSucursalId?: number | null;
  userEmail: string;
  sucursalesDisponibles?: string[];
  periodosDisponibles?: string[];
  tiposTrabajoDisponibles?: string[];
  equiposDisponibles?: string[];
  casosReposicion?: CasoReposicionUI[];
  verGlobal?: boolean;    // admin o comercial → ve todas las sucursales
  soloLectura?: boolean;  // comercial / subdealer → sin acciones de edición
}

// ─── Constantes ───────────────────────────────────────────────
const PAGE_SIZE = 25;

const SLA_BADGE: Record<string, string> = {
  "A TIEMPO": "bg-green-900/40 text-green-400 border-green-500/30",
  APLAZADO: "bg-yellow-900/40 text-yellow-400 border-yellow-500/30",
  ATRASADO: "bg-red-900/40 text-red-400 border-red-500/30",
};

const ESTADO_BADGE: Record<string, string> = {
  CERRADO: "bg-indigo-900/40 text-indigo-300 border-indigo-500/30",
  ABIERTO: "bg-amber-900/40 text-amber-300 border-amber-500/30",
};

function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// Recalcula SLA, Duración y clasificación en vivo a partir de las fechas
// del caso. Los valores vienen precalculados del servidor pero quedan
// obsoletos tras mutaciones locales (registrar recepción/salida, forzar
// fechas/cierre, editar). Replica la misma fórmula que el servidor.
function recalcularMetricas(c: CasoUI): CasoUI {
  // "Hoy" en zona Lima (UTC-5) para coincidir con el cálculo del servidor.
  const hoy = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

  // Cierres especiales (DEVUELTO / CAMBIO DE EQUIPO): el SLA no cuenta → null.
  const sinSla = ESTADOS_SIN_SLA.includes(c.estadoCaso);
  // Inicio del SLA: fecha de inicio; si no hay, se usa la fecha de ingreso
  // (igual que el servidor). Al introducir luego fecha_inicio, se recalcula solo.
  const inicioSla = c.fechaInicio || c.fechaIngreso;
  const slaRaw = !sinSla && inicioSla ? contarDiasHabiles(inicioSla, c.fechaSalida ?? hoy) : null;
  const sla = slaRaw !== null && slaRaw >= 0 ? slaRaw : null;

  const durRaw = c.fechaIngreso ? diferenciaDiasCalendario(c.fechaIngreso, c.fechaSalida ?? hoy) : null;
  const duracion = durRaw !== null && durRaw >= 0 ? durRaw : null;

  let clasificacionSLA: CasoUI["clasificacionSLA"] = null;
  if (!sinSla && sla !== null) {
    const plazo = PLAZOS_IDEALES[c.tipoTrabajo];
    if (plazo) {
      clasificacionSLA = sla <= plazo ? "A TIEMPO" : sla <= plazo * 2 ? "APLAZADO" : "ATRASADO";
    }
  }

  return { ...c, sla, duracion, clasificacionSLA };
}

// ─── Exportación a CSV ────────────────────────────────────────
// Genera un CSV (UTF-8 con BOM, separador ";") con TODOS los casos recibidos
// (los filtrados, no solo la página visible). Incluye también los datos que la
// tabla NO muestra: cliente y equipo completos, fechas, dealer system y las dos
// descripciones. CSV (no XLSX) porque es client-side, instantáneo y sin librerías.
const COLUMNAS_EXPORT_CASOS: { header: string; valor: (c: CasoUI) => string | number | null }[] = [
  { header: "N° Caso", valor: (c) => c.numeracionCaso },
  { header: "Estado general", valor: (c) => c.estadoGeneral },
  { header: "Estado del caso", valor: (c) => (c.estadoCaso === "SIN ESTADO" ? "" : c.estadoCaso) },
  { header: "Garantía", valor: (c) => c.garantia },
  { header: "Tipo de trabajo", valor: (c) => (c.tipoTrabajo === "SIN TIPO" ? "" : c.tipoTrabajo) },
  { header: "Sucursal", valor: (c) => c.sucursal },
  { header: "Cliente", valor: (c) => c.cliente },
  { header: "DNI / RUC", valor: (c) => c.dni },
  { header: "Teléfono", valor: (c) => c.clienteTelefono },
  { header: "Correo", valor: (c) => c.clienteCorreo },
  { header: "Tipo de equipo", valor: (c) => c.equipoTipo },
  { header: "Modelo", valor: (c) => c.modelo },
  { header: "Serie", valor: (c) => c.serie },
  { header: "N° Caso Dealer System", valor: (c) => c.numeroCasoDealer ?? "" },
  { header: "Fecha de ingreso", valor: (c) => c.fechaIngreso ?? "" },
  { header: "Fecha de inicio", valor: (c) => c.fechaInicio ?? "" },
  { header: "Fecha de salida", valor: (c) => c.fechaSalida ?? "" },
  { header: "Período", valor: (c) => c.periodoMensual ?? "" },
  { header: "SLA (días hábiles)", valor: (c) => c.sla ?? "" },
  { header: "Duración (días)", valor: (c) => c.duracion ?? "" },
  { header: "Clasificación SLA", valor: (c) => c.clasificacionSLA ?? "" },
  { header: "Descripción de la falla", valor: (c) => c.descripcion },
  { header: "Trabajo realizado", valor: (c) => c.descripcionTecnica ?? "" },
];

function escaparCampoCSV(valor: string | number | null): string {
  const s = valor === null || valor === undefined ? "" : String(valor);
  // RFC 4180: si contiene el separador, comillas o saltos de línea → entre
  // comillas dobles, duplicando las comillas internas.
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function exportarCasosCSV(casos: CasoUI[]) {
  const SEP = ";";
  const lineas = [
    COLUMNAS_EXPORT_CASOS.map((col) => escaparCampoCSV(col.header)).join(SEP),
    ...casos.map((c) => COLUMNAS_EXPORT_CASOS.map((col) => escaparCampoCSV(col.valor(c))).join(SEP)),
  ];
  // BOM (﻿) para que Excel reconozca UTF-8 (acentos correctos); CRLF entre filas.
  const contenido = String.fromCharCode(0xfeff) + lineas.join("\r\n");
  const blob = new Blob([contenido], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const fecha = new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10); // hoy (Lima)
  const a = document.createElement("a");
  a.href = url;
  a.download = `casos_${fecha}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Componente Principal ─────────────────────────────────────
export function CasosClientWrapper({
  casos: casosIniciales,
  sucursales,
  clientes,
  equipos,
  clientesEquipos,
  repuestos,
  servicios,
  isAdmin,
  userSucursal,
  userSucursalesNombres = [],
  userSucursalId,
  userEmail,
  sucursalesDisponibles = [],
  periodosDisponibles = [],
  tiposTrabajoDisponibles = [],
  equiposDisponibles = [],
  casosReposicion = [],
  verGlobal = isAdmin,
  soloLectura = false,
}: Props) {
  const router = useRouter();
  const [isPendingDelete, startDelete] = useTransition();

  // ── Estado de datos ──────────────────────────────────────────
  const [casos, setCasos] = useState<CasoUI[]>(casosIniciales);

  // ── Estado de filtros ────────────────────────────────────────
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<"TODOS" | "ABIERTO" | "CERRADO">("TODOS");
  const [page, setPage] = useState(1);

  // ── Filtros avanzados (réplica Estadísticas) ─────────────────
  const [sucursalFiltro, setSucursalFiltro] = useState<string[]>(verGlobal ? [] : (userSucursalesNombres.length > 0 ? userSucursalesNombres : [userSucursal]));
  const [periodoFiltro, setPeriodoFiltro] = useState<string[]>([]);
  const [tipoFiltro, setTipoFiltro] = useState<string[]>([]);
  const [equipoFiltro, setEquipoFiltro] = useState<string[]>([]);
  const [openSucursal, setOpenSucursal] = useState(false);
  const [openPeriodo, setOpenPeriodo] = useState(false);
  const [openTipo, setOpenTipo] = useState(false);
  const [openEquipo, setOpenEquipo] = useState(false);

  const closeAllDropdowns = () => { setOpenSucursal(false); setOpenPeriodo(false); setOpenTipo(false); setOpenEquipo(false); };

  const hayFiltrosAvanzados = sucursalFiltro.length > 0 || periodoFiltro.length > 0 || tipoFiltro.length > 0 || equipoFiltro.length > 0;

  const handleLimpiarFiltrosAvanzados = () => {
    setSucursalFiltro(verGlobal ? [] : (userSucursalesNombres.length > 0 ? userSucursalesNombres : [userSucursal]));
    setPeriodoFiltro([]);
    setTipoFiltro([]);
    setEquipoFiltro([]);
    setPage(1);
  };

  // ── Estado de orden por cabecera (efímero, se pierde al recargar) ──
  // Si sortCol es null se aplica el orden por defecto (abiertos primero, etc).
  // Si está seteado, override total: ordena por esa columna en la dirección dada.
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const handleSort = (col: string) => {
    if (sortCol === col) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(col);
      setSortDir("asc");
    }
    setPage(1);
  };

  // ── Estado de modales ────────────────────────────────────────
  const [casoDetalle, setCasoDetalle] = useState<CasoUI | null>(null);
  const [casoEliminar, setCasoEliminar] = useState<CasoUI | null>(null);
  const [mostrarCrear, setMostrarCrear] = useState(false);
  // Pestaña activa del módulo: casos regulares vs. casos de reposición
  const [vistaActiva, setVistaActiva] = useState<"casos" | "reposicion">("casos");
  // Precarga para crear un caso a partir de un caso de reposición
  const [repoPrefill, setRepoPrefill] = useState<null | {
    casoReposicionId: number | null;
    sucursalId: number | null;
    clienteId: number | null;
    clienteNombre: string;
    clienteDocumento: string;
    clienteTelefono: string | null;
    clienteCorreo: string | null;
    serie: string;
    modelo: string;
  }>(null);
  // Caso de reposición expandido (previsualización de repuestos en la pestaña).
  const [repoExpandido, setRepoExpandido] = useState<number | null>(null);
  const [elimError, setElimError] = useState("");
  
  // ── Estado Nuevo Caso ────────────────────────────────────────
  const [openNuevoCasoMenu, setOpenNuevoCasoMenu] = useState(false);
  const [mostrarCuestionarios, setMostrarCuestionarios] = useState(false);
  const [cuestionarioSeleccionado, setCuestionarioSeleccionado] = useState<any>(null);

  // ── Conteo de formularios NUEVOS (sin caso creado) ───────────
  // El badge reacciona solo a cuestionarios nuevos; los procesados se ignoran.
  const [nuevosCount, setNuevosCount] = useState(0);

  const cargarConteoNuevos = useCallback(async () => {
    const data = await obtenerCuestionariosPendientes();
    if (!Array.isArray(data)) return;
    const nuevos = data.filter((c: any) => !c.casos || c.casos.length === 0).length;
    setNuevosCount(nuevos);
  }, []);

  // Carga al montar y se refresca al cerrar/abrir el modal de formularios.
  useEffect(() => {
    cargarConteoNuevos();
  }, [cargarConteoNuevos, mostrarCuestionarios]);

  // ── Filtrado ─────────────────────────────────────────────────
  const casosFiltrados = useMemo(() => {
    // Búsqueda sin tildes: "jaén"/"huánuco" (forma natural en español) encuentra
    // los registros guardados como "Jaen"/"Huanuco".
    const q = normalizarTexto(busqueda);
    return casos.filter((c) => {
      if (filtroEstado !== "TODOS" && c.estadoGeneral !== filtroEstado) return false;
      if (sucursalFiltro.length > 0 && !sucursalFiltro.includes(c.sucursal)) return false;
      if (periodoFiltro.length > 0 && (!c.periodoMensual || !periodoFiltro.includes(c.periodoMensual))) return false;
      if (tipoFiltro.length > 0 && !tipoFiltro.includes(c.tipoTrabajo)) return false;
      if (equipoFiltro.length > 0) {
        const matchesAny = equipoFiltro.some(f => {
          if (f === "SIN_EQUIPO") return !c.modelo || c.modelo.trim() === "";
          if (f === "Dron" || f === "Generador" || f === "Bateria" || f === "Otros") return agruparEquipo(c.modelo) === f;
          return c.modelo?.toUpperCase().includes(f.toUpperCase());
        });
        if (!matchesAny) return false;
      }
      if (!q) return true;
      return (
        normalizarTexto(c.numeracionCaso).includes(q) ||
        normalizarTexto(c.cliente).includes(q) ||
        normalizarTexto(c.modelo).includes(q) ||
        normalizarTexto(c.sucursal).includes(q) ||
        normalizarTexto(c.estadoCaso).includes(q)
      );
    });
  }, [casos, busqueda, filtroEstado, sucursalFiltro, periodoFiltro, tipoFiltro, equipoFiltro]);

  // ── Ordenamiento ─────────────────────────────────────────────
  // Si el usuario clickeó una cabecera (sortCol != null), aplicamos solo
  // ese orden. Si no, usamos el orden jerárquico por defecto.
  const casosOrdenados = useMemo(() => {
    const arr = [...casosFiltrados];

    // ── Override por cabecera ──────────────────────────────────
    if (sortCol) {
      // Helper: nulls/empty siempre al final (independiente de la dirección)
      const cmp = (a: CasoUI, b: CasoUI): number => {
        const getVal = (c: CasoUI): string | number | null => {
          switch (sortCol) {
            case "numeracionCaso": return c.numeracionCaso;
            case "estadoGeneral":  return c.estadoGeneral;
            case "sucursal":       return c.sucursal;
            case "cliente":        return c.cliente;
            case "modelo":         return c.modelo;
            case "estadoCaso":     return c.estadoCaso;
            case "tipoTrabajo":    return c.tipoTrabajo;
            case "fechaIngreso":   return c.fechaIngreso;
            case "fechaSalida":    return c.fechaSalida;
            case "duracion":       return c.duracion;
            case "sla":            return c.sla;
            case "clasificacionSLA": return c.clasificacionSLA;
            default: return null;
          }
        };
        const aVal = getVal(a);
        const bVal = getVal(b);
        const aNull = aVal == null || aVal === "" || aVal === "SIN ESTADO" || aVal === "SIN TIPO";
        const bNull = bVal == null || bVal === "" || bVal === "SIN ESTADO" || bVal === "SIN TIPO";
        if (aNull && bNull) return 0;
        if (aNull) return 1;
        if (bNull) return -1;
        let base: number;
        if (typeof aVal === "number" && typeof bVal === "number") {
          base = aVal - bVal;
        } else {
          base = String(aVal).localeCompare(String(bVal), "es", { numeric: true });
        }
        return sortDir === "asc" ? base : -base;
      };
      arr.sort(cmp);
      return arr;
    }

    // ── Orden por defecto (jerárquico) ─────────────────────────
    return arr.sort((a, b) => {
      // 1° Nivel: ABIERTO antes que CERRADO
      const aAbierto = a.estadoGeneral === "ABIERTO" ? 0 : 1;
      const bAbierto = b.estadoGeneral === "ABIERTO" ? 0 : 1;
      if (aAbierto !== bAbierto) return aAbierto - bAbierto;

      // 2° Nivel (solo abiertos): sin fecha de ingreso primero
      if (a.estadoGeneral === "ABIERTO") {
        const aSinIngreso = !a.fechaIngreso ? 0 : 1;
        const bSinIngreso = !b.fechaIngreso ? 0 : 1;
        if (aSinIngreso !== bSinIngreso) return aSinIngreso - bSinIngreso;

        // 3° Nivel: mayor duración primero (más tiempo en el taller).
        if (a.fechaIngreso && b.fechaIngreso) {
          const diasA = a.duracion ?? 0;
          const diasB = b.duracion ?? 0;
          return diasB - diasA;
        }
      }

      return 0;
    });
  }, [casosFiltrados, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(casosOrdenados.length / PAGE_SIZE));
  const casosPagina = casosOrdenados.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Resetear página al cambiar filtros
  const handleBusqueda = (v: string) => {
    setBusqueda(v);
    setPage(1);
  };
  const handleFiltroEstado = (v: "TODOS" | "ABIERTO" | "CERRADO") => {
    setFiltroEstado(v);
    setPage(1);
  };

  // ── Handlers CRUD ────────────────────────────────────────────

  const handleCrearSuccess = (nuevoCaso: CasoUI) => {
    setCasos((prev) => [nuevoCaso, ...prev]);
    setMostrarCrear(false);
    setRepoPrefill(null);
    // Si el caso se creó desde un formulario, ese cuestionario deja de ser nuevo.
    cargarConteoNuevos();
  };

  // Abre el formulario de creación precargado desde un caso de reposición.
  // Cliente fijo "GRUPO QTC" (RUC 20601844916): se reutiliza si ya existe,
  // se crea si no. Sucursal: coincidencia por nombre con la ubicación.
  const RUC_GRUPO_QTC = "20601844916";
  const abrirCrearDesdeReposicion = (cr: CasoReposicionUI) => {
    // Coincidencia sin tildes: la ubicación del caso de reposición puede venir
    // de un Excel con "Jaén"/"Huánuco" mientras la sede en BD es "Jaen"/"Huanuco".
    // Sin esto, el caso se creaba con la sede equivocada (o ninguna) en silencio.
    const suc = sucursales.find((s) => sedesIguales(s.nombre_ciudad, cr.ubicacion));
    // Buscar por RUC (identificador único y fiable). El nombre en BD puede ser
    // "GRUPO QTC S.A.C." u otra variante, así que NO se puede matchear por nombre
    // exacto. Fallback: por nombre que contenga "GRUPO QTC".
    const qtc =
      clientes.find((c) => (c.documento ?? "").trim() === RUC_GRUPO_QTC) ??
      clientes.find((c) => (c.nombre ?? "").trim().toUpperCase().includes("GRUPO QTC")) ??
      null;
    setRepoPrefill({
      casoReposicionId: cr.id,
      sucursalId: suc?.id ?? null,
      clienteId: qtc?.id ?? null,
      // Si existe, usar su nombre canónico de BD; si no, el fijo.
      clienteNombre: qtc?.nombre ?? "GRUPO QTC",
      // Si el cliente ya existe en BD se usa su RUC real; si no, el RUC fijo de Grupo QTC.
      clienteDocumento: (qtc?.documento || "").trim() || RUC_GRUPO_QTC,
      // Se arrastra el teléfono/correo reales del cliente existente para que el
      // PUT de actualización no los sobrescriba con null (pérdida de datos).
      clienteTelefono: qtc?.telefono ?? null,
      clienteCorreo: qtc?.email ?? null,
      serie: cr.serie_equipo ?? "",
      modelo: cr.tipo_equipo ?? "",
    });
    setCuestionarioSeleccionado(null);
    setMostrarCrear(true);
  };

  const handleEditarSuccess = (casoActualizado: CasoUI) => {
    const actualizado = recalcularMetricas(casoActualizado);
    setCasos((prev) =>
      prev.map((c) => (c.id === actualizado.id ? actualizado : c))
    );
    if (casoDetalle?.id === actualizado.id) setCasoDetalle(actualizado);
  };

  const handleEliminar = () => {
    if (!casoEliminar) return;
    setElimError("");
    startDelete(async () => {
      const res = await eliminarCaso(casoEliminar.id);
      if (res.error) {
        setElimError(res.error);
        return;
      }
      setCasos((prev) => prev.filter((c) => c.id !== casoEliminar.id));
      if (casoDetalle?.id === casoEliminar.id) setCasoDetalle(null);
      setCasoEliminar(null);
      router.refresh();
    });
  };

  const handleIngresado = (casoId: number, fechaIngreso: string, estadoCaso?: string) => {
    const cambios = estadoCaso ? { fechaIngreso, estadoCaso } : { fechaIngreso };
    setCasos((prev) =>
      prev.map((c) => (c.id === casoId ? recalcularMetricas({ ...c, ...cambios }) : c))
    );
    if (casoDetalle?.id === casoId) {
      setCasoDetalle((prev) => prev ? recalcularMetricas({ ...prev, ...cambios }) : prev);
    }
  };

  const handleSalida = (casoId: number, fechaSalida: string, estadoCaso?: string) => {
    const cambios = { fechaSalida, estadoGeneral: "CERRADO", ...(estadoCaso ? { estadoCaso } : {}) };
    setCasos((prev) =>
      prev.map((c) => (c.id === casoId ? recalcularMetricas({ ...c, ...cambios }) : c))
    );
    if (casoDetalle?.id === casoId) {
      setCasoDetalle((prev) => prev ? recalcularMetricas({ ...prev, ...cambios }) : prev);
    }
  };

  // ─────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      {/* Pestañas: Casos / Casos de reposición */}
      <div className="flex items-center gap-1 border-b border-slate-800">
        {([
          { id: "casos", label: "Casos" },
          { id: "reposicion", label: "Casos de reposición" },
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setVistaActiva(t.id)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 -mb-px transition-colors ${
              vistaActiva === t.id
                ? "border-indigo-500 text-white"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {vistaActiva === "casos" && (
      <>
      {/* Barra de herramientas */}
      <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
        {/* Búsqueda */}
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
          <input
            type="text"
            placeholder="Buscar por caso, cliente, equipo..."
            value={busqueda}
            onChange={(e) => handleBusqueda(e.target.value)}
            className="w-full pl-9 pr-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
          {busqueda && (
            <button
              onClick={() => handleBusqueda("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="hidden sm:block flex-1" />

        {/* Exportar a CSV — disponible para TODOS (incluido solo lectura). Exporta
            todos los casos filtrados (no solo la página visible). */}
        <button
          onClick={() => exportarCasosCSV(casosOrdenados)}
          disabled={casosFiltrados.length === 0}
          title="Exportar todos los casos filtrados a CSV (se abre en Excel)"
          className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-semibold rounded-xl border border-slate-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
        >
          <Download className="w-4 h-4" />
          <span className="hidden sm:inline">Exportar</span>
          <span className="text-xs text-slate-400">({casosFiltrados.length})</span>
        </button>

        {/* Botón formulario + nuevo caso — oculto para roles de solo lectura (comercial) */}
        {!soloLectura && (
        <div className="flex items-center gap-2">
          <FormularioDropdown />
          
          <div className="relative">
            <button
              onClick={() => setOpenNuevoCasoMenu(!openNuevoCasoMenu)}
              className="flex items-center gap-2 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-all shadow-lg shadow-indigo-600/20 focus:outline-none relative"
            >
              <Plus className="w-4 h-4" />
              Nuevo Caso
              {/* Badge: solo se muestra si hay formularios NUEVOS pendientes */}
              {nuevosCount > 0 && (
                <span
                  className="absolute -top-2 -right-2 min-w-[20px] h-5 px-1 flex items-center justify-center bg-red-500 border-2 border-slate-900 rounded-full text-[10px] font-bold text-white animate-pulse"
                  title={`${nuevosCount} formulario(s) nuevo(s) pendiente(s)`}
                >
                  {nuevosCount > 99 ? "99+" : nuevosCount}
                </span>
              )}
            </button>
            
            {openNuevoCasoMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setOpenNuevoCasoMenu(false)} />
                <div className="absolute right-0 top-full mt-2 z-50 bg-slate-800 border border-slate-700 rounded-xl shadow-xl py-2 w-[min(16rem,calc(100vw-2rem))] flex flex-col">
                  <button
                    onClick={() => {
                      setOpenNuevoCasoMenu(false);
                      setCuestionarioSeleccionado(null);
                      setRepoPrefill(null);
                      setMostrarCrear(true);
                    }}
                    className="px-4 py-2.5 text-sm text-left text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
                  >
                    Ingresar caso manual
                  </button>
                  <button
                    onClick={() => {
                      setOpenNuevoCasoMenu(false);
                      setMostrarCuestionarios(true);
                    }}
                    className="px-4 py-2.5 text-sm text-left text-slate-300 hover:bg-slate-700 hover:text-white transition-colors flex items-center justify-between"
                  >
                    Ingresar desde formulario
                    <span className="text-[10px] bg-red-500/20 text-red-400 px-2 py-0.5 rounded-full font-semibold border border-red-500/30">NUEVO</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
        )}
      </div>

      {/* ── Filtros Avanzados (réplica Estadísticas Perfil 3) ─── */}
      <div className="sticky top-0 z-40 bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl p-4 shadow-xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-slate-500" />
            <span className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Filtros</span>
            <div className="ml-2 px-2 py-0.5 bg-slate-800 border border-slate-700 rounded text-[10px] text-slate-400 font-medium">
              {casosFiltrados.length} CASOS
            </div>
          </div>
          {(hayFiltrosAvanzados || filtroEstado !== "TODOS") && (
            <button
              onClick={() => { handleLimpiarFiltrosAvanzados(); setFiltroEstado("TODOS"); }}
              className="px-3 py-1 rounded-lg text-xs font-medium border border-slate-600 text-slate-500 hover:text-slate-200 hover:border-slate-400 transition-all"
            >
              ✕ Limpiar filtros
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3">

          {/* Estado General */}
          <div className="flex gap-1">
            {(["TODOS", "ABIERTO", "CERRADO"] as const).map((e) => (
              <button
                key={e}
                onClick={() => handleFiltroEstado(e)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  filtroEstado === e
                    ? "bg-indigo-600/25 border-indigo-500/40 text-indigo-300"
                    : "bg-slate-800 border-slate-700 text-slate-400 hover:text-slate-200"
                }`}
              >
                {e}
              </button>
            ))}
          </div>

          {/* Sucursal — multi-select con grupos */}
          {verGlobal ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => { closeAllDropdowns(); setOpenSucursal(!openSucursal); }}
                className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs flex items-center justify-between min-w-[150px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <span className="truncate pr-2">
                  {sucursalFiltro.length > 0 ? `${sucursalFiltro.length} sede(s)` : "Todas las sedes"}
                </span>
                <span className="text-[10px] opacity-70">▼</span>
              </button>
              {openSucursal && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setOpenSucursal(false)} />
                  <div className="absolute top-full mt-1 z-50 bg-slate-800 border border-slate-700 rounded-lg shadow-xl py-1 w-[min(16rem,calc(100vw-2rem))] max-h-72 overflow-y-auto">
                    <div className="flex gap-2 px-3 py-1.5 border-b border-slate-700">
                      <button onClick={() => setSucursalFiltro([])} className="text-[10px] text-slate-400 hover:text-slate-200">Limpiar</button>
                    </div>
                    {(() => {
                      const GRUPO_QTC = ["LIMA", "PIURA", "ICA", "CHICLAYO"];
                      const GRUPO_AMZ = ["BELLAVISTA", "PUCALLPA", "NUEVA CAJAMARCA", "HUANUCO", "HUÁNUCO", "JAEN", "JAÉN", "YURIMAGUAS"];
                      const qtcSedes = sucursalesDisponibles.filter(s => GRUPO_QTC.some(g => s.toUpperCase().includes(g)));
                      const amzSedes = sucursalesDisponibles.filter(s => GRUPO_AMZ.some(g => s.toUpperCase().includes(g)));
                      const toggleSede = (s: string) => setSucursalFiltro(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
                      const toggleGroup = (sedes: string[]) => {
                        const allSelected = sedes.every(s => sucursalFiltro.includes(s));
                        if (allSelected) setSucursalFiltro(prev => prev.filter(s => !sedes.includes(s)));
                        else setSucursalFiltro(prev => [...new Set([...prev, ...sedes])]);
                      };
                      return (
                        <>
                          <div>
                            <label className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer border-b border-slate-700/50">
                              <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                                checked={qtcSedes.length > 0 && qtcSedes.every(s => sucursalFiltro.includes(s))}
                                onChange={() => toggleGroup(qtcSedes)} />
                              <span className="text-xs text-indigo-300 font-semibold">🏙 Grupo QTC</span>
                            </label>
                            {qtcSedes.map(s => (
                              <label key={s} className="flex items-center px-5 py-1 hover:bg-slate-700/30 cursor-pointer">
                                <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                                  checked={sucursalFiltro.includes(s)} onChange={() => toggleSede(s)} />
                                <span className="text-xs text-slate-300">{s}</span>
                              </label>
                            ))}
                          </div>
                          <div>
                            <label className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer border-b border-slate-700/50">
                              <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                                checked={amzSedes.length > 0 && amzSedes.every(s => sucursalFiltro.includes(s))}
                                onChange={() => toggleGroup(amzSedes)} />
                              <span className="text-xs text-emerald-300 font-semibold">🌿 Grupo QTC Amazonas</span>
                            </label>
                            {amzSedes.map(s => (
                              <label key={s} className="flex items-center px-5 py-1 hover:bg-slate-700/30 cursor-pointer">
                                <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                                  checked={sucursalFiltro.includes(s)} onChange={() => toggleSede(s)} />
                                <span className="text-xs text-slate-300">{s}</span>
                              </label>
                            ))}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="px-3 py-1.5 bg-slate-800/50 border border-slate-700/50 rounded-lg text-xs text-slate-500 font-medium">
              Sede: <span className="text-slate-300 uppercase">{userSucursalesNombres.length > 0 ? userSucursalesNombres.join(", ") : userSucursal}</span>
            </div>
          )}

          {/* Tipo de Trabajo — multi-select */}
          <div className="relative">
            <button
              type="button"
              onClick={() => { closeAllDropdowns(); setOpenTipo(!openTipo); }}
              className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs flex items-center justify-between min-w-[140px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <span className="truncate pr-2">
                {tipoFiltro.length > 0 ? `${tipoFiltro.length} tipo(s)` : "Todos los tipos"}
              </span>
              <span className="text-[10px] opacity-70">▼</span>
            </button>
            {openTipo && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setOpenTipo(false)} />
                <div className="absolute top-full mt-1 z-50 bg-slate-800 border border-slate-700 rounded-lg shadow-xl py-1 w-[min(14rem,calc(100vw-2rem))] max-h-60 overflow-y-auto">
                  <div className="flex gap-2 px-3 py-1.5 border-b border-slate-700">
                    <button onClick={() => setTipoFiltro([])} className="text-[10px] text-slate-400 hover:text-slate-200">Limpiar</button>
                  </div>
                  {tiposTrabajoDisponibles.map(t => (
                    <label key={t} className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer">
                      <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                        checked={tipoFiltro.includes(t)}
                        onChange={() => setTipoFiltro(prev => prev.includes(t) ? prev.filter(x => x !== t) : [...prev, t])} />
                      <span className="text-xs text-slate-300">{t}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Periodo — multi-select */}
          <div className="relative">
            <button
              type="button"
              onClick={() => { closeAllDropdowns(); setOpenPeriodo(!openPeriodo); }}
              className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs flex items-center justify-between min-w-[140px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <span className="truncate pr-2">
                {periodoFiltro.length > 0 ? `${periodoFiltro.length} periodo(s)` : "Todos los periodos"}
              </span>
              <span className="text-[10px] opacity-70">▼</span>
            </button>
            {openPeriodo && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setOpenPeriodo(false)} />
                <div className="absolute top-full mt-1 z-50 bg-slate-800 border border-slate-700 rounded-lg shadow-xl py-1 w-[min(12rem,calc(100vw-2rem))] max-h-60 overflow-y-auto">
                  <div className="flex gap-2 px-3 py-1.5 border-b border-slate-700">
                    <button onClick={() => setPeriodoFiltro([])} className="text-[10px] text-slate-400 hover:text-slate-200">Limpiar</button>
                  </div>
                  {periodosDisponibles.map(p => (
                    <label key={p} className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer">
                      <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                        checked={periodoFiltro.includes(p)}
                        onChange={() => setPeriodoFiltro(prev => prev.includes(p) ? prev.filter(x => x !== p) : [...prev, p])} />
                      <span className="text-xs text-slate-300">{p}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Equipo — Categorías con submodelos */}
          <div className="relative">
            <button
              type="button"
              onClick={() => { closeAllDropdowns(); setOpenEquipo(!openEquipo); }}
              className="px-3 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs flex items-center justify-between min-w-[150px] text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <span className="truncate pr-2">
                {equipoFiltro.length > 0 ? `${equipoFiltro.length} filtro(s)` : "Todos los equipos"}
              </span>
              <span className="text-[10px] opacity-70">▼</span>
            </button>
            {openEquipo && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setOpenEquipo(false)} />
                <div className="absolute top-full mt-1 z-50 bg-slate-800 border border-slate-700 rounded-lg shadow-xl py-1 w-[min(16rem,calc(100vw-2rem))] max-h-72 overflow-y-auto">
                  <div className="flex gap-2 px-3 py-1.5 border-b border-slate-700">
                    <button onClick={() => setEquipoFiltro([])} className="text-[10px] text-slate-400 hover:text-slate-200">Limpiar</button>
                  </div>
                  <label className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer">
                    <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                      checked={equipoFiltro.includes("SIN_EQUIPO")}
                      onChange={() => setEquipoFiltro(prev => prev.includes("SIN_EQUIPO") ? prev.filter(x => x !== "SIN_EQUIPO") : [...prev, "SIN_EQUIPO"])} />
                    <span className="text-xs text-slate-400 italic">(Vacío / Sin equipo)</span>
                  </label>
                  {([
                    { cat: "Dron", icon: "🚁", color: "text-blue-300", modelos: ["T100", "T25", "T25P", "T40", "T50", "T70P"] },
                    { cat: "Generador", icon: "⚡", color: "text-cyan-300", modelos: ["D12000IE", "D12000IEP", "D14000IE", "D6000IE"] },
                    { cat: "Bateria", icon: "🔋", color: "text-fuchsia-300", modelos: ["DB1560", "DB2160", "DB800"] },
                    { cat: "Otros", icon: "📦", color: "text-slate-400", modelos: [] },
                  ] as { cat: string; icon: string; color: string; modelos: string[] }[]).map(({ cat, icon, color, modelos }) => (
                    <div key={cat}>
                      <label className="flex items-center px-3 py-1.5 hover:bg-slate-700/50 cursor-pointer border-t border-slate-700/50">
                        <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                          checked={equipoFiltro.includes(cat)}
                          onChange={() => setEquipoFiltro(prev => prev.includes(cat) ? prev.filter(x => x !== cat) : [...prev, cat])} />
                        <span className={`text-xs font-semibold ${color}`}>{icon} {cat}</span>
                      </label>
                      {modelos.map(m => (
                        <label key={m} className="flex items-center px-6 py-1 hover:bg-slate-700/30 cursor-pointer">
                          <input type="checkbox" className="mr-2 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                            checked={equipoFiltro.includes(m)}
                            onChange={() => setEquipoFiltro(prev => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m])} />
                          <span className="text-xs text-slate-400">{m}</span>
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>

        </div>
      </div>

      {/* Tabla */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-[11px]">
            <thead className="bg-slate-800 sticky top-0 z-10">
              <tr>
                <SortableTh col="numeracionCaso"   sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>N°</SortableTh>
                <SortableTh col="estadoGeneral"   sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Estado</SortableTh>
                <SortableTh col="sucursal"        sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Sucursal</SortableTh>
                <SortableTh col="cliente"         sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Cliente</SortableTh>
                <SortableTh col="modelo"          sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Modelo</SortableTh>
                <SortableTh col="estadoCaso"      sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Estado Caso</SortableTh>
                <SortableTh col="tipoTrabajo"     sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Tipo Trabajo</SortableTh>
                <SortableTh col="fechaIngreso"    sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Ingreso</SortableTh>
                <SortableTh col="fechaSalida"     sortCol={sortCol} sortDir={sortDir} onSort={handleSort}>Salida</SortableTh>
                <SortableTh col="duracion"        sortCol={sortCol} sortDir={sortDir} onSort={handleSort} align="center">Duración</SortableTh>
                <SortableTh col="sla"             sortCol={sortCol} sortDir={sortDir} onSort={handleSort} align="center">SLA</SortableTh>
                <th className="text-center px-2 py-2 text-slate-400 font-semibold uppercase tracking-wide whitespace-nowrap">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {casosPagina.length === 0 ? (
                <tr>
                  <td colSpan={12} className="text-center py-12 text-slate-600 text-sm">
                    {busqueda || filtroEstado !== "TODOS"
                      ? "Sin resultados para los filtros seleccionados."
                      : "No hay casos registrados."}
                  </td>
                </tr>
              ) : (
                casosPagina.map((c) => (
                  <tr
                    key={c.id}
                    className="border-t border-slate-800 hover:bg-slate-800/40 transition-colors cursor-pointer"
                    onClick={() => setCasoDetalle(c)}
                  >
                    <td className="px-2 py-2 text-slate-400 font-mono whitespace-nowrap">{c.numeracionCaso}</td>
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                          ESTADO_BADGE[c.estadoGeneral] ?? "bg-slate-800 text-slate-400 border-slate-700"
                        }`}
                      >
                        {c.estadoGeneral}
                      </span>
                    </td>
                    <td className="px-2 py-2 text-slate-300 max-w-[90px] truncate" title={c.sucursal}>{c.sucursal}</td>
                    <td className="px-2 py-2 text-slate-400 max-w-[120px] truncate" title={c.cliente}>{c.cliente || "—"}</td>
                    <td className="px-2 py-2 text-slate-400 max-w-[100px] truncate" title={c.modelo}>{c.modelo || "—"}</td>
                    <td className="px-2 py-2 text-slate-400 max-w-[120px] truncate" title={c.estadoCaso}>{c.estadoCaso || "—"}</td>
                    <td className="px-2 py-2 text-slate-400 max-w-[120px] truncate" title={c.tipoTrabajo}>{c.tipoTrabajo === "SIN TIPO" ? "—" : c.tipoTrabajo}</td>
                    <td className="px-2 py-2 text-slate-400 font-mono whitespace-nowrap">{formatFecha(c.fechaIngreso)}</td>
                    <td className="px-2 py-2 text-slate-400 font-mono whitespace-nowrap">{formatFecha(c.fechaSalida)}</td>
                    {/* Duración: días calendario fecha_ingreso → fecha_salida (o hoy si abierto) */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      {c.duracion === null ? (
                        <span className="text-slate-700">—</span>
                      ) : (
                        <span className={`font-mono font-semibold ${
                          c.duracion <= 5 ? "text-green-400"
                            : c.duracion <= 15 ? "text-yellow-400"
                            : "text-red-400"
                        }`}>{c.duracion}d</span>
                      )}
                    </td>
                    {/* SLA: días hábiles fecha_inicio → fecha_salida (o hoy si abierto) + clasificación */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      {c.sla === null ? (
                        <span className="text-slate-700">—</span>
                      ) : (
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="font-mono font-semibold text-slate-200">{c.sla}d</span>
                          {c.clasificacionSLA && (
                            <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${SLA_BADGE[c.clasificacionSLA]}`}>
                              {c.clasificacionSLA}
                            </span>
                          )}
                        </div>
                      )}
                    </td>
                      <td
                        className="px-3 py-2.5 text-center"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-center gap-1">
                          <button
                            title="Ver / Editar caso"
                            onClick={() => setCasoDetalle(c)}
                            className="p-1.5 text-slate-500 hover:text-indigo-400 hover:bg-indigo-400/10 rounded-lg transition-colors"
                          >
                            <PanelRightOpen className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin && (
                            <button
                              title="Eliminar"
                              onClick={() => { setCasoEliminar(c); setElimError(""); }}
                              className="p-1.5 text-slate-500 hover:text-red-400 hover:bg-red-400/10 rounded-lg transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginación */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-800">
            <span className="text-xs text-slate-500">
              Página {page} de {totalPages} · {casosOrdenados.length} casos
            </span>
            <div className="flex gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
                className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 rounded-lg transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page === totalPages}
                className="p-1.5 text-slate-400 hover:text-slate-100 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-slate-800 rounded-lg transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      </>
      )}

      {/* ── Pestaña: Casos de reposición ───────────────────────── */}
      {vistaActiva === "reposicion" && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-800">
                <tr>
                  <th className="text-left px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide whitespace-nowrap">Código</th>
                  <th className="text-left px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide">Serie de equipo</th>
                  <th className="text-left px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide">Modelo</th>
                  <th className="text-left px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide">Ubicación</th>
                  <th className="text-center px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide whitespace-nowrap">Repuestos</th>
                  <th className="text-center px-4 py-3 text-[11px] text-slate-400 font-semibold uppercase tracking-wide whitespace-nowrap">Acción</th>
                </tr>
              </thead>
              <tbody>
                {casosReposicion.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-slate-600 text-sm">
                      No hay casos de reposición{!verGlobal ? ` para ${userSucursal}` : ""}.
                    </td>
                  </tr>
                ) : (
                  casosReposicion.map((cr) => {
                    const reps = cr.repuestos ?? [];
                    const abierto = repoExpandido === cr.id;
                    return (
                    <Fragment key={cr.id}>
                    <tr className="border-t border-slate-800 hover:bg-slate-800/40 transition-colors">
                      <td className="px-4 py-3 font-mono text-indigo-300 font-semibold whitespace-nowrap">{cr.codigo_caso}</td>
                      <td className="px-4 py-3 text-slate-300">{cr.serie_equipo || "—"}</td>
                      <td className="px-4 py-3 text-slate-300">{cr.tipo_equipo || "—"}</td>
                      <td className="px-4 py-3 text-slate-300">{cr.ubicacion || "—"}</td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {reps.length > 0 ? (
                          <button
                            onClick={() => setRepoExpandido(abierto ? null : cr.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1 rounded-lg transition-colors"
                          >
                            {abierto ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                            {abierto ? "Ocultar" : `Ver ${reps.length}`}
                          </button>
                        ) : (
                          <span className="text-slate-600 text-xs">Sin repuestos</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {soloLectura ? (
                          <span className="text-slate-600 text-xs">Solo lectura</span>
                        ) : (
                          <button
                            onClick={() => abrirCrearDesdeReposicion(cr)}
                            className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Crear caso
                          </button>
                        )}
                      </td>
                    </tr>
                    {abierto && reps.length > 0 && (
                      <tr className="bg-slate-950/40">
                        <td colSpan={6} className="px-3 sm:px-6 py-3">
                          <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-2">
                            Repuestos asociados ({reps.length}) — se copiarán al crear el caso
                          </p>
                          <ul className="space-y-1">
                            {reps.map((r, i) => (
                              <li key={i} className="text-xs text-slate-300 flex items-center gap-2">
                                <span className="font-mono text-indigo-300 shrink-0">{r.codigo}</span>
                                <span className="truncate">{r.nombre}</span>
                                <span className="text-slate-500 shrink-0">× {r.cantidad}</span>
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Vista Detallada */}
      {casoDetalle && (
        <ModalDetalleCaso
          caso={casoDetalle}
          userEmail={userEmail}
          isAdmin={isAdmin}
          soloLectura={soloLectura}
          sucursales={sucursales}
          clientes={clientes}
          repuestos={repuestos}
          servicios={servicios}
          onClose={() => setCasoDetalle(null)}
          onIngresado={handleIngresado}
          onSalida={handleSalida}
          onEditado={handleEditarSuccess}
        />
      )}

      {/* Modal: Crear */}
      {mostrarCrear && (
        <ModalCrearEditarCaso
          modo="crear"
          cuestionario={cuestionarioSeleccionado}
          sucursales={sucursales}
          clientes={clientes}
          equipos={equipos}
          clientesEquipos={clientesEquipos}
          isAdmin={isAdmin}
          userSucursalId={userSucursalId}
          reposicionPrefill={repoPrefill}
          onClose={() => {
            setMostrarCrear(false);
            setCuestionarioSeleccionado(null);
            setRepoPrefill(null);
          }}
          onSuccess={handleCrearSuccess}
        />
      )}

      {/* Modal: Formularios Pendientes */}
      {mostrarCuestionarios && (
        <ModalCuestionariosPendientes
          onClose={() => setMostrarCuestionarios(false)}
          onSelectCuestionario={(cuestionario) => {
            setMostrarCuestionarios(false);
            // Si el cuestionario ya tiene un caso creado, abrir ese caso
            // existente en vez del modal de crear.
            const casoId = cuestionario.casos?.[0]?.id;
            if (casoId) {
              const casoExistente = casos.find((c) => c.id === casoId);
              if (casoExistente) setCasoDetalle(casoExistente);
              return;
            }
            setCuestionarioSeleccionado(cuestionario);
            setMostrarCrear(true);
          }}
        />
      )}

      {/* Confirmación: Eliminar */}
      {casoEliminar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-red-900/30 border border-red-700/50">
                <AlertTriangle className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">Eliminar Caso</h3>
                <p className="text-xs text-slate-500">Esta acción no se puede deshacer.</p>
              </div>
            </div>
            <p className="text-sm text-slate-300">
              ¿Confirmas que deseas eliminar el caso{" "}
              <span className="font-mono text-red-400 font-bold">{casoEliminar.numeracionCaso}</span>?
            </p>
            {elimError && (
              <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/50 p-2 rounded-lg">
                {elimError}
              </p>
            )}
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setCasoEliminar(null); setElimError(""); }}
                className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-xl transition-all"
              >
                Cancelar
              </button>
              <button
                onClick={handleEliminar}
                disabled={isPendingDelete}
                className="flex items-center gap-2 px-4 py-2 bg-red-600 hover:bg-red-500 text-white text-sm font-semibold rounded-xl transition-all disabled:opacity-50"
              >
                {isPendingDelete ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Trash2 className="w-4 h-4" />
                )}
                {isPendingDelete ? "Eliminando..." : "Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Helper: cabecera de columna ordenable ────────────────────
// Muestra un icono ChevronsUpDown gris cuando la columna NO es la
// activa, y un ChevronUp / ChevronDown indigo cuando sí lo es.
function SortableTh({
  col,
  sortCol,
  sortDir,
  onSort,
  align = "left",
  children,
}: {
  col: string;
  sortCol: string | null;
  sortDir: "asc" | "desc";
  onSort: (col: string) => void;
  align?: "left" | "center";
  children: React.ReactNode;
}) {
  const activa = sortCol === col;
  const icono = !activa ? (
    <ChevronsUpDown className="w-3 h-3 text-slate-600 shrink-0" />
  ) : sortDir === "asc" ? (
    <ChevronUp className="w-3 h-3 text-indigo-400 shrink-0" />
  ) : (
    <ChevronDown className="w-3 h-3 text-indigo-400 shrink-0" />
  );

  return (
    <th
      onClick={() => onSort(col)}
      className={`${
        align === "center" ? "text-center" : "text-left"
      } px-2 py-2 font-semibold uppercase tracking-wide whitespace-nowrap cursor-pointer hover:bg-slate-700/60 select-none transition-colors ${
        activa ? "text-indigo-300" : "text-slate-400"
      }`}
    >
      <span className={`inline-flex items-center gap-1 ${align === "center" ? "justify-center w-full" : ""}`}>
        {children}
        {icono}
      </span>
    </th>
  );
}
