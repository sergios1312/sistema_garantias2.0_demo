"use client";

import { useState, useEffect, useCallback } from "react";
import {
  obtenerSucursalesMaestro,
  actualizarDatosSucursal,
  toggleSaturadaSucursal,
  toggleActivaSucursal,
  asignarTecnico,
  quitarTecnico,
  type SucursalMaestro,
  type TecnicoDisponible,
} from "@/app/(dashboard)/administrador/admin-sucursales-actions";
import {
  MapPin, Phone, UserPlus, X, Save, AlertTriangle, ChevronDown,
  Loader2, Users, ExternalLink, Star,
} from "lucide-react";

const NIVEL_COLOR: Record<string, string> = { verde: "#22c55e", amarillo: "#f59e0b", rojo: "#ef4444" };
const NIVEL_LABEL: Record<string, string> = { verde: "Disponible", amarillo: "Demora moderada", rojo: "Saturada" };

interface FormDatos {
  direccion: string; referencia: string; telefono: string;
  url_maps: string; latitud: string; longitud: string;
}

export function MaestroSucursales() {
  const [sucursales, setSucursales] = useState<SucursalMaestro[]>([]);
  const [disponibles, setDisponibles] = useState<TecnicoDisponible[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expandida, setExpandida] = useState<number | null>(null);
  const [procesando, setProcesando] = useState(false);

  // Edición de datos de sede
  const [editandoDatos, setEditandoDatos] = useState<number | null>(null);
  const [form, setForm] = useState<FormDatos | null>(null);

  // Asignación de técnico (por sucursal expandida)
  const [nuevoTecnico, setNuevoTecnico] = useState("");
  const [nuevoPrincipal, setNuevoPrincipal] = useState(false);

  const cargar = useCallback(async () => {
    setLoading(true);
    const res = await obtenerSucursalesMaestro();
    if ("error" in res) {
      setError(res.error);
    } else {
      setSucursales(res.sucursales);
      setDisponibles(res.disponibles);
      setError("");
    }
    setLoading(false);
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function conRecarga(fn: () => Promise<{ error?: string } | { success?: boolean }>) {
    setProcesando(true);
    const res = await fn();
    if (res && "error" in res && res.error) {
      alert(res.error);
      setProcesando(false);
    } else {
      await cargar();
      setProcesando(false);
    }
  }

  function abrirEdicion(s: SucursalMaestro) {
    setEditandoDatos(s.id);
    setForm({
      direccion: s.direccion ?? "",
      referencia: s.referencia ?? "",
      telefono: s.telefono ?? "",
      url_maps: s.url_maps ?? "",
      latitud: s.latitud != null ? String(s.latitud) : "",
      longitud: s.longitud != null ? String(s.longitud) : "",
    });
  }

  async function guardarDatos(id: number) {
    if (!form) return;
    await conRecarga(() =>
      actualizarDatosSucursal(id, {
        direccion: form.direccion || null,
        referencia: form.referencia || null,
        telefono: form.telefono || null,
        url_maps: form.url_maps || null,
        latitud: form.latitud.trim() === "" ? null : Number(form.latitud),
        longitud: form.longitud.trim() === "" ? null : Number(form.longitud),
      })
    );
    setEditandoDatos(null);
    setForm(null);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16 text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> Cargando sucursales…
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

  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 mb-1">
        <Users className="w-4 h-4 text-amber-400" />
        <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
          Maestro de Sucursales
        </h2>
      </div>
      <p className="text-sm text-slate-500 mb-4">
        Edita los datos de cada sede, gestiona sus técnicos y controla su disponibilidad
        en el formulario público. Los cambios se aplican de inmediato.
      </p>

      <div className="space-y-2">
        {sucursales.map((s) => {
          const sinTecnico = s.tecnicos.length === 0;
          const abierta = expandida === s.id;
          const disponiblesParaEsta = disponibles.filter(
            (d) => !s.tecnicos.some((t) => t.usuario === d.usuario)
          );
          return (
            <div key={s.id} className="rounded-xl border border-slate-800 bg-slate-900/50 overflow-hidden">
              {/* Header */}
              <button
                type="button"
                onClick={() => setExpandida(abierta ? null : s.id)}
                className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-slate-800/40 transition-colors"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: NIVEL_COLOR[s.nivel] }}
                  title={NIVEL_LABEL[s.nivel]}
                />
                <span className="flex-1 min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-white">{s.nombre_ciudad}</span>
                    {!s.activa && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-700 text-slate-300">Desactivada</span>
                    )}
                    {s.saturada && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-red-500/20 text-red-300">Saturada (manual)</span>
                    )}
                    {sinTecnico && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        <AlertTriangle className="w-3 h-3" /> Sin técnico
                      </span>
                    )}
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    {NIVEL_LABEL[s.nivel]} · {s.tecnicos.length} técnico(s)
                  </span>
                </span>
                <ChevronDown className={`w-5 h-5 text-slate-500 flex-shrink-0 transition-transform ${abierta ? "rotate-180" : ""}`} />
              </button>

              {/* Cuerpo expandido */}
              {abierta && (
                <div className="px-4 pb-4 pt-1 space-y-4 border-t border-slate-800">
                  {/* Estados */}
                  <div className="flex flex-wrap gap-x-4 gap-y-3 pt-3">
                    <label
                      className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer"
                      title="La sede sigue recibiendo casos, pero se muestra en rojo (saturada) y se le advierte al cliente del retraso."
                    >
                      <input
                        type="checkbox"
                        checked={s.saturada}
                        disabled={procesando}
                        onChange={(e) => conRecarga(() => toggleSaturadaSucursal(s.id, e.target.checked))}
                        className="w-5 h-5 rounded accent-red-500"
                      />
                      Marcar saturada
                    </label>
                    <label
                      className="flex items-center gap-2 text-sm text-slate-300 cursor-pointer"
                      title="Si se desactiva, la sede NO aparece en el formulario público y los clientes no pueden dejar casos ahí."
                    >
                      <input
                        type="checkbox"
                        checked={!s.activa}
                        disabled={procesando}
                        onChange={(e) => conRecarga(() => toggleActivaSucursal(s.id, !e.target.checked))}
                        className="w-5 h-5 rounded accent-slate-400"
                      />
                      Desactivar sucursal
                    </label>
                  </div>

                  {/* Técnicos */}
                  <div>
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Técnicos asignados</h4>
                    {sinTecnico ? (
                      <p className="text-xs text-amber-300/80 mb-2 flex items-center gap-1">
                        <AlertTriangle className="w-3.5 h-3.5" /> Esta sede no tiene técnico asignado.
                      </p>
                    ) : (
                      <ul className="space-y-1.5 mb-3">
                        {s.tecnicos.map((t) => (
                          <li key={t.usuario} className="flex items-center gap-2 bg-slate-800/50 rounded-lg px-3 py-2">
                            <span className="flex-1 min-w-0">
                              <span className="text-sm text-white">{t.nombre}</span>
                              {t.principal && (
                                <span className="inline-flex items-center gap-1 ml-2 text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                                  <Star className="w-3 h-3" /> Principal
                                </span>
                              )}
                              <span className="block text-xs text-slate-500 truncate">{t.correo}</span>
                            </span>
                            <button
                              type="button"
                              disabled={procesando}
                              onClick={() => conRecarga(() => quitarTecnico(s.id, t.usuario))}
                              className="p-2.5 text-slate-400 hover:text-red-400 transition-colors"
                              title="Quitar de esta sucursal"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    {/* Asignar nuevo técnico */}
                    <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
                      <select
                        value={expandida === s.id ? nuevoTecnico : ""}
                        onChange={(e) => setNuevoTecnico(e.target.value)}
                        className="w-full sm:flex-1 sm:min-w-[180px] bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                      >
                        <option value="">Asignar técnico…</option>
                        {disponiblesParaEsta.map((d) => (
                          <option key={d.usuario} value={d.usuario}>{d.nombre}</option>
                        ))}
                      </select>
                      <label className="flex items-center gap-1.5 text-xs text-slate-400" title="Marca esta como la sede base del técnico (para inventario). Quitará 'principal' de sus otras sedes.">
                        <input
                          type="checkbox"
                          checked={nuevoPrincipal}
                          onChange={(e) => setNuevoPrincipal(e.target.checked)}
                          className="w-3.5 h-3.5 rounded accent-emerald-500"
                        />
                        Sede principal
                      </label>
                      <button
                        type="button"
                        disabled={procesando || !nuevoTecnico}
                        onClick={async () => {
                          await conRecarga(() => asignarTecnico(s.id, nuevoTecnico, nuevoPrincipal));
                          setNuevoTecnico("");
                          setNuevoPrincipal(false);
                        }}
                        className="w-full sm:w-auto justify-center inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-sm font-medium transition-colors"
                      >
                        <UserPlus className="w-4 h-4" /> Asignar
                      </button>
                    </div>
                  </div>

                  {/* Datos de sede */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Datos de la sede</h4>
                      {editandoDatos !== s.id && (
                        <button
                          type="button"
                          onClick={() => abrirEdicion(s)}
                          className="px-2 py-1.5 -my-1 text-xs font-medium text-amber-400 hover:text-amber-300"
                        >
                          Editar
                        </button>
                      )}
                    </div>

                    {editandoDatos === s.id && form ? (
                      <div className="space-y-2">
                        {([
                          ["direccion", "Dirección"],
                          ["referencia", "Referencia"],
                          ["telefono", "Teléfono"],
                          ["url_maps", "Link Google Maps"],
                        ] as const).map(([k, label]) => (
                          <input
                            key={k}
                            value={form[k]}
                            onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                            placeholder={label}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500"
                          />
                        ))}
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={form.latitud}
                            onChange={(e) => setForm({ ...form, latitud: e.target.value })}
                            placeholder="Latitud"
                            inputMode="decimal"
                            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500"
                          />
                          <input
                            value={form.longitud}
                            onChange={(e) => setForm({ ...form, longitud: e.target.value })}
                            placeholder="Longitud"
                            inputMode="decimal"
                            className="bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-500"
                          />
                        </div>
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            disabled={procesando}
                            onClick={() => guardarDatos(s.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-sm font-medium"
                          >
                            <Save className="w-4 h-4" /> Guardar
                          </button>
                          <button
                            type="button"
                            onClick={() => { setEditandoDatos(null); setForm(null); }}
                            className="px-3 py-2 rounded-lg border border-slate-600 text-slate-300 hover:bg-slate-800 text-sm"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-sm text-slate-300 space-y-1">
                        <p className="flex items-start gap-2"><MapPin className="w-4 h-4 text-slate-500 flex-shrink-0 mt-0.5" /> {s.direccion || <span className="text-slate-600">Sin dirección</span>}</p>
                        {s.referencia && <p className="text-xs text-slate-500 pl-6">{s.referencia}</p>}
                        <p className="flex items-center gap-2 text-xs text-slate-400"><Phone className="w-4 h-4 text-slate-500" /> {s.telefono || "—"}</p>
                        <p className="text-xs text-slate-500 pl-6">Coords: {s.latitud ?? "—"}, {s.longitud ?? "—"}</p>
                        {s.url_maps && (
                          <a href={s.url_maps} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 pl-6 py-1.5">
                            <ExternalLink className="w-3.5 h-3.5" /> Ver en Maps
                          </a>
                        )}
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
