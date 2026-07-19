"use client";

import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Search, X, UserPlus, User, CreditCard, Phone, Mail, Check, Loader2, AlertTriangle } from "lucide-react";
import { clasificarTipoDocumento, validarDocumentoPorTipo, type TipoDocumento } from "@/lib/utils";

// ============================================================
// BuscadorClientes — Componente reutilizable
// Buscador ligero de clientes por DNI/RUC o Nombre/Razón social.
// Muestra dropdown en tiempo real y opción de "Añadir nuevo"
// cuando no hay coincidencias.
//
// Uso: Cuestionario público, módulo de Casos, formulario de
//      internamiento, o cualquier lugar que necesite buscar
//      y seleccionar un cliente.
// ============================================================

export interface ClienteDB {
  id: number;
  nombre: string;
  documento: string;
  telefono: string | null;
  email: string | null;
  tipo_documento?: string | null;
}

export interface BuscadorClientesProps {
  /** Lista de clientes cargados desde el servidor (modo local) */
  clientes?: ClienteDB[];
  /**
   * Modo REMOTO (formulario público): busca contra el servidor por documento
   * EXACTO en lugar de filtrar `clientes` en el navegador (así la página
   * pública no descarga la base de clientes). Devuelve los coincidentes
   * ([] si no hay). Si se define, la lista `clientes` se ignora.
   */
  buscarRemoto?: (documento: string) => Promise<ClienteDB[]>;
  /** Callback cuando se selecciona un cliente */
  onSelect: (cliente: ClienteDB) => void;
  /** Callback cuando se limpia la selección */
  onClear?: () => void;
  /** Callback cuando se crea un nuevo cliente */
  onNuevoCliente?: (cliente: Omit<ClienteDB, "id">) => Promise<ClienteDB | null>;
  /** Callback cuando se editan los campos del cliente seleccionado */
  onChange?: (cliente: ClienteDB) => void;
  /** Cliente actualmente seleccionado (controlado) */
  value?: ClienteDB | null;
  /** Si el campo es obligatorio */
  required?: boolean;
  /** Label personalizado */
  label?: string;
  /** Deshabilitado */
  disabled?: boolean;
  /** Variante visual: 'default' para dashboard, 'public' para cuestionario */
  variant?: "default" | "public";
}

