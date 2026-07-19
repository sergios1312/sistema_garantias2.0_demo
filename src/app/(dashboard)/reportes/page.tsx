import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { tieneAccesoGlobal, puedeEditarCasos, obtenerPermisos, rutaInicialParaRol } from "@/lib/permisos";
import type { Metadata } from "next";
import { createAdminClient } from "@/utils/supabase/admin";
import { CasosClientWrapper } from "@/components/casos/CasosClientWrapper";
import { contarDiasHabiles, diferenciaDiasCalendario } from "@/lib/rtat";
import { clasificarSLA } from "@/lib/casos";
import { fechaHoyLima } from "@/lib/timezone";
import { TRABAJOS_BANEADOS, ESTADOS_SIN_SLA } from "@/types/casos.types";
import type { CasoUI } from "@/components/casos/CasosClientWrapper";
import type { ClienteDB } from "@/components/ui/BuscadorClientes";
import { fetchAllParallel } from "@/lib/db";
import { sedesIguales } from "@/utils/normalizers";
import { esCodigoSoloNumerico } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Casos | Sistema de Garantías",
  description: "Gestión completa de casos de garantía con seguimiento de ingreso y salida.",
};

export default async function ReportesPage() {
  const user = await getSession();
  if (!user) redirect("/login");
  // Casos lo ven todos los roles menos el almacenero.
  if (!obtenerPermisos(user.role).puedeVerReportes) redirect(rutaInicialParaRol(user.role));

  const isAdmin = user.role === "admin";
  const verGlobal = tieneAccesoGlobal(user.role);    // admin o comercial → ven todas las sucursales
  const soloLectura = !puedeEditarCasos(user.role);  // comercial / subdealer → solo visualización
  const db = createAdminClient() as any;
  const hoy = fechaHoyLima();
  // Capturas ya verificadas para usar dentro de los loaders (el narrowing de
  // `user` no null no se propaga a funciones anidadas).
  const userCiudad = user.ciudad;
  const userSucursales = user.sucursales;

  // ── Carga de TODOS los bloques en paralelo ───────────────────
  // Antes los 6 bloques corrían en secuencia y la latencia de la página era
  // la SUMA de todas las consultas. Cada bloque conserva su propia tolerancia
  // a fallos (devuelve su valor por defecto si su consulta falla).

  // Datos de referencia (críticos y robustos)
  async function cargarReferencia(): Promise<{ sucursales: { id: number; nombre_ciudad: string }[]; clientesList: ClienteDB[] }> {
    try {
      const [sData, cData] = await Promise.all([
        fetchAllParallel<{ id: number; nombre_ciudad: string }>(db, "sucursales", "id, nombre_ciudad", "nombre_ciudad"),
        fetchAllParallel<ClienteDB>(db, "clientes", "id, nombre, documento, telefono, email", "nombre")
      ]);
      return { sucursales: sData, clientesList: cData };
    } catch (err) {
      console.error("❌ Error crítico cargando datos de referencia:", err);
      return { sucursales: [], clientesList: [] };
    }
  }

  // Datos de equipos (tolerantes a fallos).
  // fetchAllParallel pagina por encima del límite de 1000 filas de Supabase.
  // `equipos` (catálogo) y `clientes_equipos` (N:M) pueden crecer sin tope;
  // sin paginar, una serie más allá de la fila 1000 no se detectaría en el
  // modal de creación y caería en "equipo nuevo" (riesgo de sobrescritura).
  async function cargarEquipos(): Promise<{ equiposList: { id: number; serie: string; modelo: string | null; tipo: string | null }[]; clientesEquiposList: { cliente_id: number; equipo_id: number }[] }> {
    try {
      const [eqData, ceData] = await Promise.all([
        fetchAllParallel<{ id: number; serie: string; modelo: string | null; tipo: string | null }>(
          db, "equipos", "id, serie, modelo, tipo", "serie"
        ),
        fetchAllParallel<{ cliente_id: number; equipo_id: number }>(
          db, "clientes_equipos", "cliente_id, equipo_id", "cliente_id"
        ),
      ]);
      return { equiposList: eqData, clientesEquiposList: ceData };
    } catch (err) {
      console.error("Error cargando equipos/clientes_equipos:", err);
      return { equiposList: [], clientesEquiposList: [] };
    }
  }

  // Casos de reposición ("Casos de reposición"). No-admin: filtrados por su
  // ciudad (ubicacion); admin: todos. La cadena casos_reposicion → pedidos es
  // una dependencia real, así que vive DENTRO de esta función.
  type CasoReposicionUI = { id: number; codigo_caso: string; serie_equipo: string; tipo_equipo: string | null; ubicacion: string; fecha: string; repuestos?: { codigo: string; nombre: string; cantidad: number }[] };
  async function cargarCasosReposicion(): Promise<CasoReposicionUI[]> {
    let casosReposicion: CasoReposicionUI[] = [];
    try {
      // Se trae la tabla completa (es pequeña) y, para no-admin, se filtra por
      // sede EN JS sin tildes. Antes se usaba .ilike("ubicacion", ciudad), pero
      // ilike ignora mayúsculas y NO tildes: un caso con ubicación "Jaén" no
      // aparecía para el técnico de "Jaen" (fail-closed silencioso).
      const { data: crData, error: crError } = await db
        .from("casos_reposicion")
        .select("id, codigo_caso, serie_equipo, tipo_equipo, ubicacion, fecha")
        .order("fecha", { ascending: false });
      if (crError) console.error("Error cargando casos_reposicion:", crError.message);
      else {
        const todos = (crData ?? []) as CasoReposicionUI[];
        // Fail-closed: sin ciudad asignada, un no-admin no ve ninguno.
        casosReposicion = verGlobal
          ? todos
          : (userCiudad ? todos.filter((cr) => sedesIguales(cr.ubicacion, userCiudad)) : []);
      }

      // Repuestos de cada caso de reposición (en historial_pedidos).
      const crIds = casosReposicion.map((c) => c.id);
      if (crIds.length > 0) {
        const { data: pedidosRepo } = await db
          .from("historial_pedidos")
          .select("caso_reposicion_id, repuesto_id, cantidad, repuestos(codigo, nombre)")
          .in("caso_reposicion_id", crIds);
        // Agrupar por caso_reposicion_id → repuesto_id (sumando cantidades).
        const mapa = new Map<number, Map<number, { codigo: string; nombre: string; cantidad: number }>>();
        for (const p of (pedidosRepo ?? []) as any[]) {
          if (!p.caso_reposicion_id || !p.repuesto_id) continue;
          if (!mapa.has(p.caso_reposicion_id)) mapa.set(p.caso_reposicion_id, new Map());
          const inner = mapa.get(p.caso_reposicion_id)!;
          const prev = inner.get(p.repuesto_id);
          const cant = Number(p.cantidad) || 0;
          if (prev) prev.cantidad += cant;
          else inner.set(p.repuesto_id, { codigo: p.repuestos?.codigo ?? "—", nombre: p.repuestos?.nombre ?? "Repuesto", cantidad: cant });
        }
        casosReposicion = casosReposicion.map((cr) => ({
          ...cr,
          repuestos: [...(mapa.get(cr.id)?.values() ?? [])],
        }));
      }
    } catch (err) {
      console.error("Error cargando casos_reposicion:", err);
    }
    return casosReposicion;
  }

  // Catálogo de repuestos (módulo "Detalle de repuestos"). fetchAllParallel
  // pagina: un .select() simple solo trae las primeras 1000 filas.
  type RepuestoCat = {
    id: number; codigo: string; nombre: string;
    nombre_traducido: string | null;
    codigo_sap: string | null; modelos_compatibles: string | null;
    precio_venta: number | null;
  };
  async function cargarRepuestos(): Promise<RepuestoCat[]> {
    try {
      const todosRepuestos = await fetchAllParallel<RepuestoCat>(
        db,
        "repuestos",
        "id, codigo, nombre, nombre_traducido, codigo_sap, modelos_compatibles, precio_venta",
        "codigo"
      );
      // Ocultar repuestos con código puramente numérico (misma regla que inventario).
      return todosRepuestos.filter((r) => !esCodigoSoloNumerico(r.codigo));
    } catch (err) {
      console.error("Error cargando catálogo de repuestos:", err);
      return [];
    }
  }

  // Catálogo de servicios (precio guardado SIN IGV)
  type ServicioCat = {
    id: number; codigo: string; nombre: string;
    marca: string | null; precio_sin_igv: number | null;
  };
  async function cargarServicios(): Promise<ServicioCat[]> {
    try {
      return await fetchAllParallel<ServicioCat>(
        db,
        "servicios",
        "id, codigo, nombre, marca, precio_sin_igv",
        "codigo"
      );
    } catch (err) {
      console.error("Error cargando catálogo de servicios:", err);
      return [];
    }
  }

  // Casos: solo las columnas que consume el mapeo de abajo (select("*")
  // arrastraba todas las columnas de la tabla en cada carga). Usuarios sin
  // acceso global solo ven los casos de SUS sucursales (fail-closed).
  const COLUMNAS_CASOS =
    "id, numeracion_caso, estado_general, descripcion, sucursal_id, cliente, modelo, garantia, " +
    "numero_caso_dealer, estado_caso, tipo_trabajo, fecha_ingreso, fecha_inicio, fecha_salida, " +
    "descripcion_tecnica, serie, dni, cliente_id, equipo_id, sucursales(id, nombre_ciudad)";

  async function cargarCasos(): Promise<any[]> {
    const sedes = verGlobal ? null : (userSucursales.length > 0 ? userSucursales : [-1]);
    const aplicarSedes = (q: any) => (sedes ? q.in("sucursal_id", sedes) : q);
    const step = 1000;

    // Desempate por id: cada batch es una consulta independiente y un orden
    // con empates pierde/duplica filas entre los cortes de .range().
    const { data: firstBatch, error, count } = await aplicarSedes(
      db.from("casos")
        .select(COLUMNAS_CASOS, { count: "exact" })
        .eq("estado_sistema", "activo")
    )
      .order("numeracion_caso", { ascending: false })
      .order("id", { ascending: false })
      .range(0, step - 1);

    if (error) {
      console.error("Error cargando casos:", error.message);
      return [];
    }

    let allRows: any[] = firstBatch || [];
    if (count && count > step) {
      const totalBatches = Math.ceil(count / step);
      const promises = [];
      for (let i = 1; i < totalBatches; i++) {
        const from = i * step;
        promises.push(
          aplicarSedes(
            db.from("casos")
              .select(COLUMNAS_CASOS)
              .eq("estado_sistema", "activo")
          )
            .order("numeracion_caso", { ascending: false })
            .order("id", { ascending: false })
            .range(from, from + step - 1)
        );
      }
      const results = await Promise.all(promises);
      for (const res of results) {
        // Un batch fallido se loguea (antes se ignoraba en silencio y el
        // listado quedaba incompleto sin rastro).
        if (res.error) {
          console.error("⚠️ Error en batch paralelo de casos (datos posiblemente incompletos):", res.error.message);
          continue;
        }
        if (res.data) allRows = allRows.concat(res.data);
      }
    }
    return allRows;
  }

  const [
    { sucursales, clientesList },
    { equiposList, clientesEquiposList },
    casosReposicion,
    repuestosCatalogo,
    serviciosCatalogo,
    casosRaw,
  ] = await Promise.all([
    cargarReferencia(),
    cargarEquipos(),
    cargarCasosReposicion(),
    cargarRepuestos(),
    cargarServicios(),
    cargarCasos(),
  ]);

  // ── Maps para lookups rápidos ──────────────────────────────
  const equiposMap = new Map(equiposList.map((e) => [e.id, e]));
  const clientesMap = new Map(clientesList.map((c) => [c.id, c]));

  // ── Procesamiento ─────────────────────────────────────────────
  const casos: CasoUI[] = casosRaw
    .filter((row) => row.numeracion_caso !== "0000")
    .map((row) => {
      // SLA = días hábiles inicio → fecha_salida (o hoy si abierto). El inicio es
      // fecha_inicio; si no hay (casos históricos), se usa fecha_ingreso.
      // Cierres especiales (DEVUELTO / CAMBIO DE EQUIPO): SLA en null (no cuenta).
      const sinSla = ESTADOS_SIN_SLA.includes(row.estado_caso || "");
      const inicioSla = row.fecha_inicio || row.fecha_ingreso;
      const slaRaw = !sinSla && inicioSla
        ? contarDiasHabiles(inicioSla, row.fecha_salida ?? hoy)
        : null;
      const slaFinal = slaRaw !== null && slaRaw >= 0 ? slaRaw : null;

      // Duración = días calendario fecha_ingreso → fecha_salida (o hoy si abierto).
      const duracionRaw = row.fecha_ingreso
        ? diferenciaDiasCalendario(row.fecha_ingreso, row.fecha_salida ?? hoy)
        : null;
      const duracionFinal = duracionRaw !== null && duracionRaw >= 0 ? duracionRaw : null;

      const fechaSalida = row.fecha_salida || null;
      const periodo = fechaSalida ? fechaSalida.slice(0, 7) : null;
      const clasificacion = sinSla ? null : clasificarSLA(slaFinal, row.tipo_trabajo || "SIN TIPO");
      const sucursalNombre: string = row.sucursales?.nombre_ciudad ?? "Sin sucursal";

      // ── Prioridad de datos: ID relacional > texto heredado ────
      // Si el caso no tiene cliente_id / equipo_id, se ignora el vínculo.
      const equipoRow = row.equipo_id ? equiposMap.get(row.equipo_id) : null;
      const clienteRow = row.cliente_id ? clientesMap.get(row.cliente_id) : null;

      // Cliente: si hay registro en BD → sus datos; sino → texto de casos
      const clienteNombre = clienteRow ? clienteRow.nombre : (row.cliente || "");
      const clienteDni = clienteRow ? clienteRow.documento : (row.dni || "");
      const clienteTel = clienteRow ? (clienteRow.telefono || "") : "";
      const clienteMail = clienteRow ? (clienteRow.email || "") : "";

      // Equipo: si hay registro en BD → sus datos; sino → texto de casos
      const eqModelo = equipoRow ? (equipoRow.modelo || "") : (row.modelo || "");
      const eqSerie = equipoRow ? (equipoRow.serie || "") : (row.serie || "");
      const eqTipo = equipoRow ? (equipoRow.tipo || "") : "";

      return {
        id: row.id,
        numeracionCaso: row.numeracion_caso,
        estadoGeneral: row.estado_general || "ABIERTO",
        descripcion: row.descripcion || "",
        sucursal: sucursalNombre,
        sucursalId: row.sucursal_id ?? null,
        cliente: clienteNombre,
        modelo: eqModelo,
        garantia: row.garantia || "",
        numeroCasoDealer: row.numero_caso_dealer || null,
        estadoCaso: row.estado_caso || "SIN ESTADO",
        tipoTrabajo: row.tipo_trabajo || "SIN TIPO",
        fechaIngreso: row.fecha_ingreso || null,
        fechaInicio: row.fecha_inicio || null,
        fechaSalida,
        periodoMensual: periodo,
        sla: slaFinal,
        duracion: duracionFinal,
        clasificacionSLA: clasificacion,
        descripcionTecnica: row.descripcion_tecnica || null,
        serie: eqSerie,
        dni: clienteDni,
        clienteId: row.cliente_id ?? null,
        clienteTelefono: clienteTel,
        clienteCorreo: clienteMail,
        equipoId: row.equipo_id ?? null,
        equipoTipo: eqTipo,
      };
    });

  // ── Listas para filtros (idénticas a Estadísticas) ──────────
  const periodosSet = new Set(casos.map((c) => c.periodoMensual).filter(Boolean) as string[]);
  const tiposSet = new Set(
    casos.map((c) => c.tipoTrabajo).filter((t) => t && !TRABAJOS_BANEADOS.includes(t))
  );
  const equiposSet = new Set(casos.map((c) => c.modelo).filter(Boolean) as string[]);

  const sucursalesDisponibles = sucursales.map((s) => s.nombre_ciudad);
  // Nombres de las sucursales asignadas al usuario (para el default del filtro
  // de Casos; un técnico que cubre otra sede ve los casos de ambas).
  const userSucursalesNombres = sucursales
    .filter((s) => user.sucursales.includes(s.id))
    .map((s) => s.nombre_ciudad);
  const periodosDisponibles = [...periodosSet].sort();
  const tiposTrabajoDisponibles = [...tiposSet].sort();
  const equiposDisponibles = [...equiposSet].sort();

  return (
    <div className="space-y-5">
      {/* Header de página */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 border-b border-slate-800 pb-4">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-2">
            📋 Casos
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            {isAdmin
              ? `${casos.length} casos en total · Acceso completo a todas las sucursales.`
              : `${casos.length} casos de la sucursal ${user.ciudad}.`}
          </p>
        </div>
        {!isAdmin && (
          <div className="px-3 py-1.5 bg-slate-800/50 border border-slate-700/50 rounded-lg text-xs text-slate-400 font-medium">
            Sede:{" "}
            <span className="text-slate-200 font-semibold uppercase">
              {user.ciudad}
            </span>
          </div>
        )}
      </div>

      {/* Módulo principal */}
      <CasosClientWrapper
        casos={casos}
        sucursales={sucursales}
        clientes={clientesList}
        equipos={equiposList}
        clientesEquipos={clientesEquiposList}
        repuestos={repuestosCatalogo}
        servicios={serviciosCatalogo}
        isAdmin={isAdmin}
        verGlobal={verGlobal}
        soloLectura={soloLectura}
        userSucursal={user.ciudad}
        userSucursalesNombres={userSucursalesNombres}
        userSucursalId={user.id_db ?? null}
        userEmail={user.usuario}
        sucursalesDisponibles={sucursalesDisponibles}
        periodosDisponibles={periodosDisponibles}
        tiposTrabajoDisponibles={tiposTrabajoDisponibles}
        equiposDisponibles={equiposDisponibles}
        casosReposicion={casosReposicion}
      />
    </div>
  );
}
