"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { puedeAdministrarInventario, obtenerPermisos } from "@/lib/permisos";
import { calcularTipoReporte } from "@/lib/transferencias";
import { normalizarTexto, sedesIguales, canonizarNombreSede } from "@/utils/normalizers";
import type { EstadoPedido, HistorialPedido, TipoReporte } from "@/types/database.types";

// Lista canónica de nombres de sucursal (sucursales.nombre_ciudad). Se usa para
// canonizar los nombres de sede que llegan por Excel y evitar que entren formas
// acentuadas ("Jaén"/"Huánuco") que luego rompen las comparaciones por nombre.
async function obtenerNombresSucursales(rawClient: any): Promise<string[]> {
  const { data } = await rawClient.from("sucursales").select("nombre_ciudad");
  return ((data ?? []) as { nombre_ciudad: string | null }[])
    .map((s) => s.nombre_ciudad)
    .filter((n): n is string => !!n);
}

// ─── Utilidad: fechas de trazabilidad según el estado ─────────────────
// Devuelve el set COMPLETO de fechas: marca la del estado destino y pone a
// null las POSTERIORES. Antes solo seteaba la fecha del estado actual, así que
// al revertir un pedido (p.ej. Enviado → Aprobado) quedaban fechas obsoletas
// (fecha_envio/fecha_recepcion de un flujo que ya no aplica).
function fechaParaEstado(estado: string): Record<string, string | null> {
  const ahora = new Date().toISOString();
  switch (estado) {
    case "Pendiente":
      return { fecha_aprobacion: null, fecha_envio: null, fecha_recepcion: null };
    case "Aprobado":
      return { fecha_aprobacion: ahora, fecha_envio: null, fecha_recepcion: null };
    case "Enviado":
      return { fecha_envio: ahora, fecha_recepcion: null };
    case "Recibido":
    case "Finalizado":
      return { fecha_recepcion: ahora };
    default:
      return {};
  }
}

// ─── actualizarEstadoPedidoTecnico ───────────────────────────────────
/**
 * Permite a un TÉCNICO de sucursal cambiar el estado de un pedido
 * a "Enviado" (despachar) o "Finalizado" (confirmar recepción).
 * Auto-graba la fecha correspondiente al nuevo estado.
 */
