// ============================================================
// scripts/verificar_usuarios.mjs
// Diagnóstico (solo lectura) del estado de la tabla `usuarios` tras la
// migración del perfil: columnas, roles, NULLs, credenciales intactas y
// simulación de las consultas de la capa usuarios-data.ts.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/verificar_usuarios.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";

try {
  process.loadEnvFile(".env.local");
} catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });

const COLS =
  "usuario, email, responsable, telefono, ciudad, role, maneja_stock, id_db, es_tecnico_adicional, activo, password_hash";
const { data, error } = await supabase.from("usuarios").select(COLS);
if (error) {
  console.error("❌ Error leyendo usuarios:", error.message);
  process.exit(1);
}

const ROLES_VALIDOS = new Set(["admin", "tecnico", "subdealer", "almacenero", "comercial"]);
const porRol = {};
let sinRole = 0, sinPass = 0, sinResp = 0, sinCiudad = 0;
const invalidos = [];
for (const u of data) {
  porRol[u.role ?? "NULL"] = (porRol[u.role ?? "NULL"] || 0) + 1;
  if (!u.role) sinRole++;
  else if (!ROLES_VALIDOS.has(u.role)) invalidos.push(`${u.usuario}:${u.role}`);
  if (!u.password_hash) sinPass++;
  if (!u.responsable) sinResp++;
  if (!u.ciudad) sinCiudad++;
}

console.log("=== Estado de la tabla 'usuarios' ===");
console.log(`Total filas: ${data.length}`);
console.log("Distribución por rol:", JSON.stringify(porRol));
console.log(`role NULL: ${sinRole} | password_hash faltante: ${sinPass} | sin responsable: ${sinResp} | sin ciudad: ${sinCiudad}`);
if (invalidos.length) console.log("⚠️  Roles fuera del CHECK:", invalidos.join(", "));

// Simular las consultas de src/lib/usuarios-data.ts
const tecnicos = data.filter((u) => u.role === "tecnico").map((u) => u.usuario);
console.log(`\ngetTecnicos() -> ${tecnicos.length}: ${tecnicos.join(", ")}`);
const admin = data.find((u) => (u.email || "").toLowerCase() === "sergio.araujo@quetalcompra.com");
console.log(`getPerfilPorCorreo(admin) -> ${admin ? `${admin.usuario} (role=${admin.role}, ciudad=${admin.ciudad}, tel=${admin.telefono})` : "NO ENCONTRADO"}`);
const lima = data.find((u) => u.usuario === "lima");
console.log(`getPerfilPorSlug(lima) -> ${lima ? `${lima.responsable} (role=${lima.role}, id_db=${lima.id_db}, maneja_stock=${lima.maneja_stock})` : "NO ENCONTRADO"}`);

const ok = data.length === 21 && sinRole === 0 && sinPass === 0 && invalidos.length === 0;
console.log(ok ? "\n✅ Estado de la BD CORRECTO (21 filas, roles válidos, credenciales intactas)." : "\n⚠️  Revisar el estado de la BD.");
process.exit(ok ? 0 : 1);
