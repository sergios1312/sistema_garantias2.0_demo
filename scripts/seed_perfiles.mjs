// ============================================================
// scripts/seed_perfiles.mjs
// Backfill del PERFIL de cada usuario en la tabla `usuarios` (responsable,
// telefono, ciudad, role, maneja_stock, id_db, es_tecnico_adicional, activo).
// Estos datos vivían hardcodeados en SUCURSALES_DATA (src/lib/constants.ts).
//
// Hace UPDATE por fila (NO upsert): nunca inserta filas nuevas ni toca
// `email` / `password_hash`. Si un usuario no existe todavía, lo reporta como
// aviso (créalo antes con seed_passwords.mjs / crear_usuario_*.mjs).
//
// Mapea el rol "sucursal" -> "tecnico" y OMITE el `pin` (código muerto).
//
// Requisitos:
//   · .env.local con NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
//   · Tabla `usuarios` ya ampliada (ejecuta antes sql/usuarios_perfil.sql PARTE 1)
//
// Ejecutar (PowerShell, Node fuera del PATH en esta máquina):
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/seed_perfiles.mjs
//
// Es idempotente por `usuario`: re-ejecutarlo reescribe el mismo perfil.
// ============================================================

import { createClient } from "@supabase/supabase-js";

// Cargar .env.local (Node >= 20.6).
try {
  process.loadEnvFile(".env.local");
} catch {
  /* las variables podrían ya estar en el entorno */
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

// Perfil de los 21 usuarios. Copiado de SUCURSALES_DATA (src/lib/constants.ts)
// con role "sucursal" -> "tecnico" y SIN pin. telefono "" se normaliza a null.
const PERFILES = [
  { usuario: "admin",              ciudad: "Lima-Oficina",   responsable: "Sergio",                        telefono: "51920544295", role: "admin",      maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "admin_oficina",      ciudad: "Lima-Oficina",   responsable: "Jesus",                         telefono: "51950499906", role: "admin",      maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "admin_oficina2",     ciudad: "Lima-Oficina2",  responsable: "Jannyna",                       telefono: "51950166383", role: "admin",      maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "admin_oficina3",     ciudad: "Lima-Oficina3",  responsable: "Fernando",                      telefono: "51968752983", role: "admin",      maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "admin_almacen",      ciudad: "Lima-Almacen",   responsable: "Wilber",                        telefono: "51991201398", role: "admin",      maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "lima",               ciudad: "Lima",           responsable: "Gabriel",                       telefono: "51986885305", role: "tecnico",    maneja_stock: true,  id_db: 1,    es_tecnico_adicional: false },
  { usuario: "chiclayo",           ciudad: "Chiclayo",       responsable: "Cesar",                         telefono: "51967143492", role: "tecnico",    maneja_stock: true,  id_db: 2,    es_tecnico_adicional: false },
  { usuario: "ica",                ciudad: "Ica",            responsable: "Victor",                        telefono: "51932819981", role: "tecnico",    maneja_stock: true,  id_db: 3,    es_tecnico_adicional: false },
  { usuario: "bellavista",         ciudad: "Bellavista",     responsable: "Jerson",                        telefono: "51980312074", role: "tecnico",    maneja_stock: true,  id_db: 4,    es_tecnico_adicional: false },
  { usuario: "nueva_cajamarca",    ciudad: "Nueva Cajamarca",responsable: "Wilson",                        telefono: "51920766543", role: "tecnico",    maneja_stock: true,  id_db: 5,    es_tecnico_adicional: false },
  { usuario: "pucallpa",           ciudad: "Pucallpa",       responsable: "Jhon",                          telefono: "51937163147", role: "tecnico",    maneja_stock: true,  id_db: 6,    es_tecnico_adicional: false },
  { usuario: "jaen",               ciudad: "Jaen",           responsable: "Mariano",                       telefono: "51927341531", role: "tecnico",    maneja_stock: true,  id_db: 7,    es_tecnico_adicional: false },
  { usuario: "huanuco",            ciudad: "Huanuco",        responsable: "Nando",                         telefono: "51900706910", role: "tecnico",    maneja_stock: true,  id_db: 8,    es_tecnico_adicional: false },
  { usuario: "yurimaguas",         ciudad: "Yurimaguas",     responsable: "Percy",                         telefono: "51936066946", role: "tecnico",    maneja_stock: true,  id_db: 9,    es_tecnico_adicional: false },
  { usuario: "piura",              ciudad: "Piura",          responsable: "Jim",                           telefono: "",            role: "tecnico",    maneja_stock: true,  id_db: 11,   es_tecnico_adicional: false },
  { usuario: "jose_callirgos",     ciudad: "Lima",           responsable: "Jose Rodrigo Callirgos Rojas",  telefono: "51923702329", role: "tecnico",    maneja_stock: true,  id_db: 1,    es_tecnico_adicional: true },
  { usuario: "david_revilla",      ciudad: "Lima-Almacen",   responsable: "David Revilla",                 telefono: "51973972472", role: "almacenero", maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "juan_cairampoma",    ciudad: "Bellavista",     responsable: "Juan Cairampoma",               telefono: "51926206979", role: "tecnico",    maneja_stock: true,  id_db: 4,    es_tecnico_adicional: true },
  { usuario: "christhoper_mendoza",ciudad: "Chiclayo",       responsable: "Christhoper Mendoza Vera",      telefono: "51955846960", role: "tecnico",    maneja_stock: true,  id_db: 2,    es_tecnico_adicional: true },
  { usuario: "carolina_vargas",    ciudad: "Lima-Oficina",   responsable: "Carolina Vargas",               telefono: "",            role: "comercial",  maneja_stock: false, id_db: null, es_tecnico_adicional: false },
  { usuario: "edwin_portilla",     ciudad: "Lima-Oficina",   responsable: "Edwin Portilla",                telefono: "51949173002", role: "comercial",  maneja_stock: false, id_db: null, es_tecnico_adicional: false },
];

// "" -> null para no guardar cadenas vacías.
const limpiar = (v) => (typeof v === "string" && v.trim() === "" ? null : v);

let ok = 0;
const faltantes = [];
const errores = [];
const resumen = [];

for (const p of PERFILES) {
  const fila = {
    responsable: limpiar(p.responsable),
    telefono: limpiar(p.telefono),
    ciudad: limpiar(p.ciudad),
    role: p.role,
    maneja_stock: p.maneja_stock,
    id_db: p.id_db,
    es_tecnico_adicional: p.es_tecnico_adicional,
    activo: true,
  };

  // UPDATE (no upsert): solo afecta si la fila ya existe. .select() devuelve
  // las filas afectadas → si viene vacío, el usuario no existe todavía.
  const { data, error } = await supabase
    .from("usuarios")
    .update(fila)
    .eq("usuario", p.usuario)
    .select("usuario, role, password_hash");

  if (error) {
    errores.push(`${p.usuario}: ${error.message}`);
    continue;
  }
  if (!data || data.length === 0) {
    faltantes.push(p.usuario);
    continue;
  }

  const row = data[0];
  const credOk = !!row.password_hash; // el backfill NO debe haber borrado la credencial
  resumen.push(`  ${credOk ? "✅" : "⚠️ "} ${row.usuario.padEnd(20)} role=${row.role}${credOk ? "" : "  (sin password_hash!)"}`);
  ok++;
}

console.log("\n=== Backfill de perfiles en 'usuarios' ===");
console.log(resumen.join("\n"));
console.log(`\n✅ ${ok}/${PERFILES.length} perfiles actualizados.`);

if (faltantes.length > 0) {
  console.log(`\n⚠️  ${faltantes.length} usuario(s) NO existen en la tabla (créalos primero con su credencial):`);
  console.log("   " + faltantes.join(", "));
}
if (errores.length > 0) {
  console.error(`\n❌ ${errores.length} error(es):`);
  console.error("   " + errores.join("\n   "));
  process.exit(1);
}
