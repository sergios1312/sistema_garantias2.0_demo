"use client";

import { useMemo, useState, useEffect } from "react";
import { Globe, Lock, Clock, PencilLine, Loader2, EyeOff } from "lucide-react";
import type { Caso } from "@/types/casos.types";
import {
  tablaPlazos,
  comparativaTiemposGlobal,
  comparativaTiemposPorTipo,
  comparativaTiemposPorSucursal,
  comparativaTiemposPorPeriodo,
  evolucionEquiposRtat,
  sucursalEquiposRtat,
  semaforoEvolucionRtat,
} from "@/lib/estadisticas-web";
import type { ContrasteEdiciones } from "@/lib/estadisticas-web-ediciones";
import { obtenerContrasteEdiciones } from "@/app/(dashboard)/estadisticas/estadisticas-web-actions";
import { ComparativaTiempos } from "@/components/estadisticas/ComparativaTiempos";
import { EvolucionEquiposRtat } from "@/components/estadisticas/EvolucionEquiposRtat";
import { SemaforoRtat } from "@/components/estadisticas/SemaforoRtat";

// ─── Estadísticas Web ─────────────────────────────────────────
// Pestaña de auditoría del sesgo de medición. Acceso restringido (ver
// puedeVerEstadisticasWeb en @/lib/permisos). Bloques: tabla de tiempos
// aceptables/máximos, comparativa de 3 tiempos (SLA/RTAT/Duración), copias de
// los gráficos oficiales con RTAT, y contraste de tiempos editados vs no editados.
interface Props {
  casos: Caso[];
}

