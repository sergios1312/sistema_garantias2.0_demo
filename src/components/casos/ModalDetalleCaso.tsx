"use client";

import { useState, useTransition, useEffect, useMemo, useRef } from "react";
import {
  X, ClipboardCheck, FileOutput, Loader2, Calendar, User, Cpu,
  MapPin, Wrench, Clock, Lock, Edit2, Save, XCircle, History, FileText,
  Phone, Mail, CheckCircle2, Tag, Hash, Search, Trash2, Package,
  Paperclip, Image as ImageIcon, Video, Download, ExternalLink,
  Upload, Link2, AlertTriangle,
} from "lucide-react";
import {
  registrarIngreso, registrarSalida,
  actualizarCaso, obtenerHistorialCaso,
  obtenerRepuestosDelCaso, guardarRepuestosCaso,
  obtenerServiciosDelCaso, guardarServiciosCaso,
  obtenerArchivosCaso, guardarClienteDeCaso, guardarEquipoDeCaso,
  forzarCierreCaso, forzarAperturaCaso,
  agregarArchivosACaso, eliminarArchivoDeCaso, actualizarLinkVideosCaso,
  obtenerHitosCaso,
  type CasoRepuestoRow, type CasoServicioRow, type ArchivoCaso, type ArchivoCasoConOrigen,
} from "@/app/(dashboard)/casos/casos-actions";
import type { Hito, HitosCaso } from "@/lib/hitos-caso";
import { puedeForzarEstadoCaso } from "@/lib/permisos";
import {
  generarPDFRegistroIngreso, generarPDFReporteSalida,
} from "@/lib/pdf/generar-pdf-casos";
import type { CasoUI, RepuestoCatalogo, ServicioCatalogo } from "./CasosClientWrapper";
import { TIPOS_EQUIPO, modelosPorTipo } from "@/lib/equipos-catalog";
import { normalizarTexto } from "@/utils/normalizers";
import { BuscadorClientes, type ClienteDB } from "@/components/ui/BuscadorClientes";
import {
  ESTADOS_CASO,
  ESTADOS_SIN_SLA,
  ESTADOS_QUE_PERMITEN_CIERRE,
  estadoParaFormulario,
  etiquetaEstadoCaso,
  normalizarEstadoCaso,
} from "@/types/casos.types";

// ── Constantes de la vista ──────────────────────────────────
const TIPOS_TRABAJO = [
  "REPARACION ELECTRONICA",
  "REPARACION DE GENERADOR",
  "REPARACION COMPLEJA GENERADOR",
  "REPARACION MECANICA",
  "SCRAP BATERIA",
  "REPARACION DE CONTROL REMOTO",
  "REPARACION COMPLEJA RC",
  "CASO CRASH",
  "REPARACION DE CARGADOR",
  "ACTIVACION",
  "MANTENIMIENTO DE DRON",
  "MANTENIMIENTO DE GENERADOR",
];

const GARANTIA_OPCIONES = ["CON GARANTIA", "SIN GARANTIA"];

interface Sucursal {
  id: number;
  nombre_ciudad: string;
}

interface Props {
  caso: CasoUI;
  userEmail: string;
  isAdmin: boolean;
  soloLectura?: boolean;   // comercial / subdealer → solo ver y descargar PDFs
  sucursales: Sucursal[];
  clientes: ClienteDB[];
  repuestos: RepuestoCatalogo[];
  servicios: ServicioCatalogo[];
  onClose: () => void;
  onIngresado: (casoId: number, fechaIngreso: string, estadoCaso?: string) => void;
  onSalida: (casoId: number, fechaSalida: string, estadoCaso?: string) => void;
  onEditado: (caso: CasoUI) => void;
}

type Tab = "detalles" | "historial";

function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatFechaHora(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("es-PE", { dateStyle: "short", timeStyle: "short" });
}

/**
 * Formatea un hito según su precisión. No se puede usar formatFecha para todos:
 * parte el string por "-", así que con un timestamptz devolvería basura; y
 * formatFechaHora sobre una columna DATE construiría un Date en UTC que en Lima
 * se pinta un día antes. Cada hito trae la precisión de su fuente.
 */
function formatHito(h: Hito | null | undefined): string {
  if (!h || !h.fecha) return "—";
  return h.precision === "dia" ? formatFecha(h.fecha) : formatFechaHora(h.fecha);
}

const SLA_STYLE: Record<string, string> = {
  "A TIEMPO": "bg-green-900/40 text-green-400 border-green-500/30",
  APLAZADO: "bg-yellow-900/40 text-yellow-400 border-yellow-500/30",
  ATRASADO: "bg-red-900/40 text-red-400 border-red-500/30",
};

const ESTADO_STYLE: Record<string, string> = {
  CERRADO: "bg-indigo-900/40 text-indigo-300 border-indigo-500/30",
  ABIERTO: "bg-amber-900/40 text-amber-300 border-amber-500/30",
};

