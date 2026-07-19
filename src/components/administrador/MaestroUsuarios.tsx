"use client";

import { useState, useEffect, useCallback } from "react";
import {
  obtenerUsuariosMaestro,
  crearUsuario,
  actualizarPerfilUsuario,
  toggleActivoUsuario,
  type UsuarioMaestro,
  type CrearUsuarioInput,
  type EditarUsuarioInput,
} from "@/app/(dashboard)/administrador/admin-usuarios-actions";
import type { UserRole } from "@/lib/permisos";
import {
  UserCog, UserPlus, Mail, Phone, MapPin, Save, X, Loader2, ChevronDown,
  ShieldCheck, Building2, CheckCircle2, AlertTriangle, KeyRound, Copy,
} from "lucide-react";

const ROLES: { value: UserRole; label: string }[] = [
  { value: "tecnico", label: "Técnico" },
  { value: "admin", label: "Administrador" },
  { value: "almacenero", label: "Almacenero" },
  { value: "comercial", label: "Comercial (solo lectura)" },
  { value: "subdealer", label: "Subdealer" },
];
const ROLE_LABEL: Record<string, string> = Object.fromEntries(ROLES.map((r) => [r.value, r.label]));
const ROLE_BADGE: Record<string, string> = {
  admin: "bg-amber-500/20 text-amber-300",
  tecnico: "bg-emerald-500/20 text-emerald-300",
  almacenero: "bg-indigo-500/20 text-indigo-300",
  comercial: "bg-sky-500/20 text-sky-300",
  subdealer: "bg-slate-600/40 text-slate-300",
};

interface FormPerfil {
  responsable: string;
  role: UserRole;
  telefono: string;
  ciudad: string;
  maneja_stock: boolean;
  es_tecnico_adicional: boolean;
  id_db: string;
}

const FORM_CREAR_VACIO = {
  responsable: "", email: "", role: "tecnico" as UserRole, usuario: "",
  telefono: "", ciudad: "", maneja_stock: true, es_tecnico_adicional: false, id_db: "",
};

