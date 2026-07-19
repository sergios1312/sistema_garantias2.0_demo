"use client";

import { useState } from "react";
import { Search, Loader2, Package, AlertCircle, CheckCircle2, Info } from "lucide-react";
import { normalizarCodigo, type ResultadoRastreo } from "@/lib/rastreo";

// Formatea fechas YYYY-MM-DD (sin hora) e ISO sin saltos de día por timezone.
function fmtFecha(f: string): string {
  try {
    const soloFecha = /^\d{4}-\d{2}-\d{2}$/.test(f);
    const d = soloFecha ? new Date(f + "T12:00:00") : new Date(f);
    if (isNaN(d.getTime())) return f;
    return d.toLocaleDateString("es-PE", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return f;
  }
}

export function FormularioRastreo() {
  const [modo, setModo] = useState<"codigo" | "caso">("codigo");
  const [codigo, setCodigo] = useState("");
  const [numeracion, setNumeracion] = useState("");
  const [serie, setSerie] = useState("");
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoRastreo | null>(null);
  const [error, setError] = useState("");

  async function buscar(e: React.FormEvent) {
    e.preventDefault();
    setCargando(true);
    setError("");
    setResultado(null);
    try {
      const body =
        modo === "codigo"
          ? { codigo: normalizarCodigo(codigo) }
          : { numeracion: numeracion.trim(), serie: serie.trim() };
      const res = await fetch("/api/rastreo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.status === 404) {
        setError("El rastreo no está disponible en este momento.");
        return;
      }
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "No se pudo consultar el caso.");
        return;
      }
      if (!json.encontrado) {
        setError(
          "No encontramos ningún caso con esos datos. Para conocer tu número de caso, contacta con el técnico de tu sucursal."
        );
        return;
      }
      setResultado(json as ResultadoRastreo);
    } catch {
      setError("Error de conexión. Intenta nuevamente.");
    } finally {
      setCargando(false);
    }
  }

  return (
    <div className="w-full max-w-2xl mx-auto space-y-6">
      {/* Tarjeta de búsqueda */}
      <div className="bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl">
        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-slate-900/60 rounded-xl border border-slate-700/50 mb-6">
          <button
            type="button"
            onClick={() => setModo("codigo")}
            className={`flex-1 py-2.5 rounded-lg text-sm font-medium leading-tight transition-colors ${
              modo === "codigo" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            Código de seguimiento
          </button>
          <button
            type="button"
            onClick={() => setModo("caso")}
            className={`flex-1 py-2.5 rounded-lg text-sm font-medium leading-tight transition-colors ${
              modo === "caso" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            N° de caso + serie
          </button>
        </div>

        <form onSubmit={buscar} className="space-y-4">
          {modo === "codigo" ? (
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-1.5">Código de seguimiento</label>
              <input
                value={codigo}
                onChange={(e) => setCodigo(e.target.value.toUpperCase())}
                placeholder="Ej. ABC234"
                maxLength={6}
                className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white text-center text-lg tracking-[0.3em] uppercase placeholder:tracking-normal placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">N° de caso</label>
                  <input
                    value={numeracion}
                    onChange={(e) => setNumeracion(e.target.value)}
                    placeholder="Ej. 0123"
                    className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1.5">Serie del equipo</label>
                  <input
                    value={serie}
                    onChange={(e) => setSerie(e.target.value)}
                    placeholder="Serie"
                    className="w-full bg-slate-900/80 border border-slate-700 rounded-xl px-4 py-3 text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                  />
                </div>
              </div>
              <p className="flex items-start gap-1.5 text-xs text-slate-500">
                <Info className="w-3.5 h-3.5 flex-shrink-0 mt-0.5 text-slate-400" />
                ¿No conoces tu N° de caso? Solicítalo al servicio técnico de tu sucursal.
              </p>
            </div>
          )}

          <button
            type="submit"
            disabled={cargando}
            className="w-full py-3.5 rounded-xl font-semibold text-white bg-gradient-to-r from-emerald-600 to-emerald-500 hover:from-emerald-500 hover:to-emerald-400 disabled:opacity-50 transition-all flex items-center justify-center gap-2"
          >
            {cargando ? <Loader2 className="w-5 h-5 animate-spin" /> : <Search className="w-5 h-5" />}
            {cargando ? "Buscando…" : "Rastrear mi caso"}
          </button>
        </form>

        {error && (
          <div className="mt-4 flex items-start gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-amber-300 text-sm">
            <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Resultado */}
      {resultado?.encontrado && (
        <div className="bg-slate-800/60 backdrop-blur-xl border border-slate-700/50 rounded-2xl p-6 sm:p-8 shadow-2xl">
          {/* Estado actual + modelo */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 uppercase tracking-wider mb-1">Estado actual</p>
              <p className="text-xl font-bold text-white">{resultado.etapa.etiqueta}</p>
            </div>
            {resultado.modelo && (
              <div className="flex items-center gap-2 text-slate-300 text-sm bg-slate-900/60 rounded-lg px-3 py-2 max-w-[60%] sm:max-w-none truncate whitespace-nowrap shrink-0">
                <Package className="w-4 h-4 text-emerald-400 shrink-0" />
                {resultado.modelo}
              </div>
            )}
          </div>

          {/* Barra de progreso */}
          <div className="mb-6">
            <div className="h-2.5 bg-slate-900 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full transition-all"
                style={{ width: `${resultado.etapa.progreso}%` }}
              />
            </div>
            <p className="mt-1.5 text-right text-xs text-slate-500">{resultado.etapa.progreso}%</p>
          </div>

          {/* Fecha estimada de término (aproximada) */}
          {resultado.estimacion && (
            <p className="mb-6 text-sm text-slate-200 bg-emerald-500/5 border border-emerald-500/20 rounded-lg px-4 py-3">
              📅 <span className="text-slate-400">Término estimado:</span>{" "}
              <span className="font-medium text-emerald-300">{resultado.estimacion}</span>
            </p>
          )}

          {/* Línea de tiempo */}
          {resultado.hitos.length > 0 && (
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-wider mb-3">Seguimiento</p>
              <ol className="relative border-l border-slate-700 ml-2 space-y-4">
                {resultado.hitos.map((h, i) => (
                  <li key={i} className="ml-5">
                    <span className="absolute -left-[7px] w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-slate-800" />
                    <p className="text-sm text-white">{h.titulo}</p>
                    <p className="text-xs text-slate-500">{fmtFecha(h.fecha)}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <p className="mt-6 text-xs text-slate-500 text-center flex items-center justify-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            Para conocer tu número de caso o más detalles, contacta al técnico de tu sucursal.
          </p>
        </div>
      )}
    </div>
  );
}
