"use client";

import { useState, useMemo } from "react";
import {
  X,
  FileText,
  AlertTriangle,
  User,
  Phone,
  Mail,
  CreditCard,
  ChevronDown,
  Search,
  Plus,
  Trash2,
  Wrench,
} from "lucide-react";
import type { ItemCarrito, RepuestoConStock } from "@/types/database.types";
import type { ServicioCatalogo } from "@/components/casos/CasosClientWrapper";
import {
  generarCotizacionPDF,
  calcularTotalesCotizacion,
  type ItemCotizacionPDF,
} from "@/lib/pdf/generar-cotizacion-pdf";
import { formatCurrency } from "@/lib/utils";
import { FormularioCliente, type ClienteSeleccionado } from "@/components/ui/FormularioCliente";

// ─── Props ────────────────────────────────────────────────────
interface ModalCotizacionProps {
  carrito: ItemCarrito[];
  catalogo: RepuestoConStock[];
  servicios: ServicioCatalogo[];
  onClose: () => void;
  // true → emite la cotización como QTC AMAZONAS SAC (sedes del grupo Amazonas)
  esAmazonas: boolean;
}

// ─── Estado interno de cada fila ─────────────────────────────
interface FilaCotizacion {
  carritoId: string;
  repuesto_id: number;
  codigo: string;
  nombre: string;
  cantidad: number;
  stock_disponible: number;
  precio_unitario: number;
  descuento_individual: number; // 0-100
}

// Fila de servicio agregada dentro del modal. El precio_unitario va CON IGV
// (precio_sin_igv × 1.18) para mantener la misma convención que repuestos.
interface FilaServicio {
  servicio_id: number;
  codigo: string;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  descuento_individual: number;
}

// ─── Helpers ─────────────────────────────────────────────────
// Eliminado InputField local, ahora usamos FormularioCliente

