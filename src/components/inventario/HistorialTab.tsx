"use client";

import React, { useState, useTransition, useEffect } from "react";
import {
  RefreshCw, Download, Package, Truck, ArrowLeftRight,
  CheckCircle2, Loader2, Edit, X, Check, Trash2, Send, ChevronDown, ChevronRight, Plus, FileUp, ExternalLink, Paperclip, AlertTriangle, Database
} from "lucide-react";
import { Badge, estadoToVariant } from "@/components/ui/Badge";
import { formatDate } from "@/lib/utils";
import { FechasPopover } from "@/components/inventario/FechasPopover";
import { 
  actualizarEstadoPedido, 
  actualizarEstadoPedidoTecnico,
  exportarHistorialCSV, 
  editarPedidoAdmin, 
  eliminarPedidoAdmin,
  crearCasoReposicion,
  editarCasoReposicion,
  eliminarCasoReposicion,
  fusionarPedidos,
  asociarItemsACaso,
} from "@/app/(dashboard)/inventario/historial-actions";
import {
  crearTransferencia,
  asignarATransferencia,
  removerDeTransferencia,
  despacharTransferencia,
  eliminarTransferencia,
  editarTransferencia,
  importarAbastecimientoMasivo,
  importarReposicionMasivo
} from "@/app/(dashboard)/inventario/historial-actions";

// ExcelJS se carga dinámicamente solo cuando se necesita (ahorro ~2MB en el chunk)
async function getExcelJS() {
  const mod = await import("exceljs");
  return mod.default;
}

import type { HistorialPedido, EstadoPedido, TipoReporte, CasoReposicion, Transferencia } from "@/types/database.types";
import { sedesIguales } from "@/utils/normalizers";

interface HistorialTabProps {
  historial: HistorialPedido[];
  casosReposicion?: CasoReposicion[]; // Opcional para vista tecnico
  transferencias?: Transferencia[];
  isAdmin: boolean;
  ciudadUsuario: string;
  /** TODAS las sedes del técnico (principal + asignadas). Si no se pasa, se asume
   *  solo la principal (ciudadUsuario). Solo la vista de técnico la usa. */
  sedesUsuario?: string[];
  sucursales?: string[];
  catalogo?: import("@/types/database.types").RepuestoConStock[];
  tabType?: "envios" | "historial";
}

type MapaDuplicadosType = {
  duplicadosById: Map<number, string>;
  grupos: Map<string, HistorialPedido[]>;
};

