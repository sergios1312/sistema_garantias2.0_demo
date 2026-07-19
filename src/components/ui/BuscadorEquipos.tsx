"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Search, X, Plus, Cpu, Hash, Tag, Check } from "lucide-react";
import { TIPOS_EQUIPO, modelosPorTipo } from "@/lib/equipos-catalog";

// ============================================================
// BuscadorEquipos — Componente reutilizable
// Búsqueda de equipos por serie / modelo / tipo.
// Flujo: buscar → seleccionar (o agregar nuevo si no hay resultados).
// Cuando se agrega un equipo nuevo, Tipo→Modelo siguen el catálogo.
// Variantes: 'public' (cuestionario) y 'default' (dashboard).
// ============================================================

export interface EquipoDB {
  id: number;
  serie: string;
  modelo: string | null;
  tipo: string | null;
}

export interface BuscadorEquiposProps {
  equipos: EquipoDB[];
  equiposClienteIds?: number[];
  onSelect: (equipo: EquipoDB) => void;
  onClear?: () => void;
  onNuevoEquipo?: (equipo: Omit<EquipoDB, "id">) => void;
  value?: EquipoDB | null;
  manualData?: { tipo: string; modelo: string; serie: string };
  onManualChange?: (data: { tipo: string; modelo: string; serie: string }) => void;
  variant?: "default" | "public";
  label?: string;
  disabled?: boolean;
}

// Normaliza texto para búsqueda (sin tildes, minúsculas)
const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

