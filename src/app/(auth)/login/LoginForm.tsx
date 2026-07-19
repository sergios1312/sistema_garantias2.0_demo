"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { signIn, type AuthState } from "./actions";
import { Loader2, Mail, Lock } from "lucide-react";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full flex items-center justify-center gap-2 py-3 px-4
                 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold
                 rounded-xl transition-all duration-200 shadow-lg shadow-indigo-500/30
                 disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none
                 focus:ring-2 focus:ring-indigo-400 focus:ring-offset-2 focus:ring-offset-slate-900"
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 animate-spin" />
          Verificando...
        </>
      ) : (
        "Ingresar al sistema"
      )}
    </button>
  );
}

export function LoginForm() {
  const [state, action] = useActionState<AuthState | null, FormData>(signIn, null);

  return (
    <form action={action} className="space-y-5">
      <div className="space-y-2">
        <label
          htmlFor="email"
          className="text-xs font-semibold text-slate-400 uppercase tracking-wider"
        >
          Correo
        </label>
        <div className="relative">
          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          <input
            id="email"
            name="email"
            type="email"
            required
            autoComplete="username"
            placeholder="tucorreo@quetalcompra.com"
            className="w-full bg-slate-900/50 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-slate-600"
          />
        </div>
      </div>

      <div className="space-y-2">
        <label
          htmlFor="password"
          className="text-xs font-semibold text-slate-400 uppercase tracking-wider"
        >
          Contraseña
        </label>
        <div className="relative">
          <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
          <input
            id="password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="••••••"
            className="w-full bg-slate-900/50 border border-slate-800 rounded-xl pl-10 pr-4 py-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50 transition-all placeholder:text-slate-600"
          />
        </div>
      </div>

      {/* Error del Server Action */}
      {state?.error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs text-center animate-in fade-in slide-in-from-top-1 duration-300">
          {state.error}
        </div>
      )}

      <SubmitButton />
    </form>
  );
}
