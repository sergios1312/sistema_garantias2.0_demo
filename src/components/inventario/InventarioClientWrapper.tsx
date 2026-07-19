"use client";

import { useState, useCallback, useEffect, lazy, Suspense } from "react";
import { Tabs } from "@/components/ui/Tabs";
import { CatalogoTab } from "@/components/inventario/CatalogoTab";
import { SolicitudTab } from "@/components/inventario/SolicitudTab";
import { Search, Package, History, Truck, BarChart3 } from "lucide-react";
import type { RepuestoConStock, HistorialPedido, ItemCarrito, CasoReposicion, ConfigPedidos, Transferencia } from "@/types/database.types";
import type { ServicioCatalogo } from "@/components/casos/CasosClientWrapper";
import { generarIdTemporal } from "@/lib/utils";

// Lazy-load HistorialTab — 170KB + ExcelJS (~2MB) solo se cargan on-demand
const HistorialTab = lazy(() => import("@/components/inventario/HistorialTab").then(m => ({ default: m.HistorialTab })));

// Lazy-load EstadisticasEnviosTab — recharts solo se carga on-demand (solo admin).
const EstadisticasEnviosTab = lazy(() => import("@/components/inventario/EstadisticasEnviosTab").then(m => ({ default: m.EstadisticasEnviosTab })));

const CARRITO_STORAGE_KEY = "carrito_solicitudes";

function HistorialLoadingSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex gap-2">
        {[1,2,3,4].map(i => (
          <div key={i} className="h-9 w-28 bg-slate-800 rounded-lg" />
        ))}
      </div>
      <div className="bg-slate-800/50 rounded-xl border border-slate-700/50 p-4 space-y-3">
        {[1,2,3,4,5].map(i => (
          <div key={i} className="h-10 bg-slate-800 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

interface InventarioClientWrapperProps {
  catalogo: RepuestoConStock[];
  servicios: ServicioCatalogo[];
  sucursalesNames: string[];
  sucursalOrigen: string;
  isAdmin: boolean;
  // true → sede del grupo QTC Amazonas (cotización emitida como QTC AMAZONAS SAC)
  esAmazonas: boolean;
  historial: HistorialPedido[];
  casosReposicion: CasoReposicion[];
  transferencias: Transferencia[];
  ciudadUsuario: string;
  /** TODAS las sedes del técnico (principal + asignadas), para que la vista de
   *  Envíos/Historial muestre los pedidos de cualquiera de sus sedes. */
  sedesUsuario: string[];
  configPedidos: ConfigPedidos;
  ultimaActualizacion?: string | null;
}

export function InventarioClientWrapper({
  catalogo,
  servicios,
  sucursalesNames,
  sucursalOrigen,
  isAdmin,
  esAmazonas,
  historial,
  casosReposicion,
  transferencias,
  ciudadUsuario,
  sedesUsuario,
  configPedidos,
  ultimaActualizacion
}: InventarioClientWrapperProps) {
  // ── Carrito persistido en localStorage ──────────────────────
  const [carrito, setCarritoState] = useState<ItemCarrito[]>([]);
  const [carritoHidratado, setCarritoHidratado] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeTabId, setActiveTabId] = useState("catalogo");

  // Hidratar desde localStorage al montar
  useEffect(() => {
    try {
      const stored = localStorage.getItem(CARRITO_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as ItemCarrito[];
        if (Array.isArray(parsed)) setCarritoState(parsed);
      }
    } catch {
      /* storage no disponible o JSON inválido — ignora */
    } finally {
      setCarritoHidratado(true);
    }
  }, []);

  // Persistir cada vez que cambia el carrito (solo después de hidratar)
  useEffect(() => {
    if (!carritoHidratado) return;
    try {
      localStorage.setItem(CARRITO_STORAGE_KEY, JSON.stringify(carrito));
    } catch {
      /* quota exceeded o modo privado — ignora */
    }
  }, [carrito, carritoHidratado]);

  // Wrapper para que los escritores externos también persistan
  const setCarrito: React.Dispatch<React.SetStateAction<ItemCarrito[]>> = useCallback(
    (action) => setCarritoState(action),
    []
  );

  const agregarAlCarrito = useCallback((r: RepuestoConStock) => {
    // Selección automática de sede con mayor stock
    const stockObj = r.stock_por_sucursal || {};
    let maxStock = 0;
    let sedesMax: string[] = [];
    
    for (const sede of Object.keys(stockObj)) {
      const stockVal = stockObj[sede] ?? 0;
      if (stockVal > maxStock) {
        maxStock = stockVal;
        sedesMax = [sede];
      } else if (stockVal === maxStock && stockVal > 0) {
        sedesMax.push(sede);
      }
    }

    let defaultSede = "";
    if (maxStock === 0) {
      defaultSede = "SIN_STOCK";
    } else {
      const limaBranch = sedesMax.find(s => s.toLowerCase().includes("lima"));
      if (limaBranch) {
        defaultSede = limaBranch;
      } else {
        sedesMax.sort((a, b) => a.localeCompare(b));
        defaultSede = sedesMax[0];
      }
    }

    const newItem: ItemCarrito = {
      id: generarIdTemporal(),
      repuesto_id: r.id,
      codigo: r.codigo,
      nombre: r.nombre || r.nombre_traducido || "",
      nombre_traducido: r.nombre_traducido ?? "",
      cantidad: 1,
      numero_caso: "",
      sucursal_destino: defaultSede,
      es_venta: false,
      stock_disponible: maxStock,
      inv_ids: r.inv_ids,
    };
    
    setCarrito((prev) => [...prev, newItem]);
    
    // Toast notification
    setToastMessage(`✅ Añadido: ${r.codigo}`);
    setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, [setCarrito]);

  const clearCarrito = useCallback(() => {
    setCarritoState([]);
    try { localStorage.removeItem(CARRITO_STORAGE_KEY); } catch { /* noop */ }
  }, []);

  const tabs = [
    { id: "catalogo", label: "Catálogo", icon: <Search className="w-4 h-4" /> },
    { 
      id: "solicitud", 
      label: carrito.length > 0 ? `Carrito (${carrito.length})` : "Carrito", 
      icon: <Package className="w-4 h-4" /> 
    },
    { id: "envios", label: "Envíos", icon: <Truck className="w-4 h-4" /> },
    { id: "historial", label: "Historial", icon: <History className="w-4 h-4" /> },
    // Estadísticas de envíos: solo admin/almacenero (gestión global de inventario).
    ...(isAdmin ? [{ id: "estadisticas", label: "Estadísticas", icon: <BarChart3 className="w-4 h-4" /> }] : []),
  ];

  return (
    <>
      <Tabs tabs={tabs} defaultTab="catalogo" onTabChange={setActiveTabId}>
        <CatalogoTab 
          catalogo={catalogo} 
          sucursales={sucursalesNames} 
          fechaActualizacion={ultimaActualizacion}
          onAddCarrito={agregarAlCarrito}
        />
        <SolicitudTab
          catalogo={catalogo}
          servicios={servicios}
          sucursales={sucursalesNames}
          sucursalOrigen={sucursalOrigen}
          isAdmin={isAdmin}
          esAmazonas={esAmazonas}
          carritoProps={{
            carrito,
            setCarrito,
            clearCarrito
          }}
          configPedidos={configPedidos}
        />
        {/* Envíos tab — lazy loaded */}
        {activeTabId === "envios" ? (
          <Suspense fallback={<HistorialLoadingSkeleton />}>
            <HistorialTab
              historial={historial}
              casosReposicion={casosReposicion}
              transferencias={transferencias}
              isAdmin={!!isAdmin}
              ciudadUsuario={ciudadUsuario}
              sedesUsuario={sedesUsuario}
              sucursales={sucursalesNames}
              catalogo={catalogo}
              tabType="envios"
            />
          </Suspense>
        ) : (
          <div />
        )}
        {/* Historial tab — lazy loaded */}
        {activeTabId === "historial" ? (
          <Suspense fallback={<HistorialLoadingSkeleton />}>
            <HistorialTab
              historial={historial}
              casosReposicion={casosReposicion}
              transferencias={transferencias}
              isAdmin={!!isAdmin}
              ciudadUsuario={ciudadUsuario}
              sedesUsuario={sedesUsuario}
              sucursales={sucursalesNames}
              catalogo={catalogo}
              tabType="historial"
            />
          </Suspense>
        ) : (
          <div />
        )}
        {/* Estadísticas tab (solo admin/almacenero) — lazy loaded */}
        {isAdmin && (activeTabId === "estadisticas" ? (
          <Suspense fallback={<HistorialLoadingSkeleton />}>
            <EstadisticasEnviosTab historial={historial} sucursales={sucursalesNames} />
          </Suspense>
        ) : (
          <div />
        ))}
      </Tabs>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 max-w-[calc(100vw-2rem)] sm:max-w-sm bg-slate-800 text-slate-100 border border-slate-700 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-5 z-50">
          <span className="text-sm font-medium">{toastMessage}</span>
        </div>
      )}
    </>
  );
}

