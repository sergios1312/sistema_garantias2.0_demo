"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { updateRastreoActivo } from "@/app/(dashboard)/inventario/config-actions";

export function ToggleRastreo({ inicial }: { inicial: boolean }) {
  const [activo, setActivo] = useState(inicial);
  const [guardando, setGuardando] = useState(false);

  async function toggle() {
    const nuevo = !activo;
    setGuardando(true);
    setActivo(nuevo); // optimista
    const res = await updateRastreoActivo(nuevo);
    if (res.error) {
      setActivo(!nuevo); // revertir
      alert(res.error);
    }
    setGuardando(false);
  }

  return (
    <div className="flex items-center justify-between gap-4 p-4 rounded-xl bg-slate-900/60 border border-slate-800">
      <div className="flex items-start gap-3">
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-teal-500/10 border border-teal-500/20 shrink-0">
          <Search className="w-4 h-4 text-teal-400" />
        </div>
        <div>
          <p className="text-sm font-bold text-slate-200">Rastreo público de casos</p>
          <p className="text-xs text-slate-500 mt-0.5 max-w-md">
            Permite a los clientes ver el estado de su caso desde el formulario público
            (con su código de seguimiento o N° de caso + serie). Mientras esté apagado,
            queda totalmente oculto.
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={toggle}
        disabled={guardando}
        aria-pressed={activo}
        className="py-2 -my-2 px-1 -mx-1 flex-shrink-0 disabled:opacity-50"
        title={activo ? "Activado" : "Desactivado"}
      >
        <span
          className={`relative block w-12 h-6 rounded-full transition-colors ${
            activo ? "bg-emerald-600" : "bg-slate-600"
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
              activo ? "translate-x-6" : ""
            }`}
          />
        </span>
      </button>
    </div>
  );
}
