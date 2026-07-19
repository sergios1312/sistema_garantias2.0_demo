// ============================================================
// src/lib/constants.ts
// SUCURSALES_DATA: snapshot del perfil de usuarios.
//
// La FUENTE DE VERDAD del perfil es ahora la tabla `usuarios` (se lee vía
// src/lib/usuarios-data.ts). Este arreglo cumple dos roles de respaldo:
//   1) Fallback de disponibilidad: si la BD no responde, usuarios-data.ts
//      degrada a este snapshot para no cerrar sesiones ni romper correos.
//   2) Fuente síncrona para componentes de navegador que aún no leen de BD
//      (PanelNotificaciones, preview de transferencias).
// Mantener sincronizado con la tabla `usuarios` hasta que exista el panel
// de administración. Ya NO contiene `pin` (el login es por contraseña).
// ============================================================
export const SUCURSALES_DATA = [
  {
    usuario: "admin",
    ciudad: "Lima-Oficina",
    responsable: "Sergio",
    telefono: "51920544295",
    correo: "sergio.araujo@quetalcompra.com",
    role: "admin",
    maneja_stock: false,
  },
  {
    usuario: "admin_oficina",
    ciudad: "Lima-Oficina",
    responsable: "Jesus",
    telefono: "51950499906",
    correo: "jesus.tapia@quetalcompra.com",
    role: "admin",
    maneja_stock: false,
  },
  {
    usuario: "admin_oficina2",
    ciudad: "Lima-Oficina2",
    responsable: "Jannyna",
    telefono: "51950166383",
    correo: "jannyna.rojas@quetalcompra.com",
    role: "admin",
    maneja_stock: false,
  },
  {
    usuario: "admin_oficina3",
    ciudad: "Lima-Oficina3",
    responsable: "Fernando",
    telefono: "51968752983",
    correo: "fernando.chung@quetalcompra.com",
    role: "admin",
    maneja_stock: false,
  },
  {
    usuario: "admin_almacen",
    ciudad: "Lima-Almacen",
    responsable: "Wilber",
    telefono: "51991201398",
    correo: "wilber.mallma@quetalcompra.com",
    role: "admin",
    maneja_stock: false, // Wilber recibe los pedidos en Lima, pero el stock se visualiza bajo "Lima"
  },
  {
    id_db: 1,
    usuario: "lima",
    ciudad: "Lima",
    responsable: "Gabriel",
    telefono: "51986885305",
    correo: "gabriel.castro@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 2,
    usuario: "chiclayo",
    ciudad: "Chiclayo",
    responsable: "Cesar",
    telefono: "51967143492",
    correo: "cesar.flores@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 3,
    usuario: "ica",
    ciudad: "Ica",
    responsable: "Victor",
    telefono: "51932819981",
    correo: "victor.vicerrel@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 4,
    usuario: "bellavista",
    ciudad: "Bellavista",
    responsable: "Jerson",
    telefono: "51980312074",
    correo: "jerson.silva@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 5,
    usuario: "nueva_cajamarca",
    ciudad: "Nueva Cajamarca",
    responsable: "Wilson",
    telefono: "51920766543",
    correo: "wilson.carhuancho@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 6,
    usuario: "pucallpa",
    ciudad: "Pucallpa",
    responsable: "Jhon",
    telefono: "51937163147",
    correo: "jhon.duendez@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 7,
    usuario: "jaen",
    ciudad: "Jaen",
    responsable: "Mariano",
    telefono: "51927341531",
    correo: "mariano.vega@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 8,
    usuario: "huanuco",
    ciudad: "Huanuco",
    responsable: "Nando",
    telefono: "51900706910",
    correo: "nando.martinez@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 9,
    usuario: "yurimaguas",
    ciudad: "Yurimaguas",
    responsable: "Percy",
    telefono: "51936066946",
    correo: "percy.saucedo@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    id_db: 11,
    usuario: "piura",
    ciudad: "Piura",
    responsable: "Jim",
    telefono: "",
    correo: "jim.davila@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
  },
  {
    // Técnico adicional de Lima. Comparte la sucursal con "lima" (Gabriel):
    //   · Mismo id_db (= 1) → ve y crea casos de la sede Lima.
    //   · es_tecnico_adicional → el seed_users NO sobrescribe la fila
    //     'sucursales' (la mantiene la del técnico principal).
    id_db: 1,
    usuario: "jose_callirgos",
    ciudad: "Lima",
    responsable: "Jose Rodrigo Callirgos Rojas",
    telefono: "51923702329",
    correo: "jose.callirgos@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
    es_tecnico_adicional: true,
  },
  {
    // Encargado de almacén de Lima. Misma función operativa que Wilber
    // (admin_almacen) pero SIN privilegios globales: solo administra el
    // módulo de Solicitudes y Cotizaciones (Inventario) gracias al rol
    // "almacenero". No ve Casos, Estadísticas ni Administrador.
    // Su correo ya estaba hardcoded en src/lib/transferencias.ts como
    // receptor de pedidos de Abastecimiento.
    usuario: "david_revilla",
    ciudad: "Lima-Almacen",
    responsable: "David Revilla",
    telefono: "51973972472",
    correo: "david.revilla@quetalcompra.com",
    role: "almacenero",
    maneja_stock: false,
  },
  {
    // Técnico adicional de Bellavista. Comparte la sucursal con "bellavista"
    // (Jerson): mismo id_db (= 4) → ve y trabaja los casos de Bellavista, con
    // los mismos permisos. es_tecnico_adicional → el seed_users NO sobrescribe
    // la fila 'sucursales' (la mantiene la del técnico principal).
    id_db: 4,
    usuario: "juan_cairampoma",
    ciudad: "Bellavista",
    responsable: "Juan Cairampoma",
    telefono: "51926206979",
    correo: "juan.cairampoma@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
    es_tecnico_adicional: true,
  },
  {
    // Técnico adicional de Chiclayo. Comparte la sucursal con "chiclayo" (Cesar):
    // id_db = 2 es el fallback; la asignación real vive en sucursal_tecnicos (Fase C).
    id_db: 2,
    usuario: "christhoper_mendoza",
    ciudad: "Chiclayo",
    responsable: "Christhoper Mendoza Vera",
    telefono: "51955846960",
    correo: "christhoper.mendoza@quetalcompra.com",
    role: "tecnico",
    maneja_stock: true,
    es_tecnico_adicional: true,
  },
  {
    // Comercial definitivo (solo lectura global): ve todos los casos y todas
    // las estadísticas de todas las sucursales, sin poder editar.
    usuario: "carolina_vargas",
    ciudad: "Lima-Oficina",
    responsable: "Carolina Vargas",
    telefono: "",
    correo: "carolina.vargas@quetalcompra.com",
    role: "comercial",
    maneja_stock: false,
  },
  {
    // Comercial definitivo (solo lectura global).
    usuario: "edwin_portilla",
    ciudad: "Lima-Oficina",
    responsable: "Edwin Portilla",
    telefono: "51949173002",
    correo: "edwin.portilla@quetalcompra.com",
    role: "comercial",
    maneja_stock: false,
  },
];