export async function actualizarEstadoPedidoTecnico(
  id: number,
  nuevoEstado: "Enviado" | "Finalizado",
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { error: "Sesión expirada." };
  if (!obtenerPermisos(user.role).puedeVerSolicitudes) return { error: "No autorizado." };

  // El estado llega del cliente: aceptar SOLO las dos transiciones del técnico.
  if (nuevoEstado !== "Enviado" && nuevoEstado !== "Finalizado") {
    return { error: "Estado no válido." };
  }

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";

  // Scoping por sede: un técnico solo puede despachar pedidos cuyo ORIGEN es su
  // sede ("Enviado") o confirmar recepción de pedidos DESTINADOS a su sede
  // ("Finalizado"). Sin esto, cualquier técnico podía cambiar pedidos ajenos
  // pasando otro id. Admin/almacenero no tienen restricción.
  if (!puedeAdministrarInventario(user.role)) {
    const { data: pedido, error: errPedido } = await rawClient
      .from(tabla)
      .select("tecnico_destino, sucursal_origen")
      .eq("id", id)
      .single();
    if (errPedido || !pedido) return { error: "Pedido no encontrado." };

    // Sedes del usuario: la principal + todas las asignadas (multi-sede).
    // Normalizamos sin tildes para que un pedido con sede acentuada ("Jaén")
    // no bloquee al técnico de "Jaen" al despachar/confirmar lo suyo.
    const sedesNorm = new Set<string>();
    if (user.ciudad) sedesNorm.add(normalizarTexto(user.ciudad));
    if (user.sucursales?.length) {
      const { data: rows } = await rawClient
        .from("sucursales")
        .select("nombre_ciudad")
        .in("id", user.sucursales);
      for (const r of rows ?? []) {
        if (r.nombre_ciudad) sedesNorm.add(normalizarTexto(r.nombre_ciudad));
      }
    }

    const sedeRequerida = nuevoEstado === "Enviado" ? pedido.sucursal_origen : pedido.tecnico_destino;
    if (!sedesNorm.has(normalizarTexto(sedeRequerida))) {
      return { error: "No tienes permiso para modificar pedidos de otra sede." };
    }
  }

  const { error } = await rawClient
    .from(tabla)
    .update({ estado: nuevoEstado, ...fechaParaEstado(nuevoEstado) })
    .eq("id", id);

  if (error) return { error: `Error al actualizar: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── actualizarEstadoPedido ───────────────────────────────────
/**
 * Permite al ADMIN cambiar el estado de un pedido en historial_pedidos.
 * Auto-graba la fecha correspondiente al nuevo estado.
 */
export async function actualizarEstadoPedido(
  id: number,
  nuevoEstado: EstadoPedido,
  is_test: boolean = false,
  extraData: any = {}
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { error: "Sesión expirada." };

  const isAdmin = puedeAdministrarInventario(user.role);
  if (!isAdmin) return { error: "Solo el administrador puede cambiar estados." };

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";
  const { error } = await rawClient
    .from(tabla)
    .update({ 
      estado: nuevoEstado, 
      ...fechaParaEstado(nuevoEstado),
      ...extraData 
    })
    .eq("id", id);

  if (error) return { error: `Error al actualizar: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── editarFechasPedido ───────────────────────────────────────
/**
 * Permite al ADMIN editar manualmente las fechas de trazabilidad de un pedido.
 * Solo accesible para admins.
 */
export async function editarFechasPedido(
  id: number,
  fechas: {
    fecha_pedido?: string | null;
    fecha_aprobacion?: string | null;
    fecha_envio?: string | null;
    fecha_recepcion?: string | null;
  },
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { error: "Sesión expirada." };

  const isAdmin = puedeAdministrarInventario(user.role);
  if (!isAdmin) return { error: "Solo el administrador puede editar fechas." };

  // Filtrar campos undefined para no sobrescribir con null involuntariamente
  const payload: Record<string, string | null> = {};
  if (fechas.fecha_pedido    !== undefined) payload.fecha_pedido    = fechas.fecha_pedido    ?? null;
  if (fechas.fecha_aprobacion !== undefined) payload.fecha_aprobacion = fechas.fecha_aprobacion ?? null;
  if (fechas.fecha_envio     !== undefined) payload.fecha_envio     = fechas.fecha_envio     ?? null;
  if (fechas.fecha_recepcion !== undefined) payload.fecha_recepcion  = fechas.fecha_recepcion ?? null;

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";
  const { error } = await rawClient
    .from(tabla)
    .update(payload)
    .eq("id", id);

  if (error) return { error: `Error al editar fechas: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── editarPedidoAdmin ────────────────────────────────────────
/**
 * Permite al ADMIN editar todos los campos de un pedido.
 */
export async function editarPedidoAdmin(
  id: number,
  datos: Partial<Omit<HistorialPedido, "id">>,
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { error: "Sesión expirada." };

  const isAdmin = puedeAdministrarInventario(user.role);
  if (!isAdmin) return { error: "Solo el administrador puede editar pedidos de forma completa." };

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";

  // El tipo de reporte SIEMPRE deriva del origen del repuesto. Si la edición
  // cambia el origen (sucursal_origen), recalculamos el tipo en el servidor
  // (Lima → Abastecimiento, sin stock → Reposición, otra sede → Envío Interno)
  // para no confiar en el valor del cliente y que el pedido quede en la pestaña
  // correcta aunque el frontend fallara.
  if (datos.sucursal_origen !== undefined) {
    datos.tipo_reporte = calcularTipoReporte(datos.sucursal_origen);
  }

  if (datos.estado) {
    const { data: currentPedido } = await rawClient.from(tabla).select("estado").eq("id", id).single();
    if (currentPedido && currentPedido.estado !== datos.estado) {
      const fechas = fechaParaEstado(datos.estado);
      Object.assign(datos, fechas);
    }
  }

  const { error } = await rawClient
    .from(tabla)
    .update(datos)
    .eq("id", id);

  if (error) return { error: `Error al actualizar: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── eliminarPedidoAdmin ────────────────────────────────────────
/**
 * Permite al ADMIN eliminar un pedido del historial por completo.
 */
export async function eliminarPedidoAdmin(
  id: number,
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { error: "Sesión expirada." };

  const isAdmin = puedeAdministrarInventario(user.role);
  if (!isAdmin) return { error: "Solo el administrador puede eliminar pedidos." };

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";
  const { error } = await rawClient
    .from(tabla)
    .delete()
    .eq("id", id);

  if (error) return { error: `Error al eliminar: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── exportarHistorialCSV ─────────────────────────────────────
/**
 * Genera un string CSV en memoria con los pedidos filtrados.
 *
 * filtro:
 *   - "todos"     → todos los registros (solo admin)
 *   - "Abastecimiento" | "Reposición" | "Envío Interno" → por tipo (admin)
 *   - "realizados" → pedidos donde sucursal_origen = sucursalUsuario (técnico)
 *   - "recibidos"  → pedidos donde tecnico_destino = sucursalUsuario (técnico)
 */
export async function exportarHistorialCSV(
  filtro: "todos" | "realizados" | "recibidos" | TipoReporte,
  sucursalUsuario: string
): Promise<{ csv: string | null; error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user) return { csv: null, error: "Sesión expirada." };

  const isAdmin = puedeAdministrarInventario(user.role);

  // Seguridad: técnicos solo pueden exportar sus propias bandejas
  if (!isAdmin && filtro === "todos") {
    return { csv: null, error: "Sin permisos para exportar todo el historial." };
  }

  const rawClient = supabase as unknown as any;

  // Seguridad: para no-admins las sedes NO se toman del parámetro del cliente
  // (era falsificable), sino de la sesión. Y NO solo la principal: se resuelven
  // TODAS las sedes del técnico (user.ciudad + user.sucursales → nombre_ciudad),
  // para que el CSV cubra exactamente lo que la vista muestra (multi-sede). El
  // admin sí puede exportar la sede que elija.
  let sedeNames: string[];
  if (isAdmin) {
    sedeNames = sucursalUsuario ? [sucursalUsuario] : [];
  } else {
    const set = new Set<string>();
    if (user.ciudad) set.add(user.ciudad);
    if (user.sucursales?.length) {
      const { data: rows } = await rawClient
        .from("sucursales")
        .select("nombre_ciudad")
        .in("id", user.sucursales);
      for (const r of rows ?? []) if (r.nombre_ciudad) set.add(r.nombre_ciudad);
    }
    sedeNames = Array.from(set);
  }

  // Filtros aplicados EN la consulta y paginación de 1000 en 1000: antes se
  // traía la tabla entera (truncada silenciosamente al límite de 1000 filas
  // de PostgREST) y se filtraba en JS, así que el CSV perdía filas al crecer.
  // Se usa .in() con TODAS las sedes del usuario (antes .eq contra una sola sede
  // ocultaba del CSV los pedidos de sus sedes secundarias que la vista sí muestra).
  const aplicarFiltro = (q: any) => {
    if (filtro === "realizados") return q.in("tecnico_destino", sedeNames);
    if (filtro === "recibidos") return q.in("sucursal_origen", sedeNames);
    if (filtro !== "todos") return q.ilike("tipo_reporte", filtro as string);
    return q;
  };

  let pedidos: HistorialPedido[] = [];
  const step = 1000;
  for (let from = 0; ; from += step) {
    const { data, error } = await aplicarFiltro(
      rawClient
        .from("historial_pedidos")
        .select("*, repuestos(codigo, nombre, codigo_sap)")
    )
      .order("fecha_pedido", { ascending: false })
      .range(from, from + step - 1);

    if (error) return { csv: null, error: error.message };
    pedidos.push(...((data as HistorialPedido[]) ?? []));
    if (!data || data.length < step) break;
  }

  // "recibidos" (bandeja "A Despachar") excluye el auto-envío (origen === destino),
  // igual que la vista. Se hace en JS porque es una comparación columna-vs-columna.
  if (filtro === "recibidos") {
    pedidos = pedidos.filter((p) => !sedesIguales(p.sucursal_origen, p.tecnico_destino));
  }

  if (pedidos.length === 0) {
    return { csv: null, error: "No hay pedidos para exportar con los filtros seleccionados." };
  }

  // Generar CSV. csvCell escapa comillas/comas y neutraliza inyección de
  // fórmulas (=, +, -, @) para que abrir el CSV en Excel/Sheets sea seguro.
  const csvCell = (value: unknown): string => {
    let s = value === null || value === undefined ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };

  const headers = [
    "ID", "Fecha", "Origen", "Destino", "Código", "Repuesto",
    "N° Caso", "Cantidad", "Tipo", "¿Venta?", "Estado",
  ];

  const filas = pedidos.map((p) => [
    csvCell(p.id),
    csvCell(new Date(p.fecha_pedido).toLocaleDateString("es-PE")),
    csvCell(p.sucursal_origen),
    csvCell(p.tecnico_destino),
    csvCell(p.repuestos?.codigo ?? "N/A"),
    csvCell(p.repuestos?.nombre ?? "N/A"),
    csvCell(p.numero_caso),
    csvCell(p.cantidad),
    csvCell(p.tipo_reporte),
    csvCell("No"),
    csvCell(p.estado),
  ]);

  const csv = [headers.map(csvCell).join(","), ...filas.map((f) => f.join(","))].join("\n");

  return { csv, error: null };
}

// ─── CRUD: Casos de Reposición ────────────────────────────────

// Calcula el siguiente número de correlativo CR-NNN a partir del máximo
// existente en la tabla, compatible con formatos "CR-NNN" y legacy numérico.
// No usa COUNT para evitar saltos si hay eliminaciones.
// La regex ancla inicio y fin para no capturar timestamps TMP-${Date.now()}.
async function nextCorrelativoReposicion(rawClient: any): Promise<{ seq: number; error: string | null }> {
  const { data, error } = await rawClient
    .from("casos_reposicion")
    .select("codigo_caso");
  if (error) return { seq: 1, error: error.message };
  let max = 0;
  for (const row of (data ?? [])) {
    const code = String(row.codigo_caso ?? "");
    // Acepta "CR-NNN" o número puro corto (legacy del botón). Ignora TMP-XXXXX.
    const m = code.match(/^CR-(\d+)$/) ?? code.match(/^(\d{1,6})$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > max) max = n;
    }
  }
  return { seq: max + 1, error: null };
}

export async function crearCasoReposicion(
  datos: Omit<import("@/types/database.types").CasoReposicion, "id" | "fecha" | "codigo_caso">
): Promise<{ error: string | null; caso?: any }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // Retry hasta 5 veces para absorber colisiones concurrentes en codigo_caso (23505)
  for (let attempt = 0; attempt < 5; attempt++) {
    const { seq, error: seqErr } = await nextCorrelativoReposicion(rawClient);
    if (seqErr) return { error: `Error consultando correlativo: ${seqErr}` };

    const codigo = `CR-${String(seq).padStart(3, "0")}`;

    const { data, error } = await rawClient
      .from("casos_reposicion")
      // Normalizar la serie a MAYÚSCULAS (igual que la importación por Excel) para
      // que la deduplicación por serie sea consistente.
      .insert([{ ...datos, serie_equipo: (datos.serie_equipo || "").trim().toUpperCase(), codigo_caso: codigo }])
      .select()
      .single();

    if (error) {
      if (error.code === "23505") continue; // correlativo ya tomado, reintenta
      return { error: `Error al crear: ${error.message}` };
    }

    revalidatePath("/inventario");
    return { error: null, caso: data };
  }

  return { error: "No se pudo generar un correlativo único. Intenta de nuevo." };
}

export async function agregarRepuestoACaso(
  caso_reposicion_id: number,
  datosItem: {
    repuesto_id: number;
    numero_caso: string;
    cantidad: number;
    tecnico_destino: string;
  }
): Promise<{ error: string | null; pedido?: any }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  // Validar la entrada (viene del cliente): sin esto se insertaba basura en
  // historial_pedidos (cantidad 0/negativa/NaN, sin repuesto o sin destino).
  if (!Number.isInteger(datosItem.cantidad) || datosItem.cantidad <= 0) {
    return { error: "La cantidad debe ser un entero positivo." };
  }
  if (!datosItem.repuesto_id || !datosItem.tecnico_destino?.trim()) {
    return { error: "Faltan datos del repuesto o de la sucursal destino." };
  }

  const rawClient = supabase as unknown as any;

  const nuevoPedido = {
    ...datosItem,
    tecnico_destino: datosItem.tecnico_destino.trim(),
    sucursal_origen: "SIN_STOCK",
    tipo_reporte: "Reposición",
    estado: "Pendiente",
    caso_reposicion_id: caso_reposicion_id,
  };

  const { data, error } = await rawClient
    .from("historial_pedidos")
    .insert([nuevoPedido])
    .select("*, repuestos(codigo, nombre, codigo_sap)")
    .single();

  if (error) return { error: `Error al agregar repuesto: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null, pedido: data };
}

export async function asociarItemsACaso(
  pedidoIds: number[],
  caso_reposicion_id: number,
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";
  const { error } = await rawClient
    .from(tabla)
    .update({ caso_reposicion_id })
    .in("id", pedidoIds);

  if (error) return { error: `Error al asociar ítems: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

export async function editarCasoReposicion(
  id: number,
  datos: Partial<Omit<import("@/types/database.types").CasoReposicion, "id" | "fecha">>
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  // Las series SIEMPRE deben quedar en MAYÚSCULAS (consistencia para la
  // deduplicación). Si la edición cambia la serie, se normaliza.
  const datosNorm: Record<string, unknown> = { ...datos };
  if (typeof datosNorm.serie_equipo === "string") {
    datosNorm.serie_equipo = (datosNorm.serie_equipo as string).trim().toUpperCase();
  }
  const { error } = await rawClient
    .from("casos_reposicion")
    .update(datosNorm)
    .eq("id", id);

  if (error) {
    if (error.code === "23505") return { error: "El código de caso ya existe." };
    return { error: `Error al editar: ${error.message}` };
  }

  revalidatePath("/inventario");
  return { error: null };
}

export async function eliminarCasoReposicion(
  id: number
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();

  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const { error } = await rawClient
    .from("casos_reposicion")
    .delete()
    .eq("id", id);

  if (error) return { error: `Error al eliminar: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

// ─── CRUD: Transferencias de Abastecimiento ────────────────────────
// NOTA: Las funciones de transferencia NO usan revalidatePath.
// El cliente gestiona el estado de forma optimista (Optimistic UI),
// actualizando la UI instantáneamente sin esperar al servidor.

export async function crearTransferencia(
  datos: { codigo_transferencia: string; orden_venta: string; factura: string }
): Promise<{ transferencia: { id: number; codigo_transferencia: string; orden_venta: string; factura: string; sucursal_destino: string | null; estado: string } | null; error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { transferencia: null, error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const { data, error } = await rawClient
    .from("transferencias")
    .insert([{ ...datos, estado: "Pendiente" }])
    .select("id, codigo_transferencia, orden_venta, factura, sucursal_destino, estado")
    .single();

  if (error) return { transferencia: null, error: `Error al crear transferencia: ${error.message}` };
  return { transferencia: data, error: null };
}

export async function editarTransferencia(
  transferenciaId: number,
  datos: { codigo_transferencia?: string; orden_venta?: string; factura?: string; sucursal_destino?: string }
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const { error } = await rawClient
    .from("transferencias")
    .update(datos)
    .eq("id", transferenciaId);

  if (error) return { error: `Error al editar transferencia: ${error.message}` };

  revalidatePath("/inventario");
  return { error: null };
}

export async function asignarATransferencia(
  pedidoIds: number[],
  transferenciaId: number
): Promise<{ error: string | null }> {
  if (pedidoIds.length === 0) return { error: null };
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // Paralelizar: obtener la transferencia y los pedidos al mismo tiempo
  const [{ data: trans, error: errTrans }, { data: pedidos, error: errPedidos }] = await Promise.all([
    rawClient.from("transferencias").select("id, estado, sucursal_destino").eq("id", transferenciaId).single(),
    rawClient.from("historial_pedidos").select("id, tecnico_destino, estado").in("id", pedidoIds),
  ]);

  if (errTrans || !trans) return { error: "Transferencia no encontrada." };
  if (trans.estado !== "Pendiente") return { error: "La transferencia ya fue despachada." };
  if (errPedidos || !pedidos || pedidos.length === 0) return { error: "No se encontraron los pedidos a asignar." };

  // Validaciones
  const invalidState = pedidos.find((p: any) => p.estado !== "Aprobado");
  if (invalidState) return { error: "Solo puedes asignar pedidos en estado 'Aprobado'." };

  const destinos = new Set(pedidos.map((p: any) => p.tecnico_destino));
  if (destinos.size > 1) return { error: "Todos los pedidos seleccionados deben ir a la misma sucursal." };

  const destinoPedidos = destinos.values().next().value as string;
  let destinoTransferencia = trans.sucursal_destino;

  // Si la transferencia estaba vacía, anclarla a esta sucursal en paralelo con la asignación
  const promises: Promise<any>[] = [
    rawClient.from("historial_pedidos").update({ transferencia_id: transferenciaId }).in("id", pedidoIds),
  ];

  if (!destinoTransferencia) {
    promises.push(
      rawClient.from("transferencias").update({ sucursal_destino: destinoPedidos }).eq("id", transferenciaId)
    );
    // Comparación sin tildes: "Jaén" y "Jaen" son la misma sede. Con `!==` exacto
    // un pedido importado con tilde no se podía asignar a su propia transferencia.
  } else if (!sedesIguales(destinoTransferencia, destinoPedidos)) {
    return { error: `La transferencia es para ${destinoTransferencia}. No se pueden añadir pedidos para ${destinoPedidos}.` };
  }

  const results = await Promise.all(promises);
  // Revisar el error de TODOS los updates (no solo el primero): si fallaba el
  // anclaje de sucursal_destino, se ignoraba y podían mezclarse pedidos de
  // distintas sedes en una misma transferencia.
  const errUpdate = results.find((r: any) => r?.error)?.error;
  if (errUpdate) return { error: `Error al asignar: ${errUpdate.message}` };

  return { error: null };
}

export async function removerDeTransferencia(
  pedidoIds: number[]
): Promise<{ error: string | null }> {
  if (pedidoIds.length === 0) return { error: null };
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const { error } = await rawClient
    .from("historial_pedidos")
    .update({ transferencia_id: null })
    .in("id", pedidoIds);

  if (error) return { error: `Error al remover: ${error.message}` };
  return { error: null };
}

export async function despacharTransferencia(
  transferenciaId: number,
  datosFinales?: { codigo_transferencia: string; orden_venta: string; factura: string },
  fecha_envio_custom?: string,
  datosCorreo?: { bultos: string; empresa: string; sucursal_destino: string }
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;
  const ahora = fecha_envio_custom || new Date().toISOString();

  // UPDATE condicional atómico: solo despacha si la transferencia sigue
  // 'Pendiente'. Cierra la carrera y evita re-despachar (y reenviar el correo)
  // una transferencia ya 'Enviado'. El .select() revela las filas afectadas.
  const { data: transDespachada, error: errTrans } = await rawClient
    .from("transferencias")
    .update({ estado: "Enviado", ...(datosFinales || {}) })
    .eq("id", transferenciaId)
    .eq("estado", "Pendiente")
    .select("id");

  if (errTrans) return { error: `Error al despachar transferencia: ${errTrans.message}` };
  if (!transDespachada || transDespachada.length === 0) {
    return { error: "La transferencia ya fue despachada o no existe." };
  }

  // Solo tras confirmar el despacho de la transferencia, marcar sus pedidos.
  const { error: errPedidos } = await rawClient
    .from("historial_pedidos")
    .update({ estado: "Enviado", fecha_envio: ahora })
    .eq("transferencia_id", transferenciaId);

  if (errPedidos) return { error: `Transferencia marcada, pero error en repuestos: ${errPedidos.message}` };

  if (datosCorreo) {
    try {
      const { enviarCorreoTransferencia } = await import("@/lib/email");
      const result = await enviarCorreoTransferencia({
        sucursalDestino: datosCorreo.sucursal_destino,
        identifier: datosFinales?.codigo_transferencia || `TR-${transferenciaId}`,
        bultos: datosCorreo.bultos,
        empresa: datosCorreo.empresa,
        ordenVenta: datosFinales?.orden_venta || "",
        factura: datosFinales?.factura || "",
        pdfFileName: datosFinales?.codigo_transferencia || ""
      });
      if (result?.messageId) {
        await rawClient.from("transferencias").update({ ultimo_message_id: result.messageId }).eq("id", transferenciaId);
      }
    } catch (e) {
      console.error("Error enviando correo de transferencia:", e);
    }
  }

  revalidatePath("/inventario");
  return { error: null };
}

export async function eliminarTransferencia(
  transferenciaId: number
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // Desanclar pedidos y luego eliminar la transferencia
  await rawClient.from("historial_pedidos").update({ transferencia_id: null }).eq("transferencia_id", transferenciaId);

  const { error } = await rawClient.from("transferencias").delete().eq("id", transferenciaId);
  if (error) return { error: `Error al eliminar transferencia: ${error.message}` };

  return { error: null };
}

// ─── fusionarPedidos ──────────────────────────────────────────
// [TEST-EDIT] Esta función fue validada el 29/04/2026.
/**
 * Permite al ADMIN unificar pedidos duplicados.
 * Actualiza la cantidad del pedido destino y elimina los redundantes.
 */
export async function fusionarPedidos(
  idDestino: number,
  idsAEliminar: number[],
  cantidadFinal: number,
  is_test: boolean = false
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "Solo el administrador puede unificar pedidos." };

  // Excluir el destino de la lista a eliminar: si idDestino estuviera en
  // idsAEliminar, se borraría el pedido cuya cantidad acabamos de actualizar.
  const idsAEliminarSeguros = idsAEliminar.filter((id) => id !== idDestino);
  if (!Number.isInteger(cantidadFinal) || cantidadFinal <= 0) {
    return { error: "La cantidad final debe ser un entero positivo." };
  }

  const rawClient = supabase as unknown as any;
  const tabla = is_test ? "historial_pedidos_prueba" : "historial_pedidos";

  // 1. Actualizar la cantidad del pedido destino
  const { error: errUpdate } = await rawClient
    .from(tabla)
    .update({ cantidad: cantidadFinal })
    .eq("id", idDestino);

  if (errUpdate) return { error: `Error al actualizar cantidad: ${errUpdate.message}` };

  // 2. Eliminar los pedidos redundantes
  if (idsAEliminarSeguros.length > 0) {
    const { error: errDelete } = await rawClient
      .from(tabla)
      .delete()
      .in("id", idsAEliminarSeguros);

    if (errDelete) return { error: `Error al eliminar duplicados: ${errDelete.message}` };
  }

  revalidatePath("/inventario");
  return { error: null };
}

// ─── completarTransferenciaIntercompany ───────────────────────
export async function completarTransferenciaIntercompany(
  transferenciaId: number,
  datos: { orden_venta: string; factura: string; },
  datosCorreo: { sucursal_destino: string; codigo_transferencia: string; ultimo_message_id: string | null }
): Promise<{ error: string | null }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // Idempotencia: solo completar (y enviar el correo de respuesta) si la
  // transferencia AÚN no tiene OV/factura. El UPDATE condicional devuelve las
  // filas afectadas; si son 0, ya se había completado y NO se reenvía el correo
  // ni se reescriben los datos.
  const { data: completadas, error: errTrans } = await rawClient
    .from("transferencias")
    .update({ orden_venta: datos.orden_venta, factura: datos.factura })
    .eq("id", transferenciaId)
    .or("orden_venta.is.null,factura.is.null")
    .select("id");

  if (errTrans) return { error: `Error al actualizar transferencia: ${errTrans.message}` };
  if (!completadas || completadas.length === 0) {
    // Ya estaba completada: no es un error, simplemente no se reenvía el correo.
    return { error: null };
  }

  try {
    const { enviarCorreoTransferencia } = await import("@/lib/email");
    const result = await enviarCorreoTransferencia({
      sucursalDestino: datosCorreo.sucursal_destino,
      identifier: datosCorreo.codigo_transferencia || `TR-${transferenciaId}`,
      bultos: "",
      empresa: "",
      ordenVenta: datos.orden_venta,
      factura: datos.factura,
      pdfFileName: datosCorreo.codigo_transferencia || "",
      replyToMessageId: datosCorreo.ultimo_message_id
    });
    
    // Si obtenemos un nuevo messageId (respuesta), lo actualizamos para futuras respuestas si las hubiera
    if (result?.messageId) {
      await rawClient.from("transferencias").update({ ultimo_message_id: result.messageId }).eq("id", transferenciaId);
    }
  } catch (e) {
    console.error("Error enviando correo de respuesta intercompany:", e);
  }

  revalidatePath("/inventario");
  return { error: null };
}

// ─── importarAbastecimientoMasivo ─────────────────────────────
/**
 * Permite al ADMIN importar una lista masiva de abastecimientos.
 * datos: Array de { codigo_repuesto: string, ciudad_destino: string, cantidad: number }
 */
export async function importarAbastecimientoMasivo(
  items: { codigo: string; sucursal: string; cantidad: number }[]
): Promise<{ error: string | null; importados?: number }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // 1. Obtener todos los repuestos involucrados para mapear Código -> ID
  const codigosUnicos = Array.from(new Set(items.map(i => i.codigo)));
  
  const { data: repuestos, error: errRepuestos } = await rawClient
    .from("repuestos")
    .select("id, codigo")
    .in("codigo", codigosUnicos);

  if (errRepuestos) return { error: `Error consultando repuestos: ${errRepuestos.message}` };

  const mapaRepuestos = new Map(repuestos.map((r: any) => [r.codigo, r.id]));
  const noEncontrados = codigosUnicos.filter(c => !mapaRepuestos.has(c));

  if (noEncontrados.length > 0 && items.length > 0) {
    // Si hay muchos, mostramos solo los primeros 5
    const msg = noEncontrados.slice(0, 5).join(", ");
    return { error: `Los siguientes códigos no existen en el catálogo: ${msg}${noEncontrados.length > 5 ? "..." : ""}` };
  }

  // Catálogo canónico de sedes: la sucursal destino del Excel se mapea a la
  // forma oficial (sin tilde) para que la BD no quede con "Jaén"/"Huánuco".
  const nombresSucursales = await obtenerNombresSucursales(rawClient);

  // 2. Preparar los registros para insertar
  const ahora = new Date().toISOString();
  const registros = items.map(item => ({
    repuesto_id: mapaRepuestos.get(item.codigo),
    tecnico_destino: canonizarNombreSede(item.sucursal, nombresSucursales),
    sucursal_origen: "Lima", // Sede estándar para abastecimiento
    cantidad: item.cantidad,
    tipo_reporte: "Abastecimiento",
    estado: "Aprobado",
    fecha_pedido: ahora,
    fecha_aprobacion: ahora,
    numero_caso: "0001" // Código reservado para abastecimiento por importación
  }));

  // 2.5 Asegurar que el caso genérico '0001' exista en BD para evitar error de FK
  const dbAdmin = createAdminClient() as any;
  await dbAdmin.from("casos").upsert({
    numeracion_caso: "0001",
    estado_general: "CERRADO",
    descripcion: "Caso contenedor para repuestos importados masivamente",
    cliente: "ABASTECIMIENTO",
    equipo: "IMPORT",
    tipo_trabajo: "ABASTECIMIENTO",
  }, { onConflict: "numeracion_caso" });

  // 3. Insertar en bloques (opcional, pero Supabase maneja bien hasta ~1000)
  const { error: errInsert } = await rawClient
    .from("historial_pedidos")
    .insert(registros);

  if (errInsert) return { error: `Error al insertar pedidos: ${errInsert.message}` };

  revalidatePath("/inventario");
  return { error: null, importados: registros.length };
}

// ─── importarReposicionMasivo ──────────────────────────────────
/**
 * Permite al ADMIN importar casos de reposición masivamente desde un Excel.
 * Cada caso se crea en `casos_reposicion` y sus ítems en `historial_pedidos`.
 *
 * casos: Array de objetos con:
 *   - serie_equipo: string
 *   - ubicacion: string
 *   - tipo_equipo?: string
 *   - items: Array de { codigo: string; numero_caso: string; cantidad: number; tecnico_destino: string }
 */
export async function importarReposicionMasivo(
  casos: {
    serie_equipo: string;
    ubicacion: string;
    tipo_equipo?: string;
    items: {
      codigo: string;
      numero_caso: string;
      cantidad: number;
      tecnico_destino: string;
    }[];
  }[]
): Promise<{ error: string | null; casosCreados?: number; casosReutilizados?: number; itemsCreados?: number }> {
  const supabase = createAdminClient();
  const user = await getSession();
  if (!user || !puedeAdministrarInventario(user.role)) return { error: "No autorizado." };

  const rawClient = supabase as unknown as any;

  // 1. Recopilar todos los códigos de repuesto únicos para mapearlos a IDs
  const todosLosItems = casos.flatMap(c => c.items);
  const codigosUnicos = Array.from(new Set(todosLosItems.map(i => i.codigo)));

  if (codigosUnicos.length === 0) {
    return { error: "No se encontraron ítems en los casos a importar." };
  }

  const { data: repuestos, error: errRepuestos } = await rawClient
    .from("repuestos")
    .select("id, codigo")
    .in("codigo", codigosUnicos);

  if (errRepuestos) return { error: `Error consultando repuestos: ${errRepuestos.message}` };

  const mapaRepuestos = new Map<string, number>(repuestos.map((r: any) => [r.codigo, r.id]));
  const noEncontrados = codigosUnicos.filter(c => !mapaRepuestos.has(c));

  if (noEncontrados.length > 0) {
    const msg = noEncontrados.slice(0, 5).join(", ");
    return { error: `Códigos no encontrados en el catálogo: ${msg}${noEncontrados.length > 5 ? "..." : ""}` };
  }

  // Catálogo canónico de sedes: ubicación y técnico_destino del Excel se mapean
  // a la forma oficial (sin tilde) para que la BD no guarde "Jaén"/"Huánuco" y
  // los filtros por sede sigan encontrando estos casos.
  const nombresSucursales = await obtenerNombresSucursales(rawClient);

  // 1.5 Asegurar que cada numero_caso exista en `casos` ANTES de insertar los
  // ítems: historial_pedidos.numero_caso tiene FK a casos.numeracion_caso, así
  // que un caso inexistente hacía fallar la inserción a media importación,
  // dejando casos_reposicion huérfanos. Mismo patrón que importarAbastecimientoMasivo.
  const numerosCasoUnicos = Array.from(
    new Set(todosLosItems.map(i => padCaso(i.numero_caso)).filter(n => n !== "0000"))
  );
  if (numerosCasoUnicos.length > 0) {
    const casosContenedor = numerosCasoUnicos.map(numeracion_caso => ({
      numeracion_caso,
      estado_general: "ABIERTO",
      tipo_trabajo: "REPOSICION",
    }));
    const { error: errCasosFK } = await rawClient
      .from("casos")
      .upsert(casosContenedor, { onConflict: "numeracion_caso", ignoreDuplicates: true });
    if (errCasosFK) {
      return { error: `Error asegurando los casos referenciados: ${errCasosFK.message}` };
    }
  }

  // 2. Buscar casos ya existentes (deduplicación por serie, CASE-INSENSITIVE).
  // Se traen todos los casos_reposicion (tabla pequeña) y se indexan por serie
  // normalizada a MAYÚSCULAS, para que la dedup funcione sin importar cómo se
  // haya guardado la serie en BD (el alta manual o datos legacy pueden no estar
  // normalizados). Antes se usaba .in() case-sensitive → series con distinta
  // capitalización creaban un caso CR-NNN duplicado en vez de reusar el existente.
  const { data: casosExistentesData, error: errExistentes } = await rawClient
    .from("casos_reposicion")
    .select("id, codigo_caso, serie_equipo");

  if (errExistentes) return { error: `Error consultando casos existentes: ${errExistentes.message}` };

  // Mapa serie_equipo (normalizada) → { id, codigo_caso } para lookup O(1)
  const mapaSeries = new Map<string, { id: number; codigo_caso: string }>(
    (casosExistentesData ?? []).map((c: any) => [
      String(c.serie_equipo ?? "").trim().toUpperCase(),
      { id: c.id, codigo_caso: c.codigo_caso },
    ])
  );

  // 3. Obtener siguiente correlativo CR-NNN para series NUEVAS
  const { seq: seqInicial, error: seqErr } = await nextCorrelativoReposicion(rawClient);
  if (seqErr) return { error: `Error consultando secuencia de casos: ${seqErr}` };

  let nextSeq = seqInicial;

  // Helper: numero_caso padding a 4 dígitos
  function padCaso(val: string): string {
    const digits = val.replace(/\D/g, "");
    if (!digits) return "0000";
    return digits.padStart(4, "0").slice(-4);
  }

  // 4. Procesar cada caso: reusar existente o crear nuevo
  let casosCreados = 0;
  let totalItemsCreados = 0;
  const ahora = new Date().toISOString();

  for (const caso of casos) {
    const serieNorm = caso.serie_equipo.trim().toUpperCase();
    let casoId: number;
    let codigoCaso: string;

    if (mapaSeries.has(serieNorm)) {
      // ── Serie ya existe: reusar el caso existente ──
      const existente = mapaSeries.get(serieNorm)!;
      casoId = existente.id;
      codigoCaso = existente.codigo_caso;
    } else {
      // ── Serie nueva: crear caso con siguiente CR-NNN ──
      codigoCaso = `CR-${String(nextSeq).padStart(3, "0")}`;
      nextSeq++;

      const { data: casoInsertado, error: errCaso } = await rawClient
        .from("casos_reposicion")
        .insert([{
          serie_equipo: serieNorm,
          ubicacion: canonizarNombreSede(caso.ubicacion, nombresSucursales),
          tipo_equipo: caso.tipo_equipo || null,
          codigo_caso: codigoCaso,
        }])
        .select("id")
        .single();

      if (errCaso || !casoInsertado) {
        return { error: `Error creando caso ${codigoCaso} (Serie: ${serieNorm}): ${errCaso?.message}` };
      }

      casoId = casoInsertado.id;
      // Registrar en el mapa para que si el mismo Excel repite la serie no duplique
      mapaSeries.set(serieNorm, { id: casoId, codigo_caso: codigoCaso });
      casosCreados++;
    }

    // 4b. Insertar ítems apuntando al caso (nuevo o existente)
    if (caso.items.length > 0) {
      const registros = caso.items.map(item => ({
        repuesto_id: mapaRepuestos.get(item.codigo),
        numero_caso: padCaso(item.numero_caso),
        cantidad: item.cantidad,
        tecnico_destino: canonizarNombreSede(item.tecnico_destino, nombresSucursales),
        sucursal_origen: "SIN_STOCK",
        tipo_reporte: "Reposición",
        estado: "Pendiente",
        fecha_pedido: ahora,
        caso_reposicion_id: casoId,
      }));

      const { error: errItems } = await rawClient
        .from("historial_pedidos")
        .insert(registros);

      if (errItems) {
        return { error: `Error insertando ítems del caso ${codigoCaso}: ${errItems.message}` };
      }

      totalItemsCreados += registros.length;
    }
  }

  revalidatePath("/inventario");
  const casosReutilizados = casos.length - casosCreados;
  return { error: null, casosCreados, casosReutilizados, itemsCreados: totalItemsCreados };
}
