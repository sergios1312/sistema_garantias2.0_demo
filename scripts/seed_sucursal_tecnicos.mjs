// ============================================================
// scripts/seed_sucursal_tecnicos.mjs   (Fase A)
// Siembra la tabla puente `sucursal_tecnicos` con las asignaciones
// ACTUALES, derivadas de SUCURSALES_DATA (constants.ts): cada técnico
// (role "sucursal", con id_db) → su sede, principal=true (hoy cada
// técnico tiene una única sede base).
//
// Idempotente (upsert por PK sucursal_id+usuario). Valida que cada
// usuario exista en la tabla `usuarios` antes de insertar (mejor mensaje
// que un error de FK crudo).
//
// Requiere haber ejecutado antes la PARTE 1 de sql/sucursales_v2.sql.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/seed_sucursal_tecnicos.mjs
// ============================================================
import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error("❌ Faltan credenciales en .env.local"); process.exit(1); }
const supabase = createClient(url, key, { auth: { persistSession: false } });

// Derivado de SUCURSALES_DATA (slug de usuario → id de sucursal).
// Incluye los técnicos adicionales (jose_callirgos→Lima, juan_cairampoma→Bellavista).
const ASIGNACIONES = [
  { usuario: "lima",            sucursal_id: 1 },
  { usuario: "jose_callirgos",  sucursal_id: 1 },
  { usuario: "chiclayo",        sucursal_id: 2 },
  { usuario: "ica",             sucursal_id: 3 },
  { usuario: "bellavista",      sucursal_id: 4 },
  { usuario: "juan_cairampoma", sucursal_id: 4 },
  { usuario: "nueva_cajamarca", sucursal_id: 5 },
  { usuario: "pucallpa",        sucursal_id: 6 },
  { usuario: "jaen",            sucursal_id: 7 },
  { usuario: "huanuco",         sucursal_id: 8 },
  { usuario: "yurimaguas",      sucursal_id: 9 },
  { usuario: "piura",           sucursal_id: 11 },
];

// 1. Validar que los usuarios existen (FK -> usuarios.usuario)
const { data: usuarios, error: errU } = await supabase.from("usuarios").select("usuario");
if (errU) { console.error("Error leyendo usuarios:", errU.message); process.exit(1); }
const setUsuarios = new Set(usuarios.map((u) => u.usuario));
const faltantes = ASIGNACIONES.filter((a) => !setUsuarios.has(a.usuario)).map((a) => a.usuario);
if (faltantes.length) {
  console.error("❌ Estos usuarios NO existen en la tabla 'usuarios':", faltantes.join(", "));
  console.error("   Aborto para no fallar por FK. Revisa los slugs o el seed de usuarios.");
  process.exit(1);
}

// 2. Validar que las sucursales existen
const { data: sucursales } = await supabase.from("sucursales").select("id");
const setSuc = new Set((sucursales ?? []).map((s) => s.id));
const sucFaltantes = [...new Set(ASIGNACIONES.map((a) => a.sucursal_id))].filter((id) => !setSuc.has(id));
if (sucFaltantes.length) {
  console.error("❌ Estas sucursales NO existen:", sucFaltantes.join(", "));
  process.exit(1);
}

// 3. Upsert (principal=true: hoy cada técnico tiene una sola sede base)
let ok = 0;
for (const a of ASIGNACIONES) {
  const { error } = await supabase
    .from("sucursal_tecnicos")
    .upsert({ ...a, principal: true }, { onConflict: "sucursal_id,usuario" });
  if (error) console.error(`❌ ${a.usuario} → ${a.sucursal_id}:`, error.message);
  else { ok++; console.log(`✓ ${a.usuario} → sucursal ${a.sucursal_id} (principal)`); }
}
console.log(`\nAsignaciones sembradas: ${ok}/${ASIGNACIONES.length}`);
