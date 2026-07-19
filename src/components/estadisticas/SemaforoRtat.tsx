"use client";

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LabelList,
} from "recharts";
import { Gauge } from "lucide-react";
import type { SemaforoRtatRow } from "@/lib/estadisticas-web";

// Copia del semáforo (apilado porcentual A TIEMPO/APLAZADO/ATRASADO) pero con
// DOS barras por periodo: izquierda = SLA (antes RTAT), derecha = RTAT real.
// Con el tiempo real, la porción roja (atrasado) crece: ahí se ve el sesgo.
interface Props {
  data: SemaforoRtatRow[];
}

const VERDE = "#22c55e";
const AMBAR = "#f59e0b";
const ROJO = "#ef4444";

function Tip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d: SemaforoRtatRow = payload[0]?.payload;
  return (
    <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
      <p style={{ color: "#94a3b8", fontWeight: 600, marginBottom: 6 }}>{label}</p>
      <p style={{ color: "#cbd5e1", margin: "2px 0", fontWeight: 600 }}>SLA (antes RTAT) · {d.totalSla} casos</p>
      <p style={{ color: VERDE, margin: "1px 0" }}>A tiempo: {d.slaAT}% ({d.cSlaAT})</p>
      <p style={{ color: AMBAR, margin: "1px 0" }}>Aplazado: {d.slaAP}% ({d.cSlaAP})</p>
      <p style={{ color: ROJO, margin: "1px 0" }}>Atrasado: {d.slaAR}% ({d.cSlaAR})</p>
      <p style={{ color: "#cbd5e1", margin: "6px 0 2px", paddingTop: 6, borderTop: "1px solid #334155", fontWeight: 600 }}>RTAT real · {d.totalRtat} casos</p>
      <p style={{ color: VERDE, margin: "1px 0" }}>A tiempo: {d.rtatAT}% ({d.cRtatAT})</p>
      <p style={{ color: AMBAR, margin: "1px 0" }}>Aplazado: {d.rtatAP}% ({d.cRtatAP})</p>
      <p style={{ color: ROJO, margin: "1px 0" }}>Atrasado: {d.rtatAR}% ({d.cRtatAR})</p>
    </div>
  );
}

export function SemaforoRtat({ data }: Props) {
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Gauge className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
          Semáforo de eficiencia — SLA vs RTAT (por periodo)
        </h3>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        Cada periodo con dos barras: izquierda = SLA (antes RTAT), derecha = RTAT real. Con el tiempo real crece la porción roja (atrasado).
      </p>

      {data.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">Sin datos para el semáforo.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <div style={{ minWidth: Math.max(560, data.length * 82) }}>
              <ResponsiveContainer width="100%" height={420}>
                <BarChart data={data} margin={{ top: 20, right: 16, left: 0, bottom: 4 }} barCategoryGap="20%" barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="periodo" tick={{ fill: "#64748b", fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tick={{ fill: "#64748b", fontSize: 11 }} />
                  <Tooltip content={<Tip />} cursor={{ fill: "#334155", opacity: 0.3 }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} verticalAlign="top" height={30} />

                  {/* Pila SLA (sólida) */}
                  <Bar dataKey="slaAT" stackId="sla" name="A tiempo" fill={VERDE}>
                    <LabelList dataKey={(d: SemaforoRtatRow) => (d.slaAT >= 10 ? `${Math.round(d.slaAT)}%` : "")} position="center" fill="#fff" fontSize={9} />
                  </Bar>
                  <Bar dataKey="slaAP" stackId="sla" name="Aplazado" fill={AMBAR} />
                  <Bar dataKey="slaAR" stackId="sla" name="Atrasado" fill={ROJO} radius={[3, 3, 0, 0]} />

                  {/* Pila RTAT real (translúcida, con borde) */}
                  <Bar dataKey="rtatAT" stackId="rtat" fill={VERDE} fillOpacity={0.45} stroke={VERDE} strokeOpacity={0.7} legendType="none">
                    <LabelList dataKey={(d: SemaforoRtatRow) => (d.rtatAT >= 10 ? `${Math.round(d.rtatAT)}%` : "")} position="center" fill="#fff" fontSize={9} />
                  </Bar>
                  <Bar dataKey="rtatAP" stackId="rtat" fill={AMBAR} fillOpacity={0.45} stroke={AMBAR} strokeOpacity={0.7} legendType="none" />
                  <Bar dataKey="rtatAR" stackId="rtat" fill={ROJO} fillOpacity={0.45} stroke={ROJO} strokeOpacity={0.7} legendType="none" radius={[3, 3, 0, 0]}>
                    <LabelList dataKey={(d: SemaforoRtatRow) => (d.rtatAR >= 10 ? `${Math.round(d.rtatAR)}%` : "")} position="center" fill="#fff" fontSize={9} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 mt-2">
            Barra izquierda (sólida) = SLA (antes RTAT) · barra derecha (translúcida con borde) = RTAT real.
          </p>
        </>
      )}
    </section>
  );
}