export function EstadisticasWeb({ casos }: Props) {
  const plazos = useMemo(() => tablaPlazos(), []);

  // Comparativa de los 3 tiempos (SLA / RTAT / Duración).
  const triGlobal = useMemo(() => comparativaTiemposGlobal(casos), [casos]);
  const triPorTipo = useMemo(() => comparativaTiemposPorTipo(casos), [casos]);
  const triPorSucursal = useMemo(() => comparativaTiemposPorSucursal(casos), [casos]);
  const triPorPeriodo = useMemo(() => comparativaTiemposPorPeriodo(casos), [casos]);

  // Copias de los gráficos oficiales con la dimensión RTAT añadida.
  const evoEquiposRtat = useMemo(() => evolucionEquiposRtat(casos), [casos]);
  const sucEquiposRtat = useMemo(() => sucursalEquiposRtat(casos), [casos]);
  const semRtat = useMemo(() => semaforoEvolucionRtat(casos), [casos]);

  // Bloque 3 (ediciones): carga perezosa desde el servidor al montar la pestaña.
  const [ediciones, setEdiciones] = useState<ContrasteEdiciones | null>(null);
  const [edicionesError, setEdicionesError] = useState<string | null>(null);
  const [cargandoEd, setCargandoEd] = useState(true);
  useEffect(() => {
    let vivo = true;
    obtenerContrasteEdiciones()
      .then((res) => {
        if (!vivo) return;
        if ("error" in res) setEdicionesError(res.error);
        else setEdiciones(res.data);
      })
      .catch(() => vivo && setEdicionesError("No se pudo cargar el contraste de ediciones."))
      .finally(() => vivo && setCargandoEd(false));
    return () => { vivo = false; };
  }, []);

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-600/15 border border-indigo-500/20 shrink-0">
            <Globe className="w-5 h-5 text-indigo-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-100">Estadísticas Web — Auditoría de medición</h2>
            <p className="text-xs text-slate-500 flex items-center gap-1.5">
              <Lock className="w-3 h-3" />
              Contraste entre la métrica reportada y la real · acceso restringido
            </p>
          </div>
        </div>
      </div>

      {/* ── Bloque 1: Tabla de tiempos aceptables vs máximos ───── */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <Clock className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
            Tiempos aceptables y máximos por tipo de trabajo
          </h3>
        </div>
        <p className="text-xs text-slate-600 mb-4">
          El tiempo <span className="text-emerald-400 font-medium">aceptable</span> es el plazo ideal (días hábiles).
          El <span className="text-amber-400 font-medium">máximo</span> es el doble. Todo lo que pase del máximo es atraso.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                <th className="py-2 pr-4 font-semibold">Tipo de trabajo</th>
                <th className="py-2 px-3 font-semibold text-right text-emerald-400">Aceptable (días háb.)</th>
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

      {/* ── Bloque 2: Comparativa de 3 tiempos (SLA/RTAT/Duración) ── */}
      <ComparativaTiempos global={triGlobal} porTipo={triPorTipo} porSucursal={triPorSucursal} porPeriodo={triPorPeriodo} />

      {/* ── Bloque 3: Eficiencia y volumen por equipo (SLA vs RTAT) ── */}
      <EvolucionEquiposRtat evolucionData={evoEquiposRtat} sucursalData={sucEquiposRtat} />

      {/* ── Bloque 4: Semáforo SLA vs RTAT por periodo ─────────── */}
      <SemaforoRtat data={semRtat} />

      {/* ── Bloque 5: Tiempos editados vs no editados ──────────── */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-3 sm:p-5">
        <div className="flex items-center gap-2 mb-1">
          <PencilLine className="w-4 h-4 text-slate-500" />
          <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-widest">
            Tiempos editados vs no editados
          </h3>
        </div>
        <p className="text-xs text-slate-600 mb-5">
          El SLA se mide <span className="text-slate-300">fecha de inicio → fecha de salida</span>. Al editar esas
          fechas (adelantar el inicio o atrasar la salida) el tiempo reportado <span className="text-red-400">encoge</span>.
          Aquí se reconstruye, desde el historial, el SLA <span className="text-red-400">original</span> de los casos
          editados y se contrasta con el <span className="text-emerald-400">reportado</span>.
        </p>

        {cargandoEd ? (
          <div className="flex items-center gap-2 text-sm text-slate-500 py-8 justify-center">
            <Loader2 className="w-4 h-4 animate-spin" /> Reconstruyendo desde el historial…
          </div>
        ) : edicionesError ? (
          <p className="text-sm text-red-400/80 py-6 text-center">{edicionesError}</p>
        ) : !ediciones || ediciones.nEditados === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">No hay casos con ediciones de fecha registradas.</p>
        ) : (
          <>
            {/* Comparación de promedios */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-4">
                <p className="text-[11px] uppercase tracking-widest text-emerald-400/80 font-semibold">SLA reportado (editados)</p>
                <p className="text-3xl font-bold text-emerald-300 tabular-nums mt-1">{ediciones.avgReportadoEditados ?? "—"}</p>
                <p className="text-[11px] text-slate-500 mt-1">días hábiles · lo que muestran las stats</p>
              </div>
              <div className="rounded-xl border border-red-500/25 bg-red-500/[0.07] p-4">
                <p className="text-[11px] uppercase tracking-widest text-red-400/80 font-semibold">SLA real (sin editar)</p>
                <p className="text-3xl font-bold text-red-300 tabular-nums mt-1">{ediciones.avgOriginalEditados ?? "—"}</p>
                <p className="text-[11px] text-slate-500 mt-1">promedio · mediana {ediciones.medOriginalEditados ?? "—"} días háb.</p>
              </div>
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/[0.07] p-4">
                <p className="text-[11px] uppercase tracking-widest text-amber-400/80 font-semibold flex items-center gap-1">
                  <EyeOff className="w-3 h-3" /> Días ocultos
                </p>
                <p className="text-3xl font-bold text-amber-300 tabular-nums mt-1">{ediciones.totalDiasOcultos.toLocaleString("es-PE")}</p>
                <p className="text-[11px] text-slate-500 mt-1">total · prom. {ediciones.avgOcultosEditados ?? "—"} · mediana {ediciones.medOcultosEditados ?? "—"} por caso</p>
              </div>
              <div className="rounded-xl border border-slate-700 bg-slate-800/40 p-4">
                <p className="text-[11px] uppercase tracking-widest text-slate-400 font-semibold">SLA no editados</p>
                <p className="text-3xl font-bold text-slate-200 tabular-nums mt-1">{ediciones.avgSlaNoEditados ?? "—"}</p>
                <p className="text-[11px] text-slate-500 mt-1">días hábiles · {ediciones.nNoEditados.toLocaleString("es-PE")} casos</p>
              </div>
            </div>

            <p className="text-xs text-slate-500 mb-6">
              {ediciones.nEditados} casos editados: reportan en promedio <span className="text-emerald-300">{ediciones.avgReportadoEditados}</span> días,
              pero en realidad tardaron <span className="text-red-300">{ediciones.avgOriginalEditados}</span> (mediana {ediciones.medOriginalEditados}) —
              incluso por encima de los <span className="text-slate-300">{ediciones.avgSlaNoEditados}</span> días de los no editados.
            </p>

            {/* Desglose por editor */}
            {ediciones.editores.length > 0 && (
              <div className="mb-6">
                <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Quién editó fechas (que encogen el tiempo)</h4>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                        <th className="py-2 pr-4 font-semibold">Usuario</th>
                        <th className="py-2 px-2 font-semibold text-right">Inicio→adelante</th>
                        <th className="py-2 px-2 font-semibold text-right">Salida→atrás</th>
                        <th className="py-2 pl-2 font-semibold text-right text-amber-400">Días restados</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ediciones.editores.map((e) => (
                        <tr key={e.usuario} className="border-b border-slate-800/50 hover:bg-slate-800/30">
                          <td className="py-2 pr-4 text-slate-300">{e.nombre}</td>
                          <td className="py-2 px-2 text-right text-slate-300 tabular-nums">{e.inicioAdelante}</td>
                          <td className="py-2 px-2 text-right text-slate-300 tabular-nums">{e.salidaAtras}</td>
                          <td className="py-2 pl-2 text-right text-amber-300 tabular-nums font-semibold">{e.diasEncogidos.toLocaleString("es-PE")}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Casos con más días ocultos */}
            <h4 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Casos con más días ocultos</h4>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-slate-500 border-b border-slate-800">
                    <th className="py-2 pr-4 font-semibold">Caso</th>
                    <th className="py-2 px-2 font-semibold">Tipo</th>
                    <th className="py-2 px-2 font-semibold">Sede</th>
                    <th className="py-2 px-2 font-semibold text-right text-emerald-400">Reportado</th>
                    <th className="py-2 px-2 font-semibold text-right text-red-400">Real</th>
                    <th className="py-2 pl-2 font-semibold text-right text-amber-400">Ocultos</th>
                  </tr>
                </thead>
                <tbody>
                  {ediciones.ejemplos.map((e) => (
                    <tr key={e.casoId} className="border-b border-slate-800/50 hover:bg-slate-800/30">
                      <td className="py-2 pr-4 text-slate-300 tabular-nums">{e.numeracionCaso}</td>
                      <td className="py-2 px-2 text-slate-400 truncate max-w-[180px]">{e.tipoTrabajo}</td>
                      <td className="py-2 px-2 text-slate-400">{e.sucursal}</td>
                      <td className="py-2 px-2 text-right text-emerald-300 tabular-nums">{e.slaReportado}</td>
                      <td className="py-2 px-2 text-right text-red-300 tabular-nums">{e.slaOriginal}</td>
                      <td className="py-2 pl-2 text-right text-amber-300 tabular-nums font-semibold">+{e.diasOcultos}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
