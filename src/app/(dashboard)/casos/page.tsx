import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { obtenerPermisos, rutaInicialParaRol } from "@/lib/permisos";
import { createAdminClient } from "@/utils/supabase/admin";
import type { Metadata } from "next";
import { SucursalExpander } from "@/components/casos/SucursalExpander";
import { KpiCard } from "@/components/estadisticas/KpiCard";
import { FileText, Clock, CheckCircle, AlertTriangle } from "lucide-react";
import { PanelNotificaciones } from "@/components/casos/PanelNotificaciones";
import type { HistorialPedido } from "@/types/database.types";
import { getConfigPedidos, getUltimasActualizaciones } from "@/app/(dashboard)/inventario/config-actions";
import { fetchAllParallel } from "@/lib/db";

export const metadata: Metadata = {
  title: "Procesos y Notificaciones",
  description: "Gestión y seguimiento de procesos por sucursal.",
};

export default async function CasosPage() {
  const user = await getSession();
  if (!user) redirect("/login");

  // Procesos es exclusivo del administrador. Otros roles → su módulo inicial.
  if (!obtenerPermisos(user.role).puedeVerProcesos) {
    redirect(rutaInicialParaRol(user.role));
  }

  const db = createAdminClient();

  // Paralelizar TODAS las operaciones de datos
  const [configPedidos, updates, historialOriginal] = await Promise.all([
    getConfigPedidos(),
    getUltimasActualizaciones(),
    fetchAllParallel<HistorialPedido>(db, "historial_pedidos", "*, repuestos(codigo, nombre, codigo_sap)", "fecha_pedido", false),
  ]);

  const fechaCasosRaw = updates.casos;
  const fechaCasos = fechaCasosRaw ? new Date(fechaCasosRaw).toLocaleString('es-PE') : null;

  let pedidos = historialOriginal;

  // Si hay modo prueba, traemos también las de prueba
  if (configPedidos.modo_prueba) {
    const historialPrueba = await fetchAllParallel<HistorialPedido>(db, "historial_pedidos_prueba", "*, repuestos(codigo, nombre, codigo_sap)", "fecha_pedido", false);
      
    if (historialPrueba && historialPrueba.length > 0) {
      const historialPruebaMarcado = historialPrueba.map(p => ({ ...p, is_test: true }));
      pedidos = [...pedidos, ...historialPruebaMarcado].sort(
        (a, b) => new Date(b.fecha_pedido).getTime() - new Date(a.fecha_pedido).getTime()
      );
    }
  }

  // KPIs globales
  const total = pedidos.length;
  const pendientes = pedidos.filter((p) => p.estado === "Pendiente").length;
  const completados = pedidos.filter((p) =>
    p.estado === "Recibido" || p.estado === "Aprobado"
  ).length;
  const sinStock = pedidos.filter((p) => p.tipo_reporte.toLowerCase() === "reposición").length;

  // Agrupar por sucursal de origen
  const porSucursal: Record<string, HistorialPedido[]> = {};
  for (const p of pedidos) {
    const key = p.sucursal_origen ?? "sin definir";
    if (!porSucursal[key]) porSucursal[key] = [];
    porSucursal[key].push(p);
  }

  return (
    <div className="space-y-6">
      {/* Indicador de última vez modificado */}
      {fechaCasos && (
        <div className="flex justify-end text-sm text-indigo-400 font-medium">
          Base de casos actualizada el {fechaCasos}
        </div>
      )}

      {/* Zona Superior Admin - Operaciones */}
      {/* Panel de Notificaciones Interactivo */}
      <PanelNotificaciones />

      {/* KPIs globales */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard title="Total Casos" value={total} icon={<FileText className="w-5 h-5" />} />
        <KpiCard title="Pendientes" value={pendientes} icon={<Clock className="w-5 h-5" />} trend={pendientes > 0 ? "down" : "neutral"} />
        <KpiCard title="Completados" value={completados} icon={<CheckCircle className="w-5 h-5" />} trend="up" />
        <KpiCard title="Sin Stock" value={sinStock} icon={<AlertTriangle className="w-5 h-5" />} trend={sinStock > 0 ? "down" : "neutral"} />
      </div>

      {/* Expanders por sucursal */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
          Detalle por Sucursal
        </h2>
        {Object.entries(porSucursal).length === 0 ? (
          <div className="text-center py-12 text-slate-500">
            <FileText className="w-10 h-10 mx-auto mb-2 opacity-30" />
            <p className="text-sm">No hay datos disponibles.</p>
          </div>
        ) : (
          Object.entries(porSucursal).map(([sucursal, items]) => (
            <SucursalExpander key={sucursal} sucursal={sucursal} pedidos={items} />
          ))
        )}
      </div>
    </div>
  );
}
