"use client";

import type { Caso } from "@/types/casos.types";

interface Props {
  casos: Caso[];
}

function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

const SLA_BADGE: Record<string, string> = {
  "A TIEMPO": "bg-green-900/40 text-green-400 border-green-500/30",
  "APLAZADO":  "bg-yellow-900/40 text-yellow-400 border-yellow-500/30",
  "ATRASADO":  "bg-red-900/40 text-red-400 border-red-500/30",
};

export function TablaPrincipal({ casos }: Props) {
  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
      <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest mb-4">
        Tabla Principal de Casos
      </h3>
      <div className="overflow-x-auto max-h-none md:max-h-96 md:overflow-y-auto">
        <table className="w-full min-w-[800px] text-[11px]">
          <thead className="sticky top-0 bg-slate-800 z-10">
            <tr>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">N°</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Estado</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Sucursal</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Cliente</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Modelo</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Estado de caso</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Tipo Trabajo</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Ingreso</th>
              <th className="text-left px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Salida</th>
              <th className="text-right px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">RTAT (días)</th>
              <th className="text-center px-2 py-2 text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Clasificación RTAT</th>
            </tr>
          </thead>
          <tbody>
            {casos.map((c) => (
              <tr key={c.id} className="border-t border-slate-800 hover:bg-slate-800/40 transition-colors">
                <td className="px-2 py-1.5 text-slate-400 font-mono whitespace-nowrap">{c.numeracionCaso}</td>
                <td className="px-2 py-1.5 whitespace-nowrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border
                    ${c.estadoGeneral === "CERRADO"
                      ? "bg-indigo-900/40 text-indigo-300 border-indigo-500/30"
                      : "bg-amber-900/40 text-amber-300 border-amber-500/30"}`}>
                    {c.estadoGeneral}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-slate-300 truncate max-w-[90px]">{c.sucursal}</td>
                <td className="px-2 py-1.5 text-slate-400 max-w-[130px] truncate" title={c.cliente}>{c.cliente || "—"}</td>
                <td className="px-2 py-1.5 text-slate-400 max-w-[100px] truncate" title={c.modelo}>{c.modelo || "—"}</td>
                <td className="px-2 py-1.5 text-slate-400 max-w-[130px] truncate" title={c.estadoCaso}>{c.estadoCaso || "—"}</td>
                <td className="px-2 py-1.5 text-slate-400 max-w-[130px] truncate" title={c.tipoTrabajo}>{c.tipoTrabajo || "—"}</td>
                <td className="px-2 py-1.5 text-slate-400 font-mono whitespace-nowrap">{formatFecha(c.fechaIngreso)}</td>
                <td className="px-2 py-1.5 text-slate-400 font-mono whitespace-nowrap">{formatFecha(c.fechaSalida)}</td>
                <td className="px-2 py-1.5 text-right text-slate-300 font-mono font-semibold whitespace-nowrap">
                  {c.sla !== null ? c.sla : "—"}
                </td>
                <td className="px-2 py-1.5 text-center whitespace-nowrap">
                  {c.clasificacionSLA ? (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${SLA_BADGE[c.clasificacionSLA]}`}>
                      {c.clasificacionSLA}
                    </span>
                  ) : (
                    <span className="text-slate-600">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {casos.length === 0 && (
          <p className="text-center py-8 text-slate-600 text-sm">Sin datos para los filtros seleccionados.</p>
        )}
      </div>
      <p className="text-xs text-slate-600 mt-3">{casos.length} caso(s) mostrado(s)</p>
    </div>
  );
}                 
     