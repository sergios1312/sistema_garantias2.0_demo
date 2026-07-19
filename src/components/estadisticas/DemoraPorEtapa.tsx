"use client";

import { useState, useEffect } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, LabelList,
} from "recharts";
import { Layers, Loader2, Info } from "lucide-react";
import type { DemoraEtapaResultado, DemoraEtapaRow, DemoraEtapaPeriodoRow } from "@/lib/estadisticas-etapas";
import { obtenerDemoraPorEtapa } from "@/app/(dashboard)/estadisticas/estadisticas-etapas-actions";

// Barras apiladas: demora media (días) por etapa.
//   NO INGRESADO (formulario→ingreso) · EN REPARACIÓN (trabajo) · EN ESPERA (esperas).
// La clave de datos sigue llamándose `enProceso` (ver estadisticas-etapas.ts); solo
// cambian los rótulos visibles, porque "EN PROCESO" dejó de existir como estado en
// jul-2026 y mostrarlo aquí nombraba un estado fantasma.
const C_NOING = "#64748b"; // slate — espera pre-recepción
const C_PROC = "#3b82f6";  // azul — trabajo activo
const C_ESP = "#f59e0b";   // ámbar — en espera

type Tab = "evolucion" | "sucursal";
type Fila = DemoraEtapaRow | DemoraEtapaPeriodoRow;

function TooltipEtapa({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload as Fila;
  const total = (d.noIngresado + d.enProceso + d.enEspera).toFixed(1);
  return (
    <div style={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
      <p style={{ color: "#94a3b8", fontWeight: 600, marginBottom: 6 }}>{label} · {d.n} caso(s)</p>
      <p style={{ color: C_NOING, margin: "1px 0" }}>No ingresado: {d.noIngresado} d</p>
      <p style={{ color: C_PROC, margin: "1px 0" }}>En reparación: {d.enProceso} d</p>
      <p style={{ color: C_ESP, margin: "1px 0" }}>En espera: {d.enEspera} d</p>
      <p style={{ color: "#e2e8f0", marginTop: 4, paddingTop: 4, borderTop: "1px solid #334155" }}>Total: {total} d</p>
    </div>
  );
}

function Grafica({ data, xKey }: { data: Fila[]; xKey: "sucursal" | "periodo" }) {
  return (
    <ResponsiveContainer width="100%" height={400}>
      <BarChart data={data} margin={{ top: 20, right: 16, left: 0, bottom: 50 }} barCategoryGap="22%">
        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
        <XAxis dataKey={xKey} tick={{ fill: "#94a3b8", fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={60} />
        <YAxis tickFormatter={(v) => `${v}d`} tick={{ fill: "#64748b", fontSize: 11 }} />
        <Tooltip content={<TooltipEtapa />} cursor={{ fill: "#334155", opacity: 0.3 }} />
        <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} verticalAlign="top" height={30} />
        <Bar dataKey="noIngresado" stackId="e" name="No ingresado" fill={C_NOING} />
        <Bar dataKey="enProceso" stackId="e" name="En reparación" fill={C_PROC} />
        <Bar dataKey="enEspera" stackId="e" name="En espera" fill={C_ESP} radius={[3, 3, 0, 0]}>
          <LabelList
            dataKey={(d: Fila) => `${(d.noIngresado + d.enProceso + d.enEspera).toFixed(1)}d`}
            position="top"
            fill="#94a3b8"
            fontSize={10}
            fontWeight={600}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function DemoraPorEtapa() {
  const [tab, setTab] = useState<Tab>("evolucion");
  const [data, setData] = useState<DemoraEtapaResultado | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    obtenerDemoraPorEtapa()
      .then((res) => {
        if (!vivo) return;
        if ("error" in res) setError(res.error);
        else setData(res.data);
      })
      .catch(() => vivo && setError("No se pudo cargar la demora por etapa."))
      .finally(() => vivo && setCargando(false));
    return () => { vivo = false; };
  }, []);

  const sinDatos = !data || (tab === "sucursal" ? data.porSucursal.length === 0 : data.porPeriodo.length === 0);

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Layers className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">Demora media por etapa</h3>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        Días promedio que un caso pasa en cada etapa ·{" "}
        <span className="text-slate-500">NO INGRESADO</span> (formulario→ingreso) ·{" "}
        <span className="text-blue-400">EN REPARACIÓN</span> (trabajo) ·{" "}
        <span className="text-amber-400">EN ESPERA</span> (repuesto, marca, cotización)
        {data ? ` · ${data.nCasos} casos con historial reconstruible de ${data.nCasosTotal}` : ""}
      </p>

      {/* Tabs */}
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

      {cargando ? (
        <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" /> Reconstruyendo etapas desde el historial…
        </div>
      ) : error ? (
        <p className="text-sm text-red-400/80 py-6 text-center">{error}</p>
      ) : sinDatos ? (
        <p className="text-sm text-slate-500 py-6 text-center">No hay casos con historial de estados para reconstruir.</p>
      ) : tab === "evolucion" ? (
        <>
          <div className="flex items-start gap-2 mb-3 px-3 py-2 rounded-lg bg-amber-500/[0.07] border border-amber-500/20">
            <Info className="w-3.5 h-3.5 text-amber-400 mt-0.5 shrink-0" />
            <p className="text-[11px] text-amber-300/80">
              Solo se muestran los tiempos desde que existe registro del historial de estados. Los periodos anteriores no tienen datos reconstruibles, por lo que la serie arranca en el primer mes con registro.
            </p>
          </div>
          <Grafica data={data!.porPeriodo} xKey="periodo" />
        </>
      ) : (
        <Grafica data={data!.porSucursal} xKey="sucursal" />
      )}
    </section>
  );
}
