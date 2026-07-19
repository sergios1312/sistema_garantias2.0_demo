"use client";

import { useState } from "react";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  Legend, ResponsiveContainer, LabelList, ReferenceLine, Label,
} from "recharts";
import { Boxes } from "lucide-react";
import type { EvolucionEquipoRowRtat } from "@/lib/estadisticas-web";

// Copia del gráfico "Eficiencia y volumen por equipo" del dashboard, pero con
// DOS líneas extra: ETD y TAT recalculados con el RTAT real (líneas punteadas).
// Sólido = SLA (antes RTAT) · Punteado = RTAT (tiempo real).
interface Props {
  evolucionData: EvolucionEquipoRowRtat[];
  sucursalData: EvolucionEquipoRowRtat[];
}
type Tab = "evolucion" | "sucursal";

const EQUIPOS = [
  { key: "Dron", fill: "#3b82f6" },
  { key: "Generador", fill: "#06b6d4" },
  { key: "Bateria", fill: "#d946ef" },
  { key: "Otros", fill: "#64748b" },
] as const;

const PCT_NAMES = new Set([
  "Eficiencia ETD (SLA)", "Eficiencia TAT (SLA)",
  "Eficiencia ETD (RTAT)", "Eficiencia TAT (RTAT)",
]);

function TooltipEq({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d: EvolucionEquipoRowRtat = payload[0]?.payload;
  return (
    <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
      <p style={{ color: "#94a3b8", marginBottom: 6, fontWeight: 600 }}>{label}</p>
      {payload.map((e: any) => (
        <p key={e.name} style={{ color: e.color ?? "#e2e8f0", margin: "2px 0" }}>
          <span style={{ fontWeight: 600 }}>{e.name}:</span> {PCT_NAMES.has(e.name) ? `${Number(e.value).toFixed(1)}%` : `${e.value} casos`}
        </p>
      ))}
      <p style={{ color: "#94a3b8", marginTop: 6, paddingTop: 6, borderTop: "1px solid #334155" }}>
        Demora SLA: {d.rtatPromedio ?? "—"} d · Demora RTAT: {d.rtatRealPromedio ?? "—"} d
      </p>
    </div>
  );
}

function Grafica({ data, xKey }: { data: EvolucionEquipoRowRtat[]; xKey: "periodo" | "sucursal" }) {
  const esSucursal = xKey === "sucursal";
  return (
    <ResponsiveContainer width="100%" height={430}>
      <ComposedChart data={data} barCategoryGap="25%" margin={{ top: 20, right: 16, left: 10, bottom: esSucursal ? 40 : 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
        <XAxis
          dataKey={xKey}
          tick={{ fill: "#94a3b8", fontSize: 11 }}
          interval={0}
          angle={esSucursal ? -35 : 0}
          textAnchor={esSucursal ? "end" : "middle"}
          height={esSucursal ? 60 : 20}
        />
        <YAxis yAxisId="left" tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} />
        <YAxis yAxisId="right" orientation="right" domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: "#64748b", fontSize: 11 }} axisLine={false} tickLine={false} />
        <Tooltip content={<TooltipEq />} />
        <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} verticalAlign="top" height={50} />

        {EQUIPOS.map((e, i) => (
          <Bar key={e.key} yAxisId="left" dataKey={e.key} stackId="a" fill={e.fill} radius={i === EQUIPOS.length - 1 ? [4, 4, 0, 0] : undefined}>
            <LabelList dataKey={(d: any) => (d[e.key] >= 3 ? d[e.key] : "")} position="center" fill="#fff" fontSize={10} />
          </Bar>
        ))}

        {/* Línea invisible para anclar el total encima de la pila */}
        <Line yAxisId="left" dataKey="totalCasos" stroke="none" legendType="none" isAnimationActive={false}>
          <LabelList dataKey={(d: EvolucionEquipoRowRtat) => (d.totalCasos > 0 ? `${d.totalCasos}` : "")} position="top" fill="#94a3b8" fontSize={11} fontWeight={700} offset={10} />
        </Line>

        <ReferenceLine yAxisId="right" y={90} stroke="#eab308" strokeDasharray="6 6" strokeOpacity={0.6} ifOverflow="extendDomain">
          <Label value="Meta 90%" position="top" fill="#eab308" fontSize={11} fontWeight={700} offset={6} />
        </ReferenceLine>

        <Line yAxisId="right" type="monotone" dataKey="eficienciaETD" name="Eficiencia ETD (SLA)" stroke="#22c55e" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
        <Line yAxisId="right" type="monotone" dataKey="eficienciaTAT" name="Eficiencia TAT (SLA)" stroke="#eab308" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
        <Line yAxisId="right" type="monotone" dataKey="eficienciaETDrtat" name="Eficiencia ETD (RTAT)" stroke="#22c55e" strokeWidth={2.5} strokeDasharray="5 4" dot={{ r: 3 }} activeDot={{ r: 5 }} />
        <Line yAxisId="right" type="monotone" dataKey="eficienciaTATrtat" name="Eficiencia TAT (RTAT)" stroke="#eab308" strokeWidth={2.5} strokeDasharray="5 4" dot={{ r: 3 }} activeDot={{ r: 5 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function EvolucionEquiposRtat({ evolucionData, sucursalData }: Props) {
  const [tab, setTab] = useState<Tab>("evolucion");
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Boxes className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
          Eficiencia y volumen por equipo — SLA vs RTAT
        </h3>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        Copia del gráfico oficial + 2 líneas extra de ETD/TAT recalculadas con el RTAT real. Sólido = SLA (antes RTAT) · punteado = RTAT.
      </p>

      <div className="flex gap-1 mb-5 border-b border-slate-800 overflow-x-auto">
        <button
          onClick={() => setTab("evolucion")}
          className={`shrink-0 whitespace-nowrap px-2.5 sm:px-4 py-2 text-xs font-semibold transition-all border-b-2 -mb-px ${tab === "evolucion" ? "border-indigo-500 text-indigo-300" : "border-transparent text-slate-500 hover:text-slate-300"}`}
        >
          📈 Evolución Temporal
        </button>
        <button
          onClick={() => setTab("sucursal")}
          className={`shrink-0 whitespace-nowrap px-2.5 sm:px-4 py-2 text-xs font-semibold transition-all border-b-2 -mb-px ${tab === "sucursal" ? "border-indigo-500 text-indigo-300" : "border-transparent text-slate-500 hover:text-slate-300"}`}
        >
          🏢 Comparativa por Sucursal
        </button>
      </div>

      {tab === "evolucion"
        ? <Grafica data={evolucionData} xKey="periodo" />
        : <Grafica data={sucursalData} xKey="sucursal" />}
    </section>
  );
}
