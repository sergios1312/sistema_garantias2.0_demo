"use client";

import { Clock } from "lucide-react";
import { tablaPlazos } from "@/lib/estadisticas-web";

// Tabla de referencia: tiempo ideal (plazo aceptable) y máximo (el doble) por
// tipo de trabajo, en días hábiles. Son los umbrales con los que se clasifica el
// RTAT (A TIEMPO ≤ ideal · APLAZADO ≤ máximo · ATRASADO > máximo).
export function TablaPlazos() {
  const plazos = tablaPlazos();
  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <Clock className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
          Tiempos ideales y máximos de reparación
        </h3>
      </div>
      <p className="text-xs text-slate-600 mb-4">
        Tiempo <span className="text-emerald-400 font-medium">ideal</span> (plazo aceptable) y{" "}
        <span className="text-amber-400 font-medium">máximo</span> (el doble) por tipo de trabajo, en días hábiles.
        La clasificación RTAT usa estos umbrales.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
              <th className="py-2 pr-4 font-semibold">Tipo de trabajo</th>
              <th className="py-2 px-3 font-semibold text-right text-emerald-400">Ideal (días)</th>
              <th className="py-2 pl-3 font-semibold text-right text-amber-400">Máximo (×2)</th>
            </tr>
          </thead>
          <tbody>
            {plazos.map((p) => (
              <tr key={p.tipoTrabajo} className="border-b border-slate-800/50 hover:bg-slate-800/30">
                <td className="py-2 pr-4 text-slate-300">{p.tipoTrabajo}</td>
                <td className="py-2 px-3 text-right text-emerald-300 font-medium tabular-nums">{p.aceptable}</td>
                <td className="py-2 pl-3 text-right text-amber-300 font-medium tabular-nums">{p.maximo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
