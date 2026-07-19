"use client";

import {
  BarChart, Bar, LabelList, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { Timer, TrendingUp } from "lucide-react";
import type { TriTiempo, TriTiempoGrupo } from "@/lib/estadisticas-web";

// Colores de la escala de "honestidad": SLA (el más bajo/favorable) → Duración (real).
const COLOR_SLA = "#38bdf8";      // sky
const COLOR_RTAT = "#f59e0b";     // amber
const COLOR_DURACION = "#f43f5e"; // rose

interface Props {
  global: TriTiempo;
  porTipo: TriTiempoGrupo[];
  porSucursal: TriTiempoGrupo[];
  porPeriodo: TriTiempoGrupo[];
}

const tooltipProps = {
  contentStyle: { background: "#1e293b", border: "1px solid #334155", borderRadius: 8 },
  labelStyle: { color: "#94a3b8" },
  itemStyle: { color: "#e2e8f0" },
  formatter: (v: any, name: any) => [`${v} días`, name] as [string, string],
};

// Barras agrupadas (por tipo / sucursal) con etiqueta numérica sobre cada barra.
function GraficaGrupos({ titulo, nota, data }: { titulo: string; nota: string; data: TriTiempoGrupo[] }) {
  const alto = Math.max(360, data.length * 34 + 90);
  return (
    <div className="mt-5">
      <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">{titulo}</h4>
      <p className="text-[11px] text-slate-600 mb-3">{nota}</p>
      <div className="overflow-x-auto">
        <div style={{ minWidth: Math.max(560, data.length * 78) }}>
          <ResponsiveContainer width="100%" height={alto}>
            <BarChart data={data} margin={{ top: 16, right: 16, left: 0, bottom: 70 }} barCategoryGap="22%">
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis
                dataKey="grupo"
                tick={{ fill: "#94a3b8", fontSize: 11 }}
                interval={0}
                angle={-35}
                textAnchor="end"
                height={70}
              />
              <YAxis tick={{ fill: "#64748b", fontSize: 11 }} label={{ value: "días", angle: -90, position: "insideLeft", fill: "#64748b", fontSize: 11 }} />
              <Tooltip {...tooltipProps} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} verticalAlign="top" height={30} />
              <Bar dataKey="sla" name="SLA (5 días/sem, desde inicio)" fill={COLOR_SLA} radius={[3, 3, 0, 0]}>
                <LabelList dataKey="sla" position="top" fill={COLOR_SLA} fontSize={9} />
              </Bar>
              <Bar dataKey="rtat" name="RTAT (6 días/sem, desde ingreso)" fill={COLOR_RTAT} radius={[3, 3, 0, 0]}>
                <LabelList dataKey="rtat" position="top" fill={COLOR_RTAT} fontSize={9} />
              </Bar>
              <Bar dataKey="duracion" name="Duración (calendario)" fill={COLOR_DURACION} radius={[3, 3, 0, 0]}>
                <LabelList dataKey="duracion" position="top" fill={COLOR_DURACION} fontSize={9} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

// Evolución temporal: 3 líneas (SLA/RTAT/Duración) por mes de cierre.
function GraficaEvolucion({ data }: { data: TriTiempoGrupo[] }) {
  return (
    <div className="mt-6">
      <div className="flex items-center gap-2 mb-1">
        <TrendingUp className="w-4 h-4 text-slate-500" />
        <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Evolución temporal (por mes de cierre)</h4>
      </div>
      <p className="text-[11px] text-slate-600 mb-3">
        Promedio mensual de cada tiempo. La separación entre las líneas es la brecha: cuanto más se abren, más difiere lo reportado de lo real.
      </p>
      <div className="overflow-x-auto">
        <div style={{ minWidth: Math.max(560, data.length * 60) }}>
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={data} margin={{ top: 8, right: 20, left: 0, bottom: 60 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
              <XAxis dataKey="grupo" tick={{ fill: "#94a3b8", fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={60} />
              <YAxis tick={{ fill: "#64748b", fontSize: 11 }} label={{ value: "días", angle: -90, position: "insideLeft", fill: "#64748b", fontSize: 11 }} />
              <Tooltip {...tooltipProps} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} verticalAlign="top" height={30} />
              <Line type="monotone" dataKey="sla" name="SLA" stroke={COLOR_SLA} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line type="monotone" dataKey="rtat" name="RTAT" stroke={COLOR_RTAT} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
              <Line type="monotone" dataKey="duracion" name="Duración" stroke={COLOR_DURACION} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

export function ComparativaTiempos({ global, porTipo, porSucursal, porPeriodo }: Props) {
  const gapRtat = parseFloat((global.rtat - global.sla).toFixed(1));
  const gapDur = parseFloat((global.duracion - global.sla).toFixed(1));

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Timer className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
          Comparativa de tiempos: SLA vs RTAT vs Duración
        </h3>
      </div>
      <p className="text-xs text-slate-600 mb-5">
        Tres formas de medir la misma demora, de la más favorable a la real. Universo:{" "}
        {global.n.toLocaleString("es-PE")} casos cerrados con las fechas necesarias.
      </p>

      {global.n === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No hay casos con las tres fechas para comparar.</p>
      ) : (
        <>
          {/* KPIs globales */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border p-4" style={{ borderColor: `${COLOR_SLA}40`, background: `${COLOR_SLA}12` }}>
              <p className="text-[11px] uppercase tracking-widest font-semibold" style={{ color: COLOR_SLA }}>SLA</p>
              <p className="text-3xl font-bold tabular-nums mt-1" style={{ color: COLOR_SLA }}>{global.sla}</p>
              <p className="text-[11px] text-slate-500 mt-1">días · desde inicio (editable), 5 días/sem</p>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: `${COLOR_RTAT}40`, background: `${COLOR_RTAT}12` }}>
              <p className="text-[11px] uppercase tracking-widest font-semibold" style={{ color: COLOR_RTAT }}>RTAT</p>
              <p className="text-3xl font-bold tabular-nums mt-1" style={{ color: COLOR_RTAT }}>{global.rtat}</p>
              <p className="text-[11px] text-slate-500 mt-1">días · desde ingreso, 6 días/sem · +{gapRtat} vs SLA</p>
            </div>
            <div className="rounded-xl border p-4" style={{ borderColor: `${COLOR_DURACION}40`, background: `${COLOR_DURACION}12` }}>
              <p className="text-[11px] uppercase tracking-widest font-semibold" style={{ color: COLOR_DURACION }}>Duración (real)</p>
              <p className="text-3xl font-bold tabular-nums mt-1" style={{ color: COLOR_DURACION }}>{global.duracion}</p>
              <p className="text-[11px] text-slate-500 mt-1">días calendario · +{gapDur} vs SLA</p>
            </div>
          </div>

          <p className="text-xs text-slate-500 mt-4">
            En promedio, lo que el cliente realmente espera (<span style={{ color: COLOR_DURACION }}>{global.duracion} días</span>)
            es <span className="text-slate-300 font-medium">{global.sla > 0 ? (global.duracion / global.sla).toFixed(1) : "—"}×</span> el
            SLA reportado (<span style={{ color: COLOR_SLA }}>{global.sla} días</span>).
          </p>

          <GraficaGrupos
            titulo="Por tipo de trabajo"
            nota="Ordenado por la brecha SLA → Duración (dónde más difiere lo reportado de lo real)."
            data={porTipo}
          />
          <GraficaGrupos
            titulo="Por sucursal"
            nota="Ordenado por la brecha SLA → Duración."
            data={porSucursal}
          />
          {porPeriodo.length > 0 && <GraficaEvolucion data={porPeriodo} />}
        </>
      )}
    </section>
  );
}
