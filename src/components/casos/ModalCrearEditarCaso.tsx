"use client";

import { useState, useTransition, useEffect, useMemo, useCallback, useRef } from "react";
import {
  X, Loader2, Save, Cpu, Search, Plus, Pencil, Tag, Hash, ChevronRight, XCircle, AlertTriangle,
} from "lucide-react";
import { crearCaso, actualizarCaso, eliminarCuestionario } from "@/app/(dashboard)/casos/casos-actions";
import type { CasoUI } from "./CasosClientWrapper";
import { BuscadorClientes, type ClienteDB } from "@/components/ui/BuscadorClientes";
import { TIPOS_EQUIPO, modelosPorTipo } from "@/lib/equipos-catalog";
import { ESTADOS_CASO, estadoParaFormulario } from "@/types/casos.types";

// ── Constantes ────────────────────────────────────────────────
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
  "REPOSICION",
  "MANTENIMIENTO DE CONTROL REMOTO",
  "MANTENIMIENTO DE DRON",
  "MANTENIMIENTO DE GENERADOR",
];

// ── Normalización para búsqueda ───────────────────────────────
const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

interface Sucursal { id: number; nombre_ciudad: string; }
type EquipoRow = { id: number; serie: string; modelo: string | null; tipo: string | null };

interface Props {
  modo: "crear" | "editar";
  caso?: CasoUI | null;
  cuestionario?: any;
  sucursales: Sucursal[];
  clientes: ClienteDB[];
  equipos: EquipoRow[];
  clientesEquipos: { cliente_id: number; equipo_id: number }[];
  isAdmin: boolean;
  userSucursalId?: number | null;
  /** Precarga al crear un caso desde un caso de reposición */
  reposicionPrefill?: {
    casoReposicionId: number | null;
    sucursalId: number | null;
    clienteId: number | null;
    clienteNombre: string;
    clienteDocumento: string;
    clienteTelefono: string | null;
    clienteCorreo: string | null;
    serie: string;
    modelo: string;
  } | null;
  onClose: () => void;
  onSuccess: (caso: CasoUI) => void;
}

// ── Fases del módulo de equipo ────────────────────────────────
// "buscar"      → buscador activo, sin equipo seleccionado
// "seleccionado"→ equipo elegido del listado (tiene ID en DB)
// "nuevo"       → equipo ingresado manualmente (sin ID todavía)
type EquipoFase = "buscar" | "seleccionado" | "nuevo";

