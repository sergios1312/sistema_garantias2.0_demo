"use client";

import { useMemo } from "react";
import {
  BarChart, Bar, ComposedChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, LabelList,
} from "recharts";
import { Truck, Clock, Layers, Timer } from "lucide-react";
import type { HistorialPedido } from "@/types/database.types";
import {
  enviosPorSucursal,
  demoraPorPeriodo,
  demoraFasesGlobal,
  demoraFasesPorPeriodo,
} from "@/lib/estadisticas-envios";

interface Props {
  historial: HistorialPedido[];
  sucursales: string[];
}

// Colores
const C_ABAST = "#6366f1";
const C_REPO = "#f59e0b";
const C_INT = "#06b6d4";
const C_PROM = "#22c55e";
const C_MED = "#38bdf8";
const C_APROB = "#a78bfa"; // Pedido→Aprobación
const C_DESP = "#38bdf8";  // Aprobación→Envío
const C_TRAN = "#fb923c";  // Envío→Recepción

const tipTip = {
  contentStyle: { background: "#1e293b", border: "1px solid #334155", borderRadius: 8 },
  labelStyle: { color: "#94a3b8" },
  itemStyle: { color: "#e2e8f0" },
};

export function EstadisticasEnviosTab({ historial, sucursales }: Props) {
  const porSede = useMemo(() => enviosPorSucursal(historial, sucursales), [historial, sucursales]);
  const porPeriodo = useMemo(() => demoraPorPeriodo(historial), [historial]);
  const fasesGlobal = useMemo(() => demoraFasesGlobal(historial), [historial]);
  const fasesPeriodo = useMemo(() => demoraFasesPorPeriodo(historial), [historial]);

  const totalEnvios = porSede.reduce((s, r) => s + r.total, 0);

  return (
    <div className="space-y-6 pt-2">
      {/* ── 1. Envíos por sucursal ─────────────────────────────── */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Truck className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">Envíos totales por sucursal</h3>
        </div>
        <p className="text-xs text-slate-600 mb-4">
          Por sede de destino (quien recibe) · apilado por tipo · {totalEnvios.toLocaleString("es-PE")} envíos reales (sin pruebas ni misma sede)
        </p>
        {porSede.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">Sin envíos para mostrar.</p>
        ) : (
          <div style={{ height: Math.max(260, porSede.length * 42 + 60) }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porSede} layout="vertical" margin={{ left: 10, right: 40, top: 4, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" horizontal={false} />
                <XAxis type="number" tick={{ fill: "#64748b", fontSize: 11 }} />
                <YAxis type="category" dataKey="sucursal" tick={{ fill: "#94a3b8", fontSize: 11 }} width={110} />
                <Tooltip {...tipTip} cursor={{ fill: "#334155", opacity: 0.3 }} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
                <Bar dataKey="Abastecimiento" stackId="a" name="Abastecimiento" fill={C_ABAST} />
                <Bar dataKey="Reposicion" stackId="a" name="Reposición" fill={C_REPO} />
                <Bar dataKey="EnvioInterno" stackId="a" name="Envío Interno" fill={C_INT} radius={[0, 4, 4, 0]}>
                  <LabelList dataKey="total" position="right" fill="#94a3b8" fontSize={11} fontWeight={600} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* ── 2. Demora promedio por periodo ─────────────────────── */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Clock className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">Demora promedio de envíos por periodo</h3>
        </div>
        <p className="text-xs text-slate-600 mb-4">
          Días de Pedido → Recepción · por mes de pedido · barras = nº de envíos, líneas = demora promedio y mediana
        </p>
        {porPeriodo.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">Sin envíos con recepción registrada.</p>
        ) : (
          <ResponsiveContainer width="100%" height={360}>
            <ComposedChart data={porPeriodo} margin={{ top: 16, right: 16, left: 0, bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="periodo" tick={{ fill: "#94a3b8", fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={50} />
              <YAxis yAxisId="left" tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="right" orientation="right" tickFormatter={(v) => `${v}d`} tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip {...tipTip} formatter={(v: any, n: any) => [n === "Nº envíos" ? `${v}` : `${v} días`, n]} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} verticalAlign="top" height={30} />
              <Bar yAxisId="left" dataKey="envios" name="Nº envíos" fill="#475569" radius={[3, 3, 0, 0]} maxBarSize={40} />
              <Line yAxisId="right" type="monotone" dataKey="demoraProm" name="Demora promedio" stroke={C_PROM} strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line yAxisId="right" type="monotone" dataKey="demoraMediana" name="Mediana" stroke={C_MED} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </section>

      {/* ── 3. Demora por fase ─────────────────────────────────── */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Layers className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">Demora del envío en cada fase</h3>
        </div>
        <p className="text-xs text-slate-600 mb-4">
          Dónde se va el tiempo. Cada fase se promedia con los envíos que tengan ese par de fechas (bases distintas).
        </p>

        {/* KPIs globales por fase */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
          {fasesGlobal.map((f, i) => {
            const color = i === 0 ? C_APROB : i === 1 ? C_DESP : C_TRAN;
            return (
              <div key={f.clave} className="rounded-xl border p-4" style={{ borderColor: `${color}40`, background: `${color}12` }}>
                <p className="text-[11px] uppercase tracking-widest font-semibold flex items-center gap-1" style={{ color }}>
                  <Timer className="w-3 h-3" /> {f.fase}
                </p>
                <p className="text-3xl font-bold tabular-nums mt-1" style={{ color }}>{f.dias ?? "—"}<span className="text-sm font-medium text-slate-500"> d</span></p>
                <p className="text-[11px] text-slate-500 mt-1">{f.n.toLocaleString("es-PE")} envíos con esta fase</p>
              </div>
            );
          })}
        </div>

        {/* Stacked por periodo */}
        {fasesPeriodo.length > 0 && (
          <>
            <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Composición por periodo (mes de pedido)</h4>
            <ResponsiveContainer width="100%" height={340}>
              <BarChart data={fasesPeriodo} margin={{ top: 8, right: 16, left: 0, bottom: 40 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="periodo" tick={{ fill: "#94a3b8", fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={50} />
                <YAxis tickFormatter={(v) => `${v}d`} tick={{ fill: "#64748b", fontSize: 11 }} />
                <Tooltip {...tipTip} formatter={(v: any, n: any) => [`${v} días`, n]} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} verticalAlign="top" height={30} />
                <Bar dataKey="aprobacion" stackId="f" name="Pedido → Aprobación" fill={C_APROB} />
                <Bar dataKey="despacho" stackId="f" name="Aprobación → Envío" fill={C_DESP} />
                <Bar dataKey="transito" stackId="f" name="Envío → Recepción" fill={C_TRAN} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p className="text-[11px] text-slate-500 mt-2">
              Nota: como cada fase usa una base distinta (no todos los envíos tienen las 4 fechas), la altura total es una suma de promedios independientes, no la demora de un envío “promedio” real.
            </p>
          </>
        )}
      </section>
    </div>
  );
}
