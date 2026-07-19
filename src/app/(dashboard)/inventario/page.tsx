import { createAdminClient } from "@/utils/supabase/admin";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { puedeAdministrarInventario, obtenerPermisos, rutaInicialParaRol } from "@/lib/permisos";
import type { Metadata } from "next";
import { InventarioClientWrapper } from "@/components/inventario/InventarioClientWrapper";
import type { RepuestoConStock, HistorialPedido, InventarioRow, CasoReposicion, Transferencia } from "@/types/database.types";
import type { ServicioCatalogo } from "@/components/casos/CasosClientWrapper";
import { SUCURSALES_DATA, esSedeAmazonas } from "@/lib/constants";

import { fetchAllParallel } from "@/lib/db";
import { esCodigoSoloNumerico } from "@/lib/utils";
import { sedesIguales } from "@/utils/normalizers";
import { getConfigPedidos, getUltimasActualizaciones } from "@/app/(dashboard)/inventario/config-actions";

export const metadata: Metadata = {
  title: "Solicitudes de Repuestos",
  description: "Búsqueda, solicitud y seguimiento de repuestos por sucursal.",
};

export default async function InventarioPage() {
  // Verificar sesión
  const user = await getSession();
  if (!user) redirect("/login");
  // Solo quienes pueden ver Solicitudes (admin, tecnico, almacenero).
  if (!obtenerPermisos(user.role).puedeVerSolicitudes) redirect(rutaInicialParaRol(user.role));

  const sucursalOrigen = user.usuario ?? "desconocido";
  const ciudadUsuario = user.ciudad ?? sucursalOrigen;
  // "isAdmin" en el módulo de inventario abarca al admin global y al
  // almacenero (David); ambos pueden gestionar pedidos/transferencias.
  const isAdmin = puedeAdministrarInventario(user.role);
  // ¿La sede del usuario pertenece a la entidad legal QTC AMAZONAS SAC? Define
  // bajo qué razón social se emiten sus cotizaciones (PDF).
  const esAmazonas = esSedeAmazonas(ciudadUsuario);

  // Cliente admin: bypasea RLS para que cualquier rol pueda leer todos los datos
  const db = createAdminClient();

  // Primero buscamos la configuración para saber si debemos traer las pruebas.
  // Ambas consultas son independientes → en paralelo.
  const [configPedidos, actualizaciones] = await Promise.all([
    getConfigPedidos(),
    getUltimasActualizaciones(),
  ]);

  // ─── Fetch de datos en paralelo (Recursivo para tablas grandes) ─────
  // Nota: fetchAll maneja el bucle de 1000 en 1000 automáticamente
  const [repuestos, sucursalesRes, inventario, historialOriginal, historialPrueba, casosReposicion, transferencias, serviciosCatalogo] = await Promise.all([
    fetchAllParallel<import("@/types/database.types").Repuesto>(db, "repuestos", "id, codigo, nombre, nombre_traducido, codigo_sap, precio_venta, modelos_compatibles, imagenes", "id"),
    db.from("sucursales").select("id, nombre_ciudad"),
    fetchAllParallel<InventarioRow>(db, "inventario", "id, repuesto_id, sucursal_id, cantidad", "id"),
    fetchAllParallel<HistorialPedido>(db, "historial_pedidos", "*, repuestos(id, codigo, nombre, nombre_traducido, codigo_sap, precio_venta)", "fecha_pedido", false),
    configPedidos.modo_prueba
      ? fetchAllParallel<HistorialPedido>(db, "historial_pedidos_prueba", "*", "fecha_pedido", false)
      : Promise.resolve([]),
    fetchAllParallel<CasoReposicion>(db, "casos_reposicion", "*", "fecha", false),
    fetchAllParallel<Transferencia>(db, "transferencias", "*", "fecha_hora", false),
    // Catálogo de servicios para la cotización (precio guardado SIN IGV).
    // Tabla pequeña (<10 filas); si aún no existiera, se ignora el error para
    // que el resto del inventario siga cargando.
    fetchAllParallel<ServicioCatalogo>(db, "servicios", "id, codigo, nombre, marca, precio_sin_igv", "codigo")
      .catch((err): ServicioCatalogo[] => {
        console.error("Error cargando catálogo de servicios:", err);
        return [];
      }),
  ]);

  // Si hay modo prueba, combinamos. Las pruebas tendrán prioridad visual si las ordenamos después.
  // Pero para mantener el orden cronológico general, las concatenamos y reordenamos.
  const historialPruebaMarcado = historialPrueba.map(p => ({ ...p, is_test: true }));
  let historial = [...historialOriginal, ...historialPruebaMarcado];
  if (configPedidos.modo_prueba && historialPruebaMarcado.length > 0) {
    historial.sort((a, b) => new Date(b.fecha_pedido).getTime() - new Date(a.fecha_pedido).getTime());
  }


  const sucursales = (sucursalesRes.data as unknown as import("@/types/database.types").Sucursal[]) ?? [];

  // ─── Filtrar Sucursales que manejan stock ───────────────────
  const sedesConStock = SUCURSALES_DATA.filter((s) => s.maneja_stock).map((s) => s.ciudad);
  // Comparación normalizada (sin tildes ni mayúsculas): con `includes` exacto, una
  // sede guardada en BD como "Jaén"/"Huánuco" (o con otra caja) no casaba con el
  // snapshot ASCII y su columna de stock desaparecía del catálogo.
  const sucursalesFiltradas = sucursales.filter((s) =>
    sedesConStock.some((c) => sedesIguales(c, s.nombre_ciudad))
  );
  // Lima primero (justo después de la columna TOTAL); el resto conserva su orden.
  // Array.sort es estable, así que las demás sedes mantienen su posición relativa.
  const sucursalNames = sucursalesFiltradas
    .map((s) => s.nombre_ciudad)
    .sort((a, b) => (a === "Lima" ? -1 : b === "Lima" ? 1 : 0));

  // ─── Construir el catálogo pivotado con stock por sucursal ──
  const idToSucursal = Object.fromEntries(sucursales.map((s) => [s.id, s.nombre_ciudad]));

  // Nombres de TODAS las sedes del usuario (principal + asignadas en user.sucursales).
  // La vista de Envíos/Historial debe mostrar los pedidos de cualquiera de ellas, no
  // solo la principal: el servidor (historial-actions) ya autoriza acciones sobre todas.
  const sedesUsuario = Array.from(
    new Set(
      [
        ciudadUsuario,
        ...(user.sucursales ?? []).map((id) => idToSucursal[id]),
      ].filter((n): n is string => !!n)
    )
  );

  // Pre-agrupar inventario por repuesto_id usando Map para O(n+m) en lugar de O(n*m)
  const inventarioPorRepuesto = new Map<number, typeof inventario>();
  for (const inv of inventario) {
    let grupo = inventarioPorRepuesto.get(inv.repuesto_id);
    if (!grupo) {
      grupo = [];
      inventarioPorRepuesto.set(inv.repuesto_id, grupo);
    }
    grupo.push(inv);
  }

  const catalogo: RepuestoConStock[] = repuestos
    // Ocultar repuestos cuyo código es puramente numérico (códigos de barras
    // EAN/UPC que se cuelan en el maestro): no deben aparecer en el catálogo,
    // en Solicitudes ni en ningún otro buscador de repuestos.
    .filter((r) => !esCodigoSoloNumerico(r.codigo))
    .map((r) => {
    const filas = inventarioPorRepuesto.get(r.id) || [];
    const stock_por_sucursal: Record<string, number> = {};
    const inv_ids: Record<string, number> = {};
    for (const fila of filas) {
      const nombre = idToSucursal[fila.sucursal_id];
      if (nombre) {
        stock_por_sucursal[nombre] = fila.cantidad;
        inv_ids[nombre] = fila.id;
      }
    }
    return { ...r, stock_por_sucursal, inv_ids };
  });

  return (
    <div className="space-y-2">
      <InventarioClientWrapper
        catalogo={catalogo}
        servicios={serviciosCatalogo}
        sucursalesNames={sucursalNames}
        sucursalOrigen={sucursalOrigen}
        isAdmin={isAdmin}
        esAmazonas={esAmazonas}
        historial={historial}
        casosReposicion={casosReposicion}
        transferencias={transferencias}
        ciudadUsuario={ciudadUsuario}
        sedesUsuario={sedesUsuario}
        configPedidos={configPedidos}
        ultimaActualizacion={actualizaciones.stock}
      />
    </div>
  );
}
