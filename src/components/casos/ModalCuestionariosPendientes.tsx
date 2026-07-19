"use client";

import { useState, useEffect, useMemo } from "react";
import { X, Loader2, Calendar, FileText, ArrowRight, CheckCircle2, MapPin } from "lucide-react";
import { obtenerCuestionariosPendientes } from "@/app/(dashboard)/casos/casos-actions";

interface Props {
  onClose: () => void;
  onSelectCuestionario: (cuestionario: any) => void;
}

export function ModalCuestionariosPendientes({ onClose, onSelectCuestionario }: Props) {
  const [cuestionarios, setCuestionarios] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"nuevos" | "procesados">("nuevos");

  useEffect(() => {
    obtenerCuestionariosPendientes()
      .then((data) => {
        if (!Array.isArray(data)) {
          setError("Error al cargar cuestionarios.");
        } else {
          setCuestionarios(data);
        }
      })
      .catch((err) => {
        console.error(err);
        setError("Error de red al cargar.");
      })
      .finally(() => setLoading(false));
  }, []);

  const { nuevos, procesados } = useMemo(() => {
    const n: any[] = [];
    const p: any[] = [];
    cuestionarios.forEach((c) => {
      if (c.casos && c.casos.length > 0) {
        p.push(c);
      } else {
        n.push(c);
      }
    });
    return { nuevos: n, procesados: p };
  }, [cuestionarios]);

  const listaAMostrar = tab === "nuevos" ? nuevos : procesados;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-white">Formularios Recibidos</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Gestiona los cuestionarios enviados por los clientes.
            </p>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-100 transition-colors p-1.5 hover:bg-slate-800 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-slate-800 shrink-0">
          <button
            onClick={() => setTab("nuevos")}
            className={`flex-1 py-3 text-sm font-semibold transition-all border-b-2 ${
              tab === "nuevos"
                ? "text-indigo-400 border-indigo-500 bg-indigo-500/5"
                : "text-slate-500 border-transparent hover:text-slate-300 hover:bg-slate-800/50"
            }`}
          >
            Nuevos ({nuevos.length})
          </button>
          <button
            onClick={() => setTab("procesados")}
            className={`flex-1 py-3 text-sm font-semibold transition-all border-b-2 ${
              tab === "procesados"
                ? "text-green-400 border-green-500 bg-green-500/5"
                : "text-slate-500 border-transparent hover:text-slate-300 hover:bg-slate-800/50"
            }`}
          >
            Procesados ({procesados.length})
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mb-3" />
              <p className="text-sm text-slate-400">Cargando...</p>
            </div>
          ) : error ? (
            <div className="p-4 bg-red-900/30 border border-red-700/50 rounded-xl text-center">
              <p className="text-sm text-red-400">{error}</p>
            </div>
          ) : listaAMostrar.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <div className="w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mb-3">
                <FileText className="w-8 h-8 text-slate-600" />
              </div>
              <p className="text-sm font-semibold text-slate-300">
                {tab === "nuevos" ? "No hay formularios nuevos" : "No hay formularios procesados"}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3">
              {listaAMostrar.map((c) => (
                <div
                  key={c.id}
                  className="bg-slate-800/50 hover:bg-slate-800 border border-slate-700 rounded-xl p-4 transition-colors cursor-pointer flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center group"
                  onClick={() => onSelectCuestionario(c)}
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-slate-200 text-sm">
                        {c.clientes?.nombre || "Cliente Desconocido"}
                      </span>
                      <span className="text-[10px] px-2 py-0.5 bg-indigo-900/40 text-indigo-300 border border-indigo-700/50 rounded-full">
                        {c.equipos?.modelo || "Modelo no especificado"}
                      </span>
                      {c.casos && c.casos.length > 0 ? (
                        <span className="text-[9px] px-2 py-0.5 bg-green-900/40 text-green-400 border border-green-700/50 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-2.5 h-2.5" />
                          {c.casos.length === 1
                            ? `Caso ${c.casos[0].numeracion_caso}`
                            : `Casos ${c.casos.map((k: any) => k.numeracion_caso).join(", ")}`}
                        </span>
                      ) : (
                        c.sucursales?.nombre_ciudad && (
                          <span className="text-[10px] px-2 py-0.5 bg-slate-700/50 text-slate-300 border border-slate-600/50 rounded-full flex items-center gap-1">
                            <MapPin className="w-2.5 h-2.5" />
                            {c.sucursales.nombre_ciudad}
                          </span>
                        )
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
                      <span className="flex items-center gap-1 shrink-0">
                        <Calendar className="w-3.5 h-3.5" />
                        {new Date(c.created_at).toLocaleDateString()}
                      </span>
                      <span className="flex items-center gap-1 min-w-0 flex-1">
                        <FileText className="w-3.5 h-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">{c.descripcion}</span>
                      </span>
                    </div>
                  </div>

                  <button className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-700 text-slate-300 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
