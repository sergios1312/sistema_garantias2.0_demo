"use client";

import { AdminConfigPanel } from "@/components/inventario/AdminConfigPanel";
import { CargaMaestroPanel } from "@/components/inventario/CargaMaestroPanel";
import { CargaSapPanel } from "@/components/inventario/CargaSapPanel";
import { MaestroSucursales } from "@/components/administrador/MaestroSucursales";
import { MaestroUsuarios } from "@/components/administrador/MaestroUsuarios";
import { ToggleRastreo } from "@/components/administrador/ToggleRastreo";
import type { ConfigPedidos } from "@/types/database.types";
import type { UltimasActualizaciones } from "@/app/(dashboard)/inventario/config-actions";
import { Package, ArrowLeftRight, PackageX, Settings, Database, Activity, Box, Building2, UserCog } from "lucide-react";
import { useState } from "react";


interface AdminPageClientProps {
  configInicial: ConfigPedidos;
  actualizaciones: UltimasActualizaciones;
  sucursalesDB: string[];
  rastreoActivoInicial: boolean;
}

export function AdminPageClient({ configInicial, actualizaciones, sucursalesDB, rastreoActivoInicial }: AdminPageClientProps) {
  const [activeTab, setActiveTab] = useState<"pedidos" | "casos" | "sucursales" | "usuarios" | "maestro" | "sap">("pedidos");

  return (
    <div className="space-y-6">
      {/* Navegación de pestañas */}
      <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveTab("pedidos")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "pedidos"
              ? "bg-indigo-500/10 text-indigo-400 border-b-2 border-indigo-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <Settings className="w-4 h-4" />
          Configuración
        </button>
        <button
          onClick={() => setActiveTab("casos")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "casos"
              ? "bg-emerald-500/10 text-emerald-400 border-b-2 border-emerald-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <Activity className="w-4 h-4" />
          Casos (Garantías)
        </button>
        <button
          onClick={() => setActiveTab("sucursales")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "sucursales"
              ? "bg-teal-500/10 text-teal-400 border-b-2 border-teal-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <Building2 className="w-4 h-4" />
          Sucursales
        </button>
        <button
          onClick={() => setActiveTab("usuarios")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "usuarios"
              ? "bg-amber-500/10 text-amber-400 border-b-2 border-amber-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <UserCog className="w-4 h-4" />
          Usuarios
        </button>
        <button
          onClick={() => setActiveTab("maestro")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "maestro"
              ? "bg-amber-500/10 text-amber-400 border-b-2 border-amber-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <Database className="w-4 h-4" />
          Maestro
        </button>
        <button
          onClick={() => setActiveTab("sap")}
          className={`shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 rounded-t-lg transition-colors font-medium text-sm ${
            activeTab === "sap"
              ? "bg-sky-500/10 text-sky-400 border-b-2 border-sky-400"
              : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-300"
          }`}
        >
          <Box className="w-4 h-4" />
          Stock SAP
        </button>
      </div>

      {/* Renderizado Condicional */}
      {activeTab === "pedidos" && (
      <section className="space-y-3">
        <div className="flex items-center gap-2 mb-1">
          <Settings className="w-4 h-4 text-slate-400" />
          <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
            Control de Pedidos
          </h2>
        </div>
        <p className="text-sm text-slate-500 mb-4">
          Habilita o inhabilita los tipos de pedido disponibles para todos los usuarios del sistema.
          Los cambios se aplican de forma inmediata.
        </p>

        {/* Leyenda de tipos */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/10 border border-emerald-500/20 shrink-0">
              <Package className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-200">Abastecimiento</p>
              <p className="text-xs text-slate-500 mt-0.5">Pedidos con destino Lima (almacén central)</p>
            </div>
          </div>
          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-indigo-500/10 border border-indigo-500/20 shrink-0">
              <ArrowLeftRight className="w-4 h-4 text-indigo-400" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-200">Pedido Interno</p>
              <p className="text-xs text-slate-500 mt-0.5">Transferencias entre sucursales del sistema</p>
            </div>
          </div>
          <div className="flex items-start gap-3 p-3 rounded-xl bg-slate-900/60 border border-slate-800">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 shrink-0">
              <PackageX className="w-4 h-4 text-amber-400" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-200">Reposiciones</p>
              <p className="text-xs text-slate-500 mt-0.5">Solicitudes sin stock (requieren importación)</p>
            </div>
          </div>
        </div>

        <AdminConfigPanel configInicial={configInicial} />

        <div className="pt-2">
          <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider mb-3">
            Formulario público
          </h2>
          <ToggleRastreo inicial={rastreoActivoInicial} />
        </div>
      </section>
      )}

      {/* Sección de Base de Datos - Casos */}
      {activeTab === "casos" && (
        <section className="space-y-3 pt-4">
          <div className="flex items-center gap-2 mb-1">
            <Database className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
              Sincronización de Casos
            </h2>
          </div>

          {/* Mensaje de bloqueo */}
          <div className="flex flex-col items-center justify-center gap-4 p-8 rounded-2xl border-2 border-dashed border-slate-700 bg-slate-900/40 text-center">
            <div className="flex items-center justify-center w-14 h-14 rounded-full bg-amber-500/10 border border-amber-500/20">
              <Activity className="w-7 h-7 text-amber-400" />
            </div>
            <div className="space-y-1.5 max-w-sm">
              <p className="text-base font-semibold text-slate-200">
                Carga por CSV deshabilitada
              </p>
              <p className="text-sm text-slate-400 leading-relaxed">
                Actualmente todos los casos se crean y gestionan directamente desde el{" "}
                <span className="text-emerald-400 font-medium">Módulo de Casos</span>.
                La carga masiva por archivo CSV ya no está disponible.
              </p>
            </div>
          </div>
        </section>
      )}


      {activeTab === "sucursales" && <MaestroSucursales />}

      {activeTab === "usuarios" && <MaestroUsuarios />}

      {activeTab === "maestro" && (
        <CargaMaestroPanel ultimaActualizacion={actualizaciones?.maestro} />
      )}

      {activeTab === "sap" && (
        <CargaSapPanel ultimaActualizacion={actualizaciones?.stock} />
      )}
    </div>
  );
}