export function ModalDetalleCaso({
  caso, userEmail, isAdmin, soloLectura = false, sucursales, clientes, repuestos, servicios,
  onClose, onIngresado, onSalida, onEditado,
}: Props) {
  const [tab, setTab] = useState<Tab>("detalles");
  const [editando, setEditando] = useState(false);
  const [isPendingIngreso, startIngreso] = useTransition();
  const [isPendingSalida, startSalida] = useTransition();
  const [isPendingForzar, startForzar] = useTransition();
  const [showCondiciones, setShowCondiciones] = useState(false);

  // Permiso especial hardcoded (Sergio / Jesús): forzar cierre / apertura.
  const puedeForzarEstado = puedeForzarEstadoCaso(userEmail);
  const [isPendingEdit, startEdit] = useTransition();
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Historial (paginado, 50 por página)
  const HISTORIAL_PAGE_SIZE = 50;
  const [historial, setHistorial] = useState<{ fecha_cambio: string; usuario: string; descripcion_cambio: string }[]>([]);
  const [historialTotal, setHistorialTotal] = useState(0);
  const [loadingHistorial, setLoadingHistorial] = useState(false);
  const [loadingMasHistorial, setLoadingMasHistorial] = useState(false);

  // Hitos del caso (línea de tiempo). Se cargan al abrir el modal, no al entrar
  // a la pestaña de historial: el bloque vive en "detalles". Se recargan cuando
  // cambian recepción / salida / estado, porque registrar la recepción o el
  // cierre desde aquí mismo mueve los hitos.
  const [hitos, setHitos] = useState<HitosCaso | null>(null);
  const [loadingHitos, setLoadingHitos] = useState(true);

  useEffect(() => {
    let vigente = true;
    setLoadingHitos(true);
    obtenerHitosCaso(caso.id).then((res) => {
      if (!vigente) return;
      setHitos(res);
      setLoadingHitos(false);
    });
    return () => { vigente = false; };
  }, [caso.id, caso.fechaIngreso, caso.fechaSalida, caso.estadoCaso]);

  // ── Estado del formulario del caso ──────────────────────────
  const [form, setForm] = useState({
    garantia: caso.garantia === "CON GARANTIA" ? "CON GARANTIA" : "SIN GARANTIA",
    numero_caso_dealer: caso.numeroCasoDealer || "",
    estado_caso: estadoParaFormulario(caso.estadoCaso),
    tipo_trabajo: caso.tipoTrabajo === "SIN TIPO" ? "" : (caso.tipoTrabajo || ""),
    descripcion: caso.descripcion || "",
    descripcion_tecnica: caso.descripcionTecnica || "",
    sucursal_id: caso.sucursalId,
  });

  // ── Estado de la sección Cliente ───────────────────────────
  // modoCliente: "ver" (display), "editar" (form nombre/tel/correo),
  //              "reemplazar" (buscador de clientes).
  const tieneCliente = !!caso.clienteId && caso.clienteId > 0;
  const [modoCliente, setModoCliente] = useState<"ver" | "editar" | "reemplazar">("ver");
  const [isPendingClientEdit, startClientEdit] = useTransition();
  const [clienteNombre, setClienteNombre] = useState(caso.cliente || "");
  const [clienteTelefono, setClienteTelefono] = useState(caso.clienteTelefono || "");
  const [clienteCorreo, setClienteCorreo] = useState(caso.clienteCorreo || "");
  const [clienteSuccessMsg, setClienteSuccessMsg] = useState("");

  // ── Estado de edición del equipo (inline, sin buscador) ────
  const [editandoEquipo, setEditandoEquipo] = useState(false);
  const [isPendingEquipoEdit, startEquipoEdit] = useTransition();
  const [equipoTipo, setEquipoTipo] = useState(caso.equipoTipo || "");
  const [equipoModelo, setEquipoModelo] = useState(caso.modelo || "");
  const [equipoSerie, setEquipoSerie] = useState(caso.serie || "");
  const [equipoSuccessMsg, setEquipoSuccessMsg] = useState("");


  // Modelos disponibles según el tipo seleccionado (catálogo)
  const modelosDisponibles = useMemo(() => modelosPorTipo(equipoTipo), [equipoTipo]);

  const puedeRegistrarRecepcion = !caso.fechaIngreso;
  const tieneSalida = !!caso.fechaSalida;

  // ── Condiciones de cierre del caso ──────────────────────────
  const condicionesFaltantes = useMemo(() => {
    const f: string[] = [];
    // Cierres especiales (DEVUELTO / CAMBIO DE EQUIPO): se relajan las exigencias
    // de completitud (detalle de trabajo y N° dealer), igual que en el servidor.
    const cierreEspecial = ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(caso.estadoCaso));
    if (!caso.fechaIngreso) f.push("Registrar la recepción del equipo");
    if (!caso.clienteId) f.push("Vincular los datos del cliente");
    if (!caso.equipoId) f.push("Vincular los datos del equipo");
    if (!cierreEspecial) {
      if (!caso.descripcionTecnica || !caso.descripcionTecnica.trim())
        f.push('Llenar el "Detalle de trabajo realizado"');
      if (
        caso.garantia === "CON GARANTIA" &&
        (!caso.numeroCasoDealer || !caso.numeroCasoDealer.trim())
      )
        f.push('Llenar el "N° de Caso DealerSysteam" (obligatorio para casos con garantía)');
      // Espejo EXACTO de la validación del servidor (casos-actions.ts): el hito
      // "listo para entrega" es obligatorio antes de registrar la salida. Si las
      // dos listas divergen, la UI habilita un botón que el servidor rechaza.
      if (!ESTADOS_QUE_PERMITEN_CIERRE.includes(normalizarEstadoCaso(caso.estadoCaso)))
        f.push('Marcar el caso como "Terminado (listo para entrega)"');
    }
    return f;
  }, [caso.fechaIngreso, caso.clienteId, caso.equipoId, caso.estadoCaso, caso.descripcionTecnica, caso.garantia, caso.numeroCasoDealer]);
  const puedeCerrar = condicionesFaltantes.length === 0;

  useEffect(() => {
    if (tab === "historial" && historial.length === 0) {
      setLoadingHistorial(true);
      obtenerHistorialCaso(caso.id, HISTORIAL_PAGE_SIZE, 0).then((res) => {
        setHistorial(res.rows);
        setHistorialTotal(res.total);
        setLoadingHistorial(false);
      });
    }
  }, [tab]);

  const handleCargarMasHistorial = async () => {
    if (loadingMasHistorial) return;
    setLoadingMasHistorial(true);
    const res = await obtenerHistorialCaso(caso.id, HISTORIAL_PAGE_SIZE, historial.length);
    setHistorial((prev) => [...prev, ...res.rows]);
    setHistorialTotal(res.total);
    setLoadingMasHistorial(false);
  };

  // ── PDF de recepción (estructura de datos sin cambios) ─────
  const handleDescargarPdfRecepcion = async () => {
    const pdfBlob = await generarPDFRegistroIngreso({
      numeroCaso: caso.numeracionCaso,
      cliente: caso.cliente,
      clienteTelefono: caso.clienteTelefono,
      clienteCorreo: caso.clienteCorreo,
      equipo: caso.modelo,
      equipoSerie: caso.serie,
      equipoTipo: caso.equipoTipo,
      sucursal: caso.sucursal,
      descripcion: caso.descripcion,
      fechaIngreso: caso.fechaIngreso || new Date().toISOString().slice(0, 10),
      emisor: userEmail,
    });
    const url = window.URL.createObjectURL(pdfBlob);
    const a = document.createElement("a");
    a.href = url; a.download = `Recepcion_${caso.numeracionCaso}.pdf`;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); window.URL.revokeObjectURL(url);
  };

  const handleRegistrarRecepcion = () => {
    setErrorMsg("");
    setSuccessMsg("");
    startIngreso(async () => {
      // Registrar PRIMERO: si se generara el PDF antes y fallara, el registro
      // quedaba sin hacer. El PDF es secundario y va en su propio try/catch.
      const res = await registrarIngreso(caso.id);
      if (res.error) {
        // Si el servidor indica que YA estaba registrada, sincronizamos la vista
        // con la fecha real (corrige una pestaña con datos desactualizados) en
        // lugar de dejar un error contradictorio.
        if ("yaRegistrado" in res && res.yaRegistrado && res.fechaIngreso) {
          onIngresado(caso.id, res.fechaIngreso, res.estadoCaso);
          setSuccessMsg(`La recepción ya estaba registrada el ${formatFecha(res.fechaIngreso)}. Se actualizó la vista.`);
        } else {
          setErrorMsg(res.error);
        }
        return;
      }
      let pdfOk = true;
      try { await handleDescargarPdfRecepcion(); } catch (e) { pdfOk = false; console.error("Error generando PDF de recepción:", e); }
      setSuccessMsg(`Recepción registrada el ${formatFecha(res.fechaIngreso!)}.${pdfOk ? " PDF descargado." : " (No se pudo generar el PDF, pero la recepción quedó registrada.)"}`);
      onIngresado(caso.id, res.fechaIngreso!, res.estadoCaso);
    });
  };

  const handleDescargarPdfSalida = async () => {
    // Trae repuestos y servicios del caso (con cantidades y precios) para el PDF.
    const [repData, servData] = await Promise.all([
      obtenerRepuestosDelCaso(caso.id),
      obtenerServiciosDelCaso(caso.id),
    ]);
    const repuestos = repData.map((r) => ({
      codigo: r.repuestos?.codigo ?? `#${r.repuesto_id}`,
      // Nombre ORIGINAL del catálogo (no el traducido, que puede venir con
      // caracteres corruptos). Solo cae al traducido si faltara el original.
      nombre: r.repuestos?.nombre || r.repuestos?.nombre_traducido || "(sin nombre)",
      cantidad: r.cantidad,
      precioConIgv: Number(r.repuestos?.precio_venta ?? 0),
    }));
    const servicios = servData.map((s) => ({
      codigo: s.servicios?.codigo ?? `#${s.servicio_id}`,
      nombre: s.servicios?.nombre ?? "(sin nombre)",
      cantidad: s.cantidad,
      precioConIgv: Number(s.servicios?.precio_sin_igv ?? 0) * 1.18,
    }));
    // Descuento del documento: 100% bajo garantía, 0% en caso particular.
    const descuentoPct = String(caso.garantia ?? "").toUpperCase() === "CON GARANTIA" ? 100 : 0;

    // Cierres especiales (DEVUELTO / CAMBIO DE EQUIPO): el SLA no se muestra en el
    // PDF. Se mira tanto el estado guardado como el del formulario (el auto-cierre
    // genera el PDF antes de que el prop `caso` refleje el nuevo estado).
    const sinSlaPdf =
      ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(caso.estadoCaso)) ||
      ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(form.estado_caso));

    const pdfBlob = await generarPDFReporteSalida({
      numeroCaso: caso.numeracionCaso,
      cliente: caso.cliente,
      clienteTelefono: caso.clienteTelefono,
      clienteCorreo: caso.clienteCorreo,
      equipo: caso.modelo,
      equipoSerie: caso.serie,
      equipoTipo: caso.equipoTipo,
      sucursal: caso.sucursal,
      tipoTrabajo: caso.tipoTrabajo,
      descripcion: caso.descripcion,
      descripcionTecnica: caso.descripcionTecnica,
      garantia: caso.garantia,
      fechaIngreso: caso.fechaIngreso,
      fechaSalida: caso.fechaSalida || new Date().toISOString().slice(0, 10),
      rtat: sinSlaPdf ? null : caso.sla,
      clasificacionSLA: sinSlaPdf ? null : caso.clasificacionSLA,
      estadoGeneral: caso.estadoGeneral,
      emisor: userEmail,
      repuestos,
      servicios,
      descuentoPct,
    });
    const url = window.URL.createObjectURL(pdfBlob);
    const a = document.createElement("a");
    a.href = url; a.download = `Salida_${caso.numeracionCaso}.pdf`;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); window.URL.revokeObjectURL(url);
  };

  const handleReporteSalida = () => {
    setErrorMsg("");
    setSuccessMsg("");
    if (!puedeCerrar) {
      setShowCondiciones(true);
      return;
    }
    setShowCondiciones(false);
    startSalida(async () => {
      // Registrar PRIMERO el cierre; el PDF es secundario y no debe impedir el
      // registro si falla.
      const res = await registrarSalida(caso.id);
      if (res.error) { setErrorMsg(res.error); return; }
      let pdfOk = true;
      try { await handleDescargarPdfSalida(); } catch (e) { pdfOk = false; console.error("Error generando PDF de salida:", e); }
      setSuccessMsg(`Cierre y salida registrados el ${formatFecha(res.fechaSalida!)}.${pdfOk ? " PDF descargado." : " (No se pudo generar el PDF, pero el cierre quedó registrado.)"}`);
      onSalida(caso.id, res.fechaSalida!, res.estadoCaso);
    });
  };

  // ── Forzar cierre / apertura (Sergio o Jesús) ──────────────
  // Independiente del estado actual y las validaciones del flujo normal.
  // El backend re-valida que el correo esté en EMAILS_FORZAR_ESTADO_CASO.
  const handleForzarCierre = () => {
    setErrorMsg("");
    setSuccessMsg("");
    startForzar(async () => {
      const res = await forzarCierreCaso(caso.id);
      if (res.error) { setErrorMsg(res.error); return; }
      setSuccessMsg(`Cierre forzado. fecha_salida: ${formatFecha(res.fechaSalida!)}.`);
      // Se propaga el estado que devolvió el servidor: sin esto la vista conserva
      // el estado previo y una edición posterior lo reescribiría en BD.
      onEditado({
        ...caso,
        estadoGeneral: "CERRADO",
        fechaSalida: res.fechaSalida!,
        estadoCaso: res.estadoCaso ?? caso.estadoCaso,
      });
    });
  };

  const handleForzarApertura = () => {
    setErrorMsg("");
    setSuccessMsg("");
    startForzar(async () => {
      const res = await forzarAperturaCaso(caso.id);
      if (res.error) { setErrorMsg(res.error); return; }
      setSuccessMsg("Apertura forzada. El caso vuelve a estar ABIERTO.");
      // El servidor degrada el estado terminal al reabrir; hay que reflejarlo o la
      // vista se queda en "Entregado" sobre un caso ABIERTO (y el botón de salida
      // se habilitaría contra un servidor que lo rechaza).
      onEditado({
        ...caso,
        estadoGeneral: "ABIERTO",
        fechaSalida: null,
        estadoCaso: res.estadoCaso ?? caso.estadoCaso,
      });
    });
  };

  // ── Guardar edición del caso (form inferior) ───────────────
  const handleGuardarEdicion = () => {
    // Al EDITAR se guarda lo que haya (llenado parcial, campo por campo): no se
    // exige completar ningún campo aquí. La completitud se valida solo al CERRAR.
    setErrorMsg("");
    setSuccessMsg("");
    startEdit(async () => {
      const payload: Record<string, unknown> = {
        garantia: form.garantia,
        numero_caso_dealer: form.numero_caso_dealer,
        estado_caso: form.estado_caso,
        tipo_trabajo: form.tipo_trabajo,
        descripcion: form.descripcion,
        descripcion_tecnica: form.descripcion_tecnica,
      };
      // Solo admin puede cambiar sucursal
      if (isAdmin && form.sucursal_id !== caso.sucursalId) {
        payload.sucursal_id = form.sucursal_id;
      }
      const res = await actualizarCaso(caso.id, payload);
      if (res.error) { setErrorMsg(res.error); return; }

      const nuevaSucursalNombre = isAdmin && form.sucursal_id
        ? sucursales.find((s) => s.id === form.sucursal_id)?.nombre_ciudad ?? caso.sucursal
        : caso.sucursal;

      // Caso con los campos editados (todavía ABIERTO).
      const casoEditado = {
        ...caso,
        garantia: form.garantia,
        numeroCasoDealer: normalizarTexto(form.numero_caso_dealer) || null,
        estadoCaso: form.estado_caso,
        tipoTrabajo: form.tipo_trabajo,
        descripcion: form.descripcion,
        descripcionTecnica: normalizarTexto(form.descripcion_tecnica),
        sucursalId: form.sucursal_id,
        sucursal: nuevaSucursalNombre,
      };

      // ── Cierre automático para estados especiales ─────────────────
      // DEVUELTO / CAMBIO DE EQUIPO cierran el caso de inmediato (registrando la
      // salida y ofreciendo su PDF). Su SLA no cuenta para estadísticas.
      if (ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(form.estado_caso)) && !caso.fechaSalida) {
        const cierre = await registrarSalida(caso.id);
        if (cierre.error) {
          // El estado quedó guardado; solo no se pudo cerrar todavía.
          setEditando(false);
          onEditado(casoEditado);
          setErrorMsg(`Estado guardado, pero no se pudo cerrar automáticamente: ${cierre.error}`);
          return;
        }
        let pdfOk = true;
        try { await handleDescargarPdfSalida(); } catch (e) { pdfOk = false; console.error("Error generando PDF de salida:", e); }
        setEditando(false);
        setSuccessMsg(`Caso cerrado automáticamente (${etiquetaEstadoCaso(form.estado_caso)}) el ${formatFecha(cierre.fechaSalida!)}.${pdfOk ? " PDF de salida descargado." : " (No se pudo generar el PDF, pero el cierre quedó registrado.)"}`);
        onEditado({
          ...casoEditado,
          estadoGeneral: "CERRADO",
          fechaSalida: cierre.fechaSalida!,
          estadoCaso: cierre.estadoCaso ?? form.estado_caso,
        });
        return;
      }

      setEditando(false);
      setSuccessMsg("Caso actualizado correctamente.");
      onEditado(casoEditado);
    });
  };

  // Aplica el resultado del servidor al estado local del caso.
  const propagarCliente = (res: {
    clienteId?: number; nombre?: string; documento?: string;
    telefono?: string | null; email?: string | null;
  }) => {
    onEditado({
      ...caso,
      clienteId: res.clienteId!,
      cliente: res.nombre!,
      dni: res.documento!,
      clienteTelefono: res.telefono ?? "",
      clienteCorreo: res.email ?? "",
    });
  };

  // ── Editar cliente (nombre/teléfono/correo; nombre obligatorio) ──
  // Usa caso.dni como documento (no editable) para localizar al cliente.
  const handleGuardarCliente = () => {
    setErrorMsg("");
    if (!clienteNombre.trim()) {
      setErrorMsg("El nombre del cliente es obligatorio.");
      return;
    }
    startClientEdit(async () => {
      const res = await guardarClienteDeCaso(caso.id, {
        documento: caso.dni,
        nombre: clienteNombre,
        telefono: clienteTelefono || null,
        email: clienteCorreo || null,
      });
      if (res.error) { setErrorMsg(res.error); return; }
      setModoCliente("ver");
      setClienteSuccessMsg("Cliente actualizado.");
      setTimeout(() => setClienteSuccessMsg(""), 3000);
      propagarCliente(res);
    });
  };

  // ── Reemplazar / asignar cliente desde el buscador ─────────
  // Recibe un cliente (existente o nuevo) y lo vincula al caso por documento.
  const aplicarClienteSeleccionado = (cliente: ClienteDB) => {
    setErrorMsg("");
    startClientEdit(async () => {
      const res = await guardarClienteDeCaso(caso.id, {
        documento: cliente.documento,
        nombre: cliente.nombre,
        telefono: cliente.telefono,
        email: cliente.email,
      });
      if (res.error) { setErrorMsg(res.error); return; }
      setModoCliente("ver");
      setClienteSuccessMsg("Cliente vinculado al caso.");
      setTimeout(() => setClienteSuccessMsg(""), 3000);
      propagarCliente(res);
    });
  };

  // El buscador exige onNuevoCliente; devolvemos un temporal y la
  // persistencia real ocurre en aplicarClienteSeleccionado (vía onSelect).
  const handleNuevoClienteDetalle = async (
    data: Omit<ClienteDB, "id">
  ): Promise<ClienteDB | null> => {
    return { id: -Date.now(), ...data };
  };

  // ── Guardar edición del equipo ─────────────────────────────
  // Usa `serie` como identificador único:
  //  · si ya existe un equipo con esa serie → actualiza sus datos
  //  · si no existe → crea uno nuevo
  // Requiere tipo, modelo y serie completos. Vincula el equipo al caso.
  const handleGuardarEquipo = () => {
    setErrorMsg("");
    startEquipoEdit(async () => {
      const res = await guardarEquipoDeCaso(caso.id, {
        tipo: equipoTipo,
        modelo: equipoModelo,
        serie: equipoSerie,
      });
      if (res.error) { setErrorMsg(res.error); return; }
      setEditandoEquipo(false);
      setEquipoSuccessMsg("Equipo guardado y vinculado al caso.");
      setTimeout(() => setEquipoSuccessMsg(""), 3000);
      onEditado({
        ...caso,
        equipoId: res.equipoId!,
        modelo: res.modelo!,
        serie: res.serie!,
        equipoTipo: res.tipo!,
      });
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex" onClick={onClose}>
      <div className="hidden sm:block flex-1 bg-black/50 backdrop-blur-sm" />
      <div
        className="w-full sm:w-[72vw] max-w-full sm:max-w-[1100px] min-w-0 sm:min-w-[600px] bg-slate-950 border-l border-slate-800 flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between px-5 py-4 border-b border-slate-800 bg-slate-900 shrink-0">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Ventana de Caso</p>
              <span className="font-mono text-indigo-400 font-bold text-sm">{caso.numeracionCaso}</span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${ESTADO_STYLE[caso.estadoGeneral] ?? "bg-slate-800 text-slate-400 border-slate-700"}`}>
                {caso.estadoGeneral}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">{caso.cliente || "Sin cliente"}</p>
          </div>
          <button onClick={onClose} className="ml-3 text-slate-400 hover:text-slate-100 transition-colors p-1.5 hover:bg-slate-800 rounded-lg shrink-0">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Pestañas */}
        <div className="flex border-b border-slate-800 bg-slate-900 shrink-0">
          <button
            onClick={() => setTab("detalles")}
            className={`flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold border-b-2 transition-all ${tab === "detalles" ? "border-indigo-500 text-indigo-400" : "border-transparent text-slate-500 hover:text-slate-300"}`}
          >
            <FileText className="w-3.5 h-3.5" /> Detalles
          </button>
          <button
            onClick={() => setTab("historial")}
            className={`flex items-center gap-1.5 px-5 py-2.5 text-xs font-semibold border-b-2 transition-all ${tab === "historial" ? "border-indigo-500 text-indigo-400" : "border-transparent text-slate-500 hover:text-slate-300"}`}
          >
            <History className="w-3.5 h-3.5" /> Historial
          </button>
        </div>

        {/* ── Pestaña: Detalles ───────────────────────────── */}
        {tab === "detalles" && (
          <div className="flex-1 overflow-y-auto">
            {/* Acciones de recepción / salida */}
            <div className="px-5 py-3 border-b border-slate-800 space-y-2">
              {puedeRegistrarRecepcion && !soloLectura && (
                <button onClick={handleRegistrarRecepcion} disabled={isPendingIngreso}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-semibold rounded-xl transition-all">
                  {isPendingIngreso ? <Loader2 className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
                  {isPendingIngreso ? "Registrando..." : "Registrar Recepción"}
                </button>
              )}
              {!puedeRegistrarRecepcion && (
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-800/50 border border-slate-700 rounded-xl">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                    <div className="text-xs text-slate-400"><span className="font-semibold text-slate-300">Recepción: </span>{formatFecha(caso.fechaIngreso)}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button onClick={handleDescargarPdfRecepcion} className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 transition-colors inline-flex items-center gap-1.5 py-2 min-h-[40px]">
                      <ClipboardCheck className="w-3.5 h-3.5" /> Descargar PDF
                    </button>
                  </div>
                </div>
              )}
              {/* Registrar Reporte de Salida / Cierre — oculto para roles de solo lectura */}
              {!tieneSalida && !soloLectura && (
                <>
                  <button
                    onClick={handleReporteSalida}
                    disabled={isPendingSalida}
                    className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl transition-all disabled:opacity-50 ${
                      puedeCerrar
                        ? "bg-indigo-600 hover:bg-indigo-500 text-white"
                        : "bg-slate-800 text-slate-500 border border-slate-700 cursor-not-allowed"
                    }`}
                  >
                    {isPendingSalida ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileOutput className="w-4 h-4" />}
                    {isPendingSalida ? "Registrando..." : "Registrar Reporte de Salida"}
                  </button>
                  {!puedeCerrar && (
                    <div className="px-4 py-3 bg-amber-950/40 border border-amber-900/50 rounded-xl">
                      <p className="text-xs font-semibold text-amber-300 mb-1.5">
                        No se puede cerrar el caso todavía. Faltan:
                      </p>
                      <ul className="space-y-1">
                        {condicionesFaltantes.map((c) => (
                          <li key={c} className="flex items-start gap-1.5 text-xs text-amber-400/90">
                            <XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {c}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
              {tieneSalida && (
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-800/50 border border-slate-700 rounded-xl">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                    <div className="text-xs text-slate-400"><span className="font-semibold text-slate-300">Salida: </span>{formatFecha(caso.fechaSalida)}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button onClick={handleDescargarPdfSalida} className="text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 transition-colors inline-flex items-center gap-1.5 py-2 min-h-[40px]">
                      <FileOutput className="w-3.5 h-3.5" /> Descargar PDF
                    </button>
                  </div>
                </div>
              )}

              {/* Acciones administrativas privilegiadas (solo Sergio / Jesús) */}
              {puedeForzarEstado && (
                <div className="px-3 py-2 bg-red-950/20 border border-red-900/40 rounded-xl space-y-2">
                  <p className="text-[10px] font-bold text-red-400/80 uppercase tracking-widest">
                    Acciones administrativas
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {caso.estadoGeneral !== "CERRADO" && (
                      <button
                        onClick={handleForzarCierre}
                        disabled={isPendingForzar}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-red-900/40 hover:bg-red-800/60 text-red-300 hover:text-red-200 border border-red-700/50 hover:border-red-600 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Cierra el caso ignorando todas las validaciones"
                      >
                        {isPendingForzar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Lock className="w-3.5 h-3.5" />}
                        Forzar cierre
                      </button>
                    )}
                    {caso.estadoGeneral === "CERRADO" && (
                      <button
                        onClick={handleForzarApertura}
                        disabled={isPendingForzar}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold bg-amber-900/40 hover:bg-amber-800/60 text-amber-300 hover:text-amber-200 border border-amber-700/50 hover:border-amber-600 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                        title="Reabre un caso cerrado, limpiando la fecha de salida"
                      >
                        {isPendingForzar ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardCheck className="w-3.5 h-3.5" />}
                        Forzar apertura
                      </button>
                    )}
                  </div>
                </div>
              )}

              {errorMsg && <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/50 p-2.5 rounded-lg">{errorMsg}</p>}
              {successMsg && <p className="text-xs text-emerald-400 bg-emerald-950/40 border border-emerald-900/50 p-2.5 rounded-lg">✓ {successMsg}</p>}
            </div>

            {/* Info / Edición */}
            <div className="px-5 py-4 space-y-4">

              {/* ── Sección Cliente ─────────────────────────── */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5" /> Datos del Cliente
                  </p>

                  {/* Botones solo cuando hay cliente vinculado */}
                  {tieneCliente && modoCliente === "ver" && !soloLectura && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => {
                          setClienteNombre(caso.cliente || "");
                          setClienteTelefono(caso.clienteTelefono || "");
                          setClienteCorreo(caso.clienteCorreo || "");
                          setClienteSuccessMsg("");
                          setErrorMsg("");
                          setModoCliente("editar");
                        }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:text-slate-200 hover:border-slate-500 transition-all"
                      >
                        <Edit2 className="w-3 h-3" /> Editar cliente
                      </button>
                      <button
                        onClick={() => { setClienteSuccessMsg(""); setErrorMsg(""); setModoCliente("reemplazar"); }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:text-slate-200 hover:border-slate-500 transition-all"
                      >
                        <Search className="w-3 h-3" /> Reemplazar cliente
                      </button>
                    </div>
                  )}

                  {tieneCliente && modoCliente === "editar" && (
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => { setErrorMsg(""); setModoCliente("ver"); }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition-all"
                      >
                        <XCircle className="w-3 h-3" /> Cancelar
                      </button>
                      <button
                        onClick={handleGuardarCliente}
                        disabled={isPendingClientEdit}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-50"
                      >
                        {isPendingClientEdit ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                        Guardar cliente
                      </button>
                    </div>
                  )}

                  {tieneCliente && modoCliente === "reemplazar" && (
                    <button
                      onClick={() => { setErrorMsg(""); setModoCliente("ver"); }}
                      className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition-all"
                    >
                      <XCircle className="w-3 h-3" /> Cancelar
                    </button>
                  )}
                </div>

                {/* Contenido según estado */}
                {!tieneCliente ? (
                  /* Sin cliente: buscador directo para asignar uno */
                  <BuscadorClientes
                    clientes={clientes}
                    value={null}
                    onSelect={aplicarClienteSeleccionado}
                    onNuevoCliente={handleNuevoClienteDetalle}
                    label="Buscar cliente por nombre, DNI o RUC"
                    variant="default"
                    disabled={isPendingClientEdit}
                  />
                ) : modoCliente === "reemplazar" ? (
                  /* Reemplazar: mismo buscador; al seleccionar reemplaza el cliente */
                  <BuscadorClientes
                    clientes={clientes}
                    value={null}
                    onSelect={aplicarClienteSeleccionado}
                    onNuevoCliente={handleNuevoClienteDetalle}
                    label="Buscar el nuevo cliente por nombre, DNI o RUC"
                    variant="default"
                    disabled={isPendingClientEdit}
                  />
                ) : modoCliente === "editar" ? (
                  /* Editar: nombre (obligatorio), teléfono y correo. DNI bloqueado. */
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                        <Lock className="w-3 h-3" /> DNI / RUC (bloqueado)
                      </label>
                      <input type="text" value={caso.dni || ""} readOnly
                        className="mt-1 w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-500 cursor-not-allowed" />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                        Nombre <span className="text-red-400">*</span>
                      </label>
                      <input type="text" value={clienteNombre} onChange={(e) => setClienteNombre(e.target.value)}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Teléfono</label>
                      <input type="text" value={clienteTelefono} onChange={(e) => setClienteTelefono(e.target.value)}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                    </div>
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Correo</label>
                      <input type="email" value={clienteCorreo} onChange={(e) => setClienteCorreo(e.target.value)}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500" />
                    </div>
                  </div>
                ) : (
                  /* Ver: datos del cliente actual */
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                    {[
                      { icon: <User className="w-3.5 h-3.5" />, label: "DNI / RUC", valor: caso.dni },
                      { icon: <User className="w-3.5 h-3.5" />, label: "Nombre", valor: caso.cliente },
                      { icon: <Phone className="w-3.5 h-3.5" />, label: "Teléfono", valor: caso.clienteTelefono },
                      { icon: <Mail className="w-3.5 h-3.5" />, label: "Correo", valor: caso.clienteCorreo },
                    ].map(({ icon, label, valor }) => (
                      <div key={label} className="flex items-start gap-2 py-1.5">
                        <div className="mt-0.5 text-slate-600 shrink-0">{icon}</div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{label}</p>
                          <p className="text-sm text-slate-200 mt-0.5 break-words">{valor || "—"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {clienteSuccessMsg && (
                  <p className="text-xs text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {clienteSuccessMsg}</p>
                )}
              </div>

              {/* ── Sección Equipo (edición inline) ─────────── */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" /> Datos del Equipo
                  </p>
                  {!editandoEquipo ? (
                    !soloLectura && (
                      <button onClick={() => { setEditandoEquipo(true); setEquipoSuccessMsg(""); }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:text-slate-200 hover:border-slate-500 transition-all">
                        <Edit2 className="w-3 h-3" /> Editar equipo
                      </button>
                    )
                  ) : (
                    <div className="flex gap-1.5">
                      <button onClick={() => {
                        setEditandoEquipo(false);
                        setEquipoTipo(caso.equipoTipo || "");
                        setEquipoModelo(caso.modelo || "");
                        setEquipoSerie(caso.serie || "");
                      }}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition-all">
                        <XCircle className="w-3 h-3" /> Cancelar
                      </button>
                      <button onClick={handleGuardarEquipo} disabled={isPendingEquipoEdit}
                        className="flex items-center gap-1 px-2.5 py-1 text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-50">
                        {isPendingEquipoEdit ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                        Guardar equipo
                      </button>
                    </div>
                  )}
                </div>

                {editandoEquipo ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {/* Tipo */}
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                        <Tag className="w-3 h-3" /> Tipo
                      </label>
                      <select
                        value={equipoTipo}
                        onChange={(e) => { setEquipoTipo(e.target.value); setEquipoModelo(""); }}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value="">Seleccione...</option>
                        {TIPOS_EQUIPO.map((t) => (
                          <option key={t} value={t}>{t}</option>
                        ))}
                      </select>
                    </div>
                    {/* Modelo: dropdown si hay catálogo, input libre si no */}
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                        <Cpu className="w-3 h-3" /> Modelo
                      </label>
                      {modelosDisponibles.length > 0 ? (
                        <select
                          value={equipoModelo}
                          onChange={(e) => setEquipoModelo(e.target.value)}
                          disabled={!equipoTipo}
                          className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        >
                          <option value="">Seleccione...</option>
                          {modelosDisponibles.map((m) => (
                            <option key={m} value={m}>{m}</option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={equipoModelo}
                          onChange={(e) => setEquipoModelo(e.target.value)}
                          placeholder="Ej. DJI T40"
                          className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                        />
                      )}
                    </div>
                    {/* Serie */}
                    <div>
                      <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                        <Hash className="w-3 h-3" /> Serie
                      </label>
                      <input
                        type="text"
                        value={equipoSerie}
                        onChange={(e) => setEquipoSerie(e.target.value)}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2">
                    {[
                      { icon: <Tag className="w-3.5 h-3.5" />, label: "Tipo", valor: caso.equipoTipo },
                      { icon: <Cpu className="w-3.5 h-3.5" />, label: "Modelo", valor: caso.modelo },
                      { icon: <Hash className="w-3.5 h-3.5" />, label: "Serie", valor: caso.serie },
                    ].map(({ icon, label, valor }) => (
                      <div key={label} className="flex items-start gap-2 py-1.5">
                        <div className="mt-0.5 text-slate-600 shrink-0">{icon}</div>
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{label}</p>
                          <p className="text-sm text-slate-200 mt-0.5 break-words">{valor || "—"}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {equipoSuccessMsg && (
                  <p className="text-xs text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {equipoSuccessMsg}</p>
                )}
              </div>

              {/* ── Botón editar caso (oculto en solo lectura) ───── */}
              {!soloLectura && (
              <div className="flex justify-end">
                {editando ? (
                  <div className="flex gap-2">
                    <button onClick={() => {
                      setEditando(false); setErrorMsg("");
                      setForm({
                        garantia: caso.garantia === "CON GARANTIA" ? "CON GARANTIA" : "SIN GARANTIA",
                        numero_caso_dealer: caso.numeroCasoDealer || "",
                        estado_caso: estadoParaFormulario(caso.estadoCaso),
                        tipo_trabajo: caso.tipoTrabajo === "SIN TIPO" ? "" : (caso.tipoTrabajo || ""),
                        descripcion: caso.descripcion || "",
                        descripcion_tecnica: caso.descripcionTecnica || "",
                        sucursal_id: caso.sucursalId,
                      });
                    }}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition-all">
                      <XCircle className="w-3.5 h-3.5" /> Cancelar
                    </button>
                    <button onClick={handleGuardarEdicion} disabled={isPendingEdit}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-50">
                      {isPendingEdit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Guardar
                    </button>
                  </div>
                ) : (
                  <button onClick={() => {
                    // Re-sincronizar el form desde el caso actual antes de editar,
                    // por si cambió (ej. forzar fechas dejó estado en NO INGRESADO).
                    setForm({
                      garantia: caso.garantia === "CON GARANTIA" ? "CON GARANTIA" : "SIN GARANTIA",
                      numero_caso_dealer: caso.numeroCasoDealer || "",
                      estado_caso: estadoParaFormulario(caso.estadoCaso),
                      tipo_trabajo: caso.tipoTrabajo === "SIN TIPO" ? "" : (caso.tipoTrabajo || ""),
                      descripcion: caso.descripcion || "",
                      descripcion_tecnica: caso.descripcionTecnica || "",
                      sucursal_id: caso.sucursalId,
                    });
                    setEditando(true);
                  }}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-slate-400 border border-slate-700 rounded-lg hover:text-slate-200 hover:border-slate-500 transition-all">
                    <Edit2 className="w-3.5 h-3.5" /> Editar caso
                  </button>
                )}
              </div>
              )}

              {/* ── Campos del caso ───────────────────────── */}
              {editando ? (
                <div className="space-y-3">
                  {/* Sucursal: editable solo por admin */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                      <MapPin className="w-3 h-3" /> Sucursal
                      {!isAdmin && <Lock className="w-3 h-3 text-slate-600" />}
                    </label>
                    {isAdmin ? (
                      <select
                        value={form.sucursal_id ?? ""}
                        onChange={(e) => setForm((f) => ({ ...f, sucursal_id: e.target.value ? Number(e.target.value) : null }))}
                        className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                      >
                        <option value="">— Sin sucursal —</option>
                        {sucursales.map((s) => (
                          <option key={s.id} value={s.id}>{s.nombre_ciudad}</option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={caso.sucursal}
                        readOnly
                        className="mt-1 w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-slate-500 cursor-not-allowed"
                      />
                    )}
                  </div>

                  {/* Garantía */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Garantía</label>
                    <select
                      value={form.garantia}
                      onChange={(e) => setForm((f) => ({ ...f, garantia: e.target.value }))}
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {GARANTIA_OPCIONES.map((g) => (
                        <option key={g} value={g}>{g}</option>
                      ))}
                    </select>
                  </div>

                  {/* N° de Caso DealerSysteam (obligatorio solo si CON GARANTIA) */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">
                      N° de Caso DealerSysteam
                      {form.garantia === "CON GARANTIA" && <span className="text-red-400 ml-1">*</span>}
                    </label>
                    <input
                      type="text"
                      value={form.numero_caso_dealer}
                      onChange={(e) => setForm((f) => ({ ...f, numero_caso_dealer: e.target.value }))}
                      placeholder={form.garantia === "CON GARANTIA" ? "Obligatorio para casos con garantía" : "Opcional"}
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  {/* Estado del Caso */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Estado del Caso</label>
                    <select
                      value={form.estado_caso}
                      onChange={(e) => setForm((f) => ({ ...f, estado_caso: e.target.value }))}
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      {ESTADOS_CASO.map((est) => (
                        <option key={est.valor} value={est.valor}>{est.label}</option>
                      ))}
                    </select>
                  </div>

                  {/* Tipo de Trabajo */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Tipo de Trabajo</label>
                    <select
                      value={form.tipo_trabajo}
                      onChange={(e) => setForm((f) => ({ ...f, tipo_trabajo: e.target.value }))}
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    >
                      <option value="">— Sin especificar —</option>
                      {TIPOS_TRABAJO.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </select>
                  </div>

                  {/* Descripción de la falla (texto libre) */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Descripción de la falla</label>
                    <textarea
                      value={form.descripcion}
                      onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))}
                      rows={3}
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
                    />
                  </div>

                  {/* Detalle de trabajo realizado (texto plano, se normaliza al guardar) */}
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Detalle de trabajo realizado</label>
                    <textarea
                      value={form.descripcion_tecnica}
                      onChange={(e) => setForm((f) => ({ ...f, descripcion_tecnica: e.target.value }))}
                      rows={3}
                      placeholder="Diagnóstico, trabajo efectuado, reparaciones realizadas…"
                      className="mt-1 w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 resize-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 divide-y divide-slate-800">
                  {[
                    { icon: <MapPin className="w-4 h-4" />, label: "Sucursal", valor: caso.sucursal },
                    { icon: <User className="w-4 h-4" />, label: "Garantía", valor: caso.garantia },
                    { icon: <Hash className="w-4 h-4" />, label: "N° de Caso DealerSysteam", valor: caso.numeroCasoDealer },
                    { icon: <Wrench className="w-4 h-4" />, label: "Tipo de Trabajo", valor: caso.tipoTrabajo },
                    // Etiqueta formal, la misma que muestra el desplegable de edición
                    // y el rastreo del cliente (si aquí se pintara el valor crudo,
                    // el mismo caso se leería distinto en modo ver y en modo editar).
                    { icon: <Wrench className="w-4 h-4" />, label: "Estado de Caso", valor: etiquetaEstadoCaso(caso.estadoCaso) },
                  ].map(({ icon, label, valor }) => (
                    <div key={label} className="flex items-start gap-3 py-3">
                      <div className="mt-0.5 text-slate-500 shrink-0">{icon}</div>
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{label}</p>
                        <p className="text-sm text-slate-200 mt-0.5 break-words">{valor || "—"}</p>
                      </div>
                    </div>
                  ))}
                  <div className="py-3">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Descripción de la falla</p>
                    <p className="text-sm text-slate-300 leading-relaxed">{caso.descripcion || "—"}</p>
                  </div>
                  <div className="py-3">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">Detalle de trabajo realizado</p>
                    <p className="text-sm text-slate-300 leading-relaxed">{caso.descripcionTecnica || "—"}</p>
                  </div>
                </div>
              )}

              {/* ── Detalle de Productos y Servicios ───────── */}
              <DetalleProductosServiciosSection
                casoId={caso.id}
                conGarantia={String(caso.garantia ?? "").toUpperCase() === "CON GARANTIA"}
                catalogoRepuestos={repuestos}
                catalogoServicios={servicios}
                soloLectura={soloLectura}
              />

              {/* ── Archivos Subidos (Cloudinary) ──────────── */}
              <ArchivosSubidosSection casoId={caso.id} soloLectura={soloLectura} />

              {/* ── Registro Temporal ───────────────────────── */}
              <div>
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1">Registro Temporal</p>
                <div className="bg-slate-900 border border-slate-800 rounded-xl px-4 divide-y divide-slate-800">

                  {/* Hitos del proceso. Sustituyen a las filas sueltas de
                      Recepción y Salida: son las mismas fechas más las que
                      faltaban (creación, inicio de reparación, fin de trabajo),
                      en orden cronológico. */}
                  <div className="py-3">
                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Hitos del proceso</p>

                    {loadingHitos ? (
                      <div className="flex items-center gap-2 text-slate-500 py-1">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span className="text-xs">Reconstruyendo línea de tiempo…</span>
                      </div>
                    ) : (
                      <>
                        <ol className="relative border-l border-slate-700 ml-1.5 space-y-3">
                          {(() => {
                            const filas = [
                              { icono: FileText,       etiqueta: "Creación del caso",    hito: hitos?.creacion },
                              { icono: ClipboardCheck, etiqueta: "Recepción",            hito: hitos?.ingreso },
                              { icono: Wrench,         etiqueta: "Inicio de reparación", hito: hitos?.inicioReparacion },
                              { icono: CheckCircle2,   etiqueta: "Fin de trabajo",       hito: hitos?.finTrabajo },
                              { icono: FileOutput,     etiqueta: "Entrega",              hito: hitos?.entrega },
                            ];
                            // Con historial se pintan TODOS los hitos: ahí un hueco
                            // es información real ("aún no ha ocurrido"). Sin
                            // historial (casos importados / migrados de Lark) solo
                            // se pintan los que tienen dato: un "Fin de trabajo —"
                            // no significaría que falta, sino que nunca se registró,
                            // y esa fila vacía solo confunde.
                            return (hitos?.reconstruible ? filas : filas.filter((f) => f.hito?.fecha))
                              .map(({ icono: Icono, etiqueta, hito }) => (
                                <li key={etiqueta} className="relative pl-4 flex items-start gap-2">
                                  <span
                                    className={`absolute -left-[7px] top-1 w-3 h-3 rounded-full border-2 border-slate-900 ${
                                      hito?.fecha ? "bg-indigo-500" : "bg-slate-700"
                                    }`}
                                  />
                                  <Icono className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${hito?.fecha ? "text-slate-400" : "text-slate-600"}`} />
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">{etiqueta}</p>
                                    <p className={`text-sm mt-0.5 ${hito?.fecha ? "text-slate-200" : "text-slate-600"}`}>
                                      {formatHito(hito)}
                                      {hito?.respaldo && (
                                        <span
                                          className="ml-2 text-[10px] text-amber-400/80"
                                          title="Sin registro en el historial: se muestra la fecha de inicio del caso, que se ingresa aparte y puede no coincidir."
                                        >
                                          (estimado)
                                        </span>
                                      )}
                                    </p>
                                  </div>
                                </li>
                              ));
                          })()}
                        </ol>

                        {/* Un caso sin transiciones en el historial (importado en
                            masa o migrado de Lark) no tiene línea de tiempo. Hay
                            que decirlo: un "—" mudo se leería como "no pasó nada". */}
                        {!hitos?.reconstruible && (
                          <p className="text-[11px] text-slate-500 mt-3 flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px text-amber-500/70" />
                            <span>
                              Este caso no tiene cambios de estado registrados en el historial
                              (importado o anterior al registro). Solo se muestran las fechas propias del caso.
                            </span>
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  {/* Tiempos de espera: días acumulados en estados que dependen
                      de un tercero (repuesto, marca, aprobación de cotización).
                      Solo se pintan si los hay. */}
                  {!loadingHitos && hitos && hitos.esperas.length > 0 && (
                    <div className="py-3">
                      <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">
                        Tiempo en espera de terceros
                      </p>
                      <div className="space-y-1.5">
                        {hitos.esperas.map((e) => (
                          <div key={e.estado} className="flex items-center justify-between gap-3">
                            <span className="text-xs text-slate-400 min-w-0 truncate">
                              {etiquetaEstadoCaso(e.estado)}
                              {e.enCurso && (
                                <span className="ml-1.5 text-[10px] text-amber-400 font-semibold">en curso</span>
                              )}
                            </span>
                            <span className="text-sm font-semibold text-slate-200 shrink-0">{e.dias}d</span>
                          </div>
                        ))}
                        {hitos.esperas.length > 1 && (
                          <div className="flex items-center justify-between gap-3 pt-1.5 border-t border-slate-800">
                            <span className="text-xs font-semibold text-slate-300">Total en espera</span>
                            <span className="text-sm font-bold text-white shrink-0">{hitos.esperaTotalDias}d</span>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Duración: días calendario fecha_ingreso → fecha_salida (o hoy si abierto) */}
                  <div className="flex items-start gap-3 py-3">
                    <Calendar className="w-4 h-4 mt-0.5 text-slate-500 shrink-0" />
                    <div className="flex-1">
                      <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">Duración (días calendario)</p>
                      <div className="flex items-center gap-3 mt-1.5">
                        <span className="text-2xl font-bold text-white">{caso.duracion !== null ? `${caso.duracion}d` : "—"}</span>
                      </div>
                    </div>
                  </div>

                  {/* SLA: días hábiles fecha_inicio → fecha_salida (o hoy si abierto) + clasificación */}
                  <div className="flex items-start gap-3 py-3">
                    <Clock className="w-4 h-4 mt-0.5 text-slate-500 shrink-0" />
                    <div className="flex-1">
                      <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">SLA (días hábiles del técnico)</p>
                      <div className="flex items-center gap-3 mt-1.5">
                        {ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(caso.estadoCaso)) ? (
                          <span className="text-sm font-semibold text-slate-400">No aplica (cierre especial)</span>
                        ) : (
                          <>
                            <span className="text-2xl font-bold text-white">{caso.sla !== null ? `${caso.sla}d` : "—"}</span>
                            {caso.clasificacionSLA && (
                              <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${SLA_STYLE[caso.clasificacionSLA]}`}>
                                {caso.clasificacionSLA}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── Pestaña: Historial ────────────────────────────── */}
        {tab === "historial" && (
          <div className="flex-1 overflow-y-auto px-5 py-4">
            {loadingHistorial ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
              </div>
            ) : historial.length === 0 ? (
              <div className="text-center py-12 text-slate-600 text-sm">No hay registros de cambios para este caso.</div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-800">
                      <tr>
                        <th className="text-left px-3 py-2.5 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Fecha y Hora</th>
                        <th className="text-left px-3 py-2.5 text-slate-400 font-semibold uppercase tracking-wider">Usuario</th>
                        <th className="text-left px-3 py-2.5 text-slate-400 font-semibold uppercase tracking-wider">Cambio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historial.map((h, i) => (
                        <tr key={i} className="border-t border-slate-800 hover:bg-slate-800/30 transition-colors">
                          <td className="px-3 py-2.5 text-slate-400 font-mono whitespace-nowrap">{formatFechaHora(h.fecha_cambio)}</td>
                          <td className="px-3 py-2.5 text-slate-300 max-w-[120px] truncate">{h.usuario}</td>
                          <td className="px-3 py-2.5 text-slate-400">{h.descripcion_cambio}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>Mostrando {historial.length} de {historialTotal}</span>
                  {historial.length < historialTotal && (
                    <button
                      onClick={handleCargarMasHistorial}
                      disabled={loadingMasHistorial}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 rounded-lg transition-colors"
                    >
                      {loadingMasHistorial && <Loader2 className="w-3 h-3 animate-spin" />}
                      Cargar más
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}

      </div>
    </div>
  );
}

// ============================================================
// Sub-componente: DetalleProductosServiciosSection
// ============================================================
// Un bloque con dos subsecciones (Repuestos y Servicios), cada una con
// su propio buscador y tabla, pero un único subtotal/descuento/total que
// suma ambas. Repuestos guardan precio CON IGV (precio_venta); servicios
// guardan precio SIN IGV (×1.18 para obtener el con-IGV).
// ============================================================

const normTexto = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// Fila ligera para edición local. id negativo = aún sin persistir.
interface FilaItem {
  id: number;       // id real (caso_repuestos/caso_servicios.id) o temporal (<0)
  itemId: number;   // repuesto_id o servicio_id
  cantidad: number;
}

// Item de catálogo normalizado (repuesto o servicio) para la subsección genérica.
interface ItemCat {
  id: number;
  codigo: string;
  nombre: string;
  subtitulo: string | null;   // modelos compatibles (rep) o marca (serv)
  precioConIgv: number;       // normalizado a CON IGV
  searchText: string;         // texto normalizado para búsqueda
}

function repuestoAItem(r: RepuestoCatalogo): ItemCat {
  return {
    id: r.id,
    codigo: r.codigo,
    nombre: r.nombre || r.nombre_traducido || "",
    subtitulo: r.modelos_compatibles,
    precioConIgv: Number(r.precio_venta ?? 0),
    searchText: normTexto(`${r.codigo} ${r.nombre} ${r.nombre_traducido ?? ""} ${r.codigo_sap ?? ""} ${r.modelos_compatibles ?? ""}`),
  };
}

function servicioAItem(s: ServicioCatalogo): ItemCat {
  return {
    id: s.id,
    codigo: s.codigo,
    nombre: s.nombre,
    subtitulo: s.marca,
    precioConIgv: Number(s.precio_sin_igv ?? 0) * 1.18,
    searchText: normTexto(`${s.codigo} ${s.nombre} ${s.marca ?? ""}`),
  };
}

// Extraen filas + mapa de fallback (datos joinados del server) para cada tipo.
function procesarRepuestos(data: CasoRepuestoRow[]): { filas: FilaItem[]; fallback: Map<number, ItemCat> } {
  const fb = new Map<number, ItemCat>();
  for (const r of data) {
    if (r.repuestos) {
      fb.set(r.repuesto_id, {
        id: r.repuesto_id,
        codigo: r.repuestos.codigo,
        nombre: r.repuestos.nombre || r.repuestos.nombre_traducido || "",
        subtitulo: r.repuestos.modelos_compatibles,
        precioConIgv: Number(r.repuestos.precio_venta ?? 0),
        searchText: "",
      });
    }
  }
  return { filas: data.map((r) => ({ id: r.id, itemId: r.repuesto_id, cantidad: r.cantidad })), fallback: fb };
}

function procesarServicios(data: CasoServicioRow[]): { filas: FilaItem[]; fallback: Map<number, ItemCat> } {
  const fb = new Map<number, ItemCat>();
  for (const s of data) {
    if (s.servicios) {
      fb.set(s.servicio_id, {
        id: s.servicio_id,
        codigo: s.servicios.codigo,
        nombre: s.servicios.nombre,
        subtitulo: s.servicios.marca,
        precioConIgv: Number(s.servicios.precio_sin_igv ?? 0) * 1.18,
        searchText: "",
      });
    }
  }
  return { filas: data.map((s) => ({ id: s.id, itemId: s.servicio_id, cantidad: s.cantidad })), fallback: fb };
}

// Subsección genérica: buscador + tabla editable de items (repuestos o servicios).
function SubseccionItems({
  titulo, placeholder, emptyMsg, catalogo, resolver, filas, onChange, isSaving, readonly = false,
}: {
  titulo: string;
  placeholder: string;
  emptyMsg: string;
  catalogo: ItemCat[];
  resolver: (id: number) => ItemCat | undefined;
  filas: FilaItem[];
  onChange: (filas: FilaItem[]) => void;
  isSaving: boolean;
  readonly?: boolean;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setShowDropdown(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Cantidad por item ya agregado. El dropdown NO oculta los ya añadidos:
  // ocultarlos producía un "Sin resultados." indistinguible de "no existe"
  // (el item podía estar agregado fuera del scroll visible de la tabla).
  // Se muestran marcados y el clic les suma 1 (vía agregar()).
  const cantidadPorItem = useMemo(
    () => new Map(filas.map((f) => [f.itemId, f.cantidad])),
    [filas]
  );

  const resultados = useMemo(() => {
    const q = normTexto(busqueda);
    if (q.length < 2) return [];
    return catalogo.filter((c) => c.searchText.includes(q)).slice(0, 30);
  }, [catalogo, busqueda]);

  const agregar = (item: ItemCat) => {
    setBusqueda("");
    setShowDropdown(false);
    const idx = filas.findIndex((f) => f.itemId === item.id);
    if (idx >= 0) {
      const copy = [...filas];
      copy[idx] = { ...copy[idx], cantidad: copy[idx].cantidad + 1 };
      onChange(copy);
    } else {
      onChange([...filas, { id: -Date.now(), itemId: item.id, cantidad: 1 }]);
    }
  };

  const cambiarCantidad = (rowId: number, v: number) =>
    onChange(filas.map((f) => (f.id === rowId ? { ...f, cantidad: v } : f)));
  const eliminar = (rowId: number) => onChange(filas.filter((f) => f.id !== rowId));

  return (
    <div className="space-y-2">
      <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">{titulo}</p>

      {/* Buscador (oculto en solo lectura) */}
      {!readonly && (
      <div className="relative" ref={ref}>
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
        <input
          type="text"
          value={busqueda}
          onChange={(e) => { setBusqueda(e.target.value); setShowDropdown(true); }}
          onFocus={() => setShowDropdown(true)}
          placeholder={placeholder}
          className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-200 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
        {showDropdown && busqueda.trim().length >= 2 && (
          <div className="absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl max-h-60 overflow-y-auto">
            {resultados.length === 0 ? (
              <div className="px-3 py-2.5 text-xs text-slate-500 text-center">Sin resultados.</div>
            ) : (
              resultados.map((c) => {
                const cantidadActual = cantidadPorItem.get(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onMouseDown={(e) => { e.preventDefault(); agregar(c); }}
                    disabled={isSaving}
                    className="w-full text-left px-3 py-2 hover:bg-slate-700/50 text-sm border-b border-slate-700/50 last:border-0 disabled:opacity-50 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-indigo-400">{c.codigo}</span>
                      {cantidadActual !== undefined && (
                        <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                          Ya en la lista · ×{cantidadActual} — clic suma 1
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-200 mt-0.5 truncate">{c.nombre}</div>
                    {c.subtitulo && (
                      <div className="text-[10px] text-slate-500 mt-0.5 truncate">{c.subtitulo}</div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>
      )}

      {/* Tabla */}
      {filas.length === 0 ? (
        <p className="text-xs text-slate-500 text-center py-2">{emptyMsg}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-xs">
            <thead className="bg-slate-800/50">
              <tr>
                <th className="text-left px-3 py-2 text-slate-400 font-semibold uppercase tracking-wider">Código</th>
                <th className="text-left px-3 py-2 text-slate-400 font-semibold uppercase tracking-wider">Nombre</th>
                <th className="text-center px-3 py-2 text-slate-400 font-semibold uppercase tracking-wider w-20">Cant.</th>
                <th className="text-right px-3 py-2 text-slate-400 font-semibold uppercase tracking-wider w-28">P. sin IGV</th>
                <th className="text-right px-3 py-2 text-slate-400 font-semibold uppercase tracking-wider w-28">P. con IGV</th>
                <th className="px-2 py-2 w-8"></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const item = resolver(f.itemId);
                const codigo = item?.codigo ?? `#${f.itemId}`;
                const nombre = item?.nombre ?? "(no encontrado)";
                const precioConIgv = Number(item?.precioConIgv ?? 0);
                const precioSinIgv = precioConIgv / 1.18;
                return (
                  <tr key={f.id} className="border-t border-slate-800 hover:bg-slate-800/30 transition-colors">
                    <td className="px-3 py-2 font-mono text-indigo-400 whitespace-nowrap">{codigo}</td>
                    <td className="px-3 py-2 text-slate-300 max-w-[200px] truncate" title={nombre}>{nombre}</td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="number"
                        min={1}
                        value={f.cantidad}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          cambiarCantidad(f.id, Number.isNaN(v) ? 0 : v);
                        }}
                        onBlur={(e) => {
                          const v = parseInt(e.target.value, 10);
                          if (!Number.isFinite(v) || v <= 0) cambiarCantidad(f.id, 1);
                        }}
                        readOnly={readonly}
                        disabled={isSaving || readonly}
                        className="w-14 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-sm text-slate-200 text-center focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50"
                      />
                    </td>
                    <td className="px-3 py-2 text-right text-slate-400 whitespace-nowrap">S/ {precioSinIgv.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-semibold text-slate-200 whitespace-nowrap">S/ {precioConIgv.toFixed(2)}</td>
                    <td className="px-2 py-2 text-center">
                      {!readonly && (
                        <button
                          type="button"
                          onClick={() => eliminar(f.id)}
                          disabled={isSaving}
                          className="text-slate-500 hover:text-red-400 transition-colors disabled:opacity-50"
                          title="Eliminar"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DetalleProductosServiciosSection({
  casoId,
  conGarantia,
  catalogoRepuestos,
  catalogoServicios,
  soloLectura = false,
}: {
  casoId: number;
  conGarantia: boolean;
  catalogoRepuestos: RepuestoCatalogo[];
  catalogoServicios: ServicioCatalogo[];
  soloLectura?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [isSaving, startSaving] = useTransition();
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Estado de repuestos y servicios (filas + snapshot para "dirty" + fallback del JOIN)
  const [filasRep, setFilasRep] = useState<FilaItem[]>([]);
  const [snapRep, setSnapRep] = useState<FilaItem[]>([]);
  const [fbRep, setFbRep] = useState<Map<number, ItemCat>>(new Map());
  const [filasServ, setFilasServ] = useState<FilaItem[]>([]);
  const [snapServ, setSnapServ] = useState<FilaItem[]>([]);
  const [fbServ, setFbServ] = useState<Map<number, ItemCat>>(new Map());

  // Descuento %: 100 si hay garantía (bloqueado), 0 por defecto. No persiste.
  const [descuentoPct, setDescuentoPct] = useState<number>(conGarantia ? 100 : 0);
  useEffect(() => { setDescuentoPct(conGarantia ? 100 : 0); }, [conGarantia]);

  // Catálogos normalizados + resolvers (catálogo prop, con fallback del JOIN)
  const itemsRep = useMemo(() => catalogoRepuestos.map(repuestoAItem), [catalogoRepuestos]);
  const itemsServ = useMemo(() => catalogoServicios.map(servicioAItem), [catalogoServicios]);
  const mapRep = useMemo(() => new Map(itemsRep.map((i) => [i.id, i])), [itemsRep]);
  const mapServ = useMemo(() => new Map(itemsServ.map((i) => [i.id, i])), [itemsServ]);
  const resolverRep = (id: number) => mapRep.get(id) ?? fbRep.get(id);
  const resolverServ = (id: number) => mapServ.get(id) ?? fbServ.get(id);

  // Carga inicial (repuestos + servicios en paralelo)
  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    Promise.all([obtenerRepuestosDelCaso(casoId), obtenerServiciosDelCaso(casoId)]).then(
      ([repData, servData]) => {
        if (cancelado) return;
        const rep = procesarRepuestos(repData);
        const serv = procesarServicios(servData);
        setFilasRep(rep.filas); setSnapRep(rep.filas); setFbRep(rep.fallback);
        setFilasServ(serv.filas); setSnapServ(serv.filas); setFbServ(serv.fallback);
        setLoading(false);
      }
    ).catch(() => {
      // Si la carga falla, evitar spinner infinito.
      if (!cancelado) setLoading(false);
    });
    return () => { cancelado = true; };
  }, [casoId]);

  // ¿Hay cambios sin guardar? (repuestos o servicios)
  const dirty = useMemo(() => {
    const cmp = (a: FilaItem[], b: FilaItem[]) => {
      if (a.length !== b.length) return true;
      const m = new Map(b.map((s) => [s.itemId, s.cantidad]));
      return a.some((f) => m.get(f.itemId) !== f.cantidad);
    };
    return cmp(filasRep, snapRep) || cmp(filasServ, snapServ);
  }, [filasRep, snapRep, filasServ, snapServ]);

  // Subtotal general compartido (todo en términos CON IGV)
  const subtotal = useMemo(() => {
    const sumRep = filasRep.reduce((a, f) => a + f.cantidad * (resolverRep(f.itemId)?.precioConIgv ?? 0), 0);
    const sumServ = filasServ.reduce((a, f) => a + f.cantidad * (resolverServ(f.itemId)?.precioConIgv ?? 0), 0);
    return sumRep + sumServ;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filasRep, filasServ, mapRep, mapServ, fbRep, fbServ]);
  const descuentoMonto = subtotal * (descuentoPct / 100);
  const totalFinal = subtotal - descuentoMonto;
  const hayItems = filasRep.length > 0 || filasServ.length > 0;

  const handleGuardar = () => {
    setErrorMsg(""); setSuccessMsg("");
    startSaving(async () => {
      const r1 = await guardarRepuestosCaso(
        casoId,
        filasRep.map((f) => ({ repuesto_id: f.itemId, cantidad: f.cantidad }))
      );
      if ("error" in r1 && r1.error) { setErrorMsg(r1.error); return; }
      const r2 = await guardarServiciosCaso(
        casoId,
        filasServ.map((f) => ({ servicio_id: f.itemId, cantidad: f.cantidad }))
      );
      if ("error" in r2 && r2.error) { setErrorMsg(r2.error); return; }

      const [repData, servData] = await Promise.all([
        obtenerRepuestosDelCaso(casoId),
        obtenerServiciosDelCaso(casoId),
      ]);
      const rep = procesarRepuestos(repData);
      const serv = procesarServicios(servData);
      setFilasRep(rep.filas); setSnapRep(rep.filas); setFbRep(rep.fallback);
      setFilasServ(serv.filas); setSnapServ(serv.filas); setFbServ(serv.fallback);
      setSuccessMsg("Productos y servicios guardados.");
      setTimeout(() => setSuccessMsg(""), 2500);
    });
  };

  const handleDescartar = () => {
    setFilasRep(snapRep);
    setFilasServ(snapServ);
    setErrorMsg(""); setSuccessMsg("");
  };

  return (
    <div>
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-1.5">
        <Package className="w-3.5 h-3.5" /> Detalle de productos y servicios
      </p>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
          </div>
        ) : (
          <>
            <SubseccionItems
              titulo="Repuestos"
              placeholder="Buscar repuesto por código, nombre, SAP o modelo…"
              emptyMsg="Aún no hay repuestos asignados a este caso."
              catalogo={itemsRep}
              resolver={resolverRep}
              filas={filasRep}
              onChange={(f) => { setFilasRep(f); setErrorMsg(""); setSuccessMsg(""); }}
              isSaving={isSaving}
              readonly={soloLectura}
            />

            <SubseccionItems
              titulo="Servicios"
              placeholder="Buscar servicio por código (CN…) o nombre…"
              emptyMsg="Aún no hay servicios asignados a este caso."
              catalogo={itemsServ}
              resolver={resolverServ}
              filas={filasServ}
              onChange={(f) => { setFilasServ(f); setErrorMsg(""); setSuccessMsg(""); }}
              isSaving={isSaving}
              readonly={soloLectura}
            />

            {/* Totales + Descuento (compartido entre repuestos y servicios) */}
            {hayItems && (
              <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 space-y-2 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Subtotal</span>
                  <span className="font-mono text-slate-200">S/ {subtotal.toFixed(2)}</span>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Descuento</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step={1}
                        value={descuentoPct}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isNaN(v)) { setDescuentoPct(0); return; }
                          setDescuentoPct(Math.max(0, Math.min(100, v)));
                        }}
                        disabled={conGarantia}
                        className="w-16 bg-slate-950 border border-slate-700 rounded-md px-2 py-1 text-sm text-slate-200 text-right focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <span className="text-slate-500">%</span>
                    </div>
                    {conGarantia && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-900/30 text-emerald-400 border border-emerald-500/30 font-semibold">
                        Garantía 100%
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-red-400">− S/ {descuentoMonto.toFixed(2)}</span>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-800">
                  <span className="font-semibold text-slate-300 uppercase tracking-wider text-xs">Total</span>
                  <span className="font-mono text-lg font-bold text-emerald-400">S/ {totalFinal.toFixed(2)}</span>
                </div>
              </div>
            )}
          </>
        )}

        {/* Barra de acciones: Guardar / Descartar cuando hay cambios (oculta en solo lectura) */}
        {!soloLectura && (dirty || successMsg) && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800">
            <p className="text-[11px] text-slate-400">
              {dirty
                ? "Tienes cambios sin guardar."
                : <span className="text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {successMsg}</span>}
            </p>
            {dirty && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={handleDescartar}
                  disabled={isSaving}
                  className="flex items-center gap-1 px-2.5 py-1 text-[10px] text-slate-400 border border-slate-700 rounded-lg hover:border-slate-500 transition-all disabled:opacity-50"
                >
                  <XCircle className="w-3 h-3" /> Descartar
                </button>
                <button
                  type="button"
                  onClick={handleGuardar}
                  disabled={isSaving}
                  className="flex items-center gap-1 px-2.5 py-1 text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-50"
                >
                  {isSaving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                  Guardar
                </button>
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/50 p-2 rounded-md">{errorMsg}</p>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Sub-componente: ArchivosSubidosSection
// ============================================================
// Lista los archivos (facturas + evidencias) subidos a Cloudinary
// vinculados al caso vía respuestas_cuestionario.
//
// Estrategia de bandwidth:
//   - Imágenes → thumbnail 200px optimizado (q_auto, f_auto)
//     Carga ~10-30 KB por miniatura en lugar del original (varios MB).
//   - Videos → frame estático como poster (no carga el video)
//   - PDFs → solo icono (raw, no admite transformaciones)
//   - "Ver original" y "Descargar" cargan el archivo completo a demanda
//   - loading="lazy" → solo carga al hacer scroll
// ============================================================

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Inserta una transformación de Cloudinary en una URL existente.
// Solo aplica a recursos image y video (raw no lo admite).
function cloudinaryTransform(url: string, transformation: string): string {
  const marker = "/upload/";
  const i = url.indexOf(marker);
  if (i === -1) return url;
  return url.slice(0, i + marker.length) + transformation + "/" + url.slice(i + marker.length);
}

function thumbnailImagen(url: string): string {
  return cloudinaryTransform(url, "w_200,h_200,c_fill,q_auto,f_auto");
}

function thumbnailVideo(url: string): string {
  // Frame del segundo 1 convertido a JPG pequeño. Se fuerza .jpg como
  // extensión final para CUALQUIER contenedor de video (mp4, mov, m4v,
  // 3gp, hevc…) y así coincida con f_jpg; si no, Cloudinary puede devolver
  // un error de formato y la miniatura sale rota.
  const conTrans = cloudinaryTransform(url, "so_1,w_200,h_200,c_fill,q_auto,f_jpg");
  return conTrans.replace(/\.[a-z0-9]+(\?.*)?$/i, ".jpg$1");
}

function urlDescarga(url: string, nombre: string): string {
  // fl_attachment fuerza la descarga con el nombre dado. Cloudinary añade
  // automáticamente la extensión correcta según el asset, así que aquí:
  //   1) le quitamos la extensión al nombre,
  //   2) reemplazamos TODOS los caracteres no seguros (incluido el punto),
  // porque puntos extra en el filename rompen el parseo de la URL y
  // devuelven HTTP 400 (ej. "video_2026-05-21_at_11.54.12.mp4").
  const sinExtension = nombre.replace(/\.[^./\\]+$/, "");
  const limpio = sinExtension.replace(/[^a-zA-Z0-9_-]/g, "_") || "archivo";
  return cloudinaryTransform(url, `fl_attachment:${limpio}`);
}

// URL para "Ver original". Las imágenes se entregan con f_auto (Cloudinary
// elige el formato según el navegador), así un HEIC/HEIF/AVIF se muestra en
// Chrome/Firefox y no solo en Safari. Videos y PDF (raw) se abren tal cual.
function urlVer(archivo: { url: string; tipo: "image" | "video" | "raw" }): string {
  return archivo.tipo === "image" ? cloudinaryTransform(archivo.url, "f_auto") : archivo.url;
}

// Límites de subida desde el detalle del caso (idénticos al formulario público).
const MAX_FACTURAS_DETALLE = 2;
const MAX_TOTAL_FACTURAS_MB_DETALLE = 5;
const MAX_EVIDENCIAS_DETALLE = 5;
const MAX_TOTAL_EVIDENCIAS_MB_DETALLE = 10;
const ACCEPT_FACTURAS = ".pdf,application/pdf";
// "image/*,video/*" abre cámara/galería en móviles y admite formatos nativos
// como HEIC/HEIF que la cámara de iOS usa por defecto y que una lista explícita
// de extensiones dejaría fuera. La validación real (tipo + tamaño) ocurre en
// handleAgregar; aquí solo orientamos el selector de archivos.
const ACCEPT_EVIDENCIAS = "image/*,video/*";

function detectarTipoArchivo(file: File): "image" | "video" | "raw" {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  // Fallback por extensión: algunos móviles no reportan MIME (p.ej. HEIC/HEIF
  // de la cámara de iOS, o ciertos contenedores de video). Sin esto, un HEIC
  // con file.type vacío se subiría como "raw" y rompería miniaturas/transforms.
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (["jpg", "jpeg", "png", "webp", "gif", "heic", "heif", "bmp", "tif", "tiff", "avif"].includes(ext)) return "image";
  if (["mp4", "mov", "webm", "avi", "mkv", "m4v", "3gp", "hevc"].includes(ext)) return "video";
  return "raw";
}

// Detección de PDF tolerante al MIME ausente. iOS (Archivos/iCloud/Mail) y
// algunos Android entregan PDFs con file.type vacío o "application/octet-stream";
// en esos casos se rescata por extensión. En Windows el MIME llega correcto, así
// que el comportamiento no cambia. Réplica del helper del formulario público.
function esArchivoPdf(file: File): boolean {
  const mime = file.type.toLowerCase();
  if (mime === "application/pdf") return true;
  if (mime === "" || mime === "application/octet-stream") {
    return file.name.toLowerCase().endsWith(".pdf");
  }
  return false;
}

/**
 * Sube archivos directamente a Cloudinary desde el navegador usando una
 * firma generada por /api/casos/sign-upload (endpoint autenticado).
 * Para videos aplica una compresión más agresiva que el formulario público.
 */
async function subirArchivosDesdeCaso(
  archivos: File[],
  folder: "casos/facturas" | "casos/evidencias"
): Promise<ArchivoCaso[]> {
  const resultados: ArchivoCaso[] = [];
  for (const file of archivos) {
    const tipo = detectarTipoArchivo(file);

    const signRes = await fetch("/api/casos/sign-upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ folder, resourceType: tipo }),
    });
    if (!signRes.ok) {
      const err = await signRes.json().catch(() => ({} as { error?: string }));
      throw new Error(err.error || "Error obteniendo firma de upload.");
    }
    const { signature, timestamp, cloudName, apiKey, folder: signedFolder, transformation } = await signRes.json();

    const uploadData = new FormData();
    uploadData.append("file", file);
    uploadData.append("api_key", apiKey);
    uploadData.append("timestamp", String(timestamp));
    uploadData.append("signature", signature);
    uploadData.append("folder", signedFolder);
    if (transformation) uploadData.append("transformation", transformation);

    const uploadUrl = `https://api.cloudinary.com/v1_1/${cloudName}/${tipo}/upload`;
    const uploadRes = await fetch(uploadUrl, { method: "POST", body: uploadData });
    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      console.error("Error Cloudinary:", errText);
      throw new Error(`Error al subir "${file.name}".`);
    }
    const result = await uploadRes.json();
    resultados.push({
      url: result.secure_url,
      public_id: result.public_id,
      tipo,
      nombre_original: file.name,
      tamaño_bytes: result.bytes,
      formato: result.format,
    });
  }
  return resultados;
}

function ArchivosSubidosSection({ casoId, soloLectura = false }: { casoId: number; soloLectura?: boolean }) {
  const [facturas, setFacturas] = useState<ArchivoCasoConOrigen[]>([]);
  const [evidencias, setEvidencias] = useState<ArchivoCasoConOrigen[]>([]);
  const [linkVideos, setLinkVideos] = useState<string>("");
  const [linkVideosInicial, setLinkVideosInicial] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [uploadingFacturas, setUploadingFacturas] = useState(false);
  const [uploadingEvidencias, setUploadingEvidencias] = useState(false);
  const [savingLink, setSavingLink] = useState(false);

  const facturasInputRef = useRef<HTMLInputElement>(null);
  const evidenciasInputRef = useRef<HTMLInputElement>(null);

  const cargar = async () => {
    const data = await obtenerArchivosCaso(casoId);
    setFacturas(data.facturas);
    setEvidencias(data.evidencias);
    const link = data.linkVideos || "";
    setLinkVideos(link);
    setLinkVideosInicial(link);
  };

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    obtenerArchivosCaso(casoId).then((data) => {
      if (cancelado) return;
      setFacturas(data.facturas);
      setEvidencias(data.evidencias);
      const link = data.linkVideos || "";
      setLinkVideos(link);
      setLinkVideosInicial(link);
      setLoading(false);
    }).catch(() => {
      // Si la carga falla, evitar spinner infinito.
      if (!cancelado) setLoading(false);
    });
    return () => { cancelado = true; };
  }, [casoId]);

  const flashSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(""), 3000);
  };

  const handleAgregar = async (
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "facturas" | "evidencias"
  ) => {
    setErrorMsg("");
    const inputEl = e.target;
    const files = Array.from(inputEl.files || []);
    if (files.length === 0) return;

    const existentes = kind === "facturas" ? facturas.length : evidencias.length;
    const maxCantidad = kind === "facturas" ? MAX_FACTURAS_DETALLE : MAX_EVIDENCIAS_DETALLE;
    const maxMb = kind === "facturas" ? MAX_TOTAL_FACTURAS_MB_DETALLE : MAX_TOTAL_EVIDENCIAS_MB_DETALLE;

    if (existentes + files.length > maxCantidad) {
      setErrorMsg(`Máximo ${maxCantidad} ${kind} en total.`);
      inputEl.value = "";
      return;
    }

    // Validar tipos. Se usa la detección tolerante al MIME ausente (esArchivoPdf
    // / detectarTipoArchivo con fallback por extensión) para que un admin en
    // iPhone/iPad pueda adjuntar PDFs (file.type vacío) y fotos HEIC igual que
    // desde Windows.
    if (kind === "facturas") {
      const noPdf = files.find((f) => !esArchivoPdf(f));
      if (noPdf) {
        setErrorMsg(`"${noPdf.name}" no es PDF.`);
        inputEl.value = "";
        return;
      }
    } else {
      const noValido = files.find((f) => detectarTipoArchivo(f) === "raw");
      if (noValido) {
        setErrorMsg(`"${noValido.name}" no es imagen ni video.`);
        inputEl.value = "";
        return;
      }
    }

    // Validar tamaño total acumulado (existentes en BD + nuevos a subir)
    const existentesBytes = (kind === "facturas" ? facturas : evidencias)
      .reduce((s, f) => s + (f.tamaño_bytes || 0), 0);
    const nuevosBytes = files.reduce((s, f) => s + f.size, 0);
    if (existentesBytes + nuevosBytes > maxMb * 1024 * 1024) {
      setErrorMsg(
        `El total (${formatBytes(existentesBytes + nuevosBytes)}) superaría el límite de ${maxMb} MB.`
      );
      inputEl.value = "";
      return;
    }

    const setUploading = kind === "facturas" ? setUploadingFacturas : setUploadingEvidencias;
    setUploading(true);
    try {
      const subidos = await subirArchivosDesdeCaso(
        files,
        kind === "facturas" ? "casos/facturas" : "casos/evidencias"
      );
      const res = await agregarArchivosACaso(casoId, kind, subidos);
      if ("error" in res && res.error) {
        setErrorMsg(res.error);
      } else {
        flashSuccess(`Se agregaron ${subidos.length} archivo(s).`);
        await cargar();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Error al subir archivos.");
    } finally {
      setUploading(false);
      inputEl.value = "";
    }
  };

  const handleEliminar = async (archivo: ArchivoCasoConOrigen, kind: "facturas" | "evidencias") => {
    if (!window.confirm(`¿Eliminar "${archivo.nombre_original}"? Esta acción es irreversible.`)) return;
    setErrorMsg("");
    const res = await eliminarArchivoDeCaso(
      casoId,
      { public_id: archivo.public_id, tipo: archivo.tipo, origen: archivo.origen },
      kind
    );
    if ("error" in res && res.error) {
      setErrorMsg(res.error);
    } else {
      flashSuccess("Archivo eliminado.");
      await cargar();
    }
  };

  const handleGuardarLink = async () => {
    setErrorMsg("");
    setSavingLink(true);
    try {
      const res = await actualizarLinkVideosCaso(casoId, linkVideos);
      if ("error" in res && res.error) {
        setErrorMsg(res.error);
      } else {
        setLinkVideosInicial(linkVideos.trim());
        flashSuccess("Link de videos guardado.");
      }
    } finally {
      setSavingLink(false);
    }
  };

  const linkCambiado = linkVideos.trim() !== linkVideosInicial.trim();

  return (
    <div>
      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-1 flex items-center gap-1.5">
        <Paperclip className="w-3.5 h-3.5" /> Archivos del Caso
      </p>
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        {loading ? (
          <div className="flex items-center justify-center py-4">
            <Loader2 className="w-4 h-4 animate-spin text-slate-500" />
          </div>
        ) : (
          <>
            {/* ── Facturas ─────────────────────────────────── */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText className="w-3 h-3" /> Facturas ({facturas.length}/{MAX_FACTURAS_DETALLE}) · máx {MAX_TOTAL_FACTURAS_MB_DETALLE} MB
                </p>
                {!soloLectura && facturas.length < MAX_FACTURAS_DETALLE && (
                  <button
                    type="button"
                    onClick={() => facturasInputRef.current?.click()}
                    disabled={uploadingFacturas}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold bg-emerald-900/30 hover:bg-emerald-800/40 text-emerald-300 hover:text-emerald-200 border border-emerald-700/40 hover:border-emerald-600 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {uploadingFacturas ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                    {uploadingFacturas ? "Subiendo…" : "Agregar"}
                  </button>
                )}
                <input
                  ref={facturasInputRef}
                  type="file"
                  accept={ACCEPT_FACTURAS}
                  multiple
                  className="hidden"
                  onChange={(e) => handleAgregar(e, "facturas")}
                />
              </div>
              {facturas.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {facturas.map((f) => (
                    <ArchivoCard key={f.public_id} archivo={f} onEliminar={soloLectura ? undefined : () => handleEliminar(f, "facturas")} />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-600 italic py-2 px-3 bg-slate-950/50 border border-slate-800 rounded-md">
                  Sin facturas.
                </p>
              )}
            </div>

            {/* ── Evidencias ───────────────────────────────── */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                  <ImageIcon className="w-3 h-3" /> Evidencias ({evidencias.length}/{MAX_EVIDENCIAS_DETALLE}) · máx {MAX_TOTAL_EVIDENCIAS_MB_DETALLE} MB
                </p>
                {!soloLectura && evidencias.length < MAX_EVIDENCIAS_DETALLE && (
                  <button
                    type="button"
                    onClick={() => evidenciasInputRef.current?.click()}
                    disabled={uploadingEvidencias}
                    className="flex items-center gap-1 px-2.5 py-1 text-[10px] font-semibold bg-emerald-900/30 hover:bg-emerald-800/40 text-emerald-300 hover:text-emerald-200 border border-emerald-700/40 hover:border-emerald-600 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {uploadingEvidencias ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                    {uploadingEvidencias ? "Subiendo…" : "Agregar"}
                  </button>
                )}
                <input
                  ref={evidenciasInputRef}
                  type="file"
                  accept={ACCEPT_EVIDENCIAS}
                  multiple
                  className="hidden"
                  onChange={(e) => handleAgregar(e, "evidencias")}
                />
              </div>
              {evidencias.length > 0 ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {evidencias.map((ev) => (
                    <ArchivoCard key={ev.public_id} archivo={ev} onEliminar={soloLectura ? undefined : () => handleEliminar(ev, "evidencias")} />
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-600 italic py-2 px-3 bg-slate-950/50 border border-slate-800 rounded-md">
                  Sin evidencias.
                </p>
              )}
              <p className="text-[10px] text-slate-600 mt-2 italic">
                Los videos subidos desde aquí se comprimen al doble que los del formulario público.
              </p>
            </div>

            {/* ── Link de videos opcional (solo lectura → solo el enlace) ── */}
            {(!soloLectura || linkVideos.trim()) && (
            <div>
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                <Link2 className="w-3 h-3" /> Link de videos opcional
              </p>
              {soloLectura ? (
                <a
                  href={linkVideos.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-indigo-400 hover:text-indigo-300 underline break-all"
                >
                  {linkVideos.trim()}
                </a>
              ) : (
                <>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={linkVideos}
                      onChange={(e) => setLinkVideos(e.target.value)}
                      placeholder="https://drive.google.com/... o https://youtu.be/..."
                      className="flex-1 px-3 py-2 bg-slate-950 border border-slate-700 rounded-lg text-sm text-slate-200 placeholder-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={handleGuardarLink}
                      disabled={savingLink || !linkCambiado}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {savingLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                      Guardar
                    </button>
                  </div>
                  <p className="mt-1.5 text-[10px] text-slate-600 leading-relaxed">
                    Para videos pesados o en alta definición, pegar aquí links de Google Drive, YouTube, etc.
                  </p>
                </>
              )}
            </div>
            )}

            {/* Mensajes */}
            {errorMsg && (
              <div className="flex items-start gap-2 px-3 py-2 bg-red-950/40 border border-red-900/50 rounded-lg">
                <AlertTriangle className="w-3.5 h-3.5 text-red-400 mt-0.5 shrink-0" />
                <p className="text-xs text-red-400">{errorMsg}</p>
              </div>
            )}
            {successMsg && (
              <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> {successMsg}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function ArchivoCard({
  archivo,
  onEliminar,
}: {
  archivo: ArchivoCasoConOrigen;
  onEliminar?: () => void;   // sin handler → solo lectura (sin botón eliminar)
}) {
  const esImagen = archivo.tipo === "image";
  const esVideo = archivo.tipo === "video";
  const esPdf = archivo.tipo === "raw";

  const previewUrl = esImagen
    ? thumbnailImagen(archivo.url)
    : esVideo
      ? thumbnailVideo(archivo.url)
      : null;

  return (
    <div className="bg-slate-950 border border-slate-800 rounded-lg overflow-hidden flex flex-col group hover:border-slate-700 transition-colors relative">
      {/* Botón eliminar — esquina superior derecha (oculto en solo lectura) */}
      {onEliminar && (
        <button
          type="button"
          onClick={onEliminar}
          title="Eliminar archivo"
          className="absolute top-1.5 right-1.5 z-10 w-6 h-6 rounded-full bg-black/60 hover:bg-red-600 text-white opacity-0 group-hover:opacity-100 transition-all flex items-center justify-center"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      )}

      {/* Preview */}
      <div className="aspect-square bg-slate-900 relative flex items-center justify-center">
        {previewUrl ? (
          <>
            <img
              src={previewUrl}
              alt={archivo.nombre_original}
              loading="lazy"
              className="w-full h-full object-cover"
            />
            {esVideo && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/30 group-hover:bg-black/40 transition-colors">
                <Video className="w-8 h-8 text-white drop-shadow-lg" />
              </div>
            )}
          </>
        ) : (
          <FileText className="w-12 h-12 text-slate-600" />
        )}
      </div>

      {/* Info y botones */}
      <div className="p-2 flex flex-col gap-1.5">
        <p className="text-[11px] text-slate-300 truncate" title={archivo.nombre_original}>
          {archivo.nombre_original}
        </p>
        <p className="text-[10px] text-slate-500 flex items-center gap-1">
          {esPdf ? "PDF" : archivo.formato.toUpperCase()} · {formatBytes(archivo.tamaño_bytes)}
          {archivo.origen === "cuestionario" && (
            <span className="ml-auto text-[9px] px-1.5 py-0.5 bg-slate-800 text-slate-500 border border-slate-700 rounded-full" title="Vino del formulario público">form.</span>
          )}
        </p>
        <div className="flex gap-1.5 mt-1">
          <a
            href={urlVer(archivo)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1 min-h-[40px] text-[11px] bg-slate-800 hover:bg-slate-700 text-slate-300 rounded transition-colors"
            title="Ver original"
          >
            <ExternalLink className="w-3 h-3" /> Ver
          </a>
          <a
            href={urlDescarga(archivo.url, archivo.nombre_original)}
            className="flex-1 flex items-center justify-center gap-1 px-2 py-1 min-h-[40px] text-[11px] bg-indigo-600 hover:bg-indigo-500 text-white rounded transition-colors"
            title="Descargar"
          >
            <Download className="w-3 h-3" /> Descargar
          </a>
        </div>
      </div>
    </div>
  );
}
