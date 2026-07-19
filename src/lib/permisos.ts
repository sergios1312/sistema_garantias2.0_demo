// src/lib/permisos.ts
// Sistema de permisos basado en roles
//   · admin       → administrador global, ve y administra TODO.
//   · tecnico     → técnico de una sede; ve sus propios casos/reportes/estadísticas.
//   · subdealer   → solo lectura de reportes.
//   · almacenero  → encargado de almacén (Lima). Solo ve el módulo de Solicitudes
//                   y Cotizaciones (Inventario), pero ahí tiene facultades de
//                   administrador (aprobar pedidos, transferencias, intercompany,
//                   etc.). No accede a Casos, Estadísticas ni Administrador.
//   · comercial   → SOLO LECTURA global. Ve TODOS los casos y TODAS las estadísticas
//                   de todas las sucursales, pero NO puede crear/editar/eliminar nada.
//                   Sí puede descargar PDFs/imágenes ya generados. No ve Solicitudes,
//                   Procesos ni Administrador.
export type UserRole = "admin" | "tecnico" | "subdealer" | "almacenero" | "comercial";
export interface PermisosUsuario {
  puedeVerSolicitudes: boolean;
  puedeVerReportes: boolean;
  puedeVerEstadisticas: boolean;
  puedeVerProcesos: boolean;
  puedeVerAdministrador: boolean;
}

export const PERMISOS_POR_ROLE: Record<UserRole, PermisosUsuario> = {
  admin: {
    puedeVerSolicitudes: true,
    puedeVerReportes: true,
    puedeVerEstadisticas: true,
    puedeVerProcesos: true,
    puedeVerAdministrador: true,
  },
  tecnico: {
    puedeVerSolicitudes: true,
    puedeVerReportes: true,
    puedeVerEstadisticas: true,
    puedeVerProcesos: false,
    puedeVerAdministrador: false,
  },
  subdealer: {
    puedeVerSolicitudes: false,
    puedeVerReportes: true,
    puedeVerEstadisticas: false,
    puedeVerProcesos: false,
    puedeVerAdministrador: false,
  },
  almacenero: {
    puedeVerSolicitudes: true,
    puedeVerReportes: false,
    puedeVerEstadisticas: false,
    puedeVerProcesos: false,
    puedeVerAdministrador: false,
  },
  comercial: {
    puedeVerSolicitudes: false,
    puedeVerReportes: true,      // Casos (solo lectura, todas las sucursales)
    puedeVerEstadisticas: true,  // Estadísticas (solo lectura, todas las sucursales)
    puedeVerProcesos: false,
    puedeVerAdministrador: false,
  },
};

// ─── Facultad de "administrador" DENTRO del módulo de inventario ──────
// Reemplaza los chequeos hardcoded `user.role === "admin"` en el módulo de
// Solicitudes y Cotizaciones para que tanto el admin global ("admin") como el
// almacenero ("almacenero") puedan gestionar pedidos, estados, fechas,
// transferencias e intercompany. Fuera de inventario sigue valiendo el chequeo
// estricto `role === "admin"`.
export function puedeAdministrarInventario(
  role: UserRole | string | undefined | null
): boolean {
  return role === "admin" || role === "almacenero";
}

export function obtenerPermisos(role: UserRole): PermisosUsuario {
  return PERMISOS_POR_ROLE[role];
}

// ─── Ruta de inicio según el rol ──────────────────────────────────────
// Tras el login —y como destino al que redirigir si un usuario intenta
// abrir un módulo que no le corresponde— se le envía al PRIMER módulo que
// su rol puede ver. El orden refleja el del menú lateral (Sidebar).
// "/cuenta" es el último recurso porque es visible para todos los roles.
export function rutaInicialParaRol(
  role: UserRole | string | null | undefined
): string {
  const permisos = PERMISOS_POR_ROLE[role as UserRole];
  if (!permisos) return "/cuenta";
  if (permisos.puedeVerSolicitudes) return "/inventario";
  if (permisos.puedeVerReportes) return "/reportes";
  if (permisos.puedeVerEstadisticas) return "/estadisticas";
  if (permisos.puedeVerProcesos) return "/casos";
  if (permisos.puedeVerAdministrador) return "/administrador";
  return "/cuenta";
}

// ─── Acceso de lectura GLOBAL (todas las sucursales) ──────────────────
// admin y comercial ven TODOS los casos / estadísticas de todas las sedes.
// (El comercial es SOLO lectura; ver puedeEditarCasos.)
export function tieneAccesoGlobal(role: UserRole | string | undefined | null): boolean {
  return role === "admin" || role === "comercial";
}

// ─── ¿Puede crear / editar / eliminar casos? ──────────────────────────
// Solo admin y técnicos. comercial y subdealer son SOLO lectura.
export function puedeEditarCasos(role: UserRole | string | undefined | null): boolean {
  return role === "admin" || role === "tecnico";
}

// ─── Pertenencia de un caso a las sucursales del usuario ──────────────
// Reemplaza al antiguo chequeo `caso.sucursal_id !== user.id_db`, ahora que
// un técnico puede tener VARIAS sucursales asignadas (cobertura temporal).
// Devuelve true si la sucursal del caso NO está entre las del usuario.
export function noPerteneceASucursal(
  sucursales: number[] | undefined,
  sucursalId: number | null | undefined
): boolean {
  if (sucursalId == null) return true;
  return !Array.isArray(sucursales) || !sucursales.includes(sucursalId);
}

// ─── Permisos especiales: forzar estado de casos ──────────────
// Hardcoded por `usuario` (login name). Solo Sergio puede forzar el cierre o
// apertura de un caso saltándose las validaciones del flujo normal. Aplica
// tanto al frontend (ocultar/mostrar botones) como al backend (rechazar la
// petición si el usuario no está aquí).
//   · "admin" → Sergio (sergio.araujo@quetalcompra.com)
// (jul-2026: se quitó a Jesús/"admin_oficina"; forzar estado queda solo en Sergio.)
export const USUARIOS_FORZAR_ESTADO_CASO = new Set<string>([
  "admin",
]);

export function puedeForzarEstadoCaso(usuario: string | null | undefined): boolean {
  return !!usuario && USUARIOS_FORZAR_ESTADO_CASO.has(usuario);
}

// ─── Acceso a la pestaña "Estadísticas Web" ───────────────────
// Pestaña con estadísticas especiales de la web dentro del módulo de
// Estadísticas. Visible SOLO para estos usuarios (por `usuario`/login),
// no para todo admin/comercial. Mismo patrón hardcoded que
// USUARIOS_FORZAR_ESTADO_CASO; aplicar tanto en frontend (ocultar la
// pestaña) como en backend cuando se añadan datos/acciones reales.
//   · "admin"          → Sergio Araujo  (sergio.araujo@quetalcompra.com)
//   · "edwin_portilla" → Edwin Portilla (edwin.portilla@quetalcompra.com)
export const USUARIOS_ESTADISTICAS_WEB = new Set<string>([
  "admin",
  "edwin_portilla",
]);

export function puedeVerEstadisticasWeb(usuario: string | null | undefined): boolean {
  return !!usuario && USUARIOS_ESTADISTICAS_WEB.has(usuario);
}