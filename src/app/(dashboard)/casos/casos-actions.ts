"use server";

import { createAdminClient } from "@/utils/supabase/admin";
import { getSession } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { normalizarTexto, normalizarDocumento } from "@/utils/normalizers";
import { fechaHoyLima } from "@/lib/timezone";
import { clasificarTipoDocumento } from "@/lib/utils";
import { puedeForzarEstadoCaso, puedeEditarCasos, tieneAccesoGlobal, noPerteneceASucursal } from "@/lib/permisos";
import { notificarCierreCaso } from "@/lib/notify-cierre";
import { hitosDeCaso, eventosDesdeHistorial, type HitosCaso } from "@/lib/hitos-caso";
import {
  ESTADOS_SIN_SLA,
  ESTADOS_FINALES,
  ESTADOS_QUE_PERMITEN_CIERRE,
  ESTADO_AL_REABRIR,
  canonizarEstadoCaso,
  etiquetaEstadoCaso,
  normalizarEstadoCaso,
} from "@/types/casos.types";

export interface CasoPayload {
  numeracion_caso?: string;
  estado_general: string;
  cliente?: string;
  modelo?: string;
  serie?: string;
  dni?: string;
  garantia?: string;
  estado_caso?: string;
  tipo_trabajo?: string;
  sucursal_id?: number | null;
  descripcion?: string;
  fecha_salida?: string | null;
  fecha_inicio?: string | null;
  descripcion_tecnica?: string;
  numero_caso_dealer?: string;
  cliente_id?: number | null;
  equipo_id?: number | null;
  respuestas_id?: number; // Para vincularlo con el formulario (respuestas_cuestionario)
  caso_reposicion_id?: number | null; // Si nace de un caso de reposición → copiar sus repuestos
}

// ─── Crear Caso ────────────────────────────────────────────────
export async function crearCaso(payload: CasoPayload) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  // Solo admin y técnicos de sucursal crean casos. comercial/subdealer = solo lectura.
  if (!puedeEditarCasos(user.role)) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // Usuarios de sucursal solo pueden crear en su sucursal
  const sucursalId =
    user.role === "admin" ? payload.sucursal_id : (user.id_db ?? null);

  let nextNum = 1;
  
  // Buscar el caso más reciente para calcular el siguiente número
  const { data: ultimosCasos } = await db
    .from("casos")
    .select("numeracion_caso")
    .order("id", { ascending: false })
    .limit(50);

  if (ultimosCasos && ultimosCasos.length > 0) {
    let max = 0;
    ultimosCasos.forEach((c: any) => {
      const n = parseInt(c.numeracion_caso, 10);
      if (!isNaN(n) && n > max) max = n;
    });
    nextNum = max + 1;
  }

  // Intento de inserción con reintentos para colisiones (concurrencia)
  for (let attempt = 0; attempt < 5; attempt++) {
    const numeracion = nextNum.toString().padStart(4, "0");

    const { data, error } = await db
      .from("casos")
      .insert({
        numeracion_caso: payload.numeracion_caso || numeracion,
        estado_general: payload.estado_general || "ABIERTO",
        cliente: normalizarTexto(payload.cliente || ""),
        modelo: normalizarTexto(payload.modelo || ""),
        serie: normalizarTexto(payload.serie || ""),
        dni: normalizarDocumento(payload.dni || ""),
        garantia: payload.garantia || null,
        // Default explícito y canonizado: el formulario siempre manda
        // "NO INGRESADO", pero la server action es alcanzable directamente y un
        // estado null deja el caso fuera de cualquier filtro por estado.
        estado_caso: canonizarEstadoCaso(payload.estado_caso) ?? "NO INGRESADO",
        tipo_trabajo: payload.tipo_trabajo || null,
        sucursal_id: sucursalId && sucursalId > 0 ? sucursalId : null,
        descripcion: payload.descripcion || null,
        descripcion_tecnica: normalizarTexto(payload.descripcion_tecnica || "") || null,
        numero_caso_dealer: normalizarTexto(payload.numero_caso_dealer || "") || null,
        fecha_salida: payload.fecha_salida || null,
        estado_sistema: "activo",
        respuestas_id: payload.respuestas_id || null,
        // Saneo defensivo: nunca persistir IDs temporales/negativos (placeholders
        // de la UI) ni 0 como FK. Si no hay ID válido, se guarda null.
        cliente_id: payload.cliente_id && payload.cliente_id > 0 ? payload.cliente_id : null,
        equipo_id: payload.equipo_id && payload.equipo_id > 0 ? payload.equipo_id : null,
      })
      .select("id, numeracion_caso")
      .single();

    if (error) {
      if (error.code === "23505") {
        // Colisión de numeracion_caso, intentamos con el siguiente
        nextNum++;
        continue;
      }
      console.error("Error crearCaso:", error);
      return { error: "No se pudo crear el caso: " + error.message };
    }

    // Si el caso nace de un caso de reposición, copiar sus repuestos
    // (viven en historial_pedidos con ese caso_reposicion_id) a caso_repuestos.
    if (payload.caso_reposicion_id) {
      try {
        const { data: pedidos } = await db
          .from("historial_pedidos")
          .select("repuesto_id, cantidad")
          .eq("caso_reposicion_id", payload.caso_reposicion_id);

        // Agrupar por repuesto_id sumando cantidades (UNIQUE caso_id+repuesto_id).
        const porRepuesto = new Map<number, number>();
        for (const p of (pedidos ?? []) as { repuesto_id: number | null; cantidad: number | null }[]) {
          if (!p.repuesto_id) continue;
          porRepuesto.set(p.repuesto_id, (porRepuesto.get(p.repuesto_id) ?? 0) + (Number(p.cantidad) || 0));
        }
        const inserts = [...porRepuesto.entries()]
          .filter(([, cant]) => cant > 0)
          .map(([repuesto_id, cantidad]) => ({ caso_id: data.id, repuesto_id, cantidad }));

        if (inserts.length > 0) {
          const { error: errRep } = await db
            .from("caso_repuestos")
            .upsert(inserts, { onConflict: "caso_id,repuesto_id" });
          if (errRep) {
            console.error("Error copiando repuestos desde reposición:", errRep.message);
          } else {
            try {
              await db.from("casos_historial").insert({
                caso_id: data.id,
                usuario: user.usuario,
                descripcion_cambio: `Se copiaron ${inserts.length} repuesto(s) desde el caso de reposición.`,
              });
            } catch (e) {
              console.error("Error historial (copia repuestos reposición):", e);
            }
          }
        }
      } catch (e) {
        console.error("Error copiando repuestos desde reposición:", e);
      }
    }

    revalidatePath("/reportes");
    return { success: true, id: data.id, numeracion_caso: data.numeracion_caso };
  }

  return { error: "Demasiadas colisiones al intentar generar el N° de Caso. Intente nuevamente." };
}

// Etiquetas legibles para el historial de cambios
const ETIQUETAS_CAMPO: Record<string, string> = {
  estado_general:      "Estado general",
  cliente:             "Cliente",
  modelo:              "Modelo",
  serie:               "Serie",
  dni:                 "DNI",
  garantia:            "Garantía",
  estado_caso:         "Estado del caso",
  tipo_trabajo:        "Tipo de trabajo",
  descripcion:         "Descripción",
  fecha_inicio:        "Fecha de inicio",
  fecha_salida:        "Fecha de salida",
  descripcion_tecnica: "Descripción técnica",
  numero_caso_dealer:  "N° de Caso DealerSysteam",
  cliente_id:          "Cliente vinculado",
  equipo_id:           "Equipo vinculado",
  sucursal_id:         "Sucursal",
};

// ─── Actualizar Caso ───────────────────────────────────────────
export async function actualizarCaso(
  id: number,
  payload: Partial<CasoPayload>
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  // comercial/subdealer son SOLO lectura: no pueden actualizar casos.
  if (!puedeEditarCasos(user.role)) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // Verificar que el caso existe y no ha sido purgado — expand SELECT para diff
  const { data: casoActual, error: errBuscar } = await db
    .from("casos")
    .select(
      "id, fecha_ingreso, sucursal_id, estado_general, cliente, modelo, serie, dni, " +
      "garantia, estado_caso, tipo_trabajo, descripcion, fecha_inicio, fecha_salida, " +
      "descripcion_tecnica, numero_caso_dealer, cliente_id, equipo_id"
    )
    .eq("id", id)
    .single();

  if (errBuscar || !casoActual) return { error: "Caso no encontrado." };

  // Usuarios de sucursal solo pueden editar sus propios casos
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoActual.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // Lista blanca de columnas editables: el payload viene del cliente y NO debe
  // poder escribir columnas arbitrarias (p.ej. estado_sistema, que equivaldría a
  // eliminar el caso saltándose el permiso solo-admin de eliminarCaso, ni
  // fecha_ingreso/numeracion_caso, que tienen sus propias acciones protegidas).
  const CAMPOS_EDITABLES: (keyof CasoPayload)[] = [
    "estado_general", "cliente", "modelo", "serie", "dni", "garantia",
    "estado_caso", "tipo_trabajo", "sucursal_id", "descripcion",
    // fecha_salida y fecha_inicio ya NO son editables (jul-2026): las fechas del
    // caso quedan fijadas por el flujo de recepción/cierre; no hay input manual.
    "descripcion_tecnica",
    "numero_caso_dealer", "cliente_id", "equipo_id", "respuestas_id",
  ];
  const updates: Record<string, unknown> = {};
  for (const campo of CAMPOS_EDITABLES) {
    if (campo in payload) updates[campo] = (payload as Record<string, unknown>)[campo];
  }
  // Normalizar campos de texto si vienen en el payload
  if (updates.cliente) updates.cliente = normalizarTexto(updates.cliente as string);
  if (updates.modelo) updates.modelo = normalizarTexto(updates.modelo as string);
  if (updates.serie) updates.serie = normalizarTexto(updates.serie as string);
  if (updates.dni) updates.dni = normalizarDocumento(updates.dni as string);
  if (updates.descripcion_tecnica)
    updates.descripcion_tecnica = normalizarTexto(updates.descripcion_tecnica as string);
  if (updates.numero_caso_dealer)
    updates.numero_caso_dealer = normalizarTexto(updates.numero_caso_dealer as string);

  // Saneamiento del estado: se canoniza al catálogo vigente antes de escribir.
  // La columna estado_caso es `text` libre y la BD NO tiene CHECK, así que esta es
  // la ÚNICA guarda que impide grabar un estado muerto. Cubre dos casos reales:
  // un cliente con el bundle JS viejo en caché durante el despliegue (seguiría
  // mandando "EN CHEQUEO"/"EN PROCESO", que se traducen solos a "EN REPARACION")
  // y una llamada directa a la server action.
  if ("estado_caso" in updates && String(updates.estado_caso ?? "").trim() !== "") {
    const canon = canonizarEstadoCaso(updates.estado_caso as string);
    if (canon === null) {
      return { error: `Estado de caso no válido: "${String(updates.estado_caso)}".` };
    }
    updates.estado_caso = canon;
  }

  // Si el payload tiene sucursal_id y el usuario no es admin, ignorarlo
  if (user.role !== "admin") {
    delete updates.sucursal_id;
  }

  // Calcular diff antes de actualizar
  const lineas: string[] = [];
  for (const [campo, etiqueta] of Object.entries(ETIQUETAS_CAMPO)) {
    if (!(campo in updates)) continue;
    const anterior = casoActual[campo];
    const nuevo = updates[campo];
    if (String(nuevo ?? "") !== String(anterior ?? "")) {
      lineas.push(`${etiqueta}: "${anterior ?? "—"}" → "${nuevo ?? "—"}"`);
    }
  }
  const descripcionCambio =
    lineas.length > 0 ? lineas.join("; ") : "Actualización sin cambios detectados";

  // Log diagnóstico para ver exactamente qué se está enviando
  console.log(`[actualizarCaso] caso ${id} payload:`, JSON.stringify(updates));

  const { error, data } = await db
    .from("casos")
    .update(updates)
    .eq("id", id)
    .select("id, sucursal_id, garantia, tipo_trabajo, estado_caso");

  if (error) {
    console.error(`[actualizarCaso] caso ${id} ERROR:`, error);
    return {
      error: `No se pudo actualizar el caso: ${error.message}${
        error.code ? ` (${error.code})` : ""
      }${error.hint ? ` — ${error.hint}` : ""}`,
    };
  }

  // Confirmamos lo que quedó persistido (ayuda a detectar updates "vacíos")
  console.log(`[actualizarCaso] caso ${id} resultado:`, JSON.stringify(data));

  // Registrar en historial (no bloquea respuesta si falla)
  try {
    await db.from("casos_historial").insert({
      caso_id: id,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: descripcionCambio,
    });
  } catch (e) {
    console.error("Error insertando historial (actualizarCaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Eliminar Caso (soft delete) ───────────────────────────────
export async function eliminarCaso(id: number) {
  const user = await getSession();
  if (!user || user.role !== "admin") {
    return { error: "Solo los administradores pueden eliminar casos." };
  }

  const db = createAdminClient() as any;

  const { error } = await db
    .from("casos")
    .update({ estado_sistema: "inactivo" })
    .eq("id", id);

  if (error) {
    console.error("Error eliminarCaso:", error);
    return { error: "No se pudo eliminar el caso: " + error.message };
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Registrar Ingreso ─────────────────────────────────────────
// Acción irreversible: establece fecha_ingreso = ahora.
// Solo disponible si fecha_ingreso es null.
// El UPDATE incluye .is("fecha_ingreso", null) como guarda atómica:
// si dos peticiones llegan simultáneamente, solo una gana y la otra
// recibe 0 filas actualizadas → error explícito sin doble escritura.
export async function registrarIngreso(id: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // SELECT para verificar existencia, permiso y si ya tiene recepción.
  const { data: casoActual, error: errBuscar } = await db
    .from("casos")
    .select("id, sucursal_id, estado_caso, fecha_ingreso")
    .eq("id", id)
    .single();

  if (errBuscar || !casoActual) return { error: "Caso no encontrado." };

  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoActual.sucursal_id)) {
    return { error: "No tienes permiso para registrar el ingreso de este caso." };
  }

  // Ya tenía la recepción registrada: se devuelve la fecha REAL para que el
  // cliente sincronice su vista (evita la contradicción "dice que sí, pero la
  // pantalla muestra que no" cuando la pestaña tenía datos desactualizados).
  if (casoActual.fecha_ingreso) {
    return {
      error: "Este caso ya tiene una fecha de ingreso registrada.",
      yaRegistrado: true,
      fechaIngreso: casoActual.fecha_ingreso as string,
      estadoCaso: casoActual.estado_caso as string,
    };
  }

  const fechaIngreso = fechaHoyLima(); // YYYY-MM-DD en zona Lima (UTC−5)

  // Al registrar la recepción el equipo ya está físicamente en la sucursal:
  // si el caso seguía "NO INGRESADO" (o sin estado) pasa automáticamente a
  // "INGRESADO". Si ya estaba en un estado más avanzado, NO se retrocede.
  const estadoPrevio = String(casoActual.estado_caso ?? "").trim().toUpperCase();
  const estadoCaso =
    estadoPrevio === "" || estadoPrevio === "NO INGRESADO" || estadoPrevio === "SIN ESTADO"
      ? "INGRESADO"
      : casoActual.estado_caso;

  // Guarda atómica: .is("fecha_ingreso", null) forma parte del WHERE.
  // Si otra petición ya realizó el UPDATE, esta devuelve 0 filas → maybeSingle() → null.
  const { data: updated, error } = await db
    .from("casos")
    .update({ fecha_ingreso: fechaIngreso, estado_caso: estadoCaso })
    .eq("id", id)
    .is("fecha_ingreso", null)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Error registrarIngreso:", error);
    return { error: "No se pudo registrar el ingreso: " + error.message };
  }

  if (!updated) {
    // Carrera: otra petición la registró entre el SELECT y el UPDATE. Se relee
    // el valor real para que el cliente sincronice su vista.
    const { data: actual } = await db
      .from("casos").select("fecha_ingreso, estado_caso").eq("id", id).single();
    return {
      error: "Este caso ya tiene una fecha de ingreso registrada.",
      yaRegistrado: true,
      fechaIngreso: (actual?.fecha_ingreso ?? fechaIngreso) as string,
      estadoCaso: (actual?.estado_caso ?? estadoCaso) as string,
    };
  }

  // Registrar en historial
  try {
    await db.from("casos_historial").insert({
      caso_id: id,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: `Ingreso registrado: ${fechaIngreso}${estadoCaso === "INGRESADO" ? " · estado → INGRESADO" : ""}`,
    });
  } catch (e) {
    console.error("Error insertando historial (registrarIngreso):", e);
  }

  revalidatePath("/reportes");
  return { success: true, fechaIngreso, estadoCaso };
}

// ─── Registrar Salida / Cierre ────────────────────────────────
// "Salida" y "cierre" son el mismo evento. Acción irreversible:
// establece fecha_salida = hoy y estado_general = CERRADO.
// Solo procede si se cumplen TODAS las condiciones de cierre:
//   · recepción registrada (fecha_ingreso)
//   · cliente vinculado (cliente_id)
//   · equipo vinculado (equipo_id)
//   · detalle de trabajo realizado (y N° dealer si es CON GARANTIA)
//   · estado del caso = TERMINADO (o ya ENTREGADO, que el técnico puede marcar
//     a mano antes de generar el reporte)
// Al cerrar, el estado pasa a ENTREGADO. [jul-2026] Antes pasaba a TERMINADO;
// ahora TERMINADO significa "listo para entrega, aún NO entregado" y ENTREGADO
// es el estado final real.
// Los cierres especiales (DEVUELTO / CAMBIO DE EQUIPO) relajan las exigencias y
// CONSERVAN su estado.
// La guarda atómica .is("fecha_salida", null) evita doble escritura concurrente.
export async function registrarSalida(id: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  const { data: casoActual, error: errBuscar } = await db
    .from("casos")
    .select("id, sucursal_id, fecha_ingreso, cliente_id, equipo_id, estado_caso, descripcion_tecnica, garantia, numero_caso_dealer, fecha_salida")
    .eq("id", id)
    .single();

  if (errBuscar || !casoActual) return { error: "Caso no encontrado." };

  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoActual.sucursal_id)) {
    return { error: "No tienes permiso para registrar la salida de este caso." };
  }

  if (casoActual.fecha_salida) {
    return { error: "Este caso ya tiene una fecha de salida registrada." };
  }

  // Cierres "especiales" (DEVUELTO / CAMBIO DE EQUIPO): el caso se cierra por
  // motivos ajenos a la reparación, así que se relajan las exigencias de
  // completitud (detalle de trabajo y N° dealer) y se CONSERVA ese estado.
  // Normalizado, igual que el espejo del cliente (ModalDetalleCaso). Si un lado
  // compara en crudo y el otro normalizado, un estado con espacios o tildes se
  // evalúa distinto en cada capa y la UI habilita lo que el servidor rechaza.
  const cierreEspecial = ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(casoActual.estado_caso));

  // Validación de condiciones de cierre (defensa en servidor)
  const faltantes: string[] = [];
  if (!casoActual.fecha_ingreso) faltantes.push("Registrar la recepción del equipo");
  if (!casoActual.cliente_id) faltantes.push("Vincular los datos del cliente");
  if (!casoActual.equipo_id) faltantes.push("Vincular los datos del equipo");
  if (!cierreEspecial) {
    if (!casoActual.descripcion_tecnica || !String(casoActual.descripcion_tecnica).trim())
      faltantes.push("Llenar el detalle de trabajo realizado");
    if (
      casoActual.garantia === "CON GARANTIA" &&
      (!casoActual.numero_caso_dealer || !String(casoActual.numero_caso_dealer).trim())
    )
      faltantes.push("Llenar el N° de Caso DealerSysteam (obligatorio para casos con garantía)");
    // [jul-2026] El hito "listo para entrega" es obligatorio: no se puede saltar
    // directamente de un estado intermedio a ENTREGADO.
    if (!ESTADOS_QUE_PERMITEN_CIERRE.includes(normalizarEstadoCaso(casoActual.estado_caso)))
      faltantes.push('Marcar el caso como "Terminado (listo para entrega)"');
  }

  if (faltantes.length > 0) {
    return { error: "No se cumplen las condiciones de cierre: " + faltantes.join("; ") + "." };
  }

  const fechaSalida = fechaHoyLima(); // YYYY-MM-DD en zona Lima (UTC−5)

  // Al cerrar, el estado pasa a ENTREGADO; pero los estados de cierre especial
  // (DEVUELTO / CAMBIO DE EQUIPO) se conservan tal cual.
  const estadoCaso = cierreEspecial ? casoActual.estado_caso : "ENTREGADO";

  // Guarda atómica: .is("fecha_salida", null) en el WHERE evita doble escritura concurrente.
  const { data: updated, error } = await db
    .from("casos")
    .update({ fecha_salida: fechaSalida, estado_general: "CERRADO", estado_caso: estadoCaso })
    .eq("id", id)
    .is("fecha_salida", null)
    .select("id")
    .maybeSingle();

  if (error) {
    console.error("Error registrarSalida:", error);
    return { error: "No se pudo registrar la salida: " + error.message };
  }

  if (!updated) {
    return { error: "Este caso ya tiene una fecha de salida registrada." };
  }

  // Registrar en historial
  try {
    await db.from("casos_historial").insert({
      caso_id: id,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: `Cierre y salida registrados: ${fechaSalida} · estado → ${estadoCaso}`,
    });
  } catch (e) {
    console.error("Error insertando historial (registrarSalida):", e);
  }

  // Notificación por correo del cierre (fail-soft: nunca tumba el cierre).
  await notificarCierreCaso(id);

  revalidatePath("/reportes");
  return { success: true, fechaSalida, estadoCaso };
}

// ─── Forzar Cierre del Caso (acción privilegiada) ─────────────
// Salta TODAS las validaciones del flujo normal y marca el caso como
// CERRADO inmediatamente. Si no tiene fecha_salida, se establece hoy.
// Solo disponible para usuarios en EMAILS_FORZAR_ESTADO_CASO (Sergio / Jesús).
export async function forzarCierreCaso(id: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!puedeForzarEstadoCaso(user.usuario)) {
    return { error: "No tienes permiso para forzar el estado del caso." };
  }

  const db = createAdminClient() as any;

  const { data: casoActual, error: errBuscar } = await db
    .from("casos")
    .select("id, fecha_salida, estado_caso")
    .eq("id", id)
    .single();
  if (errBuscar || !casoActual) return { error: "Caso no encontrado." };

  const fechaSalida: string = casoActual.fecha_salida || fechaHoyLima();
  // Alinear estado_caso al cerrar, con el MISMO criterio que registrarSalida: un
  // cierre forzado dejaba estado_caso en un estado intermedio, contradiciendo
  // estado_general = CERRADO. [jul-2026] Antes preservaba solo DEVUELTO y se
  // olvidaba de CAMBIO DE EQUIPO, pese a que ambos son cierres especiales.
  const estadoCaso = ESTADOS_SIN_SLA.includes(normalizarEstadoCaso(casoActual.estado_caso))
    ? casoActual.estado_caso
    : "ENTREGADO";

  const { error } = await db
    .from("casos")
    .update({ estado_general: "CERRADO", fecha_salida: fechaSalida, estado_caso: estadoCaso })
    .eq("id", id);
  if (error) {
    console.error("Error forzarCierreCaso:", error);
    return { error: "No se pudo forzar el cierre: " + error.message };
  }

  try {
    await db.from("casos_historial").insert({
      caso_id: id,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      // El sufijo "· estado → X" es el formato que parsea estadisticas-etapas.ts
      // para reconstruir la línea de tiempo. Antes esta acción cambiaba el estado
      // sin registrarlo, dejando la transición invisible para el análisis.
      descripcion_cambio: `Cierre FORZADO (salta validaciones) — fecha_salida: ${fechaSalida} · estado → ${estadoCaso}`,
    });
  } catch (e) {
    console.error("Error insertando historial (forzarCierreCaso):", e);
  }

  // Notificación por correo del cierre (fail-soft: nunca tumba el cierre).
  await notificarCierreCaso(id);

  revalidatePath("/reportes");
  // Se devuelve estadoCaso para que la vista NO se quede con el estado anterior:
  // si no, el detalle seguiría mostrando el estado intermedio sobre un caso ya
  // CERRADO y, al guardar cualquier edición, lo reescribiría en BD deshaciendo
  // la alineación que acabamos de hacer.
  return { success: true, fechaSalida, estadoCaso };
}

// ─── Forzar Apertura del Caso (acción privilegiada) ───────────
// Reabre un caso CERRADO: pone estado_general = ABIERTO y limpia
// fecha_salida (irreversibilidad anulada). Para uso administrativo.
// Solo disponible para usuarios en EMAILS_FORZAR_ESTADO_CASO.
export async function forzarAperturaCaso(id: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!puedeForzarEstadoCaso(user.usuario)) {
    return { error: "No tienes permiso para forzar el estado del caso." };
  }

  const db = createAdminClient() as any;

  const { data: casoActual, error: errBuscar } = await db
    .from("casos")
    .select("id, fecha_salida, estado_caso")
    .eq("id", id)
    .single();
  if (errBuscar || !casoActual) return { error: "Caso no encontrado." };

  // Al reabrir, degradar estado_caso si venía de un estado FINAL: un caso ABIERTO
  // con estado_caso='ENTREGADO' es contradictorio. Se deja EN REPARACION (el
  // técnico ajustará el estado fino). Si ya estaba en un estado abierto, se respeta.
  // [jul-2026] Antes escribía "EN PROCESO" —un estado que ya no existe, así que
  // cada reapertura reinyectaba en la BD el valor que la migración eliminó— y su
  // condición no contemplaba ENTREGADO ni CAMBIO DE EQUIPO.
  const estadoPrevio = normalizarEstadoCaso(casoActual.estado_caso);
  const updates: Record<string, unknown> = { estado_general: "ABIERTO", fecha_salida: null };
  if (ESTADOS_FINALES.includes(estadoPrevio)) {
    updates.estado_caso = ESTADO_AL_REABRIR;
  }

  const { error } = await db
    .from("casos")
    .update(updates)
    .eq("id", id);
  if (error) {
    console.error("Error forzarAperturaCaso:", error);
    return { error: "No se pudo forzar la apertura: " + error.message };
  }

  try {
    await db.from("casos_historial").insert({
      caso_id: id,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      // Se registra la degradación de estado solo si la hubo, con el formato que
      // parsea estadisticas-etapas.ts. Antes esta transición no quedaba anotada.
      descripcion_cambio:
        `Apertura FORZADA (caso reabierto, fecha_salida limpiada)` +
        (updates.estado_caso ? ` · estado → ${updates.estado_caso}` : ""),
    });
  } catch (e) {
    console.error("Error insertando historial (forzarAperturaCaso):", e);
  }

  revalidatePath("/reportes");
  // Igual que forzarCierreCaso: se devuelve el estado resultante para que la vista
  // no conserve el terminal viejo. Si no, un caso reabierto seguiría mostrándose
  // como "Entregado", el botón de salida se habilitaría (ENTREGADO está en
  // ESTADOS_QUE_PERMITEN_CIERRE) y el servidor lo rechazaría, y peor: al guardar
  // cualquier edición se reescribiría ENTREGADO sobre un caso ABIERTO.
  return { success: true, estadoCaso: (updates.estado_caso as string) ?? casoActual.estado_caso };
}

// [Eliminadas jul-2026] forzarFechaIngresoCaso / forzarFechaSalidaCaso.
// Las fechas de recepción y salida ya NO se pueden editar por nadie: quedan
// fijadas por el flujo de registrar recepción / registrar cierre. Esto cierra
// el vector de manipulación del SLA que se auditó en Estadísticas Web.