export function MaestroUsuarios() {
  const [usuarios, setUsuarios] = useState<UsuarioMaestro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [expandido, setExpandido] = useState<string | null>(null);

  // Crear
  const [creando, setCreando] = useState(false);
  const [formCrear, setFormCrear] = useState({ ...FORM_CREAR_VACIO });
  const [aviso, setAviso] = useState<
    { tipo: "ok" | "warn"; mensaje: string; password?: string } | null
  >(null);

  // Editar
  const [editando, setEditando] = useState<string | null>(null);
  const [formEditar, setFormEditar] = useState<FormPerfil | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true);
    const res = await obtenerUsuariosMaestro();
    if ("error" in res) setError(res.error);
    else { setUsuarios(res.usuarios); setError(""); }
    setLoading(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function conRecarga(fn: () => Promise<{ error?: string } | { success?: boolean }>) {
    setProcesando(true);
    const res = await fn();
    if (res && "error" in res && res.error) {
      alert(res.error);
      setProcesando(false);
      return false;
    }
    await cargar();
    setProcesando(false);
    return true;
  }

  async function onCrear() {
    if (!formCrear.responsable.trim() || !formCrear.email.trim()) {
      alert("Nombre y correo son obligatorios.");
      return;
    }
    setProcesando(true);
    setAviso(null);
    const input: CrearUsuarioInput = {
      responsable: formCrear.responsable,
      email: formCrear.email,
      role: formCrear.role,
      usuario: formCrear.usuario.trim() || undefined,
      telefono: formCrear.telefono,
      ciudad: formCrear.ciudad,
      maneja_stock: formCrear.maneja_stock,
      es_tecnico_adicional: formCrear.es_tecnico_adicional,
      id_db: formCrear.id_db.trim() === "" ? null : Number(formCrear.id_db),
    };
    const res = await crearUsuario(input);
    if ("error" in res) {
      alert(res.error);
      setProcesando(false);
      return;
    }
    if (res.emailEnviado) {
      setAviso({ tipo: "ok", mensaje: `Usuario "${res.usuario}" creado. Se envió el correo con las credenciales a ${input.email}.` });
    } else {
      setAviso({
        tipo: "warn",
        mensaje: `Usuario "${res.usuario}" creado, pero NO se pudo enviar el correo. Comparte esta contraseña temporal manualmente:`,
        password: res.passwordTemporal,
      });
    }
    setFormCrear({ ...FORM_CREAR_VACIO });
    setCreando(false);
    await cargar();
    setProcesando(false);
  }

  function abrirEdicion(u: UsuarioMaestro) {
    setEditando(u.usuario);
    setExpandido(u.usuario);
    setFormEditar({
      responsable: u.responsable,
      role: u.role,
      telefono: u.telefono,
      ciudad: u.ciudad,
      maneja_stock: u.maneja_stock,
      es_tecnico_adicional: u.es_tecnico_adicional,
      id_db: u.id_db != null ? String(u.id_db) : "",
    });
  }

  async function guardarEdicion(usuario: string) {
    if (!formEditar) return;
    const input: EditarUsuarioInput = {
      responsable: formEditar.responsable,
      role: formEditar.role,
      telefono: formEditar.telefono,
      ciudad: formEditar.ciudad,
      maneja_stock: formEditar.maneja_stock,
      es_tecnico_adicional: formEditar.es_tecnico_adicional,
      id_db: formEditar.id_db.trim() === "" ? null : Number(formEditar.id_db),
    };
    const ok = await conRecarga(() => actualizarPerfilUsuario(usuario, input));
    if (ok) { setEditando(null); setFormEditar(null); }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Cargando usuarios…
      </div>
    );
  }
  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-3 text-red-300 text-sm">
        {error}
      </div>
    );
  }

  const activos = usuarios.filter((u) => u.activo).length;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-2">
          <UserCog className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">Maestro de Usuarios</h2>
        </div>
        <button
          type="button"
          onClick={() => { setCreando((v) => !v); setAviso(null); }}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
        >
          <UserPlus className="w-4 h-4" /> Nuevo usuario
        </button>
      </div>
      <p className="text-sm text-slate-500 mb-2">
        Da de alta, edita y activa/desactiva las cuentas del sistema. Los técnicos activos
        quedan disponibles para asignarse a sedes desde el <span className="text-teal-400">Maestro de Sucursales</span>.
        {" "}<span className="text-slate-600">{activos} activo(s) · {usuarios.length} en total.</span>
      </p>

      {/* Aviso tras crear */}
      {aviso && (
        <div className={`rounded-xl px-4 py-3 text-sm border ${
          aviso.tipo === "ok"
            ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-200"
            : "bg-amber-500/10 border-amber-500/30 text-amber-200"
        }`}>
          <div className="flex items-start gap-2">
            {aviso.tipo === "ok" ? <CheckCircle2 className="w-4 h-4 mt-0.5 flex-shrink-0" /> : <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />}
            <div className="min-w-0">
              <p>{aviso.mensaje}</p>
              {aviso.password && (
                <div className="mt-2 flex items-center gap-2">
                  <code className="px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-amber-300">{aviso.password}</code>
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(aviso.password!)}
                    className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copiar
                  </button>
                </div>
              )}
            </div>
            <button type="button" onClick={() => setAviso(null)} className="ml-auto p-1 text-slate-400 hover:text-white"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      {/* Formulario de creación */}
      {creando && (
        <div className="rounded-xl border border-emerald-700/40 bg-slate-900/60 p-4 space-y-3">
          <h3 className="text-xs font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
            <UserPlus className="w-3.5 h-3.5" /> Nuevo usuario
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input value={formCrear.responsable} onChange={(e) => setFormCrear({ ...formCrear, responsable: e.target.value })} placeholder="Nombre completo *" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <input value={formCrear.email} onChange={(e) => setFormCrear({ ...formCrear, email: e.target.value })} placeholder="Correo (login) *" inputMode="email" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <select value={formCrear.role} onChange={(e) => setFormCrear({ ...formCrear, role: e.target.value as UserRole })} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white">
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            <input value={formCrear.usuario} onChange={(e) => setFormCrear({ ...formCrear, usuario: e.target.value })} placeholder="Identificador (se deriva del correo si se deja vacío)" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <input value={formCrear.telefono} onChange={(e) => setFormCrear({ ...formCrear, telefono: e.target.value })} placeholder="Teléfono" inputMode="tel" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
            <input value={formCrear.ciudad} onChange={(e) => setFormCrear({ ...formCrear, ciudad: e.target.value })} placeholder="Ciudad / sede" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <input type="checkbox" checked={formCrear.maneja_stock} onChange={(e) => setFormCrear({ ...formCrear, maneja_stock: e.target.checked })} className="w-4 h-4 rounded accent-emerald-500" /> Maneja stock
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              <input type="checkbox" checked={formCrear.es_tecnico_adicional} onChange={(e) => setFormCrear({ ...formCrear, es_tecnico_adicional: e.target.checked })} className="w-4 h-4 rounded accent-emerald-500" /> Técnico adicional
            </label>
            <label className="flex items-center gap-1.5 text-xs text-slate-400">
              Sede base (id_db)
              <input value={formCrear.id_db} onChange={(e) => setFormCrear({ ...formCrear, id_db: e.target.value })} placeholder="—" inputMode="numeric" className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-sm text-white placeholder:text-slate-600" />
            </label>
          </div>
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5" /> Se generará una contraseña temporal y se enviará por correo al usuario.
          </p>
          <div className="flex gap-2 pt-1">
            <button type="button" disabled={procesando} onClick={onCrear} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-medium">
              {procesando ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />} Crear y enviar credenciales
            </button>
            <button type="button" onClick={() => { setCreando(false); setFormCrear({ ...FORM_CREAR_VACIO }); }} className="px-3 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-800 text-sm">Cancelar</button>
          </div>
        </div>
      )}

      {/* Lista de usuarios */}
      <div className="space-y-2">
        {usuarios.map((u) => {
          const abierto = expandido === u.usuario;
          return (
            <div key={u.usuario} className={`rounded-xl border bg-slate-900/50 overflow-hidden ${u.activo ? "border-slate-800" : "border-slate-800/60 opacity-70"}`}>
              <button type="button" onClick={() => { setExpandido(abierto ? null : u.usuario); if (abierto) { setEditando(null); setFormEditar(null); } }} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-800/40 transition-colors">
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">{u.responsable || u.usuario}</span>
                    <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${ROLE_BADGE[u.role] ?? "bg-slate-700 text-slate-300"}`}>{ROLE_LABEL[u.role] ?? u.role}</span>
                    {!u.activo && <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">Inactivo</span>}
                    {u.role === "tecnico" && (
                      <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${u.sedes_asignadas === 0 ? "bg-amber-500/20 text-amber-300" : "bg-teal-500/20 text-teal-300"}`}>
                        <Building2 className="w-3 h-3" /> {u.sedes_asignadas} sede(s)
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5 truncate">{u.email}</span>
                </span>
                <ChevronDown className={`w-5 h-5 text-slate-500 flex-shrink-0 transition-transform ${abierto ? "rotate-180" : ""}`} />
              </button>

              {abierto && (
                <div className="px-4 pb-4 pt-1 space-y-4 border-t border-slate-800">
                  {/* Estado activo */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-3">
                    <label className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer" title="Si se desactiva, el usuario NO podrá iniciar sesión y no aparecerá para asignar en sucursales.">
                      <input type="checkbox" checked={u.activo} disabled={procesando} onChange={(e) => conRecarga(() => toggleActivoUsuario(u.usuario, e.target.checked))} className="w-5 h-5 rounded accent-emerald-500" />
                      Cuenta activa
                    </label>
                    <span className="text-xs text-slate-500 inline-flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> id: <code className="text-slate-400">{u.usuario}</code></span>
                  </div>

                  {/* Perfil */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Perfil</h4>
                      {editando !== u.usuario && (
                        <button type="button" onClick={() => abrirEdicion(u)} className="px-2 py-1.5 -my-1 text-xs font-medium text-amber-400 hover:text-amber-300">Editar</button>
                      )}
                    </div>

                    {editando === u.usuario && formEditar ? (
                      <div className="space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input value={formEditar.responsable} onChange={(e) => setFormEditar({ ...formEditar, responsable: e.target.value })} placeholder="Nombre completo" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
                          <select value={formEditar.role} onChange={(e) => setFormEditar({ ...formEditar, role: e.target.value as UserRole })} className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white">
                            {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                          </select>
                          <input value={formEditar.telefono} onChange={(e) => setFormEditar({ ...formEditar, telefono: e.target.value })} placeholder="Teléfono" inputMode="tel" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
                          <input value={formEditar.ciudad} onChange={(e) => setFormEditar({ ...formEditar, ciudad: e.target.value })} placeholder="Ciudad / sede" className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500" />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
                            <input type="checkbox" checked={formEditar.maneja_stock} onChange={(e) => setFormEditar({ ...formEditar, maneja_stock: e.target.checked })} className="w-4 h-4 rounded accent-emerald-500" /> Maneja stock
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
                            <input type="checkbox" checked={formEditar.es_tecnico_adicional} onChange={(e) => setFormEditar({ ...formEditar, es_tecnico_adicional: e.target.checked })} className="w-4 h-4 rounded accent-emerald-500" /> Técnico adicional
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
                            Sede base (id_db)
                            <input value={formEditar.id_db} onChange={(e) => setFormEditar({ ...formEditar, id_db: e.target.value })} placeholder="—" inputMode="numeric" className="w-16 bg-slate-900 border border-slate-700 rounded-lg px-2 py-1 text-sm text-white placeholder:text-slate-600" />
                          </label>
                        </div>
                        <p className="text-xs text-slate-600">El correo no se edita aquí (es el identificador de login).</p>
                        <div className="flex gap-2 pt-1">
                          <button type="button" disabled={procesando} onClick={() => guardarEdicion(u.usuario)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-sm font-medium"><Save className="w-4 h-4" /> Guardar</button>
                          <button type="button" onClick={() => { setEditando(null); setFormEditar(null); }} className="px-3 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-800 text-sm">Cancelar</button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm text-slate-300 space-y-1">
                        <p className="flex items-center gap-2 text-xs text-slate-400"><Mail className="w-4 h-4 text-slate-500" /> {u.email}</p>
                        <p className="flex items-center gap-2 text-xs text-slate-400"><Phone className="w-4 h-4 text-slate-500" /> {u.telefono || "—"}</p>
                        <p className="flex items-center gap-2 text-xs text-slate-400"><MapPin className="w-4 h-4 text-slate-500" /> {u.ciudad || "—"}</p>
                        <p className="text-xs text-slate-500 pl-6">
                          {u.maneja_stock ? "Maneja stock" : "No maneja stock"}
                          {u.es_tecnico_adicional ? " · Técnico adicional" : ""}
                          {u.id_db != null ? ` · Sede base ${u.id_db}` : ""}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