export function BuscadorEquipos({
  equipos,
  equiposClienteIds = [],
  onSelect,
  onClear,
  onNuevoEquipo,
  value = null,
  manualData,
  onManualChange,
  variant = "default",
  label = "Equipo",
  disabled = false,
}: BuscadorEquiposProps) {
  const [busqueda, setBusqueda] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [modoManual, setModoManual] = useState(false);

  // Campos del equipo nuevo
  const [manualTipo, setManualTipo] = useState(manualData?.tipo ?? "");
  const [manualModelo, setManualModelo] = useState(manualData?.modelo ?? "");
  const [manualSerie, setManualSerie] = useState(manualData?.serie ?? "");

  const containerRef = useRef<HTMLDivElement>(null);

  // Sync external manual data
  useEffect(() => {
    if (manualData) {
      setManualTipo(manualData.tipo);
      setManualModelo(manualData.modelo);
      setManualSerie(manualData.serie);
    }
  }, [manualData]);

  // Modelos disponibles según el tipo seleccionado
  const modelosDisponibles = useMemo(() => modelosPorTipo(manualTipo), [manualTipo]);

  // Close dropdown on click outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Equipos del cliente (priorizados al mostrar sin búsqueda)
  const equiposCliente = useMemo(() => {
    if (equiposClienteIds.length === 0) return [];
    return equipos.filter((e) => equiposClienteIds.includes(e.id));
  }, [equipos, equiposClienteIds]);

  // Resultados de búsqueda
  const resultados = useMemo(() => {
    const q = norm(busqueda);
    if (!q) {
      return equiposCliente.length > 0 ? equiposCliente.slice(0, 10) : [];
    }
    return equipos
      .filter(
        (e) =>
          norm(e.serie).includes(q) ||
          norm(e.modelo).includes(q) ||
          norm(e.tipo).includes(q)
      )
      .slice(0, 10);
  }, [equipos, equiposCliente, busqueda]);

  const mostrandoBusqueda = busqueda.trim().length > 0;
  const hayResultados = resultados.length > 0;

  const handleSeleccionar = useCallback(
    (e: EquipoDB) => {
      onSelect(e);
      setBusqueda("");
      setShowDropdown(false);
      setModoManual(false);
    },
    [onSelect]
  );

  const handleLimpiar = useCallback(() => {
    onClear?.();
    setBusqueda("");
    setModoManual(false);
    setManualTipo("");
    setManualModelo("");
    setManualSerie("");
  }, [onClear]);

  const notifyManual = useCallback(
    (tipo: string, modelo: string, serie: string) => {
      onManualChange?.({ tipo, modelo, serie });
    },
    [onManualChange]
  );

  const handleTipoChange = (t: string) => {
    setManualTipo(t);
    setManualModelo(""); // reset modelo al cambiar tipo
    notifyManual(t, "", manualSerie);
  };

  // ── Estilos por variante ───────────────────────────────────
  const s =
    variant === "public"
      ? {
          input:
            "w-full bg-slate-900/80 border border-slate-700 rounded-xl pl-10 pr-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all",
          selected:
            "flex items-center gap-2 bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3",
          dropdown:
            "absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl max-h-56 overflow-y-auto",
          item: "w-full text-left px-4 py-2.5 hover:bg-slate-700/50 text-sm text-white transition-colors",
          label: "block text-sm font-medium text-slate-300 mb-1.5",
          field:
            "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all",
          addBtn:
            "w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 transition-colors",
        }
      : {
          input:
            "w-full bg-slate-900/80 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors",
          selected:
            "flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2",
          dropdown:
            "absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl max-h-56 overflow-y-auto",
          item: "w-full text-left px-3 py-2 hover:bg-slate-700/50 text-sm text-slate-200 transition-colors border-b border-slate-700/50 last:border-0",
          label:
            "text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1",
          field:
            "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors",
          addBtn:
            "w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 border border-indigo-500/20 transition-colors",
        };

  // ── Vista: equipo seleccionado ─────────────────────────────
  if (value) {
    return (
      <div ref={containerRef}>
        <label className={s.label}>
          {variant === "default" && <Cpu className="w-3.5 h-3.5" />}
          {label}
        </label>
        <div className={s.selected}>
          <Check className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          <div className="flex-1 min-w-0 truncate">
            <span className="text-white text-sm font-medium">{value.serie}</span>
            {value.modelo && (
              <span className="text-slate-400 text-sm ml-2">— {value.modelo}</span>
            )}
            {value.tipo && (
              <span className="text-slate-500 text-xs ml-2">({value.tipo})</span>
            )}
          </div>
          {!disabled && (
            <button
              type="button"
              onClick={handleLimpiar}
              className="text-slate-400 hover:text-red-400 transition-colors flex-shrink-0 p-1.5 -m-1 rounded-md"
              title="Cambiar equipo"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Vista: ingreso de equipo nuevo ─────────────────────────
  if (modoManual) {
    return (
      <div ref={containerRef}>
        <label className={s.label}>
          {variant === "default" && <Cpu className="w-3.5 h-3.5" />}
          {label} — Nuevo equipo
        </label>

        <div className="mt-1 bg-slate-800/80 border border-slate-700 rounded-xl p-4 space-y-3 shadow-xl">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-slate-400" /> Agregar nuevo equipo
            </h4>
            <button
              type="button"
              onClick={() => {
                setModoManual(false);
                setManualTipo("");
                setManualModelo("");
                setManualSerie("");
                notifyManual("", "", "");
              }}
              className="text-slate-500 hover:text-slate-300 transition-colors"
              title="Cancelar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Tipo */}
            <div>
              <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Tag className="w-3 h-3" /> Tipo <span className="text-red-400">*</span>
              </label>
              <select
                value={manualTipo}
                onChange={(e) => handleTipoChange(e.target.value)}
                className={s.field}
              >
                <option value="">Seleccione...</option>
                {TIPOS_EQUIPO.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            {/* Modelo — dropdown filtrado por Tipo */}
            <div>
              <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Cpu className="w-3 h-3" /> Modelo <span className="text-red-400">*</span>
              </label>
              {modelosDisponibles.length > 0 ? (
                <select
                  value={manualModelo}
                  onChange={(e) => {
                    setManualModelo(e.target.value);
                    notifyManual(manualTipo, e.target.value, manualSerie);
                  }}
                  disabled={!manualTipo}
                  className={s.field}
                >
                  <option value="">Seleccione...</option>
                  {modelosDisponibles.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={manualModelo}
                  onChange={(e) => {
                    setManualModelo(e.target.value);
                    notifyManual(manualTipo, e.target.value, manualSerie);
                  }}
                  placeholder="Ej. DJI T40"
                  className={s.field}
                />
              )}
            </div>

            {/* Serie */}
            <div>
              <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                <Hash className="w-3 h-3" /> Serie <span className="text-red-400">*</span>
              </label>
              <input
                type="text"
                value={manualSerie}
                onChange={(e) => {
                  setManualSerie(e.target.value);
                  notifyManual(manualTipo, manualModelo, e.target.value);
                }}
                placeholder="Ej. 1ZNBJ..."
                className={s.field}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── Vista: buscador ────────────────────────────────────────
  return (
    <div ref={containerRef} className="relative">
      <label className={s.label}>
        {variant === "default" && <Cpu className="w-3.5 h-3.5" />}
        {label}
      </label>

      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
        <input
          type="text"
          placeholder={
            equiposCliente.length > 0
              ? "Equipos del cliente disponibles…"
              : "Buscar por serie, modelo o tipo…"
          }
          value={busqueda}
          onChange={(e) => {
            setBusqueda(e.target.value);
            setShowDropdown(true);
          }}
          onFocus={() => setShowDropdown(true)}
          disabled={disabled}
          className={s.input}
        />
      </div>

      {showDropdown && (
        <div className={s.dropdown}>
          {/* Cabecera equipos del cliente */}
          {equiposCliente.length > 0 && !mostrandoBusqueda && (
            <div className="px-3 py-1.5 bg-slate-700/30 text-[10px] font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-700/50">
              Equipos del cliente
            </div>
          )}

          {hayResultados ? (
            resultados.map((e) => (
              <button
                key={e.id}
                type="button"
                onMouseDown={() => handleSeleccionar(e)}
                className={s.item}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{e.serie}</span>
                  <span className="text-slate-500 text-xs flex-shrink-0">
                    {e.modelo ?? ""}
                  </span>
                </div>
                {e.tipo && (
                  <div className="text-xs text-slate-500 mt-0.5">{e.tipo}</div>
                )}
              </button>
            ))
          ) : mostrandoBusqueda ? (
            <div className="px-4 py-3 space-y-2">
              <p className="text-sm text-slate-400 text-center">
                No se encontró ningún equipo con esa búsqueda.
              </p>
              <button
                type="button"
                onMouseDown={() => {
                  const serie = busqueda.trim();
                  setManualSerie(serie);
                  notifyManual("", "", serie);
                  setModoManual(true);
                  setShowDropdown(false);
                }}
                className={s.addBtn}
              >
                <Plus className="w-4 h-4" />
                Agregar nuevo equipo
              </button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