// Lista de sucursales maestras (las que reciben pedidos de garantía).
// Derivada de SUCURSALES_DATA → maneja_stock = true. Es la fuente única
// usada tanto por el panel manual (cliente) como por el cron (servidor).
// Se deduplica porque puede haber >1 usuario por ciudad (ej. técnicos
// adicionales que comparten la misma sede).
export const SUCURSALES_MAESTRAS: string[] = Array.from(
  new Set(
    SUCURSALES_DATA
      .filter((s) => s.maneja_stock)
      .map((s) => s.ciudad)
  )
);

// ─── Agrupación corporativa de sedes (entidades legales) ──────
// Las sucursales operan bajo una de dos razones sociales distintas:
//   · GRUPO QTC S.A.C.  → Lima, Piura, Ica, Chiclayo (y oficinas/almacén de Lima)
//   · QTC AMAZONAS SAC  → Bellavista, Pucallpa, Nueva Cajamarca, Huánuco, Jaén, Yurimaguas
// Esta lista es la fuente ÚNICA de verdad del agrupamiento. La usa, por ahora,
// la empresa emisora de las cotizaciones; los filtros de Casos/Estadísticas y
// la clasificación "Intercompany" de transferencias todavía tienen su propia
// copia hardcodeada (candidatas a migrar a este helper).
export const GRUPO_QTC_SEDES = ["Lima", "Piura", "Ica", "Chiclayo"] as const;
export const GRUPO_AMAZONAS_SEDES = [
  "Bellavista", "Pucallpa", "Nueva Cajamarca", "Huanuco", "Jaen", "Yurimaguas",
] as const;

// Normaliza una ciudad/sede para comparación robusta: quita tildes, pasa a
// minúsculas y unifica separadores ("_" → espacio). Así "Huánuco", "huanuco",
// "nueva_cajamarca" y "Nueva Cajamarca" se comparan correctamente.
function normalizarSede(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/_/g, " ")
    .trim();
}

/** ¿La sede pertenece a la entidad legal QTC AMAZONAS SAC? */
export function esSedeAmazonas(ciudad: string | null | undefined): boolean {
  if (!ciudad) return false;
  const c = normalizarSede(ciudad);
  return GRUPO_AMAZONAS_SEDES.some((s) => c.includes(normalizarSede(s)));
}