// ─── Guardar / Vincular Cliente de un Caso ────────────────────
// Usa `documento` como identificador único de la tabla clientes:
//   · si ya existe un cliente con ese documento → actualiza nombre/teléfono/email
//   · si no existe → crea uno nuevo
// En ambos casos vincula el cliente resultante al caso (cliente_id) y
// sincroniza los campos de texto legados (casos.cliente, casos.dni).
export async function guardarClienteDeCaso(
  casoId: number,
  datos: { documento: string; nombre: string; telefono?: string | null; email?: string | null }
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  // Solo admin y técnicos de sucursal editan el cliente. comercial/subdealer = solo lectura.
  if (!puedeEditarCasos(user.role)) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  const documento = normalizarDocumento(datos.documento || "");
  const nombre = normalizarTexto(datos.nombre || "");
  const telefono = datos.telefono?.trim() || null;
  const email = datos.email?.trim() || null;

  if (!documento) return { error: "El DNI/RUC del cliente es obligatorio." };
  if (!nombre) return { error: "El nombre del cliente es obligatorio." };

  // Guard de sede: un técnico solo puede editar el cliente de casos de sus
  // sucursales. Se verifica ANTES de tocar la tabla global `clientes` para que
  // un casoId de otra sede no permita sobrescribir PII de clientes ajenos.
  const { data: casoOwner, error: errOwner } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (errOwner) {
    console.error("Error verificando sede del caso (guardarClienteDeCaso):", errOwner);
    return { error: "Error al verificar el caso." };
  }
  if (!casoOwner) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoOwner.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // Buscar cliente existente por documento (identificador único)
  const { data: existente, error: errBuscar } = await db
    .from("clientes")
    .select("id")
    .eq("documento", documento)
    .maybeSingle();

  if (errBuscar) {
    console.error("Error buscando cliente por documento:", errBuscar);
    return { error: "Error al buscar el cliente." };
  }

  let clienteId: number;

  if (existente) {
    // Ya existe: actualizar sus datos
    clienteId = existente.id;
    const { error: errUpd } = await db
      .from("clientes")
      .update({ nombre, telefono, email })
      .eq("id", clienteId);
    if (errUpd) {
      console.error("Error actualizando cliente:", errUpd);
      return { error: "Error al actualizar el cliente." };
    }
  } else {
    // No existe: crear uno nuevo
    const { data: nuevo, error: errIns } = await db
      .from("clientes")
      .insert({ documento, nombre, telefono, email, tipo_documento: clasificarTipoDocumento(documento) })
      .select("id")
      .single();
    if (errIns && errIns.code === "23505") {
      // Carrera: otro proceso lo creó en paralelo → re-buscar y actualizar
      const { data: again } = await db
        .from("clientes")
        .select("id")
        .eq("documento", documento)
        .maybeSingle();
      if (!again) return { error: "Error al guardar el cliente." };
      clienteId = again.id;
      await db.from("clientes").update({ nombre, telefono, email }).eq("id", clienteId);
    } else if (errIns || !nuevo) {
      console.error("Error creando cliente:", errIns);
      return { error: "Error al crear el cliente." };
    } else {
      clienteId = nuevo.id;
    }
  }

  // Vincular el cliente al caso + sincronizar texto legado
  const { error: errCaso } = await db
    .from("casos")
    .update({ cliente_id: clienteId, cliente: nombre, dni: documento })
    .eq("id", casoId);
  if (errCaso) {
    console.error("Error vinculando cliente al caso:", errCaso);
    return { error: "Error al vincular el cliente al caso." };
  }

  // Registrar en historial
  try {
    await db.from("casos_historial").insert({
      caso_id: casoId,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: existente
        ? `Cliente actualizado y vinculado: ${nombre} (${documento})`
        : `Cliente creado y vinculado: ${nombre} (${documento})`,
    });
  } catch (e) {
    console.error("Error insertando historial (guardarClienteDeCaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true, clienteId, nombre, documento, telefono, email };
}

// ─── Guardar / Vincular Equipo de un Caso ─────────────────────
// Usa `serie` como identificador único de la tabla equipos:
//   · si ya existe un equipo con esa serie → actualiza tipo/modelo
//   · si no existe → crea uno nuevo
// Requiere tipo, modelo y serie completos (no se admiten datos parciales).
// Vincula el equipo resultante al caso (equipo_id) y sincroniza el texto
// legado (casos.modelo, casos.serie).
export async function guardarEquipoDeCaso(
  casoId: number,
  datos: { tipo: string; modelo: string; serie: string }
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  // Solo admin y técnicos de sucursal editan el equipo. comercial/subdealer = solo lectura.
  if (!puedeEditarCasos(user.role)) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  const tipo = normalizarTexto(datos.tipo || "");
  const modelo = normalizarTexto(datos.modelo || "");
  const serie = normalizarTexto(datos.serie || "");

  // Validación estricta: no se admiten datos parciales
  if (!tipo || !modelo || !serie) {
    return { error: "Tipo, modelo y serie del equipo son obligatorios." };
  }

  // Guard de sede: un técnico solo puede editar el equipo de casos de sus
  // sucursales. Se verifica ANTES de tocar la tabla global `equipos`.
  const { data: casoOwner, error: errOwner } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (errOwner) {
    console.error("Error verificando sede del caso (guardarEquipoDeCaso):", errOwner);
    return { error: "Error al verificar el caso." };
  }
  if (!casoOwner) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoOwner.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // Buscar equipo existente por serie (identificador único)
  const { data: existente, error: errBuscar } = await db
    .from("equipos")
    .select("id")
    .eq("serie", serie)
    .maybeSingle();

  if (errBuscar) {
    console.error("Error buscando equipo por serie:", errBuscar);
    return { error: "Error al buscar el equipo." };
  }

  let equipoId: number;

  if (existente) {
    // Ya existe: actualizar sus datos
    equipoId = existente.id;
    const { error: errUpd } = await db
      .from("equipos")
      .update({ tipo, modelo })
      .eq("id", equipoId);
    if (errUpd) {
      console.error("Error actualizando equipo:", errUpd);
      return { error: "Error al actualizar el equipo." };
    }
  } else {
    // No existe: crear uno nuevo
    const { data: nuevo, error: errIns } = await db
      .from("equipos")
      .insert({ tipo, modelo, serie })
      .select("id")
      .single();
    if (errIns && errIns.code === "23505") {
      // Carrera: otro proceso lo creó en paralelo → re-buscar y actualizar
      const { data: again } = await db
        .from("equipos")
        .select("id")
        .eq("serie", serie)
        .maybeSingle();
      if (!again) return { error: "Error al guardar el equipo." };
      equipoId = again.id;
      await db.from("equipos").update({ tipo, modelo }).eq("id", equipoId);
    } else if (errIns || !nuevo) {
      console.error("Error creando equipo:", errIns);
      return { error: "Error al crear el equipo." };
    } else {
      equipoId = nuevo.id;
    }
  }

  // Vincular el equipo al caso + sincronizar texto legado
  const { error: errCaso } = await db
    .from("casos")
    .update({ equipo_id: equipoId, modelo, serie })
    .eq("id", casoId);
  if (errCaso) {
    console.error("Error vinculando equipo al caso:", errCaso);
    return { error: "Error al vincular el equipo al caso." };
  }

  // Registrar en historial
  try {
    await db.from("casos_historial").insert({
      caso_id: casoId,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: existente
        ? `Equipo actualizado y vinculado: ${modelo} / ${serie}`
        : `Equipo creado y vinculado: ${modelo} / ${serie}`,
    });
  } catch (e) {
    console.error("Error insertando historial (guardarEquipoDeCaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true, equipoId, tipo, modelo, serie };
}

// ─── Obtener Repuestos por Caso ───────────────────────────────
export async function obtenerRepuestosPorCaso(numeroCaso: string) {
  // Los server actions son endpoints públicos: sin este guard, cualquiera
  // sin sesión podía consultar los repuestos de cualquier caso.
  const user = await getSession();
  if (!user) return [];

  const db = createAdminClient() as any;
  const { data, error } = await db
    .from("historial_pedidos")
    .select("estado, repuestos(codigo, nombre)")
    .eq("numero_caso", numeroCaso)
    .neq("estado", "Rechazado"); // Excluir los rechazados

  if (error) {
    console.error("Error obtenerRepuestosPorCaso:", error);
    return [];
  }

  if (!data) return [];

  // Filtrar y extraer únicos (por si pidieron el mismo repuesto varias veces)
  const map = new Map<string, { codigo: string; nombre: string }>();
  data.forEach((row: any) => {
    if (row.repuestos) {
      map.set(row.repuestos.codigo, {
        codigo: row.repuestos.codigo,
        nombre: row.repuestos.nombre,
      });
    }
  });

  return Array.from(map.values());
}

// ─── Obtener Historial de Cambios de un Caso ──────────────────
// Paginado: por defecto trae los 50 más recientes.
// El front puede pedir más (offset+limit) cuando el usuario haga clic en
// "Cargar más", para no saturar la consulta cuando el caso tiene muchos cambios.
export async function obtenerHistorialCaso(
  casoId: number,
  limit: number = 50,
  offset: number = 0
) {
  const user = await getSession();
  if (!user) return { rows: [], total: 0 };

  const db = createAdminClient() as any;

  // Guard de sede: solo se puede ver el historial (contiene PII y correos de
  // operadores) de casos de las sucursales del usuario. admin y comercial
  // tienen acceso global.
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (!caso || (!tieneAccesoGlobal(user.role) && noPerteneceASucursal(user.sucursales, caso.sucursal_id))) {
    return { rows: [], total: 0 };
  }

  const { data, error, count } = await db
    .from("casos_historial")
    .select("fecha_cambio, usuario, descripcion_cambio", { count: "exact" })
    .eq("caso_id", casoId)
    .order("fecha_cambio", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    console.error("Error obtenerHistorialCaso:", error);
    return { rows: [], total: 0 };
  }

  return {
    rows: (data ?? []) as { fecha_cambio: string; usuario: string; descripcion_cambio: string }[],
    total: count ?? 0,
  };
}

// ─── Hitos del caso (línea de tiempo del detalle) ──────────────
// Devuelve los hitos YA CALCULADOS, no el historial crudo: el log contiene PII
// (nombres de cliente, correos de operadores) que un bloque de fechas no
// necesita, y resolverlo en el servidor evita duplicar en el cliente la lógica
// de clasificación de estados.
export async function obtenerHitosCaso(casoId: number): Promise<HitosCaso | null> {
  const user = await getSession();
  if (!user) return null;

  const db = createAdminClient() as any;

  // Mismo guard de sede que obtenerHistorialCaso: la cronología de un caso
  // ajeno sigue siendo información de otra sucursal.
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id, created_at, fecha_ingreso, fecha_inicio, fecha_salida")
    .eq("id", casoId)
    .maybeSingle();
  if (
    !caso ||
    (!tieneAccesoGlobal(user.role) && noPerteneceASucursal(user.sucursales, caso.sucursal_id))
  ) {
    return null;
  }

  // Se trae el historial COMPLETO, no la primera página como hace
  // obtenerHistorialCaso. Los hitos que interesan son los más ANTIGUOS, y el
  // log mezcla eventos que no son cambios de estado (archivos, repuestos,
  // videos): en un caso con muchos adjuntos, la transición a reparación queda
  // fuera de una página corta y el bloque mostraría "—" siendo falso.
  const filas: Array<{ fecha_cambio: string; descripcion_cambio: string }> = [];
  const PAGINA = 1000; // tope por petición de PostgREST
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await db
      .from("casos_historial")
      .select("fecha_cambio, descripcion_cambio")
      .eq("caso_id", casoId)
      .order("fecha_cambio", { ascending: true })
      .order("id", { ascending: true }) // desempate estable entre páginas
      .range(desde, desde + PAGINA - 1);

    if (error) {
      console.error("Error obtenerHitosCaso (historial):", error);
      return null;
    }
    const lote = (data ?? []) as Array<{ fecha_cambio: string; descripcion_cambio: string }>;
    filas.push(...lote);
    if (lote.length < PAGINA) break;
  }

  return hitosDeCaso(caso, eventosDesdeHistorial(filas), Date.now());
}

// ─── Detalle de Repuestos del Caso ─────────────────────────────

export interface CasoRepuestoRow {
  id: number;
  caso_id: number;
  repuesto_id: number;
  cantidad: number;
  repuestos: {
    codigo: string;
    nombre: string;
    nombre_traducido: string | null;
    codigo_sap: string | null;
    modelos_compatibles: string | null;
    precio_venta: number | null;
  };
}

/**
 * Sincroniza historial_pedidos → caso_repuestos para un caso dado.
 * Suma las cantidades de las filas aún no sincronizadas (caso_repuesto_synced = false),
 * hace upsert manual en caso_repuestos y luego marca las filas como sincronizadas.
 * Esto reemplaza al trigger DB anterior — toda la lógica vive en el código.
 *
 * Si la columna caso_repuesto_synced aún no existe (migración pendiente),
 * cae a un fallback: procesa TODAS las filas del numero_caso una sola vez
 * y avisa por consola.
 */
// Casos reservados que nunca deben sincronizarse desde historial_pedidos
const NUMERACIONES_RESERVADAS = new Set(["0000", "0001"]);

async function sincronizarPedidosACasoRepuestos(
  db: any,
  casoId: number,
  numeracionCaso: string | null
) {
  if (!numeracionCaso) {
    console.log(`[sync repuestos] caso ${casoId}: sin numeracion_caso, nada que sincronizar.`);
    return;
  }
  if (NUMERACIONES_RESERVADAS.has(numeracionCaso)) {
    console.log(
      `[sync repuestos] caso ${casoId} (${numeracionCaso}): numeración reservada, se ignora.`
    );
    return;
  }

  // Esta sincronización SOLO es idempotente con la columna marcador
  // `caso_repuesto_synced`: filtra los pedidos aún NO copiados y los marca tras
  // copiarlos, para no volver a sumarlos. Si la columna NO existe, el fallback
  // antiguo leía TODAS las filas y las SUMABA de nuevo en cada apertura del
  // detalle, inflando las cantidades sin límite (corrupción de datos). Ahora,
  // si la columna falta, se ABORTA la sync (no se corrompe nada) y se pide
  // aplicar sql/caso_repuesto_synced.sql.
  const { data, error } = await db
    .from("historial_pedidos")
    .select("id, repuesto_id, cantidad")
    .eq("numero_caso", numeracionCaso)
    .eq("caso_repuesto_synced", false);

  if (error) {
    console.error(
      `[sync repuestos] caso ${casoId} (${numeracionCaso}): la columna caso_repuesto_synced no está disponible (${error.code} ${error.message}). ` +
      `Se OMITE la sincronización para no duplicar repuestos. Aplica sql/caso_repuesto_synced.sql en Supabase.`
    );
    return;
  }

  const pendientes = (data ?? []) as { id: number; repuesto_id: number; cantidad: number }[];

  console.log(
    `[sync repuestos] caso ${casoId} (${numeracionCaso}): ${pendientes.length} pedidos pendientes.`
  );

  if (pendientes.length === 0) return;

  // Agregamos por repuesto_id sumando cantidades (descartando filas sin
  // repuesto_id, igual que crearCaso, para no abortar el insert con un null).
  const sumas = new Map<number, number>();
  for (const p of pendientes) {
    if (!p.repuesto_id) continue;
    sumas.set(p.repuesto_id, (sumas.get(p.repuesto_id) ?? 0) + p.cantidad);
  }

  // Upsert manual por par (caso_id, repuesto_id)
  for (const [repuestoId, cantSuma] of sumas.entries()) {
    const { data: existente } = await db
      .from("caso_repuestos")
      .select("id, cantidad")
      .eq("caso_id", casoId)
      .eq("repuesto_id", repuestoId)
      .maybeSingle();

    if (existente) {
      const { error: errUpd } = await db
        .from("caso_repuestos")
        .update({ cantidad: existente.cantidad + cantSuma })
        .eq("id", existente.id);
      if (errUpd) console.error("[sync repuestos] error update:", errUpd);
    } else {
      const { error: errIns } = await db
        .from("caso_repuestos")
        .insert({ caso_id: casoId, repuesto_id: repuestoId, cantidad: cantSuma });
      if (errIns) console.error("[sync repuestos] error insert:", errIns);
    }
  }

  // Marcar las filas copiadas como sincronizadas para no volver a sumarlas.
  // Si esto fallara, en la próxima apertura se volverían a copiar — por eso el
  // marcado es obligatorio para la idempotencia (la columna ya existe: si no,
  // habríamos retornado arriba).
  const ids = pendientes.map((p) => p.id);
  if (ids.length > 0) {
    const { error: errMark } = await db
      .from("historial_pedidos")
      .update({ caso_repuesto_synced: true })
      .in("id", ids);
    if (errMark) console.error("[sync repuestos] error marcando synced:", errMark);
  }
}

/**
 * Lee los repuestos asignados a un caso (con datos del catálogo joinados).
 * Antes de leer, sincroniza desde historial_pedidos cualquier pedido
 * aún no reflejado en caso_repuestos.
 */
export async function obtenerRepuestosDelCaso(
  casoId: number
): Promise<CasoRepuestoRow[]> {
  const user = await getSession();
  if (!user) return [];

  const db = createAdminClient() as any;

  // 1. Obtener numeracion del caso para buscar pedidos correlacionados
  const { data: caso } = await db
    .from("casos")
    .select("numeracion_caso, sucursal_id")
    .eq("id", casoId)
    .maybeSingle();

  // Guard de sede: un técnico solo accede a repuestos/precios de casos de sus
  // sucursales. Se verifica ANTES de sincronizar (que escribe en caso_repuestos).
  // admin y comercial tienen acceso global.
  if (!caso || (!tieneAccesoGlobal(user.role) && noPerteneceASucursal(user.sucursales, caso.sucursal_id))) {
    return [];
  }

  // 2. Sincronizar pedidos pendientes
  try {
    await sincronizarPedidosACasoRepuestos(db, casoId, caso?.numeracion_caso ?? null);
  } catch (e) {
    console.error("Error sincronizando historial_pedidos → caso_repuestos:", e);
    // continuamos para devolver al menos lo que ya existía
  }

  // 3. Leer el contenido final
  const { data, error } = await db
    .from("caso_repuestos")
    .select("*, repuestos(codigo, nombre, nombre_traducido, codigo_sap, modelos_compatibles, precio_venta)")
    .eq("caso_id", casoId)
    .order("id", { ascending: true });

  if (error) {
    console.error("Error obtenerRepuestosDelCaso:", error);
    return [];
  }
  return (data ?? []) as CasoRepuestoRow[];
}

/**
 * Agrega un repuesto al caso. Si ya existe (par caso_id+repuesto_id),
 * suma la cantidad. El precio se calcula según la garantía del caso.
 */
export async function agregarRepuestoAlCaso(
  casoId: number,
  repuestoId: number,
  cantidad: number = 1
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return { error: "La cantidad debe ser un número mayor a 0." };
  }

  const db = createAdminClient() as any;

  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();

  if (!caso) return { error: "Caso no encontrado." };

  // Permiso de sucursal
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // Upsert manual: si ya existe el par, sumamos; si no, insertamos
  const { data: existente } = await db
    .from("caso_repuestos")
    .select("id, cantidad")
    .eq("caso_id", casoId)
    .eq("repuesto_id", repuestoId)
    .maybeSingle();

  if (existente) {
    const { error: errUpd } = await db
      .from("caso_repuestos")
      .update({ cantidad: existente.cantidad + cantidad })
      .eq("id", existente.id);
    if (errUpd) {
      console.error("Error actualizando caso_repuestos:", errUpd);
      return { error: "No se pudo actualizar la cantidad del repuesto." };
    }
  } else {
    const { error: errIns } = await db
      .from("caso_repuestos")
      .insert({ caso_id: casoId, repuesto_id: repuestoId, cantidad });
    if (errIns) {
      console.error("Error insertando caso_repuestos:", errIns);
      return { error: "No se pudo agregar el repuesto al caso." };
    }
  }

  revalidatePath("/reportes");
  return { success: true };
}

/**
 * Cambia la cantidad de un repuesto del caso.
 */
export async function actualizarCantidadCasoRepuesto(
  rowId: number,
  cantidad: number
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!Number.isFinite(cantidad) || cantidad <= 0) {
    return { error: "La cantidad debe ser un número mayor a 0." };
  }

  const db = createAdminClient() as any;

  // Permiso de sucursal vía el caso dueño de la fila
  const { data: row } = await db
    .from("caso_repuestos")
    .select("caso_id")
    .eq("id", rowId)
    .maybeSingle();
  if (!row) return { error: "Repuesto del caso no encontrado." };
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", row.caso_id)
    .maybeSingle();
  if (caso && user.role !== "admin" && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  const { error } = await db
    .from("caso_repuestos")
    .update({ cantidad })
    .eq("id", rowId);

  if (error) {
    console.error("Error actualizarCantidadCasoRepuesto:", error);
    return { error: "No se pudo actualizar la cantidad." };
  }

  revalidatePath("/reportes");
  return { success: true };
}

/**
 * Bulk save: reemplaza completamente los repuestos del caso.
 * Una sola transacción (delete + insert) — pensada para que el frontend
 * maneje el estado local instantáneo y solo persista al hacer clic en guardar.
 */
export async function guardarRepuestosCaso(
  casoId: number,
  repuestos: { repuesto_id: number; cantidad: number }[]
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  // Validar payload
  for (const r of repuestos) {
    if (!Number.isFinite(r.cantidad) || r.cantidad <= 0) {
      return { error: "Todas las cantidades deben ser mayores a 0." };
    }
    if (!Number.isFinite(r.repuesto_id) || r.repuesto_id <= 0) {
      return { error: "ID de repuesto inválido." };
    }
  }

  // Deduplicar por repuesto_id sumando cantidades (defensivo)
  const dedup = new Map<number, number>();
  for (const r of repuestos) {
    dedup.set(r.repuesto_id, (dedup.get(r.repuesto_id) ?? 0) + r.cantidad);
  }

  const db = createAdminClient() as any;

  // Verificar permiso de sucursal
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (!caso) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // 1. Borrar todas las filas actuales
  const { error: errDel } = await db
    .from("caso_repuestos")
    .delete()
    .eq("caso_id", casoId);
  if (errDel) {
    console.error("[guardarRepuestosCaso] delete:", errDel);
    return { error: "No se pudo guardar: " + errDel.message };
  }

  // 2. Insertar las nuevas filas (si hay)
  if (dedup.size > 0) {
    const inserts = Array.from(dedup.entries()).map(([repuesto_id, cantidad]) => ({
      caso_id: casoId,
      repuesto_id,
      cantidad,
    }));
    const { error: errIns } = await db.from("caso_repuestos").insert(inserts);
    if (errIns) {
      console.error("[guardarRepuestosCaso] insert:", errIns);
      return { error: "No se pudo guardar: " + errIns.message };
    }
  }

  revalidatePath("/reportes");
  return { success: true };
}

/**
 * Elimina una fila de caso_repuestos.
 */
export async function eliminarCasoRepuesto(rowId: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // Permiso de sucursal vía el caso dueño de la fila
  const { data: row } = await db
    .from("caso_repuestos")
    .select("caso_id")
    .eq("id", rowId)
    .maybeSingle();
  if (!row) return { error: "Repuesto del caso no encontrado." };
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", row.caso_id)
    .maybeSingle();
  if (caso && user.role !== "admin" && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  const { error } = await db
    .from("caso_repuestos")
    .delete()
    .eq("id", rowId);

  if (error) {
    console.error("Error eliminarCasoRepuesto:", error);
    return { error: "No se pudo eliminar el repuesto." };
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Detalle de Servicios del Caso ────────────────────────────

export interface CasoServicioRow {
  id: number;
  caso_id: number;
  servicio_id: number;
  cantidad: number;
  servicios: {
    codigo: string;
    nombre: string;
    marca: string | null;
    precio_sin_igv: number | null;
  };
}

/** Lee los servicios asignados a un caso (con datos del catálogo joinados). */
export async function obtenerServiciosDelCaso(
  casoId: number
): Promise<CasoServicioRow[]> {
  const user = await getSession();
  if (!user) return [];

  const db = createAdminClient() as any;

  // Guard de sede: un técnico solo accede a servicios/precios de casos de sus
  // sucursales. admin y comercial tienen acceso global.
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (!caso || (!tieneAccesoGlobal(user.role) && noPerteneceASucursal(user.sucursales, caso.sucursal_id))) {
    return [];
  }

  const { data, error } = await db
    .from("caso_servicios")
    .select("*, servicios(codigo, nombre, marca, precio_sin_igv)")
    .eq("caso_id", casoId)
    .order("id", { ascending: true });

  if (error) {
    console.error("Error obtenerServiciosDelCaso:", error);
    return [];
  }
  return (data ?? []) as CasoServicioRow[];
}

/**
 * Bulk save: reemplaza completamente los servicios del caso (delete + insert).
 * Espejo de guardarRepuestosCaso.
 */
export async function guardarServiciosCaso(
  casoId: number,
  servicios: { servicio_id: number; cantidad: number }[]
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  for (const s of servicios) {
    if (!Number.isFinite(s.cantidad) || s.cantidad <= 0) {
      return { error: "Todas las cantidades deben ser mayores a 0." };
    }
    if (!Number.isFinite(s.servicio_id) || s.servicio_id <= 0) {
      return { error: "ID de servicio inválido." };
    }
  }

  // Deduplicar por servicio_id sumando cantidades (defensivo)
  const dedup = new Map<number, number>();
  for (const s of servicios) {
    dedup.set(s.servicio_id, (dedup.get(s.servicio_id) ?? 0) + s.cantidad);
  }

  const db = createAdminClient() as any;

  // Permiso de sucursal
  const { data: caso } = await db
    .from("casos")
    .select("sucursal_id")
    .eq("id", casoId)
    .maybeSingle();
  if (!caso) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  const { error: errDel } = await db
    .from("caso_servicios")
    .delete()
    .eq("caso_id", casoId);
  if (errDel) {
    console.error("[guardarServiciosCaso] delete:", errDel);
    return { error: "No se pudo guardar: " + errDel.message };
  }

  if (dedup.size > 0) {
    const inserts = Array.from(dedup.entries()).map(([servicio_id, cantidad]) => ({
      caso_id: casoId,
      servicio_id,
      cantidad,
    }));
    const { error: errIns } = await db.from("caso_servicios").insert(inserts);
    if (errIns) {
      console.error("[guardarServiciosCaso] insert:", errIns);
      return { error: "No se pudo guardar: " + errIns.message };
    }
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Archivos del Caso (Cloudinary) ───────────────────────────

export interface ArchivoCaso {
  url: string;
  public_id: string;
  tipo: "image" | "video" | "raw";
  nombre_original: string;
  tamaño_bytes: number;
  formato: string;
}

// Marca de origen para distinguir archivos del cuestionario (no editables)
// de los subidos desde el detalle del caso (editables/eliminables).
export interface ArchivoCasoConOrigen extends ArchivoCaso {
  origen: "caso" | "cuestionario";
}

/**
 * Obtiene los archivos (facturas + evidencias) asociados a un caso.
 * Fusiona:
 *   · casos.{facturas,evidencias,link_videos}     — subidos desde el detalle
 *   · respuestas_cuestionario.{facturas,...}      — vinieron del formulario
 * Cada archivo lleva su `origen` para que la UI sepa dónde se guarda al borrar.
 */
export async function obtenerArchivosCaso(
  casoId: number
): Promise<{
  facturas: ArchivoCasoConOrigen[];
  evidencias: ArchivoCasoConOrigen[];
  linkVideos: string | null;
}> {
  // Lectura solo para usuarios autenticados (las URLs de Cloudinary
  // no deben enumerarse desde clientes anónimos).
  const user = await getSession();
  if (!user) return { facturas: [], evidencias: [], linkVideos: null };

  const db = createAdminClient() as any;

  const { data: caso } = await db
    .from("casos")
    .select("respuestas_id, facturas, evidencias, link_videos, sucursal_id")
    .eq("id", casoId)
    .maybeSingle();

  // Usuarios de sucursal solo pueden ver archivos de sus propios casos.
  // admin y comercial tienen acceso global (pueden ver/descargar archivos de
  // cualquier sede). El resto, solo los de su propia sucursal.
  if (caso && !tieneAccesoGlobal(user.role) && noPerteneceASucursal(user.sucursales, caso.sucursal_id)) {
    return { facturas: [], evidencias: [], linkVideos: null };
  }

  const facturasCaso = ((caso?.facturas ?? []) as ArchivoCaso[]).map((a) => ({ ...a, origen: "caso" as const }));
  const evidenciasCaso = ((caso?.evidencias ?? []) as ArchivoCaso[]).map((a) => ({ ...a, origen: "caso" as const }));
  let linkVideos: string | null = (caso?.link_videos as string | null) ?? null;

  let facturasResp: ArchivoCasoConOrigen[] = [];
  let evidenciasResp: ArchivoCasoConOrigen[] = [];

  if (caso?.respuestas_id) {
    const { data: respuesta } = await db
      .from("respuestas_cuestionario")
      .select("facturas, evidencias, link_videos")
      .eq("id", caso.respuestas_id)
      .maybeSingle();

    facturasResp = ((respuesta?.facturas ?? []) as ArchivoCaso[]).map((a) => ({ ...a, origen: "cuestionario" as const }));
    evidenciasResp = ((respuesta?.evidencias ?? []) as ArchivoCaso[]).map((a) => ({ ...a, origen: "cuestionario" as const }));

    // Si el caso aún no tiene su propio link_videos, hace fallback al del cuestionario.
    if (!linkVideos) linkVideos = (respuesta?.link_videos as string | null) ?? null;
  }

  return {
    facturas: [...facturasResp, ...facturasCaso],
    evidencias: [...evidenciasResp, ...evidenciasCaso],
    linkVideos,
  };
}

// ─── Agregar Archivos al Caso ─────────────────────────────────
// Recibe la lista de CloudinaryUploadResult que el navegador ya subió
// a Cloudinary y los anexa a casos.facturas o casos.evidencias (jsonb).
// Respeta los límites de cantidad acumulada.
const MAX_FACTURAS_CASO = 2;
const MAX_EVIDENCIAS_CASO = 5;

// Best-effort: destruye una lista de archivos en Cloudinary (sin abortar si falla).
async function destruirArchivosCloudinary(archivos: { public_id: string; tipo: string }[]) {
  if (archivos.length === 0) return;
  try {
    const { v2: cloudinary } = await import("cloudinary");
    cloudinary.config({
      cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
      api_key: process.env.CLOUDINARY_API_KEY,
      api_secret: process.env.CLOUDINARY_API_SECRET,
    });
    await Promise.all(
      archivos.map((a) =>
        cloudinary.uploader.destroy(a.public_id, { resource_type: a.tipo }).catch((err) => {
          console.error("Error destruyendo archivo en Cloudinary:", a.public_id, err);
        })
      )
    );
  } catch (e) {
    console.error("Error inicializando cloudinary para destruir archivos:", e);
  }
}

export async function agregarArchivosACaso(
  casoId: number,
  tipo: "facturas" | "evidencias",
  archivos: ArchivoCaso[]
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (tipo !== "facturas" && tipo !== "evidencias") {
    return { error: "Tipo de archivo inválido." };
  }
  if (!Array.isArray(archivos) || archivos.length === 0) {
    return { error: "No se recibieron archivos." };
  }

  const db = createAdminClient() as any;

  // Verificar existencia + permiso de sucursal
  const { data: casoCheck, error: errCheck } = await db
    .from("casos")
    .select("id, sucursal_id")
    .eq("id", casoId)
    .single();
  if (errCheck || !casoCheck) {
    await destruirArchivosCloudinary(archivos);
    return { error: "Caso no encontrado." };
  }
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoCheck.sucursal_id)) {
    await destruirArchivosCloudinary(archivos);
    return { error: "No tienes permiso para editar este caso." };
  }

  // Cargar conteo total existente (caso + cuestionario) para no exceder límite
  const actuales = await obtenerArchivosCaso(casoId);
  const yaExistentes = tipo === "facturas" ? actuales.facturas.length : actuales.evidencias.length;
  const limite = tipo === "facturas" ? MAX_FACTURAS_CASO : MAX_EVIDENCIAS_CASO;
  if (yaExistentes + archivos.length > limite) {
    await destruirArchivosCloudinary(archivos);
    return { error: `Solo se permiten ${limite} ${tipo} en total (ya hay ${yaExistentes}).` };
  }

  // Append en el caso: select + update
  const { data: caso, error: errBuscar } = await db
    .from("casos")
    .select(tipo)
    .eq("id", casoId)
    .single();
  if (errBuscar || !caso) {
    await destruirArchivosCloudinary(archivos);
    return { error: "Caso no encontrado." };
  }

  const existentes = (caso[tipo] ?? []) as ArchivoCaso[];
  const nuevos = [...existentes, ...archivos];

  const { error } = await db
    .from("casos")
    .update({ [tipo]: nuevos })
    .eq("id", casoId);
  if (error) {
    console.error("Error agregarArchivosACaso:", error);
    // Cleanup: si no se pudo persistir en BD, los archivos en Cloudinary
    // son huérfanos. Liberamos storage destruyéndolos.
    await destruirArchivosCloudinary(archivos);
    return { error: "No se pudieron guardar los archivos." };
  }

  try {
    await db.from("casos_historial").insert({
      caso_id: casoId,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: `Se agregaron ${archivos.length} ${tipo} desde el detalle del caso.`,
    });
  } catch (e) {
    console.error("Error historial (agregarArchivosACaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Eliminar Archivo del Caso ────────────────────────────────
// Quita el archivo de casos.{facturas,evidencias} o de respuestas_cuestionario,
// según su origen, y lo destruye en Cloudinary para liberar storage.
// Verifica que el archivo realmente pertenezca al caso antes de tocar
// Cloudinary (evita borrar archivos arbitrarios conociendo solo public_id).
export async function eliminarArchivoDeCaso(
  casoId: number,
  archivo: { public_id: string; tipo: "image" | "video" | "raw"; origen: "caso" | "cuestionario" },
  kind: "facturas" | "evidencias"
) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (kind !== "facturas" && kind !== "evidencias") {
    return { error: "Tipo de archivo inválido." };
  }
  if (archivo.origen !== "caso" && archivo.origen !== "cuestionario") {
    return { error: "Origen inválido." };
  }
  if (archivo.tipo !== "image" && archivo.tipo !== "video" && archivo.tipo !== "raw") {
    return { error: "Tipo de recurso inválido." };
  }

  const db = createAdminClient() as any;

  // Existencia + permiso de sucursal (antes de cualquier mutación)
  const { data: casoCheck, error: errCheck } = await db
    .from("casos")
    .select("id, sucursal_id, respuestas_id")
    .eq("id", casoId)
    .single();
  if (errCheck || !casoCheck) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoCheck.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  let encontrado = false;

  if (archivo.origen === "caso") {
    const { data: caso, error: errBuscar } = await db
      .from("casos")
      .select(kind)
      .eq("id", casoId)
      .single();
    if (errBuscar || !caso) return { error: "Caso no encontrado." };

    const original = (caso[kind] ?? []) as ArchivoCaso[];
    const filtrados = original.filter((a) => a.public_id !== archivo.public_id);
    encontrado = filtrados.length < original.length;
    if (!encontrado) {
      return { error: "El archivo no pertenece a este caso." };
    }

    const { error } = await db.from("casos").update({ [kind]: filtrados }).eq("id", casoId);
    if (error) {
      console.error("Error eliminarArchivoDeCaso (caso):", error);
      return { error: "No se pudo eliminar el archivo." };
    }
  } else {
    if (!casoCheck.respuestas_id) {
      return { error: "El caso no tiene cuestionario vinculado." };
    }

    const { data: resp, error: errBuscar } = await db
      .from("respuestas_cuestionario")
      .select(kind)
      .eq("id", casoCheck.respuestas_id)
      .single();
    if (errBuscar || !resp) return { error: "Cuestionario no encontrado." };

    const original = (resp[kind] ?? []) as ArchivoCaso[];
    const filtrados = original.filter((a) => a.public_id !== archivo.public_id);
    encontrado = filtrados.length < original.length;
    if (!encontrado) {
      return { error: "El archivo no pertenece al cuestionario vinculado a este caso." };
    }

    const { error } = await db
      .from("respuestas_cuestionario")
      .update({ [kind]: filtrados })
      .eq("id", casoCheck.respuestas_id);
    if (error) {
      console.error("Error eliminarArchivoDeCaso (cuestionario):", error);
      return { error: "No se pudo eliminar el archivo." };
    }
  }

  // Destruir en Cloudinary SOLO si realmente removimos el archivo del array.
  // Best-effort: el archivo ya está fuera de la BD aunque falle Cloudinary.
  await destruirArchivosCloudinary([{ public_id: archivo.public_id, tipo: archivo.tipo }]);

  try {
    await db.from("casos_historial").insert({
      caso_id: casoId,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: `Archivo ${kind} eliminado (${archivo.public_id}, origen: ${archivo.origen}).`,
    });
  } catch (e) {
    console.error("Error historial (eliminarArchivoDeCaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true };
}

// ─── Actualizar link_videos del Caso ──────────────────────────
// Texto opcional, editable desde el detalle. No se aplica normalización
// (preserva el link tal cual lo pegó el usuario).
export async function actualizarLinkVideosCaso(casoId: number, link: string) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // Permiso de sucursal
  const { data: casoCheck, error: errCheck } = await db
    .from("casos")
    .select("id, sucursal_id")
    .eq("id", casoId)
    .single();
  if (errCheck || !casoCheck) return { error: "Caso no encontrado." };
  if (user.role !== "admin" && noPerteneceASucursal(user.sucursales, casoCheck.sucursal_id)) {
    return { error: "No tienes permiso para editar este caso." };
  }

  // Acotar longitud razonable para evitar abuso de texto pegado.
  if (link.length > 2000) {
    return { error: "El link es demasiado largo." };
  }

  const valor = link.trim() || null;

  const { error } = await db
    .from("casos")
    .update({ link_videos: valor })
    .eq("id", casoId);
  if (error) {
    console.error("Error actualizarLinkVideosCaso:", error);
    return { error: "No se pudo actualizar el link." };
  }

  try {
    await db.from("casos_historial").insert({
      caso_id: casoId,
      fecha_cambio: new Date().toISOString(),
      usuario: user.email,
      descripcion_cambio: valor ? `Link de videos actualizado.` : `Link de videos eliminado.`,
    });
  } catch (e) {
    console.error("Error historial (actualizarLinkVideosCaso):", e);
  }

  revalidatePath("/reportes");
  return { success: true, linkVideos: valor };
}

// ─── Obtener Cuestionarios Pendientes ─────────────────────────
export async function obtenerCuestionariosPendientes() {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  let query = db
    .from("respuestas_cuestionario")
    .select(`
      id,
      created_at,
      descripcion,
      fecha_evento,
      adicionales,
      cliente_id,
      equipo_id,
      clientes ( id, nombre, documento, telefono, email ),
      equipos ( id, serie, modelo, tipo ),
      sucursales ( nombre_ciudad ),
      casos ( id, numeracion_caso )
    `)
    .order("created_at", { ascending: false });

  // Técnicos de sucursal solo ven los formularios de SUS sedes (contienen PII
  // de clientes). Fail-closed: sin sedes asignadas no ven ninguno; los
  // formularios sin sede solo los ven los roles con acceso global.
  if (!tieneAccesoGlobal(user.role)) {
    query = query.in(
      "sucursal_id",
      user.sucursales.length > 0 ? user.sucursales : [-1]
    );
  }

  const { data, error } = await query;

  if (error) {
    console.error("Error obtenerCuestionariosPendientes:", error);
    return [];
  }

  return data || [];
}

// ─── Eliminar Cuestionario ────────────────────────────────────
export async function eliminarCuestionario(id: number) {
  const user = await getSession();
  if (!user) return { error: "No autorizado." };
  if (!puedeEditarCasos(user.role)) return { error: "No autorizado." };

  const db = createAdminClient() as any;

  // Técnicos de sucursal solo pueden eliminar formularios de SUS sedes.
  if (!tieneAccesoGlobal(user.role)) {
    const { data: fila, error: errBuscar } = await db
      .from("respuestas_cuestionario")
      .select("sucursal_id")
      .eq("id", id)
      .single();
    if (errBuscar || !fila) return { error: "Formulario no encontrado." };
    if (noPerteneceASucursal(user.sucursales, fila.sucursal_id)) {
      return { error: "No tienes permiso para eliminar este formulario." };
    }
  }

  const { error } = await db
    .from("respuestas_cuestionario")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("Error eliminarCuestionario:", error);
    return { error: "No se pudo eliminar el formulario." };
  }

  return { ok: true };
}