const SUCURSAL_CODES: Record<string, string> = {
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

// ─── Modal Duplicados ──────────────────────────────────────────
function ModalDuplicados({
  pedidos,
  onClose,
  onEliminar,
  onFusionar
}: {
  pedidos: HistorialPedido[];
  onClose: () => void;
  onEliminar: (id: number) => Promise<void>;
  onFusionar: (idDestino: number, idsAEliminar: number[], cantidadFinal: number) => Promise<void>;
}) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [cantidadPersonalizada, setCantidadPersonalizada] = useState<number | "">("");
  
  if (pedidos.length === 0) return null;

  // El pedido destino será el más antiguo
  const sorted = [...pedidos].sort((a, b) => new Date(a.fecha_pedido).getTime() - new Date(b.fecha_pedido).getTime());
  const destino = sorted[0];
  const aEliminar = sorted.slice(1).map(p => p.id);
  const sumaCantidades = pedidos.reduce((acc, p) => acc + p.cantidad, 0);

  const handleJuntar = async () => {
    setIsProcessing(true);
    await onFusionar(destino.id, aEliminar, sumaCantidades);
    setIsProcessing(false);
    onClose();
  };

  const handleConciliar = async () => {
    if (typeof cantidadPersonalizada !== "number" || cantidadPersonalizada <= 0) {
      alert("Ingrese una cantidad válida para conciliar.");
      return;
    }
    setIsProcessing(true);
    await onFusionar(destino.id, aEliminar, cantidadPersonalizada);
    setIsProcessing(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-amber-500/50 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-amber-500/20 flex justify-between items-center bg-amber-500/10">
          <h3 className="text-sm font-semibold text-amber-500 flex items-center gap-2">
            <AlertTriangle className="w-5 h-5" />
            Posible pedido duplicado
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          <p className="text-sm text-slate-300">
            Se han detectado {pedidos.length} pedidos con el mismo ítem (<strong>{destino.repuestos?.codigo || "N/A"}</strong>), número de caso (<strong>{destino.numero_caso}</strong>) y sucursal de destino (<strong>{destino.tecnico_destino}</strong>).
          </p>

          <div className="rounded-lg border border-slate-700 overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-800 text-slate-400">
                <tr>
                  <th className="px-3 py-2">ID</th>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Estado</th>
                  <th className="px-3 py-2 text-center">Cantidad</th>
                  <th className="px-3 py-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {sorted.map(p => (
                  <tr key={p.id} className="bg-slate-900/50">
                    <td className="px-3 py-2 font-mono text-slate-300">{p.id}</td>
                    <td className="px-3 py-2 text-slate-400">{new Date(p.fecha_pedido).toLocaleString("es-PE")}</td>
                    <td className="px-3 py-2"><Badge label={p.estado} variant={estadoToVariant(p.estado)} /></td>
                    <td className="px-3 py-2 text-center font-bold text-slate-200">{p.cantidad}</td>
                    <td className="px-3 py-2 text-right">
                      <button
                        title="Eliminar este pedido individual"
                        onClick={async () => {
                          if(confirm("¿Seguro de eliminar permanentemente este pedido?")) {
                            setIsProcessing(true);
                            await onEliminar(p.id);
                            setIsProcessing(false);
                            // If this was the last redundant one, maybe close it, but let the user decide
                            if (pedidos.length <= 2) onClose();
                          }
                        }}
                        disabled={isProcessing}
                        className="text-red-400 hover:text-red-300 p-1 rounded hover:bg-red-500/20 disabled:opacity-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>

          <div className="bg-slate-800/50 p-4 rounded-lg border border-slate-700/50 space-y-4">
            <h4 className="text-sm font-semibold text-slate-200">Resolución de conflictos</h4>
            <div className="flex flex-wrap items-end gap-4">
              <button
                onClick={handleJuntar}
                disabled={isProcessing}
                className="bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
              >
                Juntar (Unificar) - Total: {sumaCantidades}
              </button>
              
              <div className="flex items-center gap-2">
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] text-slate-400 font-semibold uppercase">Cant. Personalizada</label>
                  <input
                    type="number"
                    min="1"
                    value={cantidadPersonalizada}
                    onChange={e => setCantidadPersonalizada(e.target.value ? Number(e.target.value) : "")}
                    className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 w-24 text-sm text-slate-200 focus:ring-1 focus:ring-indigo-500 outline-none"
                    placeholder="Ej: 4"
                  />
                </div>
                <button
                  onClick={handleConciliar}
                  disabled={isProcessing || cantidadPersonalizada === ""}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 h-[34px] self-end"
                >
                  Conciliar
                </button>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}

// ─── Modal Editar Pedido ─────────────────────────────────────
function ModalEditarPedido({
  pedido,
  sucursales,
  onClose,
  onSave,
  onDelete
}: {
  pedido: HistorialPedido;
  sucursales: string[];
  onClose: () => void;
  onSave: (id: number, datos: Partial<HistorialPedido>) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  const [formData, setFormData] = useState({
    fecha_pedido: new Date(pedido.fecha_pedido).toISOString().slice(0, 16),
    numero_caso: pedido.numero_caso,
    cantidad: pedido.cantidad,
    sucursal_origen: pedido.sucursal_origen,
    tecnico_destino: pedido.tecnico_destino,
    tipo_reporte: pedido.tipo_reporte,
    estado: pedido.estado,
  });
  const [loading, setLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // El tipo de reporte depende ÚNICAMENTE del origen del repuesto (de quién lo
  // despacha): Lima → Abastecimiento; sin stock → Reposición; cualquier otra
  // sede → Envío Interno. Usamos la MISMA función que al crear el pedido, para
  // que al editar el origen el tipo —y por tanto su pestaña— se actualice de
  // forma consistente (antes fallaba cuando origen y destino eran ambos Lima).
  useEffect(() => {
    const nuevoTipo = calcularTipoReporte(formData.sucursal_origen);
    if (nuevoTipo !== formData.tipo_reporte) {
      setFormData(prev => ({ ...prev, tipo_reporte: nuevoTipo }));
    }
  }, [formData.sucursal_origen, formData.tipo_reporte]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    await onSave(pedido.id, {
      ...formData,
      fecha_pedido: new Date(formData.fecha_pedido).toISOString(),
      cantidad: Number(formData.cantidad)
    });
    setLoading(false);
    onClose();
  };

  const handleDelete = async () => {
    if (!window.confirm("¿Estás seguro de que deseas eliminar permanentemente esta solicitud? Esta acción no se puede deshacer.")) return;
    setIsDeleting(true);
    await onDelete(pedido.id);
    setIsDeleting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 max-h-[90vh] overflow-y-auto">
        <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50 sticky top-0 z-10 backdrop-blur-sm">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Edit className="w-4 h-4 text-indigo-400" />
            Editar Solicitud #{pedido.id}
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Fecha Pedido</label>
              <input type="datetime-local" required name="fecha_pedido" value={formData.fecha_pedido} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">N° Caso</label>
              <input type="text" required name="numero_caso" value={formData.numero_caso} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Código</label>
              <input type="text" readOnly name="repuesto_codigo" value={pedido.repuestos?.codigo ?? "N/A"} className="w-full bg-slate-800/50 border border-slate-700/30 rounded-lg p-2 text-xs text-slate-400 font-mono cursor-not-allowed" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Cantidad</label>
              <input type="number" required min={1} name="cantidad" value={formData.cantidad} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Nombre Repuesto</label>
            <input type="text" readOnly name="repuesto_nombre" value={pedido.repuestos?.nombre ?? "N/A"} className="w-full bg-slate-800/50 border border-slate-700/30 rounded-lg p-2 text-xs text-slate-400 cursor-not-allowed" />
          </div>
          
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Origen (Solicita a)</label>
              <select required name="sucursal_origen" value={formData.sucursal_origen} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500">
                <option value="">Seleccione origen...</option>
                <option value="SIN_STOCK">- Repuestos sin stock -</option>
                {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Destino (Recibe)</label>
              <select required name="tecnico_destino" value={formData.tecnico_destino} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500">
                <option value="">Seleccione destino...</option>
                {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
               <label className="text-xs text-slate-400">Tipo de Reporte</label>
               <input type="text" readOnly name="tipo_reporte" value={formData.tipo_reporte} className="w-full bg-slate-800/50 border border-slate-700/30 rounded-lg p-2 text-xs text-slate-400 cursor-not-allowed uppercase font-medium tracking-wide" />
            </div>
            <div className="space-y-1">
               <label className="text-xs text-slate-400">Estado del Pedido</label>
               <select required name="estado" value={formData.estado} onChange={handleChange} className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500 font-semibold">
                 <option value="Pendiente">Pendiente</option>
                 <option value="Aprobado">Aprobado</option>
                 {formData.tipo_reporte !== "Reposición" && (
                   <>
                     <option value="Enviado">Enviado</option>
                     <option value="Recibido">Recibido</option>
                     <option value="Finalizado">Finalizado</option>
                   </>
                 )}
                 {formData.tipo_reporte === "Reposición" && (
                   <option value="Devuelto">Devuelto</option>
                 )}
                 <option value="Rechazado">Rechazado</option>
               </select>
            </div>
          </div>
          <div className="pt-2 flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3 border-t border-slate-800 mt-4 pt-4">
            <button type="button" onClick={handleDelete} disabled={isDeleting} className="flex items-center gap-1.5 px-3 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 border border-red-500/20">
              {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              Eliminar Solicitud
            </button>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">Cancelar</button>
              <button type="submit" disabled={loading} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Guardar Cambios"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Modal Caso Reposición ──────────────────────────────────
function ModalCasoReposicion({
  casoToEdit,
  sucursales,
  tiposEquipo,
  onClose,
  onSave,
  onDelete
}: {
  casoToEdit?: CasoReposicion | null;
  sucursales: string[];
  tiposEquipo: string[];
  onClose: () => void;
  onSave: (id: number | null, datos: any) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}) {
  const [formData, setFormData] = useState({
    serie_equipo: casoToEdit?.serie_equipo || "",
    ubicacion: casoToEdit?.ubicacion || "",
    tipo_equipo: casoToEdit?.tipo_equipo || "",
  });
  const [loading, setLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    await onSave(casoToEdit ? casoToEdit.id : null, formData);
    setLoading(false);
    onClose();
  };

  const handleDelete = async () => {
    if (!casoToEdit) return;
    if (!window.confirm("¿Seguro que deseas eliminar este caso? Los repuestos vinculados perderán la relación.")) return;
    setIsDeleting(true);
    await onDelete(casoToEdit.id);
    setIsDeleting(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
        <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Package className="w-4 h-4 text-blue-400" />
            {casoToEdit ? "Editar Caso de Reposición" : "Crear Caso de Reposición"}
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {casoToEdit && (
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Código de Caso</label>
              <input 
                type="text" 
                readOnly
                value={casoToEdit.codigo_caso} 
                className="w-full bg-slate-800/50 border border-slate-700/30 rounded-lg p-2 text-xs text-slate-400 focus:ring-1 focus:ring-blue-500 uppercase cursor-not-allowed" 
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Modelo del equipo <span className="text-slate-600">(opcional)</span></label>
            <select
              value={formData.tipo_equipo}
              onChange={e => setFormData({...formData, tipo_equipo: e.target.value})}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Seleccione modelo... (Opcional)</option>
              {tiposEquipo.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Serie del equipo</label>
            <input
              type="text"
              required
              value={formData.serie_equipo}
              onChange={e => setFormData({...formData, serie_equipo: e.target.value})}
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-blue-500 uppercase"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs text-slate-400">Ubicación</label>
            <select 
              required 
              value={formData.ubicacion} 
              onChange={e => setFormData({...formData, ubicacion: e.target.value})} 
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-blue-500"
            >
              <option value="">Seleccione sede...</option>
              {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="pt-2 flex justify-between items-center border-t border-slate-800 mt-4 pt-4">
            {casoToEdit ? (
              <button type="button" onClick={handleDelete} disabled={isDeleting} className="flex items-center gap-1.5 px-3 py-2 bg-red-500/10 hover:bg-red-500/20 text-red-500 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 border border-red-500/20">
                {isDeleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                Eliminar
              </button>
            ) : <div/>}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">Cancelar</button>
              <button type="submit" disabled={loading} className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Guardar"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Modal Agregar Repuesto ──────────────────────────────────
function ModalAgregarRepuesto({
  casoId,
  catalogo,
  sucursales,
  onClose,
  onSave
}: {
  casoId: number;
  catalogo: import("@/types/database.types").RepuestoConStock[];
  sucursales: string[];
  onClose: () => void;
  onSave: (casoId: number, datos: any) => Promise<void>;
}) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedRepuesto, setSelectedRepuesto] = useState<import("@/types/database.types").RepuestoConStock | null>(null);
  
  const [formData, setFormData] = useState({
    numero_caso: "",
    cantidad: 1,
    tecnico_destino: ""
  });
  
  const [loading, setLoading] = useState(false);

  // Search logic
  const [searchResults, setSearchResults] = useState<import("@/types/database.types").RepuestoConScore[]>([]);

  useEffect(() => {
    if (searchTerm.trim().length > 1) {
      import("@/lib/search").then(({ buscarRepuestos }) => {
        setSearchResults(buscarRepuestos(catalogo, searchTerm).slice(0, 5));
      });
    } else {
      setSearchResults([]);
    }
  }, [searchTerm, catalogo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRepuesto) {
      alert("Por favor busque y seleccione un repuesto primero.");
      return;
    }
    setLoading(true);
    await onSave(casoId, {
      repuesto_id: selectedRepuesto.id,
      numero_caso: formData.numero_caso,
      cantidad: Number(formData.cantidad),
      tecnico_destino: formData.tecnico_destino
    });
    setLoading(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95">
        <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <Plus className="w-4 h-4 text-indigo-400" />
            Añadir Repuesto al Caso
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-visible">
          {!selectedRepuesto ? (
            <div className="space-y-2 relative">
              <label className="text-xs text-slate-400">Buscar Repuesto</label>
              <div className="relative">
                <input 
                  type="text" 
                  value={searchTerm}
                  onChange={e => setSearchTerm(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 pl-8 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" 
                  placeholder="Código, SAP o nombre..."
                />
                <Package className="w-4 h-4 absolute left-2.5 top-2.5 text-slate-500" />
              </div>
              {searchResults.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-slate-800 border border-slate-700 rounded-lg shadow-xl overflow-hidden z-50">
                  {searchResults.map(r => (
                    <div 
                      key={r.id} 
                      onClick={() => { setSelectedRepuesto(r); setSearchTerm(""); }}
                      className="p-2 border-b border-slate-700/50 last:border-0 hover:bg-slate-700/50 cursor-pointer transition-colors"
                    >
                      <div className="flex justify-between items-start mb-1">
                        <span className="text-[11px] font-mono font-bold text-indigo-400">{r.codigo}</span>
                        {r.codigo_sap && <span className="text-[10px] font-mono text-slate-400 bg-slate-900 px-1 rounded">SAP: {r.codigo_sap}</span>}
                      </div>
                      <p className="text-[10px] text-slate-300 line-clamp-2 leading-tight">{r.nombre || r.nombre_traducido}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-slate-800/50 border border-indigo-500/30 rounded-lg p-3 relative group">
              <button 
                type="button" 
                onClick={() => setSelectedRepuesto(null)}
                className="absolute top-2 right-2 text-slate-500 hover:text-red-400 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
              <span className="text-[10px] text-indigo-400 font-bold uppercase tracking-wider mb-1 block">Repuesto Seleccionado</span>
              <p className="text-xs font-mono font-bold text-slate-200">{selectedRepuesto.codigo}</p>
              <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{selectedRepuesto.nombre || selectedRepuesto.nombre_traducido}</p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">N° de Caso (Equipo)</label>
              <input 
                type="text" 
                required 
                value={formData.numero_caso} 
                onChange={e => setFormData({...formData, numero_caso: e.target.value})} 
                className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500 uppercase" 
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Cantidad</label>
              <input 
                type="number" 
                required 
                min={1}
                value={formData.cantidad} 
                onChange={e => setFormData({...formData, cantidad: Number(e.target.value)})} 
                className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" 
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-400">Destino (Técnico / Sede)</label>
            <select 
              required 
              value={formData.tecnico_destino} 
              onChange={e => setFormData({...formData, tecnico_destino: e.target.value})} 
              className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">Seleccione destino...</option>
              {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          <div className="pt-2 flex justify-end gap-2 border-t border-slate-800 mt-4 pt-4">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">Cancelar</button>
            <button type="submit" disabled={loading || !selectedRepuesto} className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50">
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : "Añadir Repuesto"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Modal Subir Casos Masivos (Reposición) ────────────────────
function ModalSubirCasosReposicion({
  sucursales,
  tiposEquipo,
  onClose,
  onImportado
}: {
  sucursales: string[];
  tiposEquipo: string[];
  onClose: () => void;
  onImportado: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ serie: string; ubicacion: string; tipo: string; items: number }[]>([]);
  const [rawCasos, setRawCasos] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Generar y descargar la plantilla Excel
  async function descargarPlantilla() {
    const ExcelJS = await getExcelJS();
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Casos de Reposición");

    // 7 columnas: A=Serie(agrupador), B=Ubicacion, C=TipoEquipo, D=CodRepuesto, E=NumeroCaso, F=Cantidad, G=TecnicoDestino
    ws.getCell("A1").value = "SERIE_EQUIPO";
    ws.getCell("B1").value = "UBICACION";
    ws.getCell("C1").value = "TIPO_EQUIPO";
    ws.getCell("D1").value = "CODIGO_REPUESTO";
    ws.getCell("E1").value = "NUMERO_CASO";
    ws.getCell("F1").value = "CANTIDAD";
    ws.getCell("G1").value = "TECNICO_DESTINO";

    ["A1","B1","C1","D1","E1","F1","G1"].forEach(cell => {
      ws.getCell(cell).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
      ws.getCell(cell).font = { bold: true, color: { argb: "FFFFFFFF" } };
      ws.getCell(cell).border = { bottom: { style: "thin", color: { argb: "FF6366F1" } } };
    });

    // Ejemplo: equipo ABC123 → 2 ítems; equipo XYZ789 → 1 ítem
    ws.addRow(["ABC123456", sucursales[0] || "Chiclayo", "DJI Agras T50", "YC.JG.ZS005016.03", "1234", 2, sucursales[0] || "Chiclayo"]);
    ws.addRow(["ABC123456", "", "", "YC.JG.ZS005016.04", "1234", 1, sucursales[0] || "Chiclayo"]);
    ws.addRow(["XYZ789012", sucursales[1] || "Piura", "DJI Agras T10", "YC.JG.ZS005016.03", "5", 3, sucursales[1] || "Piura"]);

    ws.columns = [
      { key: "A", width: 20 },
      { key: "B", width: 18 },
      { key: "C", width: 20 },
      { key: "D", width: 24 },
      { key: "E", width: 14 },
      { key: "F", width: 10 },
      { key: "G", width: 20 },
    ];

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla_carga_reposicion.xlsx";
    a.click();
    URL.revokeObjectURL(url);
  }

  // Padding de numero_caso a 4 dígitos
  function padCaso(val: string): string {
    const digits = val.replace(/\D/g, "");
    if (!digits) return "0000";
    return digits.padStart(4, "0").slice(-4);
  }

  // Parsear el Excel por posición de columna (ignora nombres de cabecera)
  // Col A: SERIE_EQUIPO (agrupador) | Col B: UBICACION | Col C: TIPO_EQUIPO
  // Col D: CODIGO_REPUESTO | Col E: NUMERO_CASO | Col F: CANTIDAD | Col G: TECNICO_DESTINO
  async function handleFile(f: File) {
    setFile(f);
    setError(null);
    setSuccess(null);
    setPreview([]);
    setRawCasos([]);
    try {
      const buffer = await f.arrayBuffer();
      const ExcelJS = await getExcelJS();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer);
      const ws = wb.worksheets[0];

      // Mapa: serie_equipo → { ubicacion, tipo, items[] }
      // Orden de inserción = orden de aparición en el Excel
      const casosMap = new Map<string, { serie: string; ubicacion: string; tipo: string; items: any[] }>();

      ws.eachRow((row, rowNum) => {
        if (rowNum === 1) return; // fila 1 siempre ignorada (cabeceras)

        // Leer por posición de columna
        const serie      = String(row.getCell(1).value ?? "").trim().toUpperCase();
        const ubicacion  = String(row.getCell(2).value ?? "").trim();
        const tipo       = String(row.getCell(3).value ?? "").trim();
        const codigo     = String(row.getCell(4).value ?? "").trim();
        const numeroCaso = padCaso(String(row.getCell(5).value ?? "").trim());
        const cantidad   = Number(row.getCell(6).value) || 0;
        const tecnico    = String(row.getCell(7).value ?? "").trim();

        // Necesita al menos serie + código + cantidad válida
        if (!serie || !codigo || cantidad <= 0) return;

        if (!casosMap.has(serie)) {
          casosMap.set(serie, { serie, ubicacion, tipo, items: [] });
        } else {
          // Si en filas siguientes del mismo equipo vienen datos de cabecera, actualizarlos
          const entry = casosMap.get(serie)!;
          if (!entry.ubicacion && ubicacion) entry.ubicacion = ubicacion;
          if (!entry.tipo && tipo) entry.tipo = tipo;
        }
        casosMap.get(serie)!.items.push({ codigo, numero_caso: numeroCaso, cantidad, tecnico_destino: tecnico });
      });

      if (casosMap.size === 0) {
        setError("No se encontraron filas válidas en el archivo. Verifica que la Col A tenga la serie del equipo y la Col D el código de repuesto.");
        return;
      }

      const casos = Array.from(casosMap.values()).map(v => ({
        serie_equipo: v.serie,
        ubicacion: v.ubicacion,
        tipo_equipo: v.tipo || undefined,
        items: v.items,
      }));

      setRawCasos(casos);
      setPreview(casos.map(c => ({ serie: c.serie_equipo, ubicacion: c.ubicacion, tipo: c.tipo_equipo || "", items: c.items.length })));
    } catch (e: any) {
      setError(`Error al leer el archivo: ${e.message}`);
    }
  }

  async function handleImportar() {
    if (rawCasos.length === 0) return;
    setLoading(true);
    setError(null);
    const res = await importarReposicionMasivo(rawCasos);
    setLoading(false);
    if (res.error) {
      setError(res.error);
    } else {
      const partes = [];
      if ((res.casosCreados ?? 0) > 0) partes.push(`${res.casosCreados} caso(s) nuevo(s)`);
      if ((res.casosReutilizados ?? 0) > 0) partes.push(`${res.casosReutilizados} caso(s) reutilizado(s) por serie existente`);
      setSuccess(`✅ Importación exitosa: ${partes.join(", ")} · ${res.itemsCreados} ítem(s) registrados.`);
      setTimeout(() => { onImportado(); onClose(); }, 2500);
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/60 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h3 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
            <FileUp className="w-4 h-4 text-blue-400" />
            Carga masiva de Casos de Reposición
          </h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 overflow-y-auto flex-1">
          {/* Paso 1: Plantilla */}
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-xl p-4">
            <p className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Paso 1 — Descarga la plantilla</p>
            <p className="text-[11px] text-slate-400 mb-3">Usa la plantilla Excel con el formato correcto: columnas A-D para datos del caso y E-H para cada ítem. Un caso puede tener múltiples filas de ítems.</p>
            <button
              onClick={descargarPlantilla}
              className="flex items-center gap-2 px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-semibold rounded-lg transition-colors border border-slate-600"
            >
              <Download className="w-3.5 h-3.5" />
              Descargar plantilla_carga_reposicion.xlsx
            </button>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] text-slate-500">
              <div><span className="text-indigo-400 font-bold">A: SERIE_EQUIPO</span> — Serie del equipo (agrupador, crea un CR por cada serie única)</div>
              <div><span className="text-indigo-400 font-bold">B: UBICACION</span> — Sede/sucursal del equipo</div>
              <div><span className="text-indigo-400 font-bold">C: TIPO_EQUIPO</span> — Modelo/tipo (opcional)</div>
              <div><span className="text-blue-400 font-bold">D: CODIGO_REPUESTO</span> — Código exacto del repuesto</div>
              <div><span className="text-blue-400 font-bold">E: NUMERO_CASO</span> — N° caso (se completa a 4 dígitos automáticamente)</div>
              <div><span className="text-blue-400 font-bold">F: CANTIDAD</span> — Unidades a solicitar</div>
              <div><span className="text-blue-400 font-bold">G: TECNICO_DESTINO</span> — Sede destino del pedido</div>
            </div>
            <p className="mt-2 text-[10px] text-amber-400/80">⚠ La fila 1 siempre se ignora (cabeceras). El sistema procesa por posición de columna, no por nombre.</p>
          </div>

          {/* Paso 2: Subir archivo */}
          <div className="bg-slate-800/40 border border-slate-700/50 rounded-xl p-4">
            <p className="text-xs font-bold text-slate-300 uppercase tracking-wider mb-3">Paso 2 — Sube el archivo completado</p>
            <label className="flex flex-col items-center justify-center gap-3 border-2 border-dashed border-slate-600 hover:border-blue-500/50 rounded-xl p-6 cursor-pointer transition-colors group">
              <FileUp className="w-8 h-8 text-slate-500 group-hover:text-blue-400 transition-colors" />
              <span className="text-sm text-slate-400 group-hover:text-slate-300 transition-colors">
                {file ? file.name : "Haz clic o arrastra el archivo .xlsx aquí"}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={e => { if (e.target.files?.[0]) handleFile(e.target.files[0]); }}
              />
            </label>
          </div>

          {/* Preview */}
          {preview.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-300 uppercase tracking-wider">Vista previa — {preview.length} caso(s) detectado(s)</p>
              <div className="rounded-xl border border-slate-700 overflow-hidden">
                <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-800">
                    <tr>
                      <th className="px-3 py-2 text-left text-slate-400 font-semibold">#</th>
                      <th className="px-3 py-2 text-left text-slate-400 font-semibold">Serie Equipo</th>
                      <th className="px-3 py-2 text-left text-slate-400 font-semibold">Ubicación</th>
                      <th className="px-3 py-2 text-left text-slate-400 font-semibold">Tipo</th>
                      <th className="px-3 py-2 text-center text-slate-400 font-semibold">Ítems</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {preview.map((p, i) => (
                      <tr key={i} className="bg-slate-900/50">
                        <td className="px-3 py-2 text-slate-500">{i + 1}</td>
                        <td className="px-3 py-2 font-mono text-blue-300 font-bold">{p.serie || <span className="text-red-400">⚠ Vacío</span>}</td>
                        <td className="px-3 py-2 text-slate-300">{p.ubicacion || <span className="text-amber-400">Sin ubicación</span>}</td>
                        <td className="px-3 py-2 text-slate-400">{p.tipo || "—"}</td>
                        <td className="px-3 py-2 text-center"><span className="bg-blue-900/40 text-blue-300 border border-blue-500/30 rounded px-2 py-0.5 font-bold">{p.items}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            </div>
          )}

          {/* Mensajes */}
          {error && (
            <div className="flex items-start gap-2 p-3 bg-red-900/30 border border-red-500/30 rounded-xl">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="text-xs text-red-300">{error}</p>
            </div>
          )}
          {success && (
            <div className="flex items-start gap-2 p-3 bg-green-900/30 border border-green-500/30 rounded-xl">
              <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
              <p className="text-xs text-green-300 font-semibold">{success}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-3 bg-slate-900">
          <button onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">Cancelar</button>
          <button
            onClick={handleImportar}
            disabled={loading || rawCasos.length === 0}
            className="flex items-center gap-2 px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
            {loading ? "Importando..." : `Importar ${rawCasos.length > 0 ? rawCasos.length + " caso(s)" : ""}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Tabla Expandible de Casos de Reposición ────────────────
function TablaCasosReposicion({
  casos,
  repuestosTotales,
  sucursales,
  tiposEquipo,
  onCreate,
  onSubirCasos,
  onEdit,
  onAddRepuesto,
  onEditPedido
}: {
  casos: CasoReposicion[],
  repuestosTotales: HistorialPedido[],
  sucursales: string[],
  tiposEquipo: string[],
  onCreate: () => void,
  onSubirCasos: () => void,
  onEdit: (caso: CasoReposicion) => void,
  onAddRepuesto: (casoId: number) => void,
  onEditPedido: (pedido: HistorialPedido) => void
}) {
  const [expandedRows, setExpandedRows] = useState<Record<number, boolean>>({});

  const toggleRow = (id: number) => setExpandedRows(prev => ({...prev, [id]: !prev[id]}));

  if (casos.length === 0) {
    return (
      <div className="space-y-3">
        <div className="flex justify-between items-center mb-2">
           <h3 className="text-xs uppercase text-slate-400 font-bold mb-0 tracking-wider flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500"></span> Casos de reposición
           </h3>
           <div className="flex items-center gap-2">
             <button onClick={onSubirCasos} className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors border border-slate-600">
               <FileUp className="w-3.5 h-3.5"/> Subir casos
             </button>
             <button onClick={onCreate} className="flex items-center gap-1 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors">
               <Plus className="w-3.5 h-3.5"/> Crear caso
             </button>
           </div>
        </div>
        <div className="flex flex-col items-center justify-center py-12 text-slate-600 bg-slate-900 border border-slate-700/50 rounded-xl">
          <Package className="w-10 h-10 mb-3 opacity-30" />
          <p className="text-sm">No hay casos de reposición creados.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-2">
       <div className="flex justify-between items-center mb-2">
         <h3 className="text-xs uppercase text-slate-400 font-bold mb-0 tracking-wider flex items-center gap-2">
           <span className="w-2 h-2 rounded-full bg-blue-500"></span> Casos de reposición
         </h3>
         <div className="flex items-center gap-2">
           <button onClick={onSubirCasos} className="flex items-center gap-1 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors border border-slate-600">
             <FileUp className="w-3.5 h-3.5"/> Subir casos
           </button>
           <button onClick={onCreate} className="flex items-center gap-1 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors shadow-lg shadow-blue-500/20">
             <Plus className="w-3.5 h-3.5"/> Crear caso
           </button>
         </div>
       </div>
       <div className="rounded-xl border border-slate-700/50 overflow-hidden">
        <div className="overflow-x-auto">
         <table className="w-full text-sm">
           <thead>
             <tr className="bg-slate-800/80 border-b border-slate-700">
               <th className="w-10 px-2 py-3 text-center"></th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Acciones</th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Fecha Creado</th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Código de Caso</th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Serie de Equipo</th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Modelo del equipo</th>
               <th className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase">Ubicación</th>
             </tr>
           </thead>
           <tbody>
             {casos.map((caso, i) => {
               const isExpanded = expandedRows[caso.id];
               // Filtramos usando la nueva relación FK por ID
               const repuestosAsignados = repuestosTotales.filter(r => r.caso_reposicion_id === caso.id);
               
               return (
                 <React.Fragment key={caso.id}>
                   <tr className={`border-b border-slate-800 transition-colors ${i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50"}`}>
                     <td className="px-2 py-3 text-center">
                       <button onClick={() => toggleRow(caso.id)} className="p-1 rounded-md hover:bg-slate-700 text-slate-400 hover:text-slate-200 transition-colors">
                         {isExpanded ? <ChevronDown className="w-4 h-4"/> : <ChevronRight className="w-4 h-4"/>}
                       </button>
                     </td>
                     <td className="px-4 py-3">
                       <button onClick={() => onEdit(caso)} className="p-1.5 rounded bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors border border-blue-500/20" title="Editar Caso">
                         <Edit className="w-3.5 h-3.5" />
                       </button>
                     </td>
                     <td className="px-4 py-3 text-[11px] text-slate-400 whitespace-nowrap">{formatDate(caso.fecha)}</td>
                     <td className="px-4 py-3 font-mono text-blue-400 font-bold tracking-wider">{caso.codigo_caso}</td>
                     <td className="px-4 py-3 text-slate-200 tracking-wider text-[11px]">{caso.serie_equipo}</td>
                     <td className="px-4 py-3 text-slate-300 text-[11px]">{caso.tipo_equipo || "-"}</td>
                     <td className="px-4 py-3 text-slate-400 text-[11px]">{caso.ubicacion}</td>
                   </tr>
                   {isExpanded && (
                     <tr>
                       <td colSpan={7} className="bg-slate-950/80 p-0 border-b border-slate-800">
                         <div className="p-4 pl-2 md:pl-12">
                           <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
                             <h4 className="text-[10px] uppercase font-semibold text-slate-500 w-fit">
                               Repuestos vinculados al caso {caso.codigo_caso}
                             </h4>
                             <button onClick={() => onAddRepuesto(caso.id)} className="flex items-center gap-1 bg-indigo-600/20 hover:bg-indigo-600/40 text-indigo-400 border border-indigo-500/30 text-[10px] font-semibold px-2 py-1 rounded transition-colors">
                                <Plus className="w-3 h-3"/> Añadir repuesto
                             </button>
                           </div>
                           {repuestosAsignados.length > 0 ? (
                             <div className="overflow-x-auto">
                             <table className="w-full text-left">
                               <thead>
                                 <tr>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium whitespace-nowrap">Fecha P.</th>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium">Código</th>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium whitespace-nowrap">Cód. SAP</th>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium">Nombre de Repuesto</th>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium">Cant.</th>
                                   <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium">N° Caso del Pedido</th>
                                    <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium">Estado</th>
                                    <th className="px-2 py-1.5 text-[10px] text-slate-500 font-medium text-center">Acción</th>
                                 </tr>
                               </thead>
                               <tbody className="bg-slate-900/50 rounded-lg">
                                 {repuestosAsignados.map(r => (
                                   <tr key={r.id} className="border-b border-slate-800/50 last:border-0 hover:bg-slate-800/30">
                                     <td className="px-2 py-2 text-[10px] text-slate-400 whitespace-nowrap">{formatDate(r.fecha_pedido)}</td>
                                     <td className="px-2 py-2 font-mono text-[10px] text-indigo-400">{r.repuestos?.codigo ?? "N/A"}</td>
                                     <td className="px-2 py-2 font-mono text-[10px] text-slate-300 max-w-[80px] truncate" title={r.repuestos?.codigo_sap || ""}>{r.repuestos?.codigo_sap || "N/A"}</td>
                                     <td className="px-2 py-2 text-[10px] text-slate-300 truncate max-w-[200px]" title={r.repuestos?.nombre ?? "N/A"}>{r.repuestos?.nombre ?? "N/A"}</td>
                                     <td className="px-2 py-2 text-[10px] text-slate-300 text-center">{r.cantidad}</td>
                                     <td className="px-2 py-2 text-[10px] font-mono font-bold">{r.numero_caso === "0000" ? <span className="text-amber-400">VENTA</span> : r.numero_caso === "0001" ? <span className="text-cyan-400">IMPORT</span> : <span className="text-slate-400">{r.numero_caso}</span>}</td>
                                      <td className="px-2 py-2"><Badge label={r.estado} variant={estadoToVariant(r.estado)} /></td>
                                      <td className="px-2 py-2 text-center">
                                        <button 
                                          onClick={() => onEditPedido(r)}
                                          className="p-1 rounded bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors border border-blue-500/20"
                                          title="Editar Pedido"
                                        >
                                          <Edit className="w-3 h-3" />
                                        </button>
                                      </td>
                                   </tr>
                                 ))}
                               </tbody>
                             </table>
                             </div>
                           ) : (
                             <div className="bg-slate-900 border border-slate-800 rounded px-3 py-2 inline-flex items-center gap-2">
                               <Package className="w-3.5 h-3.5 text-slate-500"/>
                               <span className="text-[11px] text-slate-500">Ningún repuesto ha sido despachado o asignado a este código de caso.</span>
                             </div>
                           )}
                         </div>
                       </td>
                     </tr>
                   )}
                 </React.Fragment>
               )
             })}
           </tbody>
         </table>
        </div>
       </div>
    </div>
  )
}

// ─── Tabla de pedidos reutilizable ────────────────────────────
function TablaPedidos({
  pedidos,
  isAdmin,
  mostrarOrigen = true,
  mostrarDestino = true,
  ocultarTipo = false,
  isReposicion = false,
  isPedidosActuales = false,
  selectable = false,
  selectedIds = [],
  onToggleSelect,
  onSelectAll,
  isAbastecimiento = false,
  selectedCasoId = "",
  mapaDuplicados,
  onDuplicateClick,
  onActualizarEstado,
  onEditarPedido,
  onFechasUpdated,
}: {
  pedidos: HistorialPedido[];
  isAdmin: boolean;
  mostrarOrigen?: boolean;
  mostrarDestino?: boolean;
  ocultarTipo?: boolean;
  isReposicion?: boolean;
  isPedidosActuales?: boolean;
  selectable?: boolean;
  selectedIds?: number[];
  onToggleSelect?: (id: number) => void;
  onSelectAll?: (ids: number[], isSelected: boolean) => void;
  isAbastecimiento?: boolean;
  selectedCasoId?: string;
  mapaDuplicados?: MapaDuplicadosType;
  onDuplicateClick?: (id: number) => void;
  onActualizarEstado?: (id: number, estado: EstadoPedido) => Promise<void>;
  onEditarPedido?: (pedido: HistorialPedido) => void;
  onFechasUpdated?: (id: number, fechas: Partial<HistorialPedido>) => void;
}) {
  const [pag, setPag] = useState(0);
  const POR_PAG = 15;
  const total = pedidos.length;
  const paginas = Math.ceil(total / POR_PAG);
  const slice = pedidos.slice(pag * POR_PAG, (pag + 1) * POR_PAG);

  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-slate-600">
        <Package className="w-10 h-10 mb-3 opacity-30" />
        <p className="text-sm">No hay pedidos en esta categoría.</p>
      </div>
    );
  }

  const headers = [
    ...(selectable ? ["✓"] : []),
    ...(isAdmin ? ["Acciones"] : []),
    "Fecha",
    "Código",
    "Cód. SAP",
    "Repuesto",
    "N° Caso",
    ...(isReposicion ? ["Caso Rep."] : []),
    "Cant.",
    ...(mostrarOrigen ? ["Origen"] : []),
    ...(mostrarDestino ? ["Destino"] : []),
    ...(ocultarTipo ? [] : ["Tipo"]),
    "Estado",
    ...(isPedidosActuales && isAdmin && !isAbastecimiento && !isReposicion ? ["Despachado"] : []),
    ...(isAbastecimiento && !isPedidosActuales ? ["Transf."] : []),
  ];

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-slate-700/50 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-800/80 border-b border-slate-700">
                {headers.map((h) => {
                  const sliceIds = slice.map(p => p.id);
                  const allSelectedInSlice = sliceIds.length > 0 && sliceIds.every(id => selectedIds.includes(id));
                  
                  return (
                    <th
                      key={h}
                      className={`text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap ${h === "Despachado" || h === "Acciones" ? 'text-center' : ''}`}
                    >
                      {h === "✓" && selectable && onSelectAll ? (
                        <div className="flex justify-center">
                          <input
                            type="checkbox"
                            checked={allSelectedInSlice}
                            onChange={(e) => onSelectAll(sliceIds, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-600 bg-slate-800 text-indigo-500 focus:ring-indigo-500/20 cursor-pointer"
                            title="Seleccionar todos en esta página"
                          />
                        </div>
                      ) : (
                        h
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {slice.map((p, i) => {
                const hasValidCaso = p.caso_reposicion_id !== null && p.caso_reposicion_id !== undefined;
                // Como ahora usamos ID relacional, si tiene ID entonces el caso existe. 
                // O si estamos en modo reposición y hay un caso seleccionado globalmente.
                const isStrictlyValid = hasValidCaso || (isReposicion && !!selectedCasoId);

                return (
                  <tr
                    key={p.id}
                    className={`border-b border-slate-800 hover:bg-slate-800/50 transition-colors
                      ${mapaDuplicados?.duplicadosById.has(p.id) ? "bg-amber-900/20" : (i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50")}`}
                  >
                    {selectable && onToggleSelect && (
                      <td className="px-4 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(p.id)}
                          onChange={() => onToggleSelect(p.id)}
                          className="w-4 h-4 rounded border-slate-600 bg-slate-800 text-indigo-500 focus:ring-indigo-500/20 cursor-pointer"
                        />
                      </td>
                    )}
                    {isAdmin && onActualizarEstado && onEditarPedido && (
                      <td className="px-4 py-3 whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5">
                            {p.estado === "Pendiente" && (
                              <button
                                title="Aprobar"
                                onClick={() => {
                                  // Eliminado startTransition para que el borrado visual (Optimistic Update)
                                  // se aplique instantáneamente sin congelar la UI esperando al servidor.
                                  onActualizarEstado(p.id, "Aprobado");
                                }}
                                className="p-1.5 rounded bg-green-500/10 text-green-500 hover:bg-green-500/20 transition-colors border border-green-500/20"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              title="Editar"
                              onClick={() => onEditarPedido(p)}
                              className="p-1.5 rounded bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors border border-blue-500/20"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            {p.estado === "Pendiente" && (
                              <button
                                title="Rechazar"
                                onClick={() => {
                                  onActualizarEstado(p.id, "Rechazado");
                                }}
                                className="p-1.5 rounded bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors border border-red-500/20"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <FechasPopover pedido={p} isAdmin={isAdmin} onFechasUpdated={onFechasUpdated} />
                    </td>
                    <td className="px-4 py-3 font-mono text-indigo-400 text-[11px]">{p.repuestos?.codigo ?? "N/A"}</td>
                    <td className="px-4 py-3 font-mono text-slate-300 text-[11px] max-w-[90px] truncate" title={p.repuestos?.codigo_sap || ""}>{p.repuestos?.codigo_sap || "N/A"}</td>
                    <td className="px-4 py-3 text-[11px] text-slate-200 max-w-xs truncate flex items-center gap-2" title={p.repuestos?.nombre ?? "N/A"}>
                      {mapaDuplicados?.duplicadosById.has(p.id) && onDuplicateClick && (
                         <button 
                            onClick={() => onDuplicateClick(p.id)}
                            className="text-amber-500 hover:text-amber-400 p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0"
                            title="Posible pedido duplicado. Clic para resolver."
                         >
                            <AlertTriangle className="w-3.5 h-3.5" />
                         </button>
                      )}
                      <span className="truncate">{p.repuestos?.nombre ?? "N/A"}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] font-bold">{p.numero_caso === "0000" ? <span className="text-amber-400">VENTA</span> : p.numero_caso === "0001" ? <span className="text-cyan-400">IMPORT</span> : <span className="text-slate-300">{p.numero_caso}</span>}</td>
                    {isReposicion && (
                      <td className="px-4 py-3 text-center">
                         {p.caso_reposicion_id ? (
                           <div className="flex flex-col items-center">
                             <span className="text-[10px] uppercase font-bold text-slate-500 mb-0.5 leading-none">Vinculado</span>
                             <span className="w-16 bg-blue-900/40 border border-blue-500/30 rounded p-1 text-[11px] text-blue-300 font-mono inline-block">ID: {p.caso_reposicion_id}</span>
                           </div>
                         ) : (
                           <span className="text-[10px] text-slate-600 italic">Sin vincular</span>
                         )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-center text-slate-300 text-[11px]">{p.cantidad}</td>
                    {mostrarOrigen && (
                      <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.sucursal_origen}</td>
                    )}
                    {mostrarDestino && (
                      <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.tecnico_destino}</td>
                    )}
                    {!ocultarTipo && (
                      <td className="px-4 py-3 text-[11px] text-slate-500 whitespace-nowrap">
                        {p.tipo_reporte}
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <Badge label={p.estado} variant={estadoToVariant(p.estado)} />
                    </td>
                    {isAbastecimiento && !isPedidosActuales && (
                      <td className="px-4 py-3 font-mono text-xs text-amber-500 whitespace-nowrap">
                        {p.transferencia_id ? `TR-${p.transferencia_id}` : "-"}
                      </td>
                    )}
                    {isPedidosActuales && isAdmin && !isAbastecimiento && !isReposicion && onActualizarEstado && (
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <button
                          title={isReposicion && !isStrictlyValid ? "Debe asignar un código de caso válido primero." : "Marcar como Despachado"}
                          onClick={() => {
                            onActualizarEstado(p.id, "Enviado");
                          }}
                          disabled={(isReposicion && !isStrictlyValid)}
                          className={`p-1.5 rounded-full inline-flex items-center justify-center transition-colors border
                            ${isReposicion && !isStrictlyValid 
                               ? 'bg-slate-800 text-slate-600 border-slate-700 cursor-not-allowed opacity-50' 
                               : 'bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 border-emerald-500/20 animate-pulse hover:animate-none'
                            }
                          `}
                        >
                          <Send className="w-3.5 h-3.5 ml-0.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Paginación */}
      {paginas > 1 && (
        <div className="flex items-center justify-between text-xs text-slate-500">
          <span>Mostrando {pag * POR_PAG + 1}–{Math.min((pag + 1) * POR_PAG, total)} de {total}</span>
          <div className="flex gap-1">
            <button
               onClick={() => setPag((p) => Math.max(0, p - 1))}
               disabled={pag === 0}
               className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 disabled:opacity-30 hover:bg-slate-700 transition-colors"
            >
              ←
            </button>
            <button
               onClick={() => setPag((p) => Math.min(paginas - 1, p + 1))}
               disabled={pag >= paginas - 1}
               className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 disabled:opacity-30 hover:bg-slate-700 transition-colors"
            >
              →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

import { getTransferType, resolverReceptorPedido, calcularTipoReporte } from "@/lib/transferencias";

// ─── Tabla Transferencias ───────────────────────────────────────
function TablaTransferencias({
  transferencias,
  historial,
  sucursales,
  onEliminarTransferencia,
  onEditarTransferencia,
  onRemoverItem,
}: {
  transferencias: Transferencia[];
  historial: HistorialPedido[];
  sucursales: string[];
  onEliminarTransferencia: (id: number) => void;
  onEditarTransferencia: (id: number, datos: Partial<Transferencia>) => void;
  onRemoverItem: (pedidoId: number, transferenciaId: number) => void;
}) {
  const [despachandoId, setDespachandoId] = useState<number | null>(null);
  const [isPending, startTransition] = useTransition();
  
  return (
    <div className="space-y-3">
      {transferencias.map(t => {
        const pedidosDeTransferencia = historial.filter(p => p.transferencia_id === t.id);
        
        return (
          <div key={t.id} className="bg-slate-900 border border-slate-700 rounded-xl overflow-hidden">
            <div className="p-4 flex flex-wrap gap-4 items-center justify-between border-b border-slate-800 bg-slate-800/30">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">ID</p>
                  <p className="text-sm font-mono text-slate-200">TR-{t.id}</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">Destino</p>
                  <select
                    className="bg-slate-800 border border-slate-700 text-sm font-medium rounded px-2 py-0.5 text-slate-300 min-w-full sm:min-w-[120px] focus:ring-1 focus:ring-indigo-500 capitalize"
                    value={t.sucursal_destino || ""}
                    onChange={(e) => {
                      const newVal = e.target.value;
                      onEditarTransferencia(t.id, { sucursal_destino: newVal });
                      editarTransferencia(t.id, { sucursal_destino: newVal }).then(res => {
                        if (res.error) {
                          alert(res.error);
                          onEditarTransferencia(t.id, { sucursal_destino: t.sucursal_destino });
                        }
                      });
                    }}
                  >
                    <option value="">Seleccionar...</option>
                    {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">Tipo</p>
                  <p className="text-sm text-slate-400 font-medium">{getTransferType(t.sucursal_destino)}</p>
                </div>
                <div>
                  <p className="text-[10px] text-slate-500 font-bold uppercase tracking-wider mb-0.5">Repuestos</p>
                  <p className="text-sm text-slate-300 font-medium">{pedidosDeTransferencia.length}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    if (confirm("¿Estás seguro de eliminar esta transferencia? Los pedidos volverán a estar por despachar.")) {
                      onEliminarTransferencia(t.id);
                      eliminarTransferencia(t.id).then(res => {
                        if (res.error) alert(`Error al eliminar: ${res.error}`);
                      });
                    }
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded bg-red-500/10 text-red-500 hover:bg-red-500/20 transition-colors border border-red-500/20"
                >
                  Eliminar
                </button>
                <TransferenciaAcciones transferencia={t} hasError={pedidosDeTransferencia.some(p => t.sucursal_destino && !sedesIguales(p.tecnico_destino, t.sucursal_destino))} pedidos={pedidosDeTransferencia} onEditarTransferencia={onEditarTransferencia} />
              </div>
            </div>
            
            {/* Lista interna de pedidos abreviada */}
            <div className="p-3 bg-slate-900/50">
              {pedidosDeTransferencia.length === 0 ? (
                <p className="text-xs text-slate-500 italic">No hay repuestos en esta transferencia aún.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                  {pedidosDeTransferencia.map(p => {
                    const isError = t.sucursal_destino && !sedesIguales(p.tecnico_destino, t.sucursal_destino);
                    return (
                    <div key={p.id} className={`flex items-center justify-between border rounded p-2 transition-colors ${isError ? 'bg-red-500/10 border-red-500/50' : 'bg-slate-800 border-slate-700/50'}`}>
                      <div className="flex flex-col">
                        <span className="text-[11px] font-mono text-indigo-400">{p.repuestos?.codigo}</span>
                        <span className="text-[10px] text-slate-400 truncate max-w-[120px]" title={p.repuestos?.nombre || ""}>
                          {p.repuestos?.nombre}
                        </span>
                        {isError && <span className="text-[10px] text-red-400 font-bold mt-0.5">Destino incorrecto ({p.tecnico_destino})</span>}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-slate-300 bg-slate-700 px-1.5 py-0.5 rounded">
                          x{p.cantidad}
                        </span>
                        <button
                          title="Remover de la transferencia"
                          disabled={isPending}
                          onClick={() => {
                            onRemoverItem(p.id, t.id);
                            removerDeTransferencia([p.id]).then(res => {
                              if (res?.error) alert(res.error);
                            });
                          }}
                          className="text-red-400 hover:text-red-300 ml-1 p-0.5 rounded hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )})}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ModalPrevisualizacionCorreo({
  transferencia,
  bultos,
  empresa,
  ordenVenta,
  factura,
  codigoPDF,
  onClose,
  onConfirm
}: {
  transferencia: Transferencia;
  bultos: string;
  empresa: string;
  ordenVenta: string;
  factura: string;
  codigoPDF: string;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [isSending, setIsSending] = useState(false);
  const { to } = resolverReceptorPedido("Lima", transferencia.sucursal_destino, false);
  const destinatario = to;
  const identifier = codigoPDF || `TR-${transferencia.id}`;
  const asunto = `Envío a ${transferencia.sucursal_destino || 'Varias'} - ${identifier}`;
  const tipo = getTransferType(transferencia.sucursal_destino);
  const isNormal = tipo === "Transferencia";

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700/60 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h3 className="text-sm font-semibold text-slate-200">Previsualización de Correo</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          <div className="bg-slate-800/50 rounded-lg p-4 border border-slate-700/50 space-y-2 text-sm">
            <div className="flex gap-2">
              <span className="text-slate-500 font-semibold w-16">Para:</span>
              <span className="text-slate-300">{destinatario}</span>
            </div>
            <div className="flex gap-2">
              <span className="text-slate-500 font-semibold w-16">Asunto:</span>
              <span className="text-slate-300">{asunto}</span>
            </div>
          </div>
          
          <div className="bg-slate-950 rounded-lg p-5 border border-slate-800 text-sm text-slate-300 whitespace-pre-wrap font-sans">
            <p>Estimados,</p>
            <p className="mt-2">Se ha procedido con el despacho de la transferencia con destino a {transferencia.sucursal_destino || 'Varias'}.</p>
            
            <p className="mt-4 font-semibold text-slate-200">Detalles del Envío:</p>
            <ul className="list-disc pl-5 mt-2 space-y-1 text-slate-400">
              <li><strong>Empresa de Transportes:</strong> {empresa || "No especificado"}</li>
              <li><strong>Cantidad de Bultos:</strong> {bultos || "No especificado"}</li>
              {!isNormal && (
                <>
                  <li><strong>Número de Orden de Venta:</strong> {ordenVenta || "No especificado"}</li>
                  <li><strong>Código de Factura:</strong> {factura || "No especificado"}</li>
                </>
              )}
            </ul>
            
            <p className="mt-4 text-emerald-400 text-xs italic flex items-center gap-1.5">
              <Paperclip className="w-3.5 h-3.5" />
              Se ha adjuntado el documento PDF con el comprobante de despacho.
            </p>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-800 bg-slate-800/50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">
            Cancelar
          </button>
          <button 
            onClick={async () => {
              setIsSending(true);
              await onConfirm();
              setIsSending(false);
            }} 
            disabled={isSending}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Confirmar Despacho
          </button>
        </div>
      </div>
    </div>
  );
}

function ModalEditarTransferencia({
  transferencia,
  bultosInit,
  empresaInit,
  fechaEnvioInit,
  onClose,
  onSave
}: {
  transferencia: Transferencia;
  bultosInit: string;
  empresaInit: string;
  fechaEnvioInit: string;
  onClose: () => void;
  onSave: (datos: { bultos: string; empresa: string; fechaEnvio: string; codigo: string; orden: string; factura: string }) => Promise<void>;
}) {
  const [orden, setOrden] = useState(transferencia.orden_venta || "");
  const [factura, setFactura] = useState(transferencia.factura || "");
  const [bultos, setBultos] = useState(bultosInit);
  const [empresa, setEmpresa] = useState(empresaInit);
  const [fechaEnvio, setFechaEnvio] = useState(fechaEnvioInit || (transferencia.fecha_hora ? transferencia.fecha_hora.slice(0, 16) : ""));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const tipo = getTransferType(transferencia.sucursal_destino);
  const isNormal = tipo === "Transferencia";
  const prefix = isNormal ? "T050-" : "T021-";

  const [manualCodigo, setManualCodigo] = useState(() => {
    if (transferencia.codigo_transferencia?.startsWith(prefix)) {
      return transferencia.codigo_transferencia.slice(prefix.length);
    }
    return transferencia.codigo_transferencia || "";
  });

  const [pdfFile, setPdfFile] = useState<string | null>(transferencia.codigo_transferencia ? `${transferencia.codigo_transferencia}.pdf` : null);
  const fullCodigo = manualCodigo.trim() ? `${prefix}${manualCodigo.trim()}` : "";


  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-700/60 rounded-xl shadow-2xl overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex justify-between items-center bg-slate-800/50">
          <h3 className="text-sm font-semibold text-slate-200">Editar Datos de Despacho</h3>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-300 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-5 space-y-4">
          <div className="space-y-1">
             <label className="text-xs font-semibold text-slate-400">Código de Transferencia</label>
             <div className="flex gap-2">
                <div className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-400 font-mono flex items-center">
                  {prefix}
                </div>
                <input 
                  type="text" 
                  className="flex-1 bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500 font-mono" 
                  placeholder="Ej: 12345"
                  value={manualCodigo}
                  onChange={e => setManualCodigo(e.target.value)}
                />
             </div>
          </div>

          <div className="space-y-1">
             <label className="text-xs font-semibold text-slate-400">PDF de Transferencia</label>
             <div className="relative">
               <label className={`flex items-center justify-center gap-2 w-full py-2 bg-slate-800 border border-slate-700 border-dashed rounded-lg text-xs text-slate-300 transition-colors ${!manualCodigo.trim() ? 'opacity-50 cursor-not-allowed' : 'hover:bg-slate-700 cursor-pointer'}`}>
                 <FileUp className="w-4 h-4" />
                 {pdfFile ? "Reemplazar PDF" : "Subir archivo PDF"}
                 <input 
                   type="file" accept="application/pdf" className="hidden"
                   disabled={!manualCodigo.trim()}
                   onChange={async (e) => {
                     const file = e.target.files?.[0];
                     if (!file) return;
                     if (!manualCodigo.trim()) {
                       alert("Primero ingresa el código de transferencia.");
                       return;
                     }
                     setIsSubmitting(true);
                     // Subida vía endpoint con sesión (el bucket ya no acepta
                     // escrituras con la anon key del navegador).
                     try {
                       const fd = new FormData();
                       fd.append("file", file);
                       fd.append("codigo", fullCodigo);
                       const res = await fetch("/api/transferencias/upload-pdf", { method: "POST", body: fd });
                       const json = await res.json().catch(() => ({} as { error?: string; fileName?: string }));
                       if (!res.ok) alert("Error al subir PDF: " + (json.error ?? res.statusText));
                       else setPdfFile(json.fileName ?? `${fullCodigo}.pdf`);
                     } catch {
                       alert("Error al subir PDF: fallo de conexión.");
                     }
                     setIsSubmitting(false);
                   }}
                 />
               </label>
               {pdfFile && <div className="mt-2 text-xs text-emerald-400 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> PDF Adjunto: {pdfFile}</div>}
               {!manualCodigo.trim() && <p className="mt-1 text-[10px] text-slate-500">Ingresa el código antes de subir el PDF</p>}
             </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Orden de Venta</label>
              <input 
                type="text" 
                className={`w-full border rounded-lg p-2 text-xs focus:ring-1 focus:ring-indigo-500 transition-colors ${isNormal ? 'bg-slate-800/50 border-slate-700/50 text-slate-500 cursor-not-allowed' : 'bg-slate-800 border-slate-700 text-slate-200'}`}
                value={isNormal ? "No aplica" : orden} 
                onChange={e => setOrden(e.target.value)} 
                disabled={isNormal}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Factura</label>
              <input 
                type="text" 
                className={`w-full border rounded-lg p-2 text-xs focus:ring-1 focus:ring-indigo-500 transition-colors ${isNormal ? 'bg-slate-800/50 border-slate-700/50 text-slate-500 cursor-not-allowed' : 'bg-slate-800 border-slate-700 text-slate-200'}`}
                value={isNormal ? "No aplica" : factura} 
                onChange={e => setFactura(e.target.value)} 
                disabled={isNormal}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Empresa Transportes</label>
              <input type="text" className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" value={empresa} onChange={e => setEmpresa(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Cant. Bultos</label>
              <input type="text" className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" value={bultos} onChange={e => setBultos(e.target.value)} />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs text-slate-400">Fecha de Envío (Despacho)</label>
            <input type="datetime-local" className="w-full bg-slate-800 border border-slate-700 rounded-lg p-2 text-xs text-slate-200 focus:ring-1 focus:ring-indigo-500" value={fechaEnvio} onChange={e => setFechaEnvio(e.target.value)} />
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-800 bg-slate-800/50 flex justify-end gap-3">
          <button onClick={onClose} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-xs font-semibold text-slate-300 transition-colors">
            Cancelar
          </button>
          <button 
            disabled={isSubmitting}
            onClick={async () => {
              if (!manualCodigo.trim()) {
                alert("El código de transferencia es obligatorio.");
                return;
              }
              setIsSubmitting(true);
              await onSave({ bultos, empresa, fechaEnvio, codigo: fullCodigo, orden, factura });
              setIsSubmitting(false);
            }} 
            className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-50"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Guardar Cambios
          </button>
        </div>
      </div>
    </div>
  );
}

function TransferenciaAcciones({ transferencia, hasError, pedidos, onEditarTransferencia }: { transferencia: Transferencia, hasError?: boolean, pedidos?: HistorialPedido[], onEditarTransferencia?: (id: number, datos: Partial<Transferencia>) => void }) {
  const [showModalEditar, setShowModalEditar] = useState(false);
  const [showEmailPreview, setShowEmailPreview] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  
  // Variables en memoria para el correo y la fecha custom
  const [bultos, setBultos] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [fechaEnvio, setFechaEnvio] = useState("");

  const pdfUrl = transferencia.codigo_transferencia
    ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/transferencias_pdfs/${transferencia.codigo_transferencia}${transferencia.codigo_transferencia.endsWith('.pdf') ? '' : '.pdf'}`
    : null;

  return (
    <>
      <div className="flex items-center gap-3">
        {(transferencia.codigo_transferencia || transferencia.orden_venta || transferencia.factura) && (
          <div className="flex flex-col text-[10px] text-slate-400 bg-slate-800/50 px-2 py-1 rounded">
            {transferencia.codigo_transferencia && (
              <div className="flex items-center gap-1">
                <Paperclip className="w-2.5 h-2.5" />
                <a href={pdfUrl!} target="_blank" rel="noopener noreferrer" className="text-indigo-400 hover:underline truncate max-w-[80px]">
                  {transferencia.codigo_transferencia}
                </a>
              </div>
            )}
            {transferencia.orden_venta && <span>OV: {transferencia.orden_venta}</span>}
            {transferencia.factura && <span>Fac: {transferencia.factura}</span>}
          </div>
        )}
        <button
          onClick={() => setShowModalEditar(true)}
          className="p-1.5 rounded bg-blue-500/10 text-blue-400 hover:bg-blue-500/20 transition-colors border border-blue-500/20"
          title="Editar datos de transferencia"
        >
          <Edit className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => {
            if (hasError) {
              alert("No puedes despachar esta transferencia porque contiene repuestos con destino incorrecto. Corrige el destino o remueve el repuesto de la transferencia.");
              return;
            }
            if (!transferencia.sucursal_destino) {
              alert("Por favor selecciona una sucursal de destino antes de despachar.");
              return;
            }

            const tipo = getTransferType(transferencia.sucursal_destino);
            const isNormal = tipo === "Transferencia";
            
            const faltantes = [];
            if (!empresa.trim()) faltantes.push("Empresa de Transportes");
            if (!bultos.trim()) faltantes.push("Cant. Bultos");
            if (!fechaEnvio) faltantes.push("Fecha de Envío");
            if (!transferencia.codigo_transferencia) faltantes.push("PDF de Transferencia");
            
            // Factura y Orden de Venta ya no son obligatorias en el despacho inicial
            // if (!isNormal) {
            //   if (!transferencia.orden_venta?.trim()) faltantes.push("Orden de Venta");
            //   if (!transferencia.factura?.trim()) faltantes.push("Factura");
            // }

            if (faltantes.length > 0) {
              alert(`Para despachar, por favor completa los siguientes datos en el botón "Editar":\n\n- ${faltantes.join("\n- ")}`);
              return;
            }

            setShowEmailPreview(true);
          }}
          disabled={isSubmitting}
          className="px-4 py-1.5 text-xs font-semibold rounded bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20 transition-colors border border-emerald-500/20 flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          Despachar
        </button>
      </div>

      {showModalEditar && (
        <ModalEditarTransferencia
          transferencia={transferencia}
          bultosInit={bultos}
          empresaInit={empresa}
          fechaEnvioInit={fechaEnvio}
          onClose={() => setShowModalEditar(false)}
          onSave={async (datos) => {
            // Guardamos Bultos, Empresa y FechaEnvio en memoria
            setBultos(datos.bultos);
            setEmpresa(datos.empresa);
            setFechaEnvio(datos.fechaEnvio);
            // Guardamos Código (PDF), Orden y Factura en BD
            const res = await editarTransferencia(transferencia.id, {
              codigo_transferencia: datos.codigo,
              orden_venta: datos.orden,
              factura: datos.factura
            });
            if (res.error) {
              alert(res.error);
            } else {
              // Actualizar el estado local del padre para que el modal
              // muestre los valores correctos la próxima vez que se abra
              onEditarTransferencia?.(transferencia.id, {
                codigo_transferencia: datos.codigo || null,
                orden_venta: datos.orden || null,
                factura: datos.factura || null,
              });
              setShowModalEditar(false);
            }
          }}
        />
      )}

      {showEmailPreview && (
        <ModalPrevisualizacionCorreo
          transferencia={transferencia}
          bultos={bultos}
          empresa={empresa}
          ordenVenta={transferencia.orden_venta || ""}
          factura={transferencia.factura || ""}
          codigoPDF={transferencia.codigo_transferencia || ""}
          onClose={() => setShowEmailPreview(false)}
          onConfirm={async () => {
             setIsSubmitting(true);
             const fechaISO = fechaEnvio ? new Date(fechaEnvio).toISOString() : new Date().toISOString();
             const res = await despacharTransferencia(transferencia.id, {
                codigo_transferencia: transferencia.codigo_transferencia || "",
                orden_venta: transferencia.orden_venta || "",
                factura: transferencia.factura || ""
             }, fechaISO, {
                bultos,
                empresa,
                sucursal_destino: transferencia.sucursal_destino || ""
             });
             if (res.error) alert(res.error);
             setIsSubmitting(false);
             setShowEmailPreview(false);
          }}
        />
      )}
    </>
    );
  }

// ─── Botón de Export CSV ──────────────────────────────────────
function ExportBtn({
  filtro,
  ciudadUsuario,
  label,
}: {
  filtro: "todos" | "realizados" | "recibidos" | TipoReporte | "aprobaciones";
  ciudadUsuario: string;
  label: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<string | null>(null);

  function descargar() {
    startTransition(async () => {
      // @ts-ignore
      const { csv, error } = await exportarHistorialCSV(filtro, ciudadUsuario);
      if (error || !csv) {
        setFeedback(error ?? "Error desconocido");
        setTimeout(() => setFeedback(null), 3000);
        return;
      }
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `historial_${filtro}_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={descargar}
        disabled={isPending}
        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg
                   bg-slate-800 border border-slate-700 text-slate-400
                   hover:text-slate-200 hover:border-slate-500 transition-all
                   disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {isPending
          ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
          : <Download className="w-3.5 h-3.5" />
        }
        {label}
      </button>
      {feedback && (
        <p className="text-[11px] text-red-400">{feedback}</p>
      )}
    </div>
  );
}

// ─── Modal Completar Intercompany ─────────────────────────────
function ModalCompletarIntercompany({
  transferencia,
  onClose,
  onSave
}: {
  transferencia: Transferencia;
  onClose: () => void;
  onSave: (datos: { orden: string; factura: string }) => Promise<void>;
}) {
  const [orden, setOrden] = useState(transferencia.orden_venta || "");
  const [factura, setFactura] = useState(transferencia.factura || "");
  const [isSubmitting, setIsSubmitting] = useState(false);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-xl shadow-xl w-full max-w-sm overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-800 bg-slate-800/30 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-200">Completar Intercompany</h3>
            <p className="text-xs text-slate-400 mt-0.5">TR-{transferencia.id} - Destino: {transferencia.sucursal_destino}</p>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-white p-1 rounded-md hover:bg-slate-800 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 flex-1 overflow-y-auto space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Orden de Venta <span className="text-red-400">*</span></label>
            <input
              type="text"
              value={orden}
              onChange={e => setOrden(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
              placeholder="Ej: OV-12345"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Factura <span className="text-red-400">*</span></label>
            <input
              type="text"
              value={factura}
              onChange={e => setFactura(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
              placeholder="Ej: F001-000123"
            />
          </div>
        </div>
        <div className="p-4 border-t border-slate-800 bg-slate-800/30 flex justify-end gap-2">
          <button onClick={onClose} disabled={isSubmitting} className="px-4 py-2 text-sm font-medium text-slate-300 hover:text-white transition-colors disabled:opacity-50">Cancelar</button>
          <button
            onClick={async () => {
              if (!orden.trim() || !factura.trim()) {
                alert("Por favor, ingresa tanto la Orden de Venta como la Factura.");
                return;
              }
              setIsSubmitting(true);
              await onSave({ orden, factura });
              setIsSubmitting(false);
            }}
            disabled={isSubmitting}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors flex items-center gap-2 disabled:opacity-50"
          >
            {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            Procesar
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Tabla Historial de Transferencias ────────────────────────
import { completarTransferenciaIntercompany } from "@/app/(dashboard)/inventario/historial-actions";

function TablaHistorialTransferencias({
  transferencias
}: {
  transferencias: Transferencia[];
}) {
  const [pag, setPag] = useState(0);
  const POR_PAG = 10;
  
  const [modalIntercompanyTransfer, setModalIntercompanyTransfer] = useState<Transferencia | null>(null);

  // Solo transferencias enviadas
  const enviadas = transferencias.filter(t => t.estado === "Enviado").sort((a, b) => new Date(b.fecha_hora).getTime() - new Date(a.fecha_hora).getTime());
  
  const total = enviadas.length;
  const paginas = Math.ceil(total / POR_PAG);
  const dataMostrada = enviadas.slice(pag * POR_PAG, (pag + 1) * POR_PAG);

  if (total === 0) return null;

  return (
    <div className="bg-slate-800/30 border border-slate-700/50 rounded-xl overflow-hidden mt-8">
      <div className="p-4 border-b border-slate-700/50 flex items-center justify-between">
        <h3 className="text-sm font-bold text-slate-200 flex items-center gap-2">
          <Database className="w-4 h-4 text-slate-400" />
          Historial de Transferencias
        </h3>
        <span className="text-xs font-semibold text-slate-400 bg-slate-800 px-2.5 py-1 rounded-full">{total} registros</span>
      </div>
      
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm text-slate-300">
          <thead className="text-xs text-slate-400 uppercase bg-slate-900/50 border-b border-slate-700">
            <tr>
              <th className="px-4 py-3 font-semibold">Código</th>
              <th className="px-4 py-3 font-semibold">Fecha Envío</th>
              <th className="px-4 py-3 font-semibold">Destino</th>
              <th className="px-4 py-3 font-semibold">Tipo</th>
              <th className="px-4 py-3 font-semibold">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {dataMostrada.map(t => {
              const tipo = getTransferType(t.sucursal_destino);
              const isIntercompany = tipo === "Intercompany";
              const faltaDocs = isIntercompany && (!t.factura || !t.orden_venta);
              
              return (
                <tr key={t.id} className="hover:bg-slate-800/30 transition-colors">
                  <td className="px-4 py-3 font-mono text-indigo-400">{t.codigo_transferencia || `TR-${t.id}`}</td>
                  <td className="px-4 py-3">
                    {new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short" }).format(new Date(t.fecha_hora))}
                  </td>
                  <td className="px-4 py-3 capitalize">{t.sucursal_destino}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${isIntercompany ? 'bg-amber-500/10 text-amber-500' : 'bg-blue-500/10 text-blue-400'}`}>
                      {tipo}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {faltaDocs ? (
                      <button
                        onClick={() => setModalIntercompanyTransfer(t)}
                        className="px-3 py-1.5 text-[11px] font-bold rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                      >
                        Realizar inter company
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500 italic">Completada</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      
      {paginas > 1 && (
        <div className="flex items-center justify-between p-3 border-t border-slate-700/50 text-xs text-slate-500 bg-slate-900/30">
          <span>Mostrando {pag * POR_PAG + 1}–{Math.min((pag + 1) * POR_PAG, total)} de {total}</span>
          <div className="flex gap-1">
            <button onClick={() => setPag((p) => Math.max(0, p - 1))} disabled={pag === 0} className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 disabled:opacity-30 hover:bg-slate-700">←</button>
            <button onClick={() => setPag((p) => Math.min(paginas - 1, p + 1))} disabled={pag >= paginas - 1} className="px-2 py-1 rounded-md bg-slate-800 border border-slate-700 disabled:opacity-30 hover:bg-slate-700">→</button>
          </div>
        </div>
      )}

      {modalIntercompanyTransfer && (
        <ModalCompletarIntercompany
          transferencia={modalIntercompanyTransfer}
          onClose={() => setModalIntercompanyTransfer(null)}
          onSave={async (datos) => {
             const res = await completarTransferenciaIntercompany(
               modalIntercompanyTransfer.id, 
               { orden_venta: datos.orden, factura: datos.factura },
               { 
                 sucursal_destino: modalIntercompanyTransfer.sucursal_destino || "", 
                 codigo_transferencia: modalIntercompanyTransfer.codigo_transferencia || "",
                 ultimo_message_id: modalIntercompanyTransfer.ultimo_message_id || null
               }
             );
             if (res.error) alert(res.error);
             else setModalIntercompanyTransfer(null);
          }}
        />
      )}
    </div>
  );
}

// ─── Vista Admin ──────────────────────────────────────────────
function VistaAdmin({
  historial,
  casosReposicion,
  transferencias,
  ciudadUsuario,
  sucursales,
  mapaDuplicados,
  onDuplicateClick,
  onActualizarEstado,
  onEditarPedido,
  onCrearCasoReposicion,
  onEditarCasoReposicion,
  onEliminarCasoReposicion,
  onFechasUpdated,
  onCrearTransferencia,
  onEliminarTransferencia,
  onEditarTransferencia,
  onAsignarItems,
  onRemoverItem,
  onAgregarRepuestoACaso,
  onAsociarItemsACaso,
  tiposEquipo,
  catalogo,
  tabType,
}: {
  historial: HistorialPedido[];
  casosReposicion: CasoReposicion[];
  transferencias: Transferencia[];
  ciudadUsuario: string;
  sucursales: string[];
  mapaDuplicados: MapaDuplicadosType;
  onDuplicateClick: (id: number) => void;
  onActualizarEstado: (id: number, estado: EstadoPedido, extraData?: any) => Promise<void>;
  onEditarPedido: (pedido: HistorialPedido) => void;
  onCrearCasoReposicion: (datos: any) => Promise<void>;
  onEditarCasoReposicion: (id: number, datos: any) => Promise<void>;
  onEliminarCasoReposicion: (id: number) => Promise<void>;
  onFechasUpdated: (id: number, fechas: Partial<HistorialPedido>) => void;
  onCrearTransferencia: () => void;
  onEliminarTransferencia: (id: number) => void;
  onEditarTransferencia: (id: number, datos: Partial<Transferencia>) => void;
  onAsignarItems: (pedidoIds: number[], transferenciaId: number) => Promise<{ error: string | null }>;
  onRemoverItem: (pedidoId: number, transferenciaId: number) => void;
  onAgregarRepuestoACaso: (casoId: number, datos: any) => Promise<void>;
  onAsociarItemsACaso: (pedidoIds: number[], casoId: number, isTest: boolean) => Promise<{ error: string | null }>;
  tiposEquipo: string[];
  catalogo?: import("@/types/database.types").RepuestoConStock[];
  tabType: "envios" | "historial";
}) {
  const tabs: { id: TipoReporte | "aprobaciones"; label: string; icon: React.ReactNode }[] = tabType === "historial" ? [
    { id: "Abastecimiento", label: "Abastecimiento",   icon: <Package className="w-3.5 h-3.5" /> },
    { id: "Reposición",    label: "Reposiciones",      icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
    { id: "Envío Interno", label: "Envíos Internos",   icon: <Truck className="w-3.5 h-3.5" /> },
  ] : [
    { id: "aprobaciones",  label: "Aprobaciones",     icon: <CheckCircle2 className="w-3.5 h-3.5" /> },
    { id: "Abastecimiento", label: "Abastecimiento",   icon: <Package className="w-3.5 h-3.5" /> },
    { id: "Reposición",    label: "Reposiciones",      icon: <ArrowLeftRight className="w-3.5 h-3.5" /> },
    { id: "Envío Interno", label: "Envíos Internos",   icon: <Truck className="w-3.5 h-3.5" /> },
  ];
  const [activeTab, setActiveTab] = useState<TipoReporte | "aprobaciones">(tabType === "historial" ? "Abastecimiento" : "aprobaciones");

  // Handlers para el Modal de Caso Reposición
  const [showModalCaso, setShowModalCaso] = useState(false);
  const [casoToEdit, setCasoToEdit] = useState<CasoReposicion | null>(null);

  // Handlers para Modal Agregar Repuesto
  const [showModalAddRepuesto, setShowModalAddRepuesto] = useState(false);
  const [casoIdForRepuesto, setCasoIdForRepuesto] = useState<number | null>(null);

  // Handler para Modal Subir Casos Masivos
  const [showModalSubirCasos, setShowModalSubirCasos] = useState(false);

  const handleSaveCaso = async (id: number | null, datos: any) => {
    if (id) {
       await onEditarCasoReposicion(id, datos);
    } else {
       await onCrearCasoReposicion(datos);
    }
  };

  // Estado para Transferencias (Abastecimiento)
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [selectedTransferenciaId, setSelectedTransferenciaId] = useState<string>("");
  const [selectedCasoId, setSelectedCasoId] = useState<string>("");
  const [isAbasteciendo, setIsAbasteciendo] = useState(false);

  // Estado para selección de ítems en Reposición
  const [selectedReposicionIds, setSelectedReposicionIds] = useState<number[]>([]);
  const [isAsociando, setIsAsociando] = useState(false);

  const handleToggleReposicion = (id: number) =>
    setSelectedReposicionIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);

  const handleSelectAllReposicion = (ids: number[], isSelected: boolean) =>
    setSelectedReposicionIds(prev =>
      isSelected
        ? [...prev, ...ids.filter(id => !prev.includes(id))]
        : prev.filter(id => !ids.includes(id))
    );

  const handleExcelUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsAbasteciendo(true);
    try {
      const ExcelJS = await getExcelJS();
      const workbook = new ExcelJS.Workbook();
      const buffer = await file.arrayBuffer();
      await workbook.xlsx.load(buffer);
      const worksheet = workbook.worksheets[0];

      const itemsToImport: { codigo: string; sucursal: string; cantidad: number }[] = [];
      const branchHeaders: { col: number; name: string }[] = [];

      // Leer cabeceras (Fila 1)
      const firstRow = worksheet.getRow(1);
      firstRow.eachCell((cell, colNumber) => {
        const val = cell.text?.trim();
        if (colNumber > 1 && val && SUCURSAL_CODES[val]) {
          branchHeaders.push({ col: colNumber, name: SUCURSAL_CODES[val] });
        }
      });

      if (branchHeaders.length === 0) {
        alert("No se encontraron cabeceras de sucursal válidas (DJCST.01, DICST.01, etc.)");
        setIsAbasteciendo(false);
        return;
      }

      // Leer datos (Fila 2 en adelante)
      worksheet.eachRow((row, rowNumber) => {
        if (rowNumber === 1) return;
        const codigo = row.getCell(1).text?.trim();
        if (!codigo) return;

        branchHeaders.forEach(header => {
          const qty = Number(row.getCell(header.col).value);
          if (qty > 0) {
            itemsToImport.push({
              codigo,
              sucursal: header.name,
              cantidad: qty
            });
          }
        });
      });

      if (itemsToImport.length === 0) {
        alert("No se encontraron datos válidos para importar.");
        setIsAbasteciendo(false);
        return;
      }

      if (confirm(`Se han encontrado ${itemsToImport.length} registros. ¿Desea proceder con la importación?`)) {
        const res = await importarAbastecimientoMasivo(itemsToImport);
        if (res.error) alert(res.error);
        else alert(`✅ Importación exitosa: ${res.importados} registros creados.`);
      }
    } catch (err) {
      console.error(err);
      alert("Error al procesar el archivo Excel.");
    } finally {
      setIsAbasteciendo(false);
      if (e.target) e.target.value = ""; // Reset input
    }
  };

  // ─── Descargar plantilla Excel para importación ───────────────
  const handleDescargarPlantilla = async () => {
    const ExcelJS = await getExcelJS();
    const workbook = new ExcelJS.Workbook();
    const ws = workbook.addWorksheet("Plantilla Abastecimiento");

    // Cabeceras
    const headers = ["Código", "DJCST.01", "DICST.01", "DJABT.01", "DJCM.001", "DJAPU.01", "DJJST.01", "DHUST.01", "DYUST-01", "DSTPI.01"];
    const headerRow = ws.addRow(headers);

    // Estilo de cabeceras
    headerRow.eachCell((cell, colIdx) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: colIdx === 1 ? "FF1E3A5F" : "FF2D4A7A" }
      };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = {
        top: { style: "thin", color: { argb: "FF4A6FA5" } },
        bottom: { style: "thin", color: { argb: "FF4A6FA5" } },
        left: { style: "thin", color: { argb: "FF4A6FA5" } },
        right: { style: "thin", color: { argb: "FF4A6FA5" } }
      };
    });

    // Anchos de columna
    ws.getColumn(1).width = 28; // Código
    for (let i = 2; i <= headers.length; i++) {
      ws.getColumn(i).width = 14;
    }
    ws.getRow(1).height = 22;

    // Fila de ejemplo con comentario
    const exampleRow = ws.addRow(["YC.JG.ZS005016.03", 2, 0, 1, 0, 0, 3, 0, 0, 1]);
    exampleRow.eachCell((cell, colIdx) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: colIdx === 1 ? "FFF0F4FF" : "FFF8F9FF" }
      };
      cell.font = { size: 10, color: { argb: colIdx === 1 ? "FF1A3560" : "FF374151" } };
      cell.alignment = { horizontal: colIdx === 1 ? "left" : "center" };
    });

    // Segunda fila de ejemplo vacía para guiar
    const emptyRow = ws.addRow(["", "", "", "", "", "", "", "", "", ""]);
    emptyRow.eachCell((cell) => {
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFAFA" } };
    });

    // Nota al pie
    const noteRow = ws.addRow([
      "⚠ INSTRUCCIONES: Columna A = Código exacto del repuesto. Columnas B-J = Cantidad a enviar por sucursal (0 = no enviar). Deje en 0 las que no aplican."
    ]);
    ws.mergeCells(`A${noteRow.number}:J${noteRow.number}`);
    noteRow.getCell(1).font = { italic: true, size: 9, color: { argb: "FF6B7280" } };
    noteRow.getCell(1).alignment = { wrapText: true };
    ws.getRow(noteRow.number).height = 30;

    // Segunda nota con mapeo de sucursales
    const mapRow = ws.addRow([
      "📍 SUCURSALES: DJCST.01=Chiclayo | DICST.01=Ica | DJABT.01=Bellavista | DJCM.001=Nueva Cajamarca | DJAPU.01=Pucallpa | DJJST.01=Jaen | DHUST.01=Huanuco | DYUST-01=Yurimaguas | DSTPI.01=Piura"
    ]);
    ws.mergeCells(`A${mapRow.number}:J${mapRow.number}`);
    mapRow.getCell(1).font = { italic: true, size: 9, color: { argb: "FF374151" } };
    mapRow.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2FF" } };
    mapRow.getCell(1).alignment = { wrapText: true };
    ws.getRow(mapRow.number).height = 30;

    // Generar y descargar
    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "plantilla_abastecimiento.xlsx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleToggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleSelectAll = (ids: number[], isSelected: boolean) => {
    if (isSelected) {
      setSelectedIds((prev) => {
        const toAdd = ids.filter((id) => !prev.includes(id));
        return [...prev, ...toAdd];
      });
    } else {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    }
  };

  const [filtroSucursal, setFiltroSucursal] = useState<string>("Todas");
  const [filtroTipoPedido, setFiltroTipoPedido] = useState<string>("Todos");
  const [ordenAbast, setOrdenAbast] = useState<string>("Fecha");

  // Estados para pestaña Aprobaciones
  const [filtroSucursalAprob, setFiltroSucursalAprob] = useState<string>("Todas");
  const [filtroGarantia, setFiltroGarantia] = useState<string>("Todas");
  const [ordenAprob, setOrdenAprob] = useState<string>("Fecha");

  const pedidosAprobaciones = React.useMemo(() => {
    let filtered = historial.filter(p => p.estado === "Pendiente");

    if (filtroSucursalAprob !== "Todas") {
      filtered = filtered.filter(p => sedesIguales(p.tecnico_destino, filtroSucursalAprob));
    }

    if (filtroGarantia !== "Todas") {
      filtered = filtered.filter(p => {
        const isVenta = p.numero_caso === "0000" || p.numero_caso?.toLowerCase() === "venta";
        if (filtroGarantia === "Sin garantía") return isVenta;
        if (filtroGarantia === "Con garantía") return !isVenta;
        return true;
      });
    }

    return filtered.sort((a, b) => {
      if (ordenAprob === "Código") {
        const codA = a.repuestos?.codigo || "";
        const codB = b.repuestos?.codigo || "";
        return codA.localeCompare(codB);
      } else {
        const dateA = new Date(a.fecha_pedido).getTime();
        const dateB = new Date(b.fecha_pedido).getTime();
        if (dateA !== dateB) return dateA - dateB;
        return a.id - b.id;
      }
    });
  }, [historial, filtroSucursalAprob, filtroGarantia, ordenAprob]);

  const historialFiltrado = React.useMemo(() => {
    if (activeTab !== "Abastecimiento") return historial;

    let filtered = [...historial];

    // Filtro por sucursal destino
    if (filtroSucursal !== "Todas") {
      filtered = filtered.filter(p => sedesIguales(p.tecnico_destino, filtroSucursal));
    }

    // Filtro por tipo de pedido (basado en numero_caso)
    if (filtroTipoPedido !== "Todos") {
      filtered = filtered.filter(p => {
        if (filtroTipoPedido === "Venta") return p.numero_caso === "0000";
        if (filtroTipoPedido === "Importación") return p.numero_caso === "0001";
        if (filtroTipoPedido === "Garantía") return p.numero_caso !== "0000" && p.numero_caso !== "0001";
        return true;
      });
    }

    // Ordenamiento
    filtered.sort((a, b) => {
      if (ordenAbast === "Código") {
        const codA = a.repuestos?.codigo || "";
        const codB = b.repuestos?.codigo || "";
        return codA.localeCompare(codB);
      } else {
        const dateA = new Date(a.fecha_pedido).getTime();
        const dateB = new Date(b.fecha_pedido).getTime();
        if (dateA !== dateB) return dateA - dateB;
        return a.id - b.id;
      }
    });

    return filtered;
  }, [historial, activeTab, filtroSucursal, filtroTipoPedido, ordenAbast]);

  // A petición del usuario, el filtro de sucursal NO debe aplicar a las transferencias
  const transferenciasFiltradas = transferencias;

  const transferenciasPendientes = transferenciasFiltradas.filter(t => t.estado === "Pendiente");

  return (
    <div className="space-y-4">

      {/* Tabs Menu */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 border-b border-slate-800 w-full mb-1 overflow-x-auto">
          {tabs.map((t) => {
            // El badge debe contar EXACTAMENTE lo que se muestra en la sección
            // activa: en "historial" los estados terminales (incl. Rechazado y,
            // para Reposición, Devuelto); en "envios" lo que está en curso
            // (Aprobado/Enviado/Recibido). Antes usaba un filtro fijo que ignoraba
            // el tabType (excluía Rechazado siempre y contaba terminales en envíos),
            // por lo que el número no coincidía con las filas mostradas.
            const esTerminalAdmin = (e: string) =>
              e === "Finalizado" || e === "Rechazado" || e === "Devuelto";
            const count = t.id === "aprobaciones"
               ? historial.filter(p => p.estado === "Pendiente").length
               : historial.filter(p => {
                   if (p.tipo_reporte.toLowerCase() !== t.id.toLowerCase()) return false;
                   return tabType === "historial"
                     ? esTerminalAdmin(p.estado)
                     : (p.estado === "Aprobado" || p.estado === "Enviado" || p.estado === "Recibido");
                 }).length;

            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-1.5 px-4 py-2 text-xs font-semibold transition-all border-b-2 -mb-px shrink-0 whitespace-nowrap
                  ${activeTab === t.id
                    ? "border-indigo-500 text-indigo-300 bg-indigo-500/10"
                    : "border-transparent text-slate-500 hover:text-slate-300 hover:bg-slate-800/50"}`}
              >
                {t.icon}
                {t.label}
                <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] ${activeTab === t.id ? "bg-indigo-500/20 text-indigo-300" : "bg-slate-800 text-slate-500"}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
        <div className="flex justify-end w-full -mt-2 mb-2">
          <ExportBtn filtro={activeTab} ciudadUsuario={ciudadUsuario} label="Exportar CSV" />
        </div>
      </div>

      {/* Renderizado de tablas */}
      {activeTab === "aprobaciones" ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label className="text-xs font-semibold text-slate-400">Sucursal:</label>
              <select
                value={filtroSucursalAprob}
                onChange={(e) => setFiltroSucursalAprob(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-slate-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Todas">Todas</option>
                {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label className="text-xs font-semibold text-slate-400">Garantía:</label>
              <select
                value={filtroGarantia}
                onChange={(e) => setFiltroGarantia(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-slate-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Todas">Todas</option>
                <option value="Con garantía">Con garantía</option>
                <option value="Sin garantía">Sin garantía</option>
              </select>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <label className="text-xs font-semibold text-slate-400">Ordenar por:</label>
              <select
                value={ordenAprob}
                onChange={(e) => setOrdenAprob(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-indigo-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Fecha">Fecha</option>
                <option value="Código">Código</option>
              </select>
            </div>
          </div>
          <TablaPedidos
            pedidos={pedidosAprobaciones}
            isAdmin
            onActualizarEstado={onActualizarEstado}
            onEditarPedido={onEditarPedido}
            onFechasUpdated={onFechasUpdated}
          />
        </div>
      ) : activeTab === "Abastecimiento" ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 sm:gap-4 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label className="text-xs font-semibold text-slate-400">Sucursal:</label>
              <select
                value={filtroSucursal}
                onChange={(e) => setFiltroSucursal(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-slate-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Todas">Todas</option>
                {sucursales.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label className="text-xs font-semibold text-slate-400">Tipo:</label>
              <select
                value={filtroTipoPedido}
                onChange={(e) => setFiltroTipoPedido(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-slate-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Todos">Todos</option>
                <option value="Garantía">Garantía</option>
                <option value="Venta">Venta</option>
                <option value="Importación">Importación</option>
              </select>
            </div>
            <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
              <label className="text-xs font-semibold text-slate-400">Ordenar por:</label>
              <select
                value={ordenAbast}
                onChange={(e) => setOrdenAbast(e.target.value)}
                className="flex-1 sm:flex-none bg-slate-800 border border-slate-700 text-xs font-semibold rounded-lg px-3 py-1.5 text-indigo-300 focus:ring-1 focus:ring-indigo-500"
              >
                <option value="Fecha">Fecha</option>
                <option value="Código">Código</option>
              </select>
            </div>
          </div>
          {/* TABLA 1: PEDIDOS POR DESPACHAR (Abastecimiento) */}
          {tabType === "envios" && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs uppercase text-slate-400 font-bold tracking-wider flex items-center gap-2">
                   <span className="w-2 h-2 rounded-full bg-indigo-500"></span> Repuestos por despachar
                </h3>
              </div>

              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 mb-4 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  <select
                    className="bg-slate-800 border border-slate-700 text-sm rounded-lg px-3 py-2 text-slate-300 w-full sm:min-w-[200px]"
                    value={selectedTransferenciaId}
                    onChange={(e) => setSelectedTransferenciaId(e.target.value)}
                  >
                    <option value="">Seleccionar transferencia...</option>
                    {transferenciasPendientes.map(t => (
                      <option key={t.id} value={t.id}>
                        TR-{t.id} - Destino: {t.sucursal_destino || "No asig."}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={async () => {
                      if (!selectedTransferenciaId) return alert("Selecciona una transferencia.");
                      if (selectedIds.length === 0) return alert("Selecciona repuestos.");
                      setIsAbasteciendo(true);
                      const res = await onAsignarItems(selectedIds, Number(selectedTransferenciaId));
                      if (res.error) alert(res.error);
                      else setSelectedIds([]);
                      setIsAbasteciendo(false);
                    }}
                    disabled={isAbasteciendo || selectedIds.length === 0 || !selectedTransferenciaId}
                    className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    {isAbasteciendo ? "Asignando..." : "Asignar seleccionados"}
                  </button>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto sm:ml-auto">
                  <button
                    onClick={handleDescargarPlantilla}
                    className="flex items-center justify-center gap-2 w-full sm:w-auto bg-slate-700/60 text-slate-300 hover:bg-slate-700 border border-slate-600/50 px-3 py-2 rounded-lg text-sm font-semibold transition-colors"
                    title="Descargar la plantilla Excel con el formato correcto para importación"
                  >
                    <Download className="w-4 h-4 text-emerald-400" />
                    Descargar Plantilla
                  </button>
                  <button
                    onClick={() => document.getElementById("import-excel")?.click()}
                    disabled={isAbasteciendo}
                    className="flex items-center justify-center gap-2 w-full sm:w-auto bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600/30 border border-indigo-500/30 px-3 py-2 rounded-lg text-sm font-semibold transition-colors"
                  >
                    {isAbasteciendo ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                    Agregar abastecimiento por importación
                  </button>
                  <input
                    id="import-excel"
                    type="file"
                    accept=".xlsx, .xls"
                    className="hidden"
                    onChange={handleExcelUpload}
                  />
                  <button
                    onClick={() => onCrearTransferencia()}
                    className="flex items-center justify-center gap-2 w-full sm:w-auto bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 border border-emerald-500/30 px-3 py-2 rounded-lg text-sm font-semibold transition-colors"
                  >
                    + Nueva Transferencia Vacía
                  </button>
                </div>
              </div>

              <TablaPedidos 
                pedidos={historialFiltrado.filter(p => p.tipo_reporte.toLowerCase() === "abastecimiento" && p.estado === "Aprobado" && p.transferencia_id == null)}
                isAdmin
                ocultarTipo={true}
                isReposicion={false}
                isPedidosActuales={true}
                selectable={true}
                selectedIds={selectedIds}
                onToggleSelect={handleToggleSelect}
                onSelectAll={handleSelectAll}
                isAbastecimiento={true}
                onActualizarEstado={onActualizarEstado}
                onEditarPedido={onEditarPedido}
                onFechasUpdated={onFechasUpdated}
              />
            </div>
          )}

          {/* TABLA TRANSFERENCIAS EN CURSO */}
          {tabType === "envios" && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                 <span className="w-2 h-2 rounded-full bg-amber-500"></span> Transferencias en Curso
              </h3>
              {transferenciasPendientes.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-slate-600 bg-slate-800/20 rounded-xl border border-slate-700/50">
                  <Package className="w-8 h-8 mb-2 opacity-30" />
                  <p className="text-xs">No hay transferencias pendientes.</p>
                </div>
              ) : (
                <TablaTransferencias
                  transferencias={transferenciasPendientes}
                  historial={historialFiltrado}
                  sucursales={sucursales}
                  onEliminarTransferencia={onEliminarTransferencia}
                  onEditarTransferencia={onEditarTransferencia}
                  onRemoverItem={onRemoverItem}
                />
              )}
            </div>
          )}

          {/* TABLA: ENVÍOS EN TRÁNSITO / HISTORIAL */}
          <div>
            <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
               <span className="w-2 h-2 rounded-full bg-emerald-500"></span> {tabType === "historial" ? "Registros Finalizados" : "Envíos en Tránsito (Enviado / Recibido)"}
            </h3>
            <TablaPedidos 
              pedidos={historialFiltrado.filter(p => p.tipo_reporte.toLowerCase() === "abastecimiento" && (tabType === "historial" ? (p.estado === "Finalizado" || p.estado === "Rechazado") : (p.estado === "Enviado" || p.estado === "Recibido")))}
              isAdmin
              ocultarTipo={true}
              isReposicion={false}
              isPedidosActuales={false}
              isAbastecimiento={true}
              onActualizarEstado={onActualizarEstado}
              onEditarPedido={onEditarPedido}
              onFechasUpdated={onFechasUpdated}
            />
          </div>

          {/* HISTORIAL DE TRANSFERENCIAS */}
          {tabType === "envios" && (
            <TablaHistorialTransferencias transferencias={transferencias} />
          )}
        </div>
      ) : (
        <div className="space-y-8">
          {/* TABLA 1: PEDIDOS ACTUALES (Repuestos por despachar) — Reposición / Envío Interno */}
          {tabType === "envios" && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs uppercase text-slate-400 font-bold tracking-wider flex items-center gap-2">
                   <span className="w-2 h-2 rounded-full bg-indigo-500"></span> Repuestos por despachar
                </h3>
              </div>

            {activeTab === "Reposición" && (
              <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 mb-4 p-3 bg-slate-800/40 border border-slate-700/50 rounded-xl">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
                  <select
                    className="bg-slate-800 border border-slate-700 text-sm rounded-lg px-3 py-2 text-slate-300 w-full sm:min-w-[200px] focus:ring-2 focus:ring-indigo-500/50 transition-all outline-none"
                    value={selectedCasoId}
                    onChange={(e) => { setSelectedCasoId(e.target.value); setSelectedReposicionIds([]); }}
                  >
                    <option value="">Seleccionar caso de reposición...</option>
                    {casosReposicion.map(c => (
                      <option key={c.id} value={c.id}>
                        {c.codigo_caso} - {c.tipo_equipo || "S/M"} ({c.ubicacion})
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={async () => {
                      if (!selectedCasoId) return alert("Selecciona un caso de reposición.");
                      if (selectedReposicionIds.length === 0) return alert("Selecciona al menos un ítem.");
                      setIsAsociando(true);
                      const primeraItem = historialFiltrado.find(p => selectedReposicionIds.includes(p.id));
                      const isTest = primeraItem?.is_test ?? false;
                      const res = await onAsociarItemsACaso(selectedReposicionIds, Number(selectedCasoId), isTest);
                      if (res.error) alert(res.error);
                      else setSelectedReposicionIds([]);
                      setIsAsociando(false);
                    }}
                    disabled={isAsociando || selectedReposicionIds.length === 0 || !selectedCasoId}
                    className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    {isAsociando ? "Asociando..." : `Asociar ítems${selectedReposicionIds.length > 0 ? ` (${selectedReposicionIds.length})` : ""}`}
                  </button>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-400">
                  <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></div>
                  Marca ítems y selecciona un caso para asociarlos.
                </div>
              </div>
            )}

            <TablaPedidos
              pedidos={historialFiltrado.filter(p =>
                p.tipo_reporte.toLowerCase() === activeTab.toLowerCase() &&
                p.estado === "Aprobado" &&
                (activeTab !== "Reposición" || !p.caso_reposicion_id)
              )}
              isAdmin
              ocultarTipo={true}
              isReposicion={activeTab === "Reposición"}
              isPedidosActuales={true}
              selectedCasoId={selectedCasoId}
              selectable={activeTab === "Reposición"}
              selectedIds={activeTab === "Reposición" ? selectedReposicionIds : []}
              onToggleSelect={activeTab === "Reposición" ? handleToggleReposicion : () => {}}
              onSelectAll={activeTab === "Reposición" ? handleSelectAllReposicion : undefined}
              isAbastecimiento={false}
              onActualizarEstado={async (id, estado) => {
                if (estado === "Enviado" && activeTab === "Reposición" && selectedCasoId) {
                   const pedido = historial.find(p => p.id === id);
                   if (pedido && !pedido.caso_reposicion_id) {
                      await onActualizarEstado(id, estado, { caso_reposicion_id: Number(selectedCasoId) });
                      return;
                   }
                }
                await onActualizarEstado(id, estado);
              }}
              onEditarPedido={onEditarPedido}
              onFechasUpdated={onFechasUpdated}
            />
            </div>
          )}

          {/* TABLA 2: CASOS DE REPOSICION */}
          {tabType === "envios" && activeTab === "Reposición" && (
            <div>
              <TablaCasosReposicion
                 casos={casosReposicion}
                 repuestosTotales={historialFiltrado}
                 sucursales={sucursales}
                 tiposEquipo={tiposEquipo}
                 onCreate={() => { setCasoToEdit(null); setShowModalCaso(true); }}
                 onSubirCasos={() => setShowModalSubirCasos(true)}
                 onEdit={(caso) => { setCasoToEdit(caso); setShowModalCaso(true); }}
                 onAddRepuesto={(casoId) => {
                   setCasoIdForRepuesto(casoId);
                   setShowModalAddRepuesto(true);
                 }}
                 onEditPedido={onEditarPedido}
              />
            </div>
          )}

          {/* TABLA 3: HISTORIAL DE PEDIDOS */}
          <div>
            <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
               <span className="w-2 h-2 rounded-full bg-emerald-500"></span> {tabType === "historial" ? (activeTab === "Reposición" ? "Registros Devueltos / Finalizados / Rechazados" : "Registros Finalizados") : "Envíos en Tránsito (Enviado / Recibido)"}
            </h3>
            <TablaPedidos
              pedidos={historialFiltrado.filter(p => {
                if (p.tipo_reporte.toLowerCase() !== activeTab.toLowerCase()) return false;
                if (tabType === "historial") {
                  // Incluye "Finalizado" para Reposición: una Reposición que el técnico
                  // confirma como recibida queda Finalizada y antes no aparecía en ninguna tabla.
                  if (p.tipo_reporte === "Reposición") return p.estado === "Devuelto" || p.estado === "Finalizado" || p.estado === "Rechazado";
                  return p.estado === "Finalizado" || p.estado === "Rechazado";
                }
                return p.estado === "Enviado" || p.estado === "Recibido";
              })}
              isAdmin
              ocultarTipo={true}
              isReposicion={activeTab === "Reposición"}
              isPedidosActuales={false}
              isAbastecimiento={false}
              onActualizarEstado={onActualizarEstado}
              onEditarPedido={onEditarPedido}
              onFechasUpdated={onFechasUpdated}
            />
          </div>
        </div>
      )}

      {/* Modal Casos Reposicion */}
      {showModalCaso && (
         <ModalCasoReposicion
            casoToEdit={casoToEdit}
            sucursales={sucursales}
            tiposEquipo={tiposEquipo}
            onClose={() => setShowModalCaso(false)}
            onSave={handleSaveCaso}
            onDelete={onEliminarCasoReposicion}
         />
      )}

      {/* Modal Añadir Repuesto */}
      {showModalAddRepuesto && casoIdForRepuesto !== null && catalogo && (
         <ModalAgregarRepuesto
            casoId={casoIdForRepuesto}
            catalogo={catalogo}
            sucursales={sucursales}
            onClose={() => {
              setShowModalAddRepuesto(false);
              setCasoIdForRepuesto(null);
            }}
            onSave={onAgregarRepuestoACaso}
         />
      )}

      {/* Modal Subir Casos Masivos */}
      {showModalSubirCasos && (
         <ModalSubirCasosReposicion
            sucursales={sucursales ?? []}
            tiposEquipo={tiposEquipo}
            onClose={() => setShowModalSubirCasos(false)}
            onImportado={() => setShowModalSubirCasos(false)}
         />
      )}
    </div>
  );
}

// ─── Vista Técnico ────────────────────────────────────────────
function VistaTecnico({
  historial,
  ciudadUsuario,
  sedesUsuario,
  mapaDuplicados,
  onDuplicateClick,
  onActualizarEstadoTecnico,
  tabType,
}: {
  historial: HistorialPedido[];
  ciudadUsuario: string;
  /** TODAS las sedes del técnico (principal + asignadas). La vista debe mostrar
   *  los pedidos de cualquiera de ellas, no solo la principal. */
  sedesUsuario: string[];
  mapaDuplicados: MapaDuplicadosType;
  onDuplicateClick: (id: number) => void;
  onActualizarEstadoTecnico: (id: number, estado: "Enviado" | "Finalizado") => Promise<void>;
  tabType: "envios" | "historial";
}) {
  const [activeTab, setActiveTab] = useState<"misPedidos" | "aDespachar">("misPedidos");

  // ¿La sede pertenece al usuario? Un técnico puede tener VARIAS sedes asignadas
  // (user.sucursales); el servidor ya autoriza acciones sobre todas ellas, así que
  // la vista debe reconocerlas todas. Comparación sin tildes ni mayúsculas.
  const esSedeUsuario = (sede: string | null | undefined) =>
    sedesUsuario.some((s) => sedesIguales(sede, s));

  // Un pedido "terminal" es un registro ya cerrado y pertenece a la pestaña
  // Historial; el resto son operaciones en curso y viven en Envíos. "Devuelto"
  // es el estado terminal de las Reposiciones. Clasificar SIEMPRE por esta
  // función (en vez de enumerar estados sueltos) garantiza que ningún estado
  // quede "contado pero sin tabla donde mostrarse" —que era justo lo que
  // ocultaba los envíos ya despachados (Enviado/Recibido).
  const esTerminal = (estado: string) =>
    estado === "Finalizado" || estado === "Rechazado" || estado === "Devuelto";

  // ── MIS PEDIDOS: pedidos donde alguna sede del técnico es el destino (recibe)
  // Comparación insensible a mayúsculas Y tildes: cubre datos históricos con
  // capitalización distinta y pedidos importados con sede acentuada ("Jaén").
  const misPedidosTodos = historial.filter(
    (p) => esSedeUsuario(p.tecnico_destino)
  );
  // Activos (en curso): TODO lo no terminal (Pendiente/Aprobado/Enviado/Recibido).
  // Antes se omitía "Recibido", que quedaba contado en el badge pero sin mostrarse.
  const misPedidosActivos = misPedidosTodos.filter((p) => !esTerminal(p.estado));
  // Historial: registros cerrados (Finalizado/Rechazado/Devuelto).
  const misPedidosHistorial = misPedidosTodos.filter((p) => esTerminal(p.estado));

  // ── A DESPACHAR: pedidos donde alguna sede del técnico es el origen (despacha)
  // y el destino es una sede distinta. Se excluye solo el auto-envío (origen ===
  // destino); un traslado entre dos sedes propias del técnico SÍ debe aparecer
  // aquí (él lo despacha) y también en "Mis Pedidos" (él lo recibe).
  const aDespacharTodos = historial.filter(
    (p) =>
      esSedeUsuario(p.sucursal_origen) &&
      !sedesIguales(p.sucursal_origen, p.tecnico_destino)
  );
  // Pedidos a realizar: aún por despachar (Pendiente/Aprobado).
  const aDespacharActivos = aDespacharTodos.filter(
    (p) => p.estado === "Pendiente" || p.estado === "Aprobado"
  );
  // Envíos en tránsito: YA despachados por la sede pero aún no cerrados
  // (Enviado/Recibido). Esta sub-tabla faltaba: por eso los envíos ya
  // despachados se contaban en el badge pero no aparecían en ninguna tabla.
  const aDespacharEnTransito = aDespacharTodos.filter(
    (p) => p.estado === "Enviado" || p.estado === "Recibido"
  );
  // Historial de despachos: registros cerrados (Finalizado/Rechazado/Devuelto).
  const aDespacharHistorial = aDespacharTodos.filter((p) => esTerminal(p.estado));

  // Los contadores reflejan EXACTAMENTE lo que se muestra en la sección activa
  // (Envíos = en curso; Historial = cerrados), para que el número del badge
  // nunca supere a las filas visibles.
  const counts =
    tabType === "historial"
      ? { misPedidos: misPedidosHistorial.length, aDespachar: aDespacharHistorial.length }
      : {
          misPedidos: misPedidosActivos.length,
          aDespachar: aDespacharActivos.length + aDespacharEnTransito.length,
        };


  return (
    <div className="space-y-4">
      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 border-b border-slate-800 w-full mb-1 overflow-x-auto">
          {([
            { id: "misPedidos" as const, label: "📤 Mis Pedidos", count: counts.misPedidos },
            { id: "aDespachar" as const, label: "📥 A Despachar", count: counts.aDespachar },
          ]).map(({ id, label, count }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-4 py-2 text-xs font-semibold transition-all border-b-2 -mb-px shrink-0 whitespace-nowrap
                ${activeTab === id
                  ? "border-indigo-500 text-indigo-300 bg-indigo-500/10"
                  : "border-transparent text-slate-500 hover:text-slate-300 hover:bg-slate-800/50"}`}
            >
              {label}
              <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] ${activeTab === id ? "bg-indigo-500/20 text-indigo-300" : "bg-slate-800 text-slate-500"}`}>
                {count}
              </span>
            </button>
          ))}
        </div>
        <div className="flex justify-end w-full -mt-2 mb-2">
          <ExportBtn filtro={activeTab === "misPedidos" ? "realizados" : "recibidos"} ciudadUsuario={ciudadUsuario} label="Exportar CSV" />
        </div>
      </div>

      {/* ─── MIS PEDIDOS ─── */}
      {activeTab === "misPedidos" && (
        <div className="space-y-8">
          {/* Tabla activa */}
          {tabType === "envios" && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-500"></span> Pedidos en curso
              </h3>
              <TablaMisPedidos
                pedidos={misPedidosActivos}
                onConfirmarRecepcion={(id) => onActualizarEstadoTecnico(id, "Finalizado")}
                mapaDuplicados={mapaDuplicados}
                onDuplicateClick={onDuplicateClick}
              />
            </div>
          )}

          {/* Historial */}
          {tabType === "historial" && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Historial de pedidos
              </h3>
              <TablaMisPedidosHistorial
                 pedidos={misPedidosHistorial}
                 mapaDuplicados={mapaDuplicados}
                 onDuplicateClick={onDuplicateClick}
              />
            </div>
          )}
        </div>
      )}

      {/* ─── A DESPACHAR ─── */}
      {activeTab === "aDespachar" && (
        <div className="space-y-8">
          {/* Pedidos a realizar */}
          {tabType === "envios" && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-amber-500"></span> Pedidos a realizar
              </h3>
              <TablaADespachar
                pedidos={aDespacharActivos}
                onDespachar={(id) => onActualizarEstadoTecnico(id, "Enviado")}
                mapaDuplicados={mapaDuplicados}
                onDuplicateClick={onDuplicateClick}
              />
            </div>
          )}

          {/* Envíos ya despachados por esta sede y aún en tránsito (Enviado /
              Recibido). Se listan aquí —no en Historial— porque siguen siendo
              operaciones en curso. Antes no había tabla y quedaban ocultos. */}
          {tabType === "envios" && aDespacharEnTransito.length > 0 && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Envíos en tránsito (Enviado / Recibido)
              </h3>
              <TablaDespachadosHistorial
                pedidos={aDespacharEnTransito}
                mapaDuplicados={mapaDuplicados}
                onDuplicateClick={onDuplicateClick}
              />
            </div>
          )}

          {/* Historial */}
          {tabType === "historial" && (
            <div>
              <h3 className="text-xs uppercase text-slate-400 font-bold mb-3 tracking-wider flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span> Historial de pedidos
              </h3>
              <TablaDespachadosHistorial
                 pedidos={aDespacharHistorial}
                 mapaDuplicados={mapaDuplicados}
                 onDuplicateClick={onDuplicateClick}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Tabla Mis Pedidos (en curso) ─────────────────────────────────
// Muestra pedidos con estado Pendiente/Aprobado/Enviado
// Columna final: "Confirmar Recepción" solo si estado === "Enviado"
function TablaMisPedidos({
  pedidos,
  onConfirmarRecepcion,
  mapaDuplicados,
  onDuplicateClick,
}: {
  pedidos: HistorialPedido[];
  onConfirmarRecepcion: (id: number) => Promise<void>;
  mapaDuplicados?: MapaDuplicadosType;
  onDuplicateClick?: (id: number) => void;
}) {
  const [loadingId, setLoadingId] = useState<number | null>(null);

  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-slate-600 bg-slate-900 border border-slate-700/50 rounded-xl">
        <Package className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-xs">No tienes pedidos activos en este momento.</p>
      </div>
    );
  }

  const handleConfirmar = async (id: number) => {
    setLoadingId(id);
    await onConfirmarRecepcion(id);
    setLoadingId(null);
  };

  return (
    <div className="rounded-xl border border-slate-700/50 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/80 border-b border-slate-700">
              {["Fecha", "Código", "Repuesto", "N° Caso", "Cant.", "Origen", "Tipo", "Estado", "Confirmar Recepción"].map(h => (
                <th key={h} className={`text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap ${h === "Confirmar Recepción" ? "text-center" : ""}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p, i) => (
              <tr key={p.id} className={`border-b border-slate-800 hover:bg-slate-800/50 transition-colors ${mapaDuplicados?.duplicadosById.has(p.id) ? "bg-amber-900/20" : (i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50")}`}>
                <td className="px-4 py-3">
                  <FechasPopover pedido={p} isAdmin={false} onFechasUpdated={undefined} />
                </td>
                <td className="px-4 py-3 font-mono text-indigo-400 text-[11px]">{p.repuestos?.codigo ?? "N/A"}</td>
                <td className="px-4 py-3 text-[11px] text-slate-200 max-w-xs truncate flex items-center gap-2" title={p.repuestos?.nombre ?? "N/A"}>
                  {mapaDuplicados?.duplicadosById.has(p.id) && onDuplicateClick && (
                     <button onClick={() => onDuplicateClick(p.id)} className="text-amber-500 hover:text-amber-400 p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                     </button>
                  )}
                  <span className="truncate">{p.repuestos?.nombre ?? "N/A"}</span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300 text-[11px]">{p.numero_caso === "0000" ? "VENTA" : p.numero_caso}</td>
                <td className="px-4 py-3 text-center text-slate-300 text-[11px]">{p.cantidad}</td>
                <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.sucursal_origen}</td>
                <td className="px-4 py-3 text-[11px] text-slate-500 whitespace-nowrap">{p.tipo_reporte}</td>
                <td className="px-4 py-3"><Badge label={p.estado} variant={estadoToVariant(p.estado)} /></td>
                <td className="px-4 py-3 text-center">
                  {p.estado === "Enviado" ? (
                    <button
                      title="Confirmar recepción del pedido"
                      onClick={() => handleConfirmar(p.id)}
                      disabled={loadingId === p.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 text-[11px] font-semibold transition-colors disabled:opacity-50 animate-pulse hover:animate-none"
                    >
                      {loadingId === p.id
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <CheckCircle2 className="w-3.5 h-3.5" />
                      }
                      Recibido
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-600 italic">
                      {p.estado === "Pendiente" ? "Esperando aprobación" : p.estado === "Aprobado" ? "Pendiente de envío" : "—"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Tabla Mis Pedidos — Historial (Finalizado / Rechazado) ──────────
function TablaMisPedidosHistorial({
  pedidos,
  mapaDuplicados,
  onDuplicateClick,
}: {
  pedidos: HistorialPedido[];
  mapaDuplicados?: MapaDuplicadosType;
  onDuplicateClick?: (id: number) => void;
}) {
  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-slate-600 bg-slate-900 border border-slate-700/50 rounded-xl">
        <Package className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-xs">Sin historial de pedidos finalizados o rechazados.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-slate-700/50 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/80 border-b border-slate-700">
              {["Fecha", "Código", "Repuesto", "N° Caso", "Cant.", "Origen", "Tipo", "Estado"].map(h => (
                <th key={h} className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p, i) => (
              <tr key={p.id} className={`border-b border-slate-800 hover:bg-slate-800/50 transition-colors ${mapaDuplicados?.duplicadosById.has(p.id) ? "bg-amber-900/20" : (i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50")}`}>
                <td className="px-4 py-3">
                  <FechasPopover pedido={p} isAdmin={false} onFechasUpdated={undefined} />
                </td>
                <td className="px-4 py-3 font-mono text-indigo-400 text-[11px]">{p.repuestos?.codigo ?? "N/A"}</td>
                <td className="px-4 py-3 text-[11px] text-slate-200 max-w-xs truncate flex items-center gap-2" title={p.repuestos?.nombre ?? "N/A"}>
                  {mapaDuplicados?.duplicadosById.has(p.id) && onDuplicateClick && (
                     <button onClick={() => onDuplicateClick(p.id)} className="text-amber-500 hover:text-amber-400 p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                     </button>
                  )}
                  <span className="truncate">{p.repuestos?.nombre ?? "N/A"}</span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300 text-[11px]">{p.numero_caso === "0000" ? "VENTA" : p.numero_caso}</td>
                <td className="px-4 py-3 text-center text-slate-300 text-[11px]">{p.cantidad}</td>
                <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.sucursal_origen}</td>
                <td className="px-4 py-3 text-[11px] text-slate-500 whitespace-nowrap">{p.tipo_reporte}</td>
                <td className="px-4 py-3"><Badge label={p.estado} variant={estadoToVariant(p.estado)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Tabla A Despachar — Activos ─────────────────────────────────────
// Muestra pedidos donde la sucursal es origen, estados: Pendiente o Aprobado
// Botón "Despachar" solo aparece para estado === "Aprobado"
function TablaADespachar({
  pedidos,
  onDespachar,
  mapaDuplicados,
  onDuplicateClick,
}: {
  pedidos: HistorialPedido[];
  onDespachar: (id: number) => Promise<void>;
  mapaDuplicados?: MapaDuplicadosType;
  onDuplicateClick?: (id: number) => void;
}) {
  const [loadingId, setLoadingId] = useState<number | null>(null);

  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-slate-600 bg-slate-900 border border-slate-700/50 rounded-xl">
        <Package className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-xs">No hay pedidos pendientes de despacho.</p>
      </div>
    );
  }

  const handleDespachar = async (id: number) => {
    setLoadingId(id);
    await onDespachar(id);
    setLoadingId(null);
  };

  return (
    <div className="rounded-xl border border-slate-700/50 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/80 border-b border-slate-700">
              {["Fecha", "Código", "Repuesto", "N° Caso", "Cant.", "Destino", "Tipo", "Estado", "Despachar"].map(h => (
                <th key={h} className={`text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap ${h === "Despachar" ? "text-center" : ""}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p, i) => (
              <tr key={p.id} className={`border-b border-slate-800 hover:bg-slate-800/50 transition-colors ${mapaDuplicados?.duplicadosById.has(p.id) ? "bg-amber-900/20" : (i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50")}`}>
                <td className="px-4 py-3">
                  <FechasPopover pedido={p} isAdmin={false} onFechasUpdated={undefined} />
                </td>
                <td className="px-4 py-3 font-mono text-indigo-400 text-[11px]">{p.repuestos?.codigo ?? "N/A"}</td>
                <td className="px-4 py-3 text-[11px] text-slate-200 max-w-xs truncate flex items-center gap-2" title={p.repuestos?.nombre ?? "N/A"}>
                  {mapaDuplicados?.duplicadosById.has(p.id) && onDuplicateClick && (
                     <button onClick={() => onDuplicateClick(p.id)} className="text-amber-500 hover:text-amber-400 p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                     </button>
                  )}
                  <span className="truncate">{p.repuestos?.nombre ?? "N/A"}</span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300 text-[11px]">{p.numero_caso === "0000" ? "VENTA" : p.numero_caso}</td>
                <td className="px-4 py-3 text-center text-slate-300 text-[11px]">{p.cantidad}</td>
                <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.tecnico_destino}</td>
                <td className="px-4 py-3 text-[11px] text-slate-500 whitespace-nowrap">{p.tipo_reporte}</td>
                <td className="px-4 py-3"><Badge label={p.estado} variant={estadoToVariant(p.estado)} /></td>
                <td className="px-4 py-3 text-center">
                  {p.estado === "Aprobado" ? (
                    <button
                      title="Marcar como despachado"
                      onClick={() => handleDespachar(p.id)}
                      disabled={loadingId === p.id}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 text-[11px] font-semibold transition-colors disabled:opacity-50 animate-pulse hover:animate-none"
                    >
                      {loadingId === p.id
                        ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        : <Send className="w-3.5 h-3.5" />
                      }
                      Despachar
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-600 italic">
                      {p.estado === "Pendiente" ? "Sin aprobar" : "—"}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Tabla A Despachar — Historial ───────────────────────────────────
function TablaDespachadosHistorial({
  pedidos,
  mapaDuplicados,
  onDuplicateClick,
}: {
  pedidos: HistorialPedido[];
  mapaDuplicados?: MapaDuplicadosType;
  onDuplicateClick?: (id: number) => void;
}) {
  if (pedidos.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-slate-600 bg-slate-900 border border-slate-700/50 rounded-xl">
        <Package className="w-8 h-8 mb-2 opacity-30" />
        <p className="text-xs">Sin pedidos despachados en el historial.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-slate-700/50 overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-slate-800/80 border-b border-slate-700">
              {["Fecha", "Código", "Repuesto", "N° Caso", "Cant.", "Destino", "Tipo", "Estado"].map(h => (
                <th key={h} className="text-left px-4 py-3 text-[11px] font-semibold text-slate-400 uppercase tracking-widest whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pedidos.map((p, i) => (
              <tr key={p.id} className={`border-b border-slate-800 hover:bg-slate-800/50 transition-colors ${mapaDuplicados?.duplicadosById.has(p.id) ? "bg-amber-900/20" : (i % 2 === 0 ? "bg-slate-900" : "bg-slate-900/50")}`}>
                <td className="px-4 py-3">
                  <FechasPopover pedido={p} isAdmin={false} onFechasUpdated={undefined} />
                </td>
                <td className="px-4 py-3 font-mono text-indigo-400 text-[11px]">{p.repuestos?.codigo ?? "N/A"}</td>
                <td className="px-4 py-3 text-[11px] text-slate-200 max-w-xs truncate flex items-center gap-2" title={p.repuestos?.nombre ?? "N/A"}>
                  {mapaDuplicados?.duplicadosById.has(p.id) && onDuplicateClick && (
                     <button onClick={() => onDuplicateClick(p.id)} className="text-amber-500 hover:text-amber-400 p-0.5 rounded hover:bg-amber-500/20 transition-colors shrink-0">
                        <AlertTriangle className="w-3.5 h-3.5" />
                     </button>
                  )}
                  <span className="truncate">{p.repuestos?.nombre ?? "N/A"}</span>
                </td>
                <td className="px-4 py-3 font-mono text-slate-300 text-[11px]">{p.numero_caso === "0000" ? "VENTA" : p.numero_caso}</td>
                <td className="px-4 py-3 text-center text-slate-300 text-[11px]">{p.cantidad}</td>
                <td className="px-4 py-3 text-slate-400 text-[11px] capitalize">{p.tecnico_destino}</td>
                <td className="px-4 py-3 text-[11px] text-slate-500 whitespace-nowrap">{p.tipo_reporte}</td>
                <td className="px-4 py-3"><Badge label={p.estado} variant={estadoToVariant(p.estado)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────
export function HistorialTab({
  historial,
  casosReposicion = [],
  transferencias = [],
  isAdmin,
  ciudadUsuario,
  sedesUsuario,
  sucursales = [],
  catalogo,
  tabType = "envios",
}: HistorialTabProps) {
  const [pedidoToEdit, setPedidoToEdit] = useState<HistorialPedido | null>(null);

  // Sedes del técnico: las asignadas (multi-sede) o, por compatibilidad, solo la
  // principal si el llamador no las pasó. Se memoiza para no romper deps de hooks.
  const sedesDelUsuario = React.useMemo(
    () => (sedesUsuario && sedesUsuario.length > 0 ? sedesUsuario : [ciudadUsuario]),
    [sedesUsuario, ciudadUsuario]
  );

  const filteredHistorial = React.useMemo(() => {
    return historial.filter(p => {
      if (p.tipo_reporte === "Reposición") {
        // "historial" = terminados. Se incluye "Finalizado" además de Devuelto/Rechazado:
        // antes se omitía, así que una Reposición que el técnico confirmaba como recibida
        // (Enviado→Finalizado) desaparecía de AMBAS pestañas. "envios" sigue devolviendo
        // todos los estados (la tabla de Casos del admin necesita ver el ciclo completo).
        return tabType === "historial"
          ? (p.estado === "Devuelto" || p.estado === "Finalizado" || p.estado === "Rechazado")
          : true;
      }
      // Resto de tipos: lógica original
      return tabType === "historial"
        ? (p.estado === "Finalizado" || p.estado === "Rechazado")
        : (p.estado !== "Finalizado" && p.estado !== "Rechazado");
    });
  }, [historial, tabType]);

  // Optimistic UI states
  const [localHistorial, setLocalHistorial] = useState<HistorialPedido[]>(filteredHistorial);
  const [localCasos, setLocalCasos] = useState<CasoReposicion[]>(casosReposicion);
  const [localTransferencias, setLocalTransferencias] = useState<Transferencia[]>(transferencias);

  useEffect(() => {
    setLocalHistorial(filteredHistorial);
    setLocalCasos(casosReposicion);
    setLocalTransferencias(transferencias);
  }, [filteredHistorial, casosReposicion, transferencias]);

  const sortedLocalHistorial = React.useMemo(() => {
    return [...localHistorial].sort((a, b) => {
      // 1. Garantía (no es Venta ni '0000') vs Venta ('0000' o 'venta')
      const isVentaA = a.numero_caso === "0000" || a.numero_caso?.toLowerCase() === "venta";
      const isVentaB = b.numero_caso === "0000" || b.numero_caso?.toLowerCase() === "venta";
      
      if (isVentaA !== isVentaB) {
        return isVentaA ? 1 : -1; // Venta va después de garantía
      }
      
      // 2. Fecha (solo día), más antigua primero a más reciente (Ascendente)
      const diaA = (a.fecha_pedido || "").substring(0, 10);
      const diaB = (b.fecha_pedido || "").substring(0, 10);
      
      if (diaA < diaB) return -1;
      if (diaA > diaB) return 1;
      
      // Fallback por ID si están en el mismo día
      return a.id - b.id;
    });
  }, [localHistorial]);

  // Mapa de duplicados global
  const mapaDuplicados = React.useMemo<MapaDuplicadosType>(() => {
    const mapa = new Map<string, HistorialPedido[]>();
    localHistorial.forEach(p => {
      const rep_id = p.repuestos?.codigo || p.repuesto_id || "null";
      const key = `${rep_id}-${p.numero_caso}-${p.tecnico_destino}`;
      if (!mapa.has(key)) mapa.set(key, []);
      mapa.get(key)!.push(p);
    });
    
    const res = new Map<number, string>(); // pedido_id -> duplicate_key
    for (const [key, pedidos] of mapa.entries()) {
      if (pedidos.length > 1) {
        pedidos.forEach(p => res.set(p.id, key));
      }
    }
    return { duplicadosById: res, grupos: mapa };
  }, [localHistorial]);

  const [showModalDuplicados, setShowModalDuplicados] = useState(false);
  const [pedidosDuplicados, setPedidosDuplicados] = useState<HistorialPedido[]>([]);

  const handleDuplicateClick = (pedidoId: number) => {
    const key = mapaDuplicados.duplicadosById.get(pedidoId);
    if (key) {
      setPedidosDuplicados(mapaDuplicados.grupos.get(key) || []);
      setShowModalDuplicados(true);
    }
  };

  async function handleFusionarPedidos(idDestino: number, idsAEliminar: number[], cantidadFinal: number) {
    setLocalHistorial(prev => {
      let result = prev.filter(p => !idsAEliminar.includes(p.id));
      result = result.map(p => p.id === idDestino ? { ...p, cantidad: cantidadFinal } : p);
      return result;
    });

    const { error } = await fusionarPedidos(idDestino, idsAEliminar, cantidadFinal);
    if (error) {
      alert(`Error al fusionar: ${error}`);
      setLocalHistorial(historial); // revertir
    }
  }

  const tiposEquipo = React.useMemo(() => {
    const models = new Set<string>();
    if (catalogo) {
      catalogo.forEach(r => {
        if (r.modelos_compatibles) {
          const parts = r.modelos_compatibles.split(/[,\s]+/);
          parts.forEach(p => {
            if (p.trim().length > 0) models.add(p.trim().toUpperCase());
          });
        }
      });
    }
    return Array.from(models).sort();
  }, [catalogo]);

  // Función de actualización de estado de repuesto (admin) 
  async function handleActualizarEstado(id: number, estado: EstadoPedido, extraData: any = {}) {
    const pedido = localHistorial.find(p => p.id === id);
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.map(p => p.id === id ? { ...p, estado, ...extraData } : p));
    try {
      const res = await actualizarEstadoPedido(id, estado, pedido?.is_test, extraData);
      if (res?.error) { setLocalHistorial(snapshot); alert(res.error); }
    } catch {
      setLocalHistorial(snapshot);
      alert("No se pudo actualizar el estado. Reintenta.");
    }
  }

  // Edit in-line repuesto completo
  async function handleSaveEdicion(id: number, datos: Partial<HistorialPedido>) {
    const pedido = localHistorial.find(p => p.id === id);
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.map(p => p.id === id ? { ...p, ...datos } : p));
    try {
      const res = await editarPedidoAdmin(id, datos, pedido?.is_test);
      if (res?.error) { setLocalHistorial(snapshot); alert(res.error); }
    } catch {
      setLocalHistorial(snapshot);
      alert("No se pudo guardar la edición. Reintenta.");
    }
  }

  // Eliminar repuesto
  async function handleDelete(id: number) {
    const pedido = localHistorial.find(p => p.id === id);
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.filter(p => p.id !== id));
    try {
      const res = await eliminarPedidoAdmin(id, pedido?.is_test);
      if (res?.error) { setLocalHistorial(snapshot); alert(res.error); }
    } catch {
      setLocalHistorial(snapshot);
      alert("No se pudo eliminar el pedido. Reintenta.");
    }
  }

  // Acción de técnico: despachar (Enviado) o confirmar recepción (Finalizado)
  async function handleActualizarEstadoTecnico(id: number, estado: "Enviado" | "Finalizado") {
    const pedido = localHistorial.find(p => p.id === id);
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.map(p => p.id === id ? { ...p, estado } : p));
    try {
      const res = await actualizarEstadoPedidoTecnico(id, estado, pedido?.is_test);
      if (res?.error) { setLocalHistorial(snapshot); alert(res.error); }
    } catch {
      setLocalHistorial(snapshot);
      alert("No se pudo actualizar el estado. Reintenta.");
    }
  }

  // Actualización optimista de fechas (admin)
  function handleFechasUpdated(id: number, fechas: Partial<HistorialPedido>) {
    setLocalHistorial(prev => prev.map(p => p.id === id ? { ...p, ...fechas } : p));
  }

  // ────────────────────────── SERVER ACTIONS CASOS REPOSICIÓN
  async function handleCrearCaso(datos: Omit<CasoReposicion, "id" | "fecha">) {
    // Optimistic create (fake ID and date)
    const fakeId = Date.now();
    const fakeDate = new Date().toISOString();
    setLocalCasos(prev => [{ ...datos, id: fakeId, fecha: fakeDate }, ...prev]);
    const { error, caso } = await crearCasoReposicion(datos);
    if (error) {
       alert(error);
       setLocalCasos(casosReposicion); // Revert
    } else if (caso) {
       // Reemplazar el ítem optimista por la fila real: traía un id falso
       // (Date.now) y sin codigo_caso, lo que rompía acciones posteriores
       // (asociar repuestos, etc.) hasta que el servidor revalidara.
       setLocalCasos(prev => prev.map(c => c.id === fakeId ? (caso as CasoReposicion) : c));
    }
  }

  async function handleEditarCaso(id: number, datos: Partial<Omit<CasoReposicion, "id" | "fecha">>) {
    setLocalCasos(prev => prev.map(c => c.id === id ? { ...c, ...datos } : c));
    const { error } = await editarCasoReposicion(id, datos);
    if (error) {
       alert(error);
       setLocalCasos(casosReposicion); // Revert
    }
  }

  async function handleEliminarCaso(id: number) {
    setLocalCasos(prev => prev.filter(c => c.id !== id));
    await eliminarCasoReposicion(id);
  }

  async function handleCrearTransferencia() {
    const fakeId = Date.now();
    const nueva = { id: fakeId, codigo_transferencia: "", orden_venta: "", factura: "", sucursal_destino: null, estado: "Pendiente", fecha_hora: new Date().toISOString() } as any;
    setLocalTransferencias(prev => [nueva, ...prev]);
    const { transferencia, error } = await crearTransferencia({ codigo_transferencia: "", orden_venta: "", factura: "" });
    if (error) {
      alert(error);
      setLocalTransferencias(prev => prev.filter(t => t.id !== fakeId));
    } else if (transferencia) {
      setLocalTransferencias(prev => prev.map(t => t.id === fakeId ? (transferencia as any) : t));
    }
  }

  function handleEliminarTransferencia(id: number) {
    setLocalHistorial(prev => prev.map(p => p.transferencia_id === id ? { ...p, transferencia_id: null } : p));
    setLocalTransferencias(prev => prev.filter(t => t.id !== id));
  }

  function handleEditarTransferencia(id: number, datos: Partial<Transferencia>) {
    setLocalTransferencias(prev => prev.map(t => t.id === id ? { ...t, ...datos } : t));
  }

  async function handleAsignarItems(pedidoIds: number[], transferenciaId: number): Promise<{ error: string | null }> {
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.map(p => pedidoIds.includes(p.id) ? { ...p, transferencia_id: transferenciaId } : p));
    const res = await asignarATransferencia(pedidoIds, transferenciaId);
    if (res.error) setLocalHistorial(snapshot);
    return res;
  }

  async function handleAsociarItemsACaso(pedidoIds: number[], casoId: number, isTest: boolean): Promise<{ error: string | null }> {
    const snapshot = localHistorial;
    setLocalHistorial(prev => prev.map(p => pedidoIds.includes(p.id) ? { ...p, caso_reposicion_id: casoId } : p));
    const res = await asociarItemsACaso(pedidoIds, casoId, isTest);
    if (res.error) setLocalHistorial(snapshot);
    return res;
  }

  function handleRemoverItem(pedidoId: number) {
    setLocalHistorial(prev => prev.map(p => p.id === pedidoId ? { ...p, transferencia_id: null } : p));
  }

  async function handleAgregarRepuestoACaso(casoId: number, datos: any) {
    const { agregarRepuestoACaso } = await import("@/app/(dashboard)/inventario/historial-actions");
    const { pedido, error } = await agregarRepuestoACaso(casoId, datos);
    if (error) {
      alert(error);
    } else if (pedido) {
      setLocalHistorial(prev => [pedido, ...prev]);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-slate-300">
            {isAdmin ? "📋 Aprobaciones e Historial" : "📦 Mi Historial"}
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">
            {isAdmin
              ? `${historial.length} pedidos totales en el sistema`
              : `Vista de ${ciudadUsuario}`
            }
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-300 transition-colors"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Recargar
        </button>
      </div>

      {/* Vistas por rol */}
      {isAdmin ? (
        <VistaAdmin
          historial={sortedLocalHistorial}
          casosReposicion={localCasos}
          transferencias={localTransferencias}
          ciudadUsuario={ciudadUsuario}
          sucursales={sucursales}
          mapaDuplicados={mapaDuplicados}
          onDuplicateClick={handleDuplicateClick}
          onActualizarEstado={handleActualizarEstado}
          onEditarPedido={(p) => setPedidoToEdit(p)}
          onCrearCasoReposicion={handleCrearCaso}
          onEditarCasoReposicion={handleEditarCaso}
          onEliminarCasoReposicion={handleEliminarCaso}
          onFechasUpdated={handleFechasUpdated}
          onCrearTransferencia={handleCrearTransferencia}
          onEliminarTransferencia={handleEliminarTransferencia}
          onEditarTransferencia={handleEditarTransferencia}
          onAsignarItems={handleAsignarItems}
          onRemoverItem={handleRemoverItem}
          onAgregarRepuestoACaso={handleAgregarRepuestoACaso}
          onAsociarItemsACaso={handleAsociarItemsACaso}
          tiposEquipo={tiposEquipo}
          catalogo={catalogo}
          tabType={tabType}
        />
      ) : (
        <VistaTecnico
          historial={sortedLocalHistorial}
          ciudadUsuario={ciudadUsuario}
          sedesUsuario={sedesDelUsuario}
          mapaDuplicados={mapaDuplicados}
          onDuplicateClick={handleDuplicateClick}
          onActualizarEstadoTecnico={handleActualizarEstadoTecnico}
          tabType={tabType}
        />
      )}

      {pedidoToEdit && (
         <ModalEditarPedido
            pedido={pedidoToEdit}
            sucursales={sucursales}
            onClose={() => setPedidoToEdit(null)}
            onSave={handleSaveEdicion}
            onDelete={handleDelete}
         />
      )}

      {showModalDuplicados && (
         <ModalDuplicados
            pedidos={pedidosDuplicados}
            onClose={() => setShowModalDuplicados(false)}
            onEliminar={handleDelete}
            onFusionar={handleFusionarPedidos}
         />
      )}
    </div>
  );
}