// ─── Utilidades de Normalización ───────────────────────────
export function normalizarNombre(val: string): string {
  if (!val) return "";
  return val
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // quitar tildes/diéresis
    .replace(/[.,:;()\[\]{}"'¿?¡!]/g, "") // quitar puntuación
    .toUpperCase();
}

export function normalizarTelefono(val: string): string {
  if (!val) return "";
  return val.replace(/\s/g, "").slice(0, 9);
}

export function normalizarDocumentoChange(val: string): string {
  if (!val) return "";
  return val.replace(/\D/g, "").slice(0, 11);
}

export function normalizarDocumentoBlur(val: string): string {
  let limpio = normalizarDocumentoChange(val);
  if (limpio.length > 0 && limpio.length < 8) {
    limpio = limpio.padStart(8, "0");
  }
  return limpio;
}

export function BuscadorClientes({
  clientes = [],
  buscarRemoto,
  onSelect,
  onClear,
  onNuevoCliente,
  onChange,
  value = null,
  required = false,
  label = "Cliente",
  disabled = false,
  variant = "default",
}: BuscadorClientesProps) {
  const [busqueda, setBusqueda] = useState("");
  const [showDropdown, setShowDropdown] = useState(false);
  const [showFormNuevo, setShowFormNuevo] = useState(false);
  // Modo remoto: resultados de la última búsqueda (null = aún no se buscó)
  const [resultadosRemotos, setResultadosRemotos] = useState<ClienteDB[] | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [errorBusqueda, setErrorBusqueda] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  // Cerrar dropdown al hacer click afuera
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Filtrar clientes por DNI/RUC o nombre (robusto). En modo remoto se usan
  // los resultados de la \u00faltima b\u00fasqueda contra el servidor.
  const resultados = useMemo(() => {
    if (buscarRemoto) return resultadosRemotos ?? [];

    const normalize = (str: string | null | undefined) =>
      (str || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

    const q = normalize(busqueda);
    if (!q) return Array.isArray(clientes) ? clientes.slice(0, 30) : [];

    if (!Array.isArray(clientes)) return [];

    return clientes
      .filter((c) => {
        const nombreNorm = normalize(c.nombre);
        const docNorm = normalize(c.documento);
        return nombreNorm.includes(q) || docNorm.includes(q);
      })
      .slice(0, 30);
  }, [clientes, busqueda, buscarRemoto, resultadosRemotos]);

  const hayResultados = resultados.length > 0;
  // En remoto, el panel "sin coincidencias / a\u00f1adir nuevo" solo aparece cuando
  // una b\u00fasqueda YA ejecutada no devolvi\u00f3 nada (no mientras se escribe).
  const mostrandoBusqueda = buscarRemoto
    ? resultadosRemotos !== null && resultadosRemotos.length === 0
    : busqueda.trim().length > 0;

  const ejecutarBusquedaRemota = useCallback(async () => {
    if (!buscarRemoto) return;
    const q = busqueda.trim();
    if (!q) return;
    setBuscando(true);
    setErrorBusqueda("");
    try {
      const res = await buscarRemoto(q);
      setResultadosRemotos(res);
      setShowDropdown(true);
    } catch (e) {
      setResultadosRemotos(null);
      setErrorBusqueda(e instanceof Error ? e.message : "No se pudo buscar. Intente nuevamente.");
    } finally {
      setBuscando(false);
    }
  }, [buscarRemoto, busqueda]);

  const handleSeleccionar = useCallback(
    (c: ClienteDB) => {
      onSelect(c);
      setBusqueda("");
      setShowDropdown(false);
      setShowFormNuevo(false);
    },
    [onSelect]
  );

  const handleLimpiar = useCallback(() => {
    onClear?.();
    setBusqueda("");
    setShowFormNuevo(false);
  }, [onClear]);

  // ─── Estilos por variante ──────────────────────────────
  const styles = variant === "public"
    ? {
        input: "w-full bg-slate-900/80 border border-slate-700 rounded-xl pl-10 pr-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all",
        selected: "flex items-center gap-2 bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3",
        dropdown: "absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-xl shadow-2xl max-h-56 overflow-y-auto",
        item: "w-full text-left px-4 py-2.5 hover:bg-slate-700/50 text-sm text-white transition-colors",
        label: "block text-sm font-medium text-slate-300 mb-1.5",
        accent: "emerald",
      }
    : {
        input: "w-full bg-slate-900/80 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 transition-colors",
        selected: "flex items-center gap-2 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2",
        dropdown: "absolute z-[100] w-full mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl max-h-56 overflow-y-auto",
        item: "w-full text-left px-3 py-2 hover:bg-slate-700/50 text-sm text-slate-200 transition-colors border-b border-slate-700/50 last:border-0",
        label: "text-xs font-semibold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1",
        accent: "indigo",
      };

  // ─── Cliente seleccionado (Formulario Editable) ────────
  if (value) {
    const handleChange = (field: keyof ClienteDB, val: string) => {
      if (onChange) {
        onChange({ ...value, [field]: val });
      }
    };

    const inputClass = variant === "public"
      ? "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all"
      : "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors";

    return (
      <div ref={containerRef} className="bg-slate-800/40 border border-slate-700/80 rounded-xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <label className={styles.label + " !mb-0"}>
            {variant === "default" && <User className="w-3.5 h-3.5" />}
            {label}
            {required && <span className="text-red-400 ml-0.5">*</span>}
          </label>
          {!disabled && (
            <button
              type="button"
              onClick={handleLimpiar}
              className="text-slate-400 hover:text-red-400 transition-colors p-2 hover:bg-slate-700/50 rounded-md"
              title="Cambiar cliente"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
              <User className="w-3 h-3" /> Nombre / Razón Social <span className="text-red-400">*</span>
            </label>
            <input 
              type="text" 
              value={value.nombre} 
              onChange={(e) => handleChange("nombre", e.target.value)}
              onBlur={(e) => handleChange("nombre", normalizarNombre(e.target.value))}
              disabled={disabled}
              className={inputClass} 
            />
          </div>
          <div>
            <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
              <CreditCard className="w-3 h-3" /> DNI / RUC 🔒
            </label>
            <input 
              type="text" 
              value={value.documento} 
              readOnly
              className={`${inputClass} opacity-50 cursor-not-allowed`} 
            />
          </div>
          <div>
            <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
              <Phone className="w-3 h-3" /> Teléfono
            </label>
            <input 
              type="tel" 
              value={value.telefono || ""} 
              onChange={(e) => handleChange("telefono", normalizarTelefono(e.target.value))}
              disabled={disabled}
              className={inputClass} 
            />
          </div>
          <div>
            <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
              <Mail className="w-3 h-3" /> Correo
            </label>
            <input 
              type="email" 
              value={value.email || ""} 
              onChange={(e) => handleChange("email", e.target.value)}
              disabled={disabled}
              className={inputClass} 
            />
          </div>
        </div>
      </div>
    );
  }

  // ─── Buscador ──────────────────────────────────────────
  return (
    <div ref={containerRef} className="relative">
      <label className={styles.label}>
        {variant === "default" && <User className="w-3.5 h-3.5" />}
        {label}
        {required && <span className="text-red-400 ml-0.5">*</span>}
      </label>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 ${variant === "default" ? "w-3.5 h-3.5" : ""}`} />
          <input
            type="text"
            placeholder={
              buscarRemoto
                ? "Ingrese su DNI o RUC completo…"
                : clientes.length === 0
                  ? "No hay clientes cargados (0)"
                  : "Buscar por DNI/RUC o nombre..."
            }
            value={busqueda}
            onChange={(e) => {
              setBusqueda(e.target.value);
              setShowDropdown(true);
              setShowFormNuevo(false);
              if (buscarRemoto) {
                setResultadosRemotos(null);
                setErrorBusqueda("");
              }
            }}
            onKeyDown={(e) => {
              if (buscarRemoto && e.key === "Enter") {
                e.preventDefault();
                void ejecutarBusquedaRemota();
              }
            }}
            onFocus={() => setShowDropdown(true)}
            disabled={disabled}
            className={styles.input}
          />
        </div>
        {buscarRemoto && (
          <button
            type="button"
            onClick={() => void ejecutarBusquedaRemota()}
            disabled={disabled || buscando || !busqueda.trim()}
            className={`w-full sm:w-auto justify-center px-4 py-2.5 sm:py-0 rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 flex items-center gap-1.5
              ${variant === "public"
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-indigo-600 hover:bg-indigo-500 text-white"
              }`}
          >
            {buscando ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Buscar
          </button>
        )}
      </div>

      {errorBusqueda && (
        <p className="mt-1.5 text-xs text-red-400 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {errorBusqueda}
        </p>
      )}

      {/* Dropdown de resultados */}
      {showDropdown && !showFormNuevo && (hayResultados || mostrandoBusqueda) && (
        <div className={styles.dropdown}>
          {hayResultados ? (
            resultados.map((c) => (
              <button
                key={c.id}
                type="button"
                onMouseDown={() => handleSeleccionar(c)}
                className={styles.item}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium">{c.nombre}</span>
                  <span className="text-slate-500 text-xs flex-shrink-0">{c.documento}</span>
                </div>
              </button>
            ))
          ) : mostrandoBusqueda ? (
            <div className="px-4 py-3">
              <p className="text-sm text-slate-400 text-center mb-2">
                No se encontraron coincidencias.
              </p>
              {onNuevoCliente && (
                <button
                  type="button"
                  onMouseDown={() => {
                    setShowFormNuevo(true);
                    setShowDropdown(false);
                  }}
                  className={`w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors
                    ${variant === "public"
                      ? "bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20"
                      : "bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 border border-indigo-500/20"
                    }`}
                >
                  <UserPlus className="w-4 h-4" />
                  Añadir nuevo cliente
                </button>
              )}
            </div>
          ) : null}
        </div>
      )}

      {/* Mini formulario de nuevo cliente */}
      {showFormNuevo && onNuevoCliente && (
        <FormNuevoCliente
          variant={variant}
          busquedaInicial={busqueda}
          onGuardar={async (data) => {
            const nuevo = await onNuevoCliente(data);
            if (nuevo) {
              handleSeleccionar(nuevo);
              setShowFormNuevo(false);
            }
          }}
          onCancelar={() => {
            setShowFormNuevo(false);
            setShowDropdown(true);
          }}
        />
      )}
    </div>
  );
}

// ─── FormNuevoCliente (inline sub-component) ───────────────
function FormNuevoCliente({
  variant,
  busquedaInicial,
  onGuardar,
  onCancelar,
}: {
  variant: "default" | "public";
  busquedaInicial: string;
  onGuardar: (data: Omit<ClienteDB, "id">) => Promise<void>;
  onCancelar: () => void;
}) {
  // Pre-llenar: si parece un número → DNI, si no → nombre
  const esNumero = /^\d+$/.test(busquedaInicial.trim());
  const docInicial = esNumero ? busquedaInicial.trim() : "";
  const [nombre, setNombre] = useState(esNumero ? "" : busquedaInicial.trim());
  const [documento, setDocumento] = useState(docInicial);
  const [tipoDoc, setTipoDoc] = useState<TipoDocumento>(clasificarTipoDocumento(docInicial));
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [advertencia, setAdvertencia] = useState("");
  const [confirmando, setConfirmando] = useState(false);

  // Normaliza el documento según el tipo: DNI/RUC solo dígitos (máx 11);
  // D. EXT permite alfanumérico (documentos extranjeros), hasta 20 caracteres.
  const normalizarDoc = (val: string, tipo: TipoDocumento) =>
    tipo === "D. EXT"
      ? val.replace(/[^a-zA-Z0-9]/g, "").slice(0, 20).toUpperCase()
      : val.replace(/\D/g, "").slice(0, 11);

  const handleDocChange = (val: string) => {
    setDocumento(normalizarDoc(val, tipoDoc));
    setError(""); setAdvertencia(""); setConfirmando(false);
  };

  const handleTipoChange = (nuevo: TipoDocumento) => {
    setTipoDoc(nuevo);
    setDocumento((prev) => normalizarDoc(prev, nuevo));
    setError(""); setAdvertencia(""); setConfirmando(false);
  };

  const handleSubmit = async () => {
    const nombreNorm = normalizarNombre(nombre);
    const doc = documento.trim();

    if (!nombreNorm) {
      setError("El nombre / razón social es obligatorio.");
      return;
    }

    // Validar el documento según el tipo seleccionado.
    const v = validarDocumentoPorTipo(tipoDoc, doc);
    if (!v.ok) {
      setError(v.error || "Documento inválido.");
      setAdvertencia("");
      return;
    }
    // D. EXT → mostrar advertencia y exigir un segundo clic de confirmación.
    if (v.advertencia && !confirmando) {
      setError("");
      setAdvertencia(v.advertencia);
      setConfirmando(true);
      return;
    }

    setGuardando(true);
    setError("");
    try {
      await onGuardar({
        nombre: nombreNorm,
        documento: doc,
        tipo_documento: tipoDoc,
        telefono: normalizarTelefono(telefono) || null,
        email: email.trim() || null,
      });
    } catch {
      setError("Error al guardar el cliente.");
      setGuardando(false);
      setConfirmando(false);
    }
  };

  const inputClass = variant === "public"
    ? "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500 transition-all"
    : "w-full bg-slate-900/80 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition-colors";

  const accentColor = variant === "public" ? "emerald" : "indigo";

  return (
    <div className="mt-2 bg-slate-800/80 border border-slate-700 rounded-xl p-4 space-y-3 shadow-xl">
      <div className="flex items-center justify-between mb-1">
        <h4 className="text-sm font-semibold text-white flex items-center gap-1.5">
          <UserPlus className="w-4 h-4 text-slate-400" />
          Nuevo Cliente
        </h4>
        <button type="button" onClick={onCancelar} className="text-slate-500 hover:text-slate-300 transition-colors p-2 -m-1">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
            <User className="w-3 h-3" /> Nombre <span className="text-red-400">*</span>
          </label>
          <input type="text" value={nombre} onChange={(e) => setNombre(e.target.value)} onBlur={(e) => setNombre(normalizarNombre(e.target.value))}
            placeholder="Nombre o Razón Social" className={inputClass} />
        </div>
        <div>
          <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
            <CreditCard className="w-3 h-3" /> Tipo de documento <span className="text-red-400">*</span>
          </label>
          <select value={tipoDoc} onChange={(e) => handleTipoChange(e.target.value as TipoDocumento)} className={inputClass}>
            <option value="DNI">DNI (8 dígitos)</option>
            <option value="RUC">RUC (11 dígitos)</option>
            <option value="D. EXT">D. EXT (extranjero)</option>
          </select>
        </div>
        <div>
          <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
            <CreditCard className="w-3 h-3" /> N° de documento <span className="text-red-400">*</span>
          </label>
          <input type="text" value={documento} onChange={(e) => handleDocChange(e.target.value)}
            placeholder={tipoDoc === "RUC" ? "11 dígitos" : tipoDoc === "DNI" ? "8 dígitos" : "N° de documento"} className={inputClass} />
        </div>
        <div>
          <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
            <Phone className="w-3 h-3" /> Teléfono
          </label>
          <input type="tel" value={telefono} onChange={(e) => setTelefono(normalizarTelefono(e.target.value))}
            placeholder="Ej. 987654321" className={inputClass} />
        </div>
        <div className="sm:col-span-2">
          <label className="text-xs text-slate-400 mb-1 flex items-center gap-1">
            <Mail className="w-3 h-3" /> Correo
          </label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)}
            placeholder="Ej. correo@email.com" className={inputClass} />
        </div>
      </div>

      {error && (
        <p className="text-xs text-red-400 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {error}</p>
      )}
      {advertencia && !error && (
        <p className="text-xs text-amber-400 bg-amber-950/30 border border-amber-500/30 rounded-md px-2.5 py-1.5 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {advertencia}
        </p>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onCancelar}
          className="px-3 py-2.5 sm:py-1.5 text-xs text-slate-400 hover:text-white rounded-lg hover:bg-slate-700 transition-colors">
          Cancelar
        </button>
        <button type="button" onClick={handleSubmit} disabled={guardando}
          className={`px-4 py-2.5 sm:py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 disabled:opacity-50
            ${confirmando
              ? "bg-amber-600 hover:bg-amber-500 text-white"
              : variant === "public"
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-indigo-600 hover:bg-indigo-500 text-white"
            }`}
        >
          {guardando ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
          {guardando ? "Guardando..." : confirmando ? "Crear de todas formas" : "Guardar"}
        </button>
      </div>
    </div>
  );
}
