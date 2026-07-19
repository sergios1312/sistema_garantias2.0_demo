"use client";

import { useEffect, useState, useCallback } from "react";
import { X, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { urlWeb, urlThumb } from "@/lib/imagenes";

interface Props {
  codigo: string;
  nombre: string;
  imagenes: string[];
  onClose: () => void;
}

/**
 * Lightbox con la(s) imagen(es) grande(s) de un repuesto.
 * - Carrusel + tira de miniaturas si hay más de una.
 * - Cierra con Esc o clic fuera; navega con ← →.
 * - La imagen grande solo se descarga al abrir el modal (no en la lista).
 */
export function ModalImagenesRepuesto({ codigo, nombre, imagenes, onClose }: Props) {
  const total = imagenes.length;
  const [idx, setIdx] = useState(0);
  const [cargando, setCargando] = useState(true);

  const ir = useCallback((delta: number) => {
    setCargando(true);
    setIdx((i) => (i + delta + total) % total);
  }, [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft" && total > 1) ir(-1);
      else if (e.key === "ArrowRight" && total > 1) ir(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, ir, total]);

  if (!total) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Encabezado */}
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-slate-800">
          <div className="min-w-0">
            <p className="font-mono text-indigo-400 text-[11px] font-bold">{codigo}</p>
            <p className="text-slate-200 text-sm truncate">{nombre}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Cerrar (Esc)"
            className="shrink-0 p-2 -m-2 text-slate-400 hover:text-red-400 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Imagen grande */}
        <div className="relative flex-1 flex items-center justify-center bg-slate-950 min-h-[280px] p-3">
          {cargando && (
            <Loader2 className="absolute w-7 h-7 text-slate-600 animate-spin" />
          )}
          <img
            key={imagenes[idx]}
            src={urlWeb(imagenes[idx])}
            alt={`${nombre} (${idx + 1})`}
            onLoad={() => setCargando(false)}
            onError={() => setCargando(false)}
            className="max-h-[62vh] max-w-full object-contain rounded-lg select-none"
          />

          {total > 1 && (
            <>
              <button
                type="button"
                onClick={() => ir(-1)}
                title="Anterior (←)"
                className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-full bg-black/60 hover:bg-black/80 text-white transition-colors"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => ir(1)}
                title="Siguiente (→)"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center rounded-full bg-black/60 hover:bg-black/80 text-white transition-colors"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
              <span className="absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-black/70 text-[11px] text-slate-200 font-medium">
                {idx + 1} / {total}
              </span>
            </>
          )}
        </div>

        {/* Tira de miniaturas */}
        {total > 1 && (
          <div className="flex gap-2 px-3 py-3 border-t border-slate-800 overflow-x-auto">
            {imagenes.map((b, i) => (
              <button
                key={b}
                type="button"
                onClick={() => { setCargando(true); setIdx(i); }}
                className={`shrink-0 rounded-md overflow-hidden border-2 transition-all ${
                  i === idx ? "border-indigo-500" : "border-transparent opacity-50 hover:opacity-100"
                }`}
              >
                <img src={urlThumb(b)} loading="lazy" alt="" className="w-12 h-12 object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