export function ModalCrearEditarCaso({
  modo, caso, cuestionario, sucursales, clientes,
  equipos, clientesEquipos, isAdmin, userSucursalId, reposicionPrefill = null, onClose, onSuccess,
}: Props) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [showConfirmRechazo, setShowConfirmRechazo] = useState(false);
  const [isRechazando, startRechazando] = useTransition();

  // ── Estado del formulario ────────────────────────────────────
  const [form, setForm] = useState({
    numeracion_caso: caso?.numeracionCaso ?? "",
    estado_general: caso?.estadoGeneral ?? "ABIERTO",
    garantia: caso?.garantia === "CON GARANTIA" ? "CON GARANTIA" : "SIN GARANTIA",
    estado_caso: estadoParaFormulario(caso?.estadoCaso),
    tipo_trabajo: caso?.tipoTrabajo === "SIN TIPO" ? "" : (caso?.tipoTrabajo ?? ""),
    sucursal_id: (caso?.sucursalId ?? reposicionPrefill?.sucursalId ?? userSucursalId ?? sucursales[0]?.id ?? null) as number | null,
    descripcion: modo === "crear" ? (cuestionario?.descripcion ?? "") : (caso?.descripcion ?? ""),
    descripcion_tecnica: caso?.descripcionTecnica ?? "",
  });

  // Sync al recibir un caso en modo editar
  useEffect(() => {
    if (caso) {
      setForm({
        numeracion_caso: caso.numeracionCaso,
        estado_general: caso.estadoGeneral,
        garantia: caso.garantia === "CON GARANTIA" ? "CON GARANTIA" : "SIN GARANTIA",
        estado_caso: estadoParaFormulario(caso.estadoCaso),
        tipo_trabajo: caso.tipoTrabajo === "SIN TIPO" ? "" : caso.tipoTrabajo,
        sucursal_id: caso.sucursalId ?? null,
        descripcion: caso.descripcion,
        descripcion_tecnica: caso.descripcionTecnica ?? "",
      });
    }
  }, [caso]);

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  // ── Cliente ──────────────────────────────────────────────────
  const [clienteSeleccionado, setClienteSeleccionado] = useState<ClienteDB | null>(() => {
    if (caso?.clienteId) return { id: caso.clienteId, nombre: caso.cliente || "", documento: caso.dni || "", telefono: caso.clienteTelefono || null, email: caso.clienteCorreo || null };
    if (cuestionario?.clientes) return { id: cuestionario.clientes.id, nombre: cuestionario.clientes.nombre, documento: cuestionario.clientes.documento, telefono: cuestionario.clientes.telefono, email: cuestionario.clientes.email };
    if (reposicionPrefill) return { id: reposicionPrefill.clienteId ?? -1, nombre: reposicionPrefill.clienteNombre, documento: reposicionPrefill.clienteDocumento, telefono: reposicionPrefill.clienteTelefono, email: reposicionPrefill.clienteCorreo };
    return null;
  });
  const [clientesLocales, setClientesLocales] = useState<ClienteDB[]>([]);
  const todosLosClientes = useMemo(() => [...clientes, ...clientesLocales], [clientes, clientesLocales]);

  const handleNuevoCliente = useCallback(async (data: Omit<ClienteDB, "id">): Promise<ClienteDB | null> => {
    const temp: ClienteDB = { id: -(Date.now()), ...data };
    setClientesLocales((prev) => [...prev, temp]);
    return temp;
  }, []);

  // IDs de equipos del cliente seleccionado
  const equiposClienteIds = useMemo(() => {
    if (!clienteSeleccionado || clienteSeleccionado.id < 0) return [];
    return clientesEquipos
      .filter((ce) => ce.cliente_id === clienteSeleccionado.id)
      .map((ce) => ce.equipo_id);
  }, [clientesEquipos, clienteSeleccionado]);

  // ── Equipo: datos ────────────────────────────────────────────
  // Si el caso viene de una reposición, REUTILIZA un equipo existente cuya
  // serie coincida en lugar de crear uno nuevo. Crear uno "nuevo" con una
  // serie ya existente haría que el endpoint sobrescriba el modelo/tipo del
  // equipo compartido (cruce de datos). Si no existe, se crea uno nuevo.
  const equipoRepoExistente = useMemo(() => {
    const serieRepo = (reposicionPrefill?.serie ?? "").trim();
    if (!serieRepo) return null;
    const target = norm(serieRepo);
    return equipos.find((e) => norm(e.serie) === target) ?? null;
  }, [reposicionPrefill, equipos]);

  const [equipoId, setEquipoId] = useState<number | null>(
    caso?.equipoId ?? cuestionario?.equipos?.id ?? equipoRepoExistente?.id ?? null
  );
  const [equipoSerie, setEquipoSerie] = useState(
    caso?.serie ?? cuestionario?.equipos?.serie ?? reposicionPrefill?.serie ?? ""
  );
  const [equipoModelo, setEquipoModelo] = useState(
    caso?.modelo ?? cuestionario?.equipos?.modelo ?? equipoRepoExistente?.modelo ?? reposicionPrefill?.modelo ?? ""
  );
  const [equipoTipo, setEquipoTipo] = useState(
    caso?.equipoTipo ?? cuestionario?.equipos?.tipo ?? equipoRepoExistente?.tipo ?? ""
  );

  // Fase del módulo de equipo
  const [equipoFase, setEquipoFase] = useState<EquipoFase>(() => {
    if (caso?.equipoId || cuestionario?.equipos?.id || equipoRepoExistente) return "seleccionado";
    if (caso?.serie || cuestionario?.equipos?.serie || reposicionPrefill?.serie) return "nuevo";
    return "buscar";
  });
  const [editandoEquipo, setEditandoEquipo] = useState(false);

  // Búsqueda inline
  const [equipoBusqueda, setEquipoBusqueda] = useState("");
  const [equipoDropdown, setEquipoDropdown] = useState(false);
  const equipoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleOut(e: MouseEvent) {
      if (equipoRef.current && !equipoRef.current.contains(e.target as Node)) {
        setEquipoDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleOut);
    return () => document.removeEventListener("mousedown", handleOut);
  }, []);

  // Resultados de búsqueda de equipos
  const resultadosEquipo = useMemo(() => {
    const q = norm(equipoBusqueda);
    if (!q) {
      if (equiposClienteIds.length > 0)
        return equipos.filter((e) => equiposClienteIds.includes(e.id)).slice(0, 10);
      return [];
    }
    return equipos
      .filter(
        (e) =>
          norm(e.serie).includes(q) ||
          norm(e.modelo).includes(q) ||
          norm(e.tipo).includes(q)
      )
      .slice(0, 10);
  }, [equipoBusqueda, equipos, equiposClienteIds]);

  const hayResultadosEquipo = resultadosEquipo.length > 0;
  const buscandoEquipo = equipoBusqueda.trim().length > 0;

  // Modelos filtrados por tipo (para edición y modo nuevo)
  const modelosDisponibles = useMemo(() => modelosPorTipo(equipoTipo), [equipoTipo]);

  const resetEquipo = useCallback(() => {
    setEquipoId(null);
    setEquipoSerie("");
    setEquipoModelo("");
    setEquipoTipo("");
    setEquipoFase("buscar");
    setEquipoBusqueda("");
    setEditandoEquipo(false);
  }, []);

  // ── Submit ────────────────────────────────────────────────────
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    startTransition(async () => {
      // 1. Guardar / actualizar cliente
      let clienteIdFinal: number | null = clienteSeleccionado?.id ?? null;

      if (clienteSeleccionado && clienteSeleccionado.id < 0) {
        try {
          const res = await fetch("/api/clientes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              nombre: clienteSeleccionado.nombre,
              documento: clienteSeleccionado.documento,
              telefono: clienteSeleccionado.telefono || null,
              email: clienteSeleccionado.email || null,
            }),
          });
          const json = await res.json();
          if (res.ok) clienteIdFinal = json.id;
        } catch (err) { console.error("Error creando cliente:", err); }
      } else if (clienteSeleccionado && clienteSeleccionado.id > 0) {
        try {
          await fetch("/api/clientes", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: clienteSeleccionado.id,
              nombre: clienteSeleccionado.nombre,
              telefono: clienteSeleccionado.telefono || null,
              email: clienteSeleccionado.email || null,
            }),
          });
        } catch (err) { console.error("Error actualizando cliente:", err); }
        clienteIdFinal = clienteSeleccionado.id;
      }

      // 2. Resolver equipo
      let equipoIdFinal: number | null = equipoId;

      if (equipoFase === "nuevo" && equipoSerie.trim()) {
        // Crear nuevo equipo
        try {
          const eqRes = await fetch("/api/equipos", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              serie: equipoSerie.trim(),
              modelo: equipoModelo.trim() || null,
              tipo: equipoTipo.trim() || null,
              cliente_id: clienteIdFinal && clienteIdFinal > 0 ? clienteIdFinal : null,
            }),
          });
          const eqJson = await eqRes.json();
          if (eqRes.ok) equipoIdFinal = eqJson.id;
        } catch (err) { console.error("Error creando equipo:", err); }
      } else if (equipoFase === "seleccionado" && editandoEquipo && equipoId && equipoId > 0) {
        // Actualizar equipo existente
        try {
          await fetch("/api/equipos", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: equipoId,
              modelo: equipoModelo.trim() || null,
              tipo: equipoTipo.trim() || null,
              cliente_id: clienteIdFinal && clienteIdFinal > 0 ? clienteIdFinal : null,
            }),
          });
        } catch { /* no-op */ }
      } else if (equipoIdFinal && clienteIdFinal && clienteIdFinal > 0) {
        // Vincular equipo existente al cliente
        try {
          await fetch("/api/equipos", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: equipoIdFinal, cliente_id: clienteIdFinal }),
          });
        } catch { /* no-op */ }
      }

      const sucursalIdFinal = isAdmin ? Number(form.sucursal_id) : (userSucursalId ?? null);
      const sucursalNombre =
        sucursales.find((s) => s.id === sucursalIdFinal)?.nombre_ciudad ??
        caso?.sucursal ?? "Sin sucursal";

      const payload = {
        numeracion_caso: modo === "editar" ? form.numeracion_caso.trim() : undefined,
        estado_general: form.estado_general,
        cliente: clienteSeleccionado?.nombre || undefined,
        modelo: equipoModelo.trim() || undefined,
        serie: equipoSerie.trim() || undefined,
        dni: (clienteSeleccionado?.documento || "").trim() || undefined,
        garantia: form.garantia || undefined,
        estado_caso: form.estado_caso.trim() || undefined,
        tipo_trabajo: form.tipo_trabajo || undefined,
        sucursal_id: sucursalIdFinal,
        descripcion: form.descripcion.trim() || undefined,
        descripcion_tecnica: form.descripcion_tecnica.trim() || undefined,
        fecha_salida: null,
        cliente_id: clienteIdFinal,
        equipo_id: equipoIdFinal,
        respuestas_id: cuestionario ? cuestionario.id : undefined,
        caso_reposicion_id: reposicionPrefill?.casoReposicionId ?? undefined,
      };

      if (modo === "crear") {
        const res = await crearCaso(payload);
        if (res.error) { setError(res.error); return; }
        onSuccess({
          id: res.id!,
          numeracionCaso: res.numeracion_caso || "0000",
          estadoGeneral: payload.estado_general,
          descripcion: payload.descripcion ?? "",
          sucursal: sucursalNombre,
          sucursalId: sucursalIdFinal,
          cliente: payload.cliente ?? "",
          modelo: equipoModelo,
          garantia: payload.garantia ?? "SIN GARANTIA",
          numeroCasoDealer: caso?.numeroCasoDealer ?? null,
          estadoCaso: payload.estado_caso ?? "NO INGRESADO",
          tipoTrabajo: payload.tipo_trabajo ?? "SIN TIPO",
          fechaIngreso: null,
          fechaInicio: null,
          fechaSalida: null,
          periodoMensual: null,
          sla: null,
          duracion: null,
          clasificacionSLA: null,
          descripcionTecnica: payload.descripcion_tecnica ?? null,
          serie: equipoSerie,
          dni: clienteSeleccionado?.documento ?? "",
          clienteId: clienteIdFinal,
          clienteTelefono: clienteSeleccionado?.telefono || "",
          clienteCorreo: clienteSeleccionado?.email || "",
          equipoId: equipoIdFinal,
          equipoTipo: equipoTipo || "",
        });
      } else if (caso) {
        const res = await actualizarCaso(caso.id, payload);
        if (res.error) { setError(res.error); return; }
        onSuccess({
          ...caso,
          estadoGeneral: payload.estado_general,
          cliente: payload.cliente ?? "",
          modelo: equipoModelo,
          garantia: payload.garantia ?? "SIN GARANTIA",
          numeroCasoDealer: caso?.numeroCasoDealer ?? null,
          estadoCaso: payload.estado_caso ?? "NO INGRESADO",
          tipoTrabajo: payload.tipo_trabajo ?? "SIN TIPO",
          sucursal: sucursalNombre,
          sucursalId: sucursalIdFinal,
          descripcion: payload.descripcion ?? "",
          descripcionTecnica: payload.descripcion_tecnica ?? null,
          serie: equipoSerie || caso.serie,
          dni: clienteSeleccionado?.documento ?? caso.dni,
          clienteId: clienteIdFinal,
          clienteTelefono: clienteSeleccionado?.telefono || "",
          clienteCorreo: clienteSeleccionado?.email || "",
          equipoId: equipoIdFinal,
          equipoTipo: equipoTipo || caso.equipoTipo,
        });
      }
    });
  };

  // ── Estilos ───────────────────────────────────────────────────
  const inputCls =
    "w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-xl text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder:text-slate-600";
  const labelCls = "block text-xs font-medium text-slate-400 mb-1";
  const fieldCls =
    "w-full px-3 py-2 bg-slate-900/80 border border-slate-700 rounded-lg text-sm text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 placeholder:text-slate-600";

  const sucursalUsuario = sucursales.find((s) => s.id === userSucursalId);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">

        {/* ── Header ──────────────────────────────────────────── */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 sticky top-0 bg-slate-900 z-10">
          <div>
            <h2 className="text-lg font-bold text-white">
              {modo === "crear" ? "Nuevo Caso" : `Editar Caso — ${caso?.numeracionCaso}`}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {modo === "crear"
                ? "Registra un nuevo caso de garantía."
                : "Modifica los datos del caso."}
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-100 transition-colors p-1.5 hover:bg-slate-800 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">

          {/* ── N° Caso + Estado General ─────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>N° de Caso</label>
              <input
                name="numeracion_caso"
                value={modo === "crear" ? "Auto-generado" : form.numeracion_caso}
                readOnly
                className={`${inputCls} opacity-50 cursor-not-allowed`}
              />
            </div>
            <div>
              <label className={labelCls}>Estado General</label>
              <select
                name="estado_general"
                value={form.estado_general}
                onChange={handleChange}
                disabled={modo === "crear"}
                className={`${inputCls} ${modo === "crear" ? "opacity-50 cursor-not-allowed" : ""}`}
              >
                <option value="ABIERTO">ABIERTO</option>
                <option value="CERRADO">CERRADO</option>
              </select>
            </div>
          </div>

          {/* ── Sucursal ─────────────────────────────────────── */}
          <div>
            <label className={labelCls}>Sucursal</label>
            {isAdmin ? (
              <select
                name="sucursal_id"
                value={form.sucursal_id ?? ""}
                onChange={handleChange}
                className={inputCls}
              >
                <option value="">Sin asignar</option>
                {sucursales.map((s) => (
                  <option key={s.id} value={s.id}>{s.nombre_ciudad}</option>
                ))}
              </select>
            ) : (
              <input
                readOnly
                value={sucursalUsuario?.nombre_ciudad ?? "Sin sucursal asignada"}
                className={`${inputCls} opacity-60 cursor-not-allowed`}
              />
            )}
          </div>

          {/* ── Módulo Cliente ───────────────────────────────── */}
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-xl p-4 space-y-3">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
              Datos del Cliente
            </p>
            <BuscadorClientes
              clientes={todosLosClientes}
              value={clienteSeleccionado}
              onSelect={setClienteSeleccionado}
              onChange={setClienteSeleccionado}
              onClear={() => setClienteSeleccionado(null)}
              onNuevoCliente={handleNuevoCliente}
              variant="default"
              label="Buscar cliente"
            />
            <p className="text-[10px] text-slate-600 italic">
              Puedes editar nombre, teléfono y correo. El DNI/RUC no es editable.
            </p>
          </div>

          {/* ── Módulo Equipo ────────────────────────────────── */}
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-xl p-4 space-y-3">
            {/* Cabecera */}
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" /> Datos del Equipo
              </p>
              {equipoFase !== "buscar" && (
                <button
                  type="button"
                  onClick={resetEquipo}
                  className="text-[10px] text-slate-500 hover:text-slate-300 flex items-center gap-1 border border-slate-700 hover:border-slate-500 px-2 py-1 rounded-lg transition-all"
                >
                  <X className="w-3 h-3" /> Cambiar equipo
                </button>
              )}
            </div>

            {/* ── FASE: BUSCAR ─────────────────────────────── */}
            {equipoFase === "buscar" && (
              <div ref={equipoRef} className="relative">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
                  <input
                    type="text"
                    placeholder={
                      equiposClienteIds.length > 0
                        ? "Equipos del cliente disponibles…"
                        : "Buscar equipo por serie, modelo o tipo…"
                    }
                    value={equipoBusqueda}
                    onChange={(e) => { setEquipoBusqueda(e.target.value); setEquipoDropdown(true); }}
                    onFocus={() => setEquipoDropdown(true)}
                    className={`${inputCls} pl-9`}
                  />
                </div>

                {equipoDropdown && (
                  <div className="absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-xl max-h-52 overflow-y-auto">
                    {/* Cabecera equipos del cliente */}
                    {equiposClienteIds.length > 0 && !buscandoEquipo && (
                      <div className="px-3 py-1.5 bg-slate-700/30 text-[10px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-700/50">
                        Equipos del cliente
                      </div>
                    )}

                    {hayResultadosEquipo ? (
                      resultadosEquipo.map((e) => (
                        <button
                          key={e.id}
                          type="button"
                          onMouseDown={() => {
                            setEquipoId(e.id);
                            setEquipoSerie(e.serie);
                            setEquipoModelo(e.modelo ?? "");
                            setEquipoTipo(e.tipo ?? "");
                            setEquipoFase("seleccionado");
                            setEquipoDropdown(false);
                            setEquipoBusqueda("");
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-slate-700/50 text-sm text-slate-200 transition-colors border-b border-slate-700/50 last:border-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium truncate">{e.serie}</span>
                            <span className="text-slate-500 text-xs flex-shrink-0">{e.modelo ?? ""}</span>
                          </div>
                          {e.tipo && (
                            <div className="text-xs text-slate-500 mt-0.5">{e.tipo}</div>
                          )}
                        </button>
                      ))
                    ) : buscandoEquipo ? (
                      <div className="px-4 py-3 space-y-2">
                        <p className="text-sm text-slate-400 text-center">
                          No se encontró ningún equipo.
                        </p>
                        <button
                          type="button"
                          onMouseDown={() => {
                            setEquipoSerie(equipoBusqueda.trim());
                            setEquipoFase("nuevo");
                            setEquipoDropdown(false);
                          }}
                          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 border border-indigo-500/20 transition-colors"
                        >
                          <Plus className="w-4 h-4" />
                          Agregar nuevo equipo
                        </button>
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )}

            {/* ── FASE: SELECCIONADO ───────────────────────── */}
            {equipoFase === "seleccionado" && (
              <div className="space-y-3">
                {/* Resumen */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      ["Tipo", equipoTipo || "—"],
                      ["Modelo", equipoModelo || "—"],
                      ["Serie", equipoSerie || "—"],
                    ] as [string, string][]
                  ).map(([lbl, val]) => (
                    <div key={lbl}>
                      <p className="text-[10px] text-slate-500 uppercase tracking-wider mb-0.5">{lbl}</p>
                      <p className="text-sm text-slate-200 truncate">{val}</p>
                    </div>
                  ))}
                </div>

                {/* Botón editar (solo admin) */}
                {isAdmin && !editandoEquipo && (
                  <button
                    type="button"
                    onClick={() => setEditandoEquipo(true)}
                    className="flex items-center gap-1.5 text-xs text-indigo-400 hover:text-indigo-300 border border-indigo-500/30 hover:border-indigo-500/60 px-2.5 py-1 rounded-lg transition-all"
                  >
                    <Pencil className="w-3 h-3" /> Editar equipo
                  </button>
                )}

                {/* Formulario de edición */}
                {editandoEquipo && isAdmin && (
                  <EquipoFormCatalogo
                    tipo={equipoTipo}
                    modelo={equipoModelo}
                    serie={equipoSerie}
                    modelosDisponibles={modelosDisponibles}
                    onTipo={(t) => { setEquipoTipo(t); setEquipoModelo(""); }}
                    onModelo={setEquipoModelo}
                    onSerie={setEquipoSerie}
                    onCancel={() => setEditandoEquipo(false)}
                    fieldCls={fieldCls}
                    labelCls={labelCls}
                  />
                )}
              </div>
            )}

            {/* ── FASE: NUEVO ──────────────────────────────── */}
            {equipoFase === "nuevo" && (
              <EquipoFormCatalogo
                tipo={equipoTipo}
                modelo={equipoModelo}
                serie={equipoSerie}
                modelosDisponibles={modelosDisponibles}
                onTipo={(t) => { setEquipoTipo(t); setEquipoModelo(""); }}
                onModelo={setEquipoModelo}
                onSerie={setEquipoSerie}
                onCancel={null}
                fieldCls={fieldCls}
                labelCls={labelCls}
              />
            )}
          </div>

          {/* ── Atributos del caso ───────────────────────────── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Garantía */}
            <div>
              <label className={labelCls}>Garantía</label>
              <select name="garantia" value={form.garantia} onChange={handleChange} className={inputCls}>
                <option value="SIN GARANTIA">SIN GARANTIA</option>
                <option value="CON GARANTIA">CON GARANTIA</option>
              </select>
            </div>

            {/* Estado de Caso */}
            <div>
              <label className={labelCls}>Estado de Caso</label>
              <select name="estado_caso" value={form.estado_caso} onChange={handleChange} className={inputCls}>
                {ESTADOS_CASO.map((e) => (
                  <option key={e.valor} value={e.valor}>{e.label}</option>
                ))}
              </select>
            </div>

            {/* Tipo de Trabajo */}
            <div className="sm:col-span-2">
              <label className={labelCls}>Tipo de Trabajo</label>
              <select name="tipo_trabajo" value={form.tipo_trabajo} onChange={handleChange} className={inputCls}>
                <option value="">Sin especificar</option>
                {TIPOS_TRABAJO.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            {/* Fecha Ingreso bloqueada (solo editar) */}
            {modo === "editar" && caso?.fechaIngreso && (
              <div>
                <label className={labelCls}>
                  Fecha de Ingreso{" "}
                  <span className="text-amber-400 text-[10px] ml-1">🔒 BLOQUEADA</span>
                </label>
                <input
                  readOnly
                  value={caso.fechaIngreso}
                  className={`${inputCls} opacity-50 cursor-not-allowed`}
                />
              </div>
            )}
          </div>

          {/* Descripción */}
          <div>
            <label className={labelCls}>Descripción / Problema reportado</label>
            <textarea
              name="descripcion"
              value={form.descripcion}
              onChange={handleChange}
              rows={3}
              className={inputCls}
              placeholder="Describa el problema o falla reportada…"
            />
          </div>

          {/* Trabajo realizado */}
          <div>
            <label className={labelCls}>Trabajo realizado</label>
            <textarea
              name="descripcion_tecnica"
              value={form.descripcion_tecnica}
              onChange={handleChange}
              rows={2}
              className={inputCls}
              placeholder="Diagnóstico, trabajo efectuado, reparaciones realizadas…"
            />
          </div>

          {/* Error */}
          {error && (
            <p className="text-sm text-red-400 bg-red-950/40 border border-red-900/50 p-3 rounded-lg">
              {error}
            </p>
          )}

          {/* Acciones */}
          <div className="flex flex-col sm:flex-row sm:justify-end gap-2 sm:gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-sm text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-xl transition-all"
            >
              Cancelar
            </button>
            {modo === "crear" && cuestionario && (
              <button
                type="button"
                onClick={() => setShowConfirmRechazo(true)}
                disabled={isPending}
                className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-2 bg-red-900/40 hover:bg-red-800/60 text-red-400 hover:text-red-300 border border-red-700/50 hover:border-red-600 text-sm font-semibold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <XCircle className="w-4 h-4" />
                Rechazar
              </button>
            )}
            <button
              type="submit"
              disabled={isPending}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-indigo-600/20"
            >
              {isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : modo === "crear" ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isPending
                ? "Guardando…"
                : modo === "crear"
                ? "Crear Caso"
                : "Guardar Cambios"}
            </button>
          </div>

          {/* Diálogo de confirmación de rechazo */}
          {showConfirmRechazo && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
              <div className="bg-slate-900 border border-red-800/60 rounded-2xl shadow-2xl w-full max-w-sm p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-red-900/40 border border-red-700/50 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5 text-red-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">¿Eliminar formulario?</h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Esta acción es irreversible. El formulario se eliminará permanentemente.
                    </p>
                  </div>
                </div>
                <div className="flex justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setShowConfirmRechazo(false)}
                    className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200 border border-slate-700 hover:border-slate-500 rounded-xl transition-all"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={isRechazando}
                    onClick={() => {
                      startRechazando(async () => {
                        const res = await eliminarCuestionario(cuestionario.id);
                        if (res && "error" in res) {
                          setError(res.error as string);
                          setShowConfirmRechazo(false);
                        } else {
                          onClose();
                        }
                      });
                    }}
                    className="flex items-center gap-2 px-5 py-2 bg-red-700 hover:bg-red-600 text-white text-sm font-semibold rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isRechazando ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    {isRechazando ? "Eliminando…" : "Sí, eliminar"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

// ── Sub-componente: formulario de equipo con catálogo ─────────
function EquipoFormCatalogo({
  tipo, modelo, serie, modelosDisponibles,
  onTipo, onModelo, onSerie, onCancel,
  fieldCls, labelCls,
}: {
  tipo: string;
  modelo: string;
  serie: string;
  modelosDisponibles: string[];
  onTipo: (v: string) => void;
  onModelo: (v: string) => void;
  onSerie: (v: string) => void;
  onCancel: (() => void) | null;
  fieldCls: string;
  labelCls: string;
}) {
  return (
    <div className="pt-2 border-t border-slate-700/50 space-y-3">
      {onCancel && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="text-xs text-slate-500 hover:text-slate-300 flex items-center gap-1 transition-colors"
          >
            <X className="w-3 h-3" /> Cancelar edición
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Tipo */}
        <div>
          <label className={`${labelCls} flex items-center gap-1`}>
            <Tag className="w-3 h-3" /> Tipo
          </label>
          <select value={tipo} onChange={(e) => onTipo(e.target.value)} className={fieldCls}>
            <option value="">Sin especificar</option>
            {TIPOS_EQUIPO.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        {/* Modelo — filtrado por Tipo */}
        <div>
          <label className={`${labelCls} flex items-center gap-1`}>
            <Cpu className="w-3 h-3" /> Modelo
          </label>
          {modelosDisponibles.length > 0 ? (
            <select
              value={modelo}
              onChange={(e) => onModelo(e.target.value)}
              disabled={!tipo}
              className={fieldCls}
            >
              <option value="">Sin especificar</option>
              {modelosDisponibles.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={modelo}
              onChange={(e) => onModelo(e.target.value)}
              placeholder="Modelo…"
              className={fieldCls}
            />
          )}
        </div>

        {/* Serie */}
        <div>
          <label className={`${labelCls} flex items-center gap-1`}>
            <Hash className="w-3 h-3" /> Serie
          </label>
          <input
            type="text"
            value={serie}
            onChange={(e) => onSerie(e.target.value)}
            placeholder="Ej. 1ZNBJ…"
            className={fieldCls}
          />
        </div>
      </div>
    </div>
  );
}
