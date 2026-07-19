"use client";

import { useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { cambiarPasswordAction, type CuentaState } from "@/app/(dashboard)/cuenta/actions";
import { Loader2, KeyRound } from "lucide-react";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="flex items-center justify-center gap-2 py-2.5 px-5
                 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold
                 rounded-xl transition-all duration-200 shadow-lg shadow-indigo-500/20
                 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none
                 focus:ring-2 focus:ring-indigo-400"
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          Guardando...
        </>
      ) : (
        <>
          <KeyRound className="w-4 h-4" />
          Cambiar contraseña
        </>
      )}
    </button>
  );
}

const inputClass =
  "w-full bg-slate-900/50 border border-slate-800 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-slate-600";

const labelClass =
  "text-xs font-semibold text-slate-400 uppercase tracking-wider";

export function CambiarPasswordForm() {
  const [state, action] = useActionState<CuentaState | null, FormData>(
    cambiarPasswordAction,
    null
  );
  const formRef = useRef<HTMLFormElement>(null);

  // Limpiar los campos tras un cambio exitoso.
  useEffect(() => {
    if (state?.success) formRef.current?.reset();
  }, [state?.success]);

  return (
    <form ref={formRef} action={action} className="space-y-4 max-w-md">
      <div className="space-y-2">
        <label htmlFor="actual" className={labelClass}>
          Contraseña actual
        </label>
        <input
          id="actual"
          name="actual"
          type="password"
          required
          autoComplete="current-password"
          placeholder="••••••"
          className={inputClass}
        />
      </div>

      <div className="space-y-2">
        <label htmlFor="nueva" className={labelClass}>
          Nueva contraseña
        </label>
        <input
          id="nueva"
          name="nueva"
          type="password"
          required
          minLength={6}
          autoComplete="new-password"
          placeholder="Mínimo 6 caracteres"
          className={inputClass}
        />
        <p className="text-xs text-slate-500">Mínimo 6 caracteres. Sin otras restricciones.</p>
      </div>

      <div className="space-y-2">
        <label htmlFor="confirmacion" className={labelClass}>
          Repite la nueva contraseña
        </label>
        <input
          id="confirmacion"
          name="confirmacion"
          type="password"
          required
          minLength={6}
          autoComplete="new-password"
          placeholder="••••••"
          className={inputClass}
        />
      </div>

      {state?.error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs">
          {state.error}
        </div>
      )}
      {state?.success && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs">
          {state.success}
        </div>
      )}

      <SubmitButton />
    </form>
  );
}