// ─── Componente principal ─────────────────────────────────────
export function ModalCotizacion({
  carrito,
  catalogo,
  servicios,
  onClose,
  esAmazonas,
}: ModalCotizacionProps) {
  // Inicializar filas a partir del carrito + datos del catálogo
  const [filas, setFilas] = useState<FilaCotizacion[]>(() =>
    carrito.map((item) => {
      const ref = catalogo.find((r) => r.id === item.repuesto_id);
      return {
        carritoId: item.id,
        repuesto_id: item.repuesto_id,
        codigo: item.codigo,
        nombre: item.nombre,
        cantidad: item.cantidad,
        stock_disponible: item.stock_disponible,
        precio_unitario: ref?.precio_venta ?? 0,
        descuento_individual: 0,
      };
    })
  );

  const [descuentoTotal, setDescuentoTotal] = useState(0);

  // ── Servicios añadidos dentro del modal ───────────────────
  const [filasServicios, setFilasServicios] = useState<FilaServicio[]>([]);
  const [busquedaServicio, setBusquedaServicio] = useState("");
  // Foco del buscador: al enfocar mostramos TODOS los servicios disponibles
  // (son pocos, <10), sin esperar a que escriba.
  const [focoBuscadorServicio, setFocoBuscadorServicio] = useState(false);

  // ── Datos del cliente ─────────────────────────────────────
  const [cliente, setCliente] = useState<ClienteSeleccionado | null>(null);
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [generado, setGenerado] = useState(false);

  // ── Cálculos en tiempo real ───────────────────────────────
  // Los repuestos y servicios se combinan para el PDF y los totales; cada
  // ítem lleva su `tipo` para que la tabla del PDF lo muestre en su columna.
  const itemsParaPDF = useMemo<ItemCotizacionPDF[]>(
    () => [
      ...filas.map((f) => ({
        tipo: "Repuesto" as const,
        codigo: f.codigo,
        nombre: f.nombre,
        cantidad: f.cantidad,
        precio_unitario: f.precio_unitario,
        descuento_individual: f.descuento_individual,
      })),
      ...filasServicios.map((f) => ({
        tipo: "Servicio" as const,
        codigo: f.codigo,
        nombre: f.nombre,
        cantidad: f.cantidad,
        precio_unitario: f.precio_unitario,
        descuento_individual: f.descuento_individual,
      })),
    ],
    [filas, filasServicios]
  );

  const totales = useMemo(
    () => calcularTotalesCotizacion(itemsParaPDF, descuentoTotal),
    [itemsParaPDF, descuentoTotal]
  );

  // ── Mutadores de filas ────────────────────────────────────
  function setCantidad(carritoId: string, val: number) {
    setFilas((prev) =>
      prev.map((f) =>
        f.carritoId === carritoId
          ? { ...f, cantidad: Math.max(1, val) }
          : f
      )
    );
  }

  function setDescuentoInd(carritoId: string, val: number) {
    const clamped = Math.min(100, Math.max(0, val));
    setFilas((prev) =>
      prev.map((f) =>
        f.carritoId === carritoId
          ? { ...f, descuento_individual: clamped }
          : f
      )
    );
  }

  // ── Servicios: filtros y mutadores ────────────────────────
  const idsServiciosSeleccionados = useMemo(
    () => new Set(filasServicios.map((f) => f.servicio_id)),
    [filasServicios]
  );

  // Servicios disponibles para añadir: los que no están ya en la lista,
  // filtrados por la búsqueda (código o nombre). Como son <10, no hace falta
  // paginación ni debounce.
  const serviciosDisponibles = useMemo(() => {
    const q = busquedaServicio.trim().toLowerCase();
    const restantes = servicios.filter(
      (s) => !idsServiciosSeleccionados.has(s.id)
    );
    if (!q) return restantes;
    return restantes.filter(
      (s) =>
        s.codigo.toLowerCase().includes(q) ||
        s.nombre.toLowerCase().includes(q)
    );
  }, [servicios, busquedaServicio, idsServiciosSeleccionados]);

  // ¿La búsqueda matchea un servicio que YA está en la cotización? Permite
  // distinguir "no existe" de "ya agregado" en el mensaje del desplegable.
  const busquedaMatcheaYaAgregado = useMemo(() => {
    const q = busquedaServicio.trim().toLowerCase();
    if (!q) return false;
    return servicios.some(
      (s) =>
        idsServiciosSeleccionados.has(s.id) &&
        (s.codigo.toLowerCase().includes(q) || s.nombre.toLowerCase().includes(q))
    );
  }, [servicios, busquedaServicio, idsServiciosSeleccionados]);

  function agregarServicio(s: ServicioCatalogo) {
    setFilasServicios((prev) => [
      ...prev,
      {
        servicio_id: s.id,
        codigo: s.codigo,
        nombre: s.nombre,
        cantidad: 1,
        precio_unitario: (s.precio_sin_igv ?? 0) * 1.18,
        descuento_individual: 0,
      },
    ]);
    setBusquedaServicio("");
  }

  function quitarServicio(servicio_id: number) {
    setFilasServicios((prev) =>
      prev.filter((f) => f.servicio_id !== servicio_id)
    );
  }

  function setCantidadServ(servicio_id: number, val: number) {
    setFilasServicios((prev) =>
      prev.map((f) =>
        f.servicio_id === servicio_id ? { ...f, cantidad: Math.max(1, val) } : f
      )
    );
  }

  function setDescuentoIndServ(servicio_id: number, val: number) {
    const clamped = Math.min(100, Math.max(0, val));
    setFilasServicios((prev) =>
      prev.map((f) =>
        f.servicio_id === servicio_id
          ? { ...f, descuento_individual: clamped }
          : f
      )
    );
  }

  // ── Validación y generación ───────────────────────────────
  function validar(): boolean {
    const errs: Record<string, string> = {};
    if (!cliente?.nombre?.trim()) errs.nombre = "Campo obligatorio";
    if (!cliente?.dni?.trim()) errs.dni = "Campo obligatorio";
    
    // Mostramos el error en la interfaz global del modal si faltan datos requeridos para el PDF
    setErrores(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleGenerar() {
    if (!validar() || !cliente) return;
    await generarCotizacionPDF({
      items: itemsParaPDF,
      descuento_total: descuentoTotal,
      cliente: { 
        nombre: cliente.nombre, 
        dni: cliente.dni, 
        telefono: cliente.telefono, 
        email: cliente.email 
      },
      esAmazonas,
    });
    setGenerado(true);
  }

  // ── Render ────────────────────────────────────────────────
  return (
    /* Overlay */
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* Panel */}
      <div className="relative w-full max-w-4xl max-h-[90vh] flex flex-col bg-slate-950 border border-slate-700/60 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden">

        {/* ── Cabecera ── */}
        <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-800 bg-slate-900/80 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
              <FileText className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Cotización de Repuestos</h2>
              <p className="text-xs text-slate-500">
                {filas.length} repuesto(s) · {filasServicios.length} servicio(s) · Ajusta cantidades y descuentos
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ── Contenido scrollable ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">

          {/* ── Tabla de repuestos ── */}
          <div className="rounded-xl border border-slate-700/60 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-800/80 border-b border-slate-700">
                    <th className="text-left px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-28">Código</th>
                    <th className="text-left px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest">Nombre</th>
                    <th className="text-center px-2 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-20">Cant.</th>
                    <th className="text-center px-2 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-16">Stock</th>
                    <th className="text-right px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-28">P. Unit.</th>
                    <th className="text-center px-2 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-24">
                      <span className="flex items-center justify-center gap-1">
                        Dto. Ind. <ChevronDown className="w-3 h-3 opacity-60" />
                      </span>
                    </th>
                    <th className="text-right px-3 py-3 text-[11px] font-semibold text-slate-300 uppercase tracking-widest w-28">Sub-precio</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((fila, idx) => {
                    const subBruto = fila.precio_unitario * fila.cantidad;
                    const subNeto = subBruto * (1 - fila.descuento_individual / 100);
                    const stockInsuficiente = fila.cantidad > fila.stock_disponible;
                    const sinPrecio = fila.precio_unitario === 0;

                    return (
                      <tr
                        key={fila.carritoId}
                        className={`border-b border-slate-800 transition-colors ${
                          idx % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50"
                        }`}
                      >
                        {/* Código */}
                        <td className="px-3 py-3 font-mono text-indigo-400 text-[11px] whitespace-nowrap">
                          {fila.codigo}
                        </td>

                        {/* Nombre */}
                        <td className="px-3 py-3 text-slate-200">
                          <p className="text-[11px] truncate max-w-[120px] sm:max-w-[200px]" title={fila.nombre}>
                            {fila.nombre}
                          </p>
                          {stockInsuficiente && (
                            <span className="flex items-center gap-1 text-[10px] text-amber-400 mt-0.5">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              La cantidad que estás cotizando no es suficiente
                            </span>
                          )}
                          {sinPrecio && (
                            <span className="text-[10px] text-slate-500 mt-0.5 block">
                              Sin precio registrado
                            </span>
                          )}
                        </td>

                        {/* Cantidad */}
                        <td className="px-2 py-3 text-center">
                          <input
                            type="number"
                            min={1}
                            value={fila.cantidad}
                            onChange={(e) =>
                              setCantidad(fila.carritoId, Number(e.target.value))
                            }
                            className="w-16 text-center px-1 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                        </td>

                        {/* Stock */}
                        <td className="px-2 py-3 text-center">
                          <span
                            className={`text-[11px] font-semibold ${
                              fila.stock_disponible > 0
                                ? "text-green-400"
                                : "text-slate-600"
                            }`}
                          >
                            {fila.stock_disponible}
                          </span>
                        </td>

                        {/* Precio unitario */}
                        <td className="px-3 py-3 text-right text-slate-300 text-[11px] font-medium whitespace-nowrap">
                          {fila.precio_unitario > 0
                            ? formatCurrency(fila.precio_unitario)
                            : <span className="text-slate-600">—</span>}
                        </td>

                        {/* Descuento individual */}
                        <td className="px-2 py-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={fila.descuento_individual}
                              onChange={(e) =>
                                setDescuentoInd(
                                  fila.carritoId,
                                  Number(e.target.value)
                                )
                              }
                              className="w-14 text-center px-1 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                            <span className="text-slate-500 text-xs">%</span>
                          </div>
                        </td>

                        {/* Sub-precio */}
                        <td className="px-3 py-3 text-right">
                          <div>
                            <span className="text-[11px] font-bold text-slate-200 whitespace-nowrap">
                              {fila.precio_unitario > 0
                                ? formatCurrency(subNeto)
                                : <span className="text-slate-600">—</span>}
                            </span>
                            {fila.descuento_individual > 0 && fila.precio_unitario > 0 && (
                              <p className="text-[10px] text-slate-500 line-through">
                                {formatCurrency(subBruto)}
                              </p>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* ── Fila de totales ── */}
            <div className="bg-slate-800/60 border-t border-slate-700 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              {/* Descuento global */}
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider whitespace-nowrap">
                  Descuento Total:
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={descuentoTotal}
                    onChange={(e) =>
                      setDescuentoTotal(
                        Math.min(100, Math.max(0, Number(e.target.value)))
                      )
                    }
                    className="w-16 text-center px-2 py-1.5 bg-slate-700 border border-slate-600 rounded-lg text-sm text-slate-100 font-bold focus:outline-none focus:ring-1 focus:ring-emerald-500"
                  />
                  <span className="text-slate-400 text-sm font-bold">%</span>
                </div>
              </div>

              {/* Resumen de totales */}
              <div className="flex flex-col items-end gap-0.5 min-w-[200px]">
                <div className="flex justify-between w-full text-xs text-slate-400">
                  <span>Subtotal bruto:</span>
                  <span>{formatCurrency(totales.subtotalBruto)}</span>
                </div>
                {(descuentoTotal > 0 ||
                  filas.some((f) => f.descuento_individual > 0)) && (
                  <div className="flex justify-between w-full text-xs text-slate-400">
                    <span>Con descuentos ind.:</span>
                    <span>
                      {formatCurrency(
                        totales.subtotalConDescuentosIndividuales
                      )}
                    </span>
                  </div>
                )}
                {descuentoTotal > 0 && (
                  <div className="flex justify-between w-full text-xs text-red-400">
                    <span>Dto. total ({descuentoTotal}%):</span>
                    <span>- {formatCurrency(totales.descuentoGlobal)}</span>
                  </div>
                )}
                <div className="flex justify-between w-full text-sm font-bold text-emerald-400 pt-1 border-t border-slate-700 mt-0.5">
                  <span>PRECIO TOTAL:</span>
                  <span>{formatCurrency(totales.totalFinal)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* ── Bloque de Servicios (buscador + tabla de seleccionados) ── */}
          {/* NB: sin overflow-hidden para que el desplegable del buscador pueda
              salir del recuadro y mostrarse sobre el resto del modal. */}
          <div className="rounded-xl border border-slate-700/60">
            {/* Cabecera: título + buscador */}
            <div className="bg-slate-800/80 border-b border-slate-700 px-4 py-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="flex items-center gap-2">
                <Wrench className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-200">Servicios</h3>
                <span className="text-[11px] text-slate-500">
                  {filasServicios.length} agregado(s)
                </span>
              </div>
              <div className="relative flex-1 sm:max-w-sm sm:ml-auto">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" />
                <input
                  type="text"
                  value={busquedaServicio}
                  onChange={(e) => setBusquedaServicio(e.target.value)}
                  onFocus={() => setFocoBuscadorServicio(true)}
                  // setTimeout para que el click sobre una opción del desplegable
                  // alcance a registrarse antes de que se oculte por el blur.
                  onBlur={() => setTimeout(() => setFocoBuscadorServicio(false), 150)}
                  placeholder="Buscar por código o nombre…"
                  className="w-full pl-9 pr-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                />
                {/* Desplegable: aparece al enfocar (muestra TODOS los servicios
                    disponibles, son pocos) o mientras se está buscando. */}
                {(focoBuscadorServicio || busquedaServicio.trim()) && (
                  <div className="absolute z-50 left-0 right-0 mt-1 bg-slate-900 border border-slate-700 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                    {serviciosDisponibles.length === 0 ? (
                      <p className="px-3 py-2 text-[11px] text-slate-500">
                        {busquedaServicio.trim()
                          ? busquedaMatcheaYaAgregado
                            ? "Ese servicio ya está agregado a la cotización."
                            : "Sin resultados."
                          : "Todos los servicios ya están agregados."}
                      </p>
                    ) : (
                      serviciosDisponibles.map((s) => (
                        <button
                          type="button"
                          key={s.id}
                          onClick={() => agregarServicio(s)}
                          className="w-full text-left px-3 py-2 hover:bg-slate-800 transition-colors border-b border-slate-800 last:border-b-0"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[11px] font-mono text-indigo-400">{s.codigo}</p>
                              <p className="text-xs text-slate-200 truncate">{s.nombre}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] text-slate-400">
                                {formatCurrency((s.precio_sin_igv ?? 0) * 1.18)}
                              </span>
                              <Plus className="w-3.5 h-3.5 text-emerald-400" />
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Tabla de servicios seleccionados */}
            {filasServicios.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-800/40 border-b border-slate-700">
                      <th className="text-left px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-28">Código</th>
                      <th className="text-left px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest">Nombre</th>
                      <th className="text-center px-2 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-20">Cant.</th>
                      <th className="text-right px-3 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-28">P. Unit.</th>
                      <th className="text-center px-2 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest w-24">Dto. Ind.</th>
                      <th className="text-right px-3 py-3 text-[11px] font-semibold text-slate-300 uppercase tracking-widest w-28">Sub-precio</th>
                      <th className="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filasServicios.map((fila, idx) => {
                      const subBruto = fila.precio_unitario * fila.cantidad;
                      const subNeto = subBruto * (1 - fila.descuento_individual / 100);
                      const sinPrecio = fila.precio_unitario === 0;

                      return (
                        <tr
                          key={fila.servicio_id}
                          className={`border-b border-slate-800 transition-colors ${
                            idx % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50"
                          }`}
                        >
                          <td className="px-3 py-3 font-mono text-indigo-400 text-[11px] whitespace-nowrap">
                            {fila.codigo}
                          </td>
                          <td className="px-3 py-3 text-slate-200">
                            <p className="text-[11px] truncate max-w-[120px] sm:max-w-[200px]" title={fila.nombre}>
                              {fila.nombre}
                            </p>
                            {sinPrecio && (
                              <span className="text-[10px] text-slate-500 mt-0.5 block">
                                Sin precio registrado
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-3 text-center">
                            <input
                              type="number"
                              min={1}
                              value={fila.cantidad}
                              onChange={(e) =>
                                setCantidadServ(fila.servicio_id, Number(e.target.value))
                              }
                              className="w-16 text-center px-1 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </td>
                          <td className="px-3 py-3 text-right text-slate-300 text-[11px] font-medium whitespace-nowrap">
                            {fila.precio_unitario > 0 ? formatCurrency(fila.precio_unitario) : <span className="text-slate-600">—</span>}
                          </td>
                          <td className="px-2 py-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                value={fila.descuento_individual}
                                onChange={(e) =>
                                  setDescuentoIndServ(fila.servicio_id, Number(e.target.value))
                                }
                                className="w-14 text-center px-1 py-1.5 bg-slate-800 border border-slate-700 rounded-lg text-xs text-slate-100 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                              />
                              <span className="text-slate-500 text-xs">%</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right">
                            <div>
                              <span className="text-[11px] font-bold text-slate-200 whitespace-nowrap">
                                {fila.precio_unitario > 0 ? formatCurrency(subNeto) : <span className="text-slate-600">—</span>}
                              </span>
                              {fila.descuento_individual > 0 && fila.precio_unitario > 0 && (
                                <p className="text-[10px] text-slate-500 line-through">
                                  {formatCurrency(subBruto)}
                                </p>
                              )}
                            </div>
                          </td>
                          <td className="px-2 py-3 text-center">
                            <button
                              type="button"
                              onClick={() => quitarServicio(fila.servicio_id)}
                              title="Quitar servicio"
                              className="p-1 rounded-md text-slate-500 hover:text-red-400 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="px-4 py-4 text-center">
                <p className="text-xs text-slate-500">
                  No hay servicios añadidos. Búscalos arriba para incluirlos en la cotización.
                </p>
              </div>
            )}
          </div>

          {/* ── Formulario del cliente ── */}
          <FormularioCliente
            onChange={(c) => {
              setCliente(c);
              setErrores({}); // Limpiar error general al editar
            }} 
          />

          {/* Errores globales del modal si intentan generar sin cliente */}
          {Object.keys(errores).length > 0 && (
            <div className="flex items-start gap-2 p-3 bg-red-950/40 border border-red-900/50 rounded-xl">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-300">
                Debes proporcionar al menos el Nombre y el DNI del cliente para generar la cotización.
              </p>
            </div>
          )}

          {/* ── Feedback de generación ── */}
          {generado && (
            <div className="flex items-center gap-3 p-3 bg-emerald-950/50 border border-emerald-500/30 rounded-xl">
              <FileText className="w-5 h-5 text-emerald-400 shrink-0" />
              <p className="text-sm text-emerald-300 font-medium">
                ¡PDF generado y descargado correctamente!
              </p>
            </div>
          )}
        </div>

        {/* ── Footer fijo ── */}
        <div className="px-4 py-3 sm:px-6 sm:py-4 border-t border-slate-800 bg-slate-900/80 shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-xs text-slate-500">
            Los campos marcados con <span className="text-red-400 font-bold">*</span> son obligatorios para generar el PDF.
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <button
              onClick={onClose}
              className="w-full sm:w-auto justify-center px-4 py-2 text-sm font-medium text-slate-400 hover:text-slate-200 border border-slate-700 rounded-lg hover:bg-slate-800 transition-colors"
            >
              Cerrar
            </button>
            <button
              onClick={handleGenerar}
              className="w-full sm:w-auto justify-center flex items-center gap-2 px-6 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold rounded-xl transition-all duration-200 shadow-lg shadow-emerald-600/20"
            >
              <FileText className="w-4 h-4" />
              Generar PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
