// scripts/test_notificaciones.mjs — verifica la resolución de correos de
// técnicos vigentes por sucursal (C3): join sucursal_tecnicos → sucursales → usuarios.
//   & "C:\Program Files\nodejs\node.exe" scripts/test_notificaciones.mjs
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const norm = (s) => (s ?? "").toString().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// Misma query que obtenerCorreosTecnicosVigentes()
const { data, error } = await supabase
  .from("sucursal_tecnicos")
  .select("sucursales(nombre_ciudad), usuarios(email)");

if (error) { console.error("❌ Error en el join:", error.message); process.exit(1); }

const mapa = {};
for (const row of data ?? []) {
  const ciudad = row.sucursales?.nombre_ciudad;
  const email = row.usuarios?.email;
  if (!ciudad || !email) continue;
  (mapa[norm(ciudad)] ??= []).push(email);
}

console.log("Correos de técnicos vigentes por sucursal:");
for (const [ciudad, correos] of Object.entries(mapa)) {
  console.log(`  ${ciudad.padEnd(18)} → ${correos.join(", ")}`);
}

let fails = 0;
const check = (cond, m) => { if (cond) console.log(`✓ ${m}`); else { fails++; console.error(`✗ ${m}`); } };

console.log("");
check((mapa["lima"] ?? []).length === 2, "Lima tiene 2 técnicos (Gabriel + Jose)");
check((mapa["chiclayo"] ?? []).some(e => e.includes("cesar")), "Chiclayo → cesar");
check((mapa["bellavista"] ?? []).length === 2, "Bellavista tiene 2 técnicos (Jerson + Juan)");
check((mapa["yurimaguas"] ?? []).some(e => e.includes("percy")), "Yurimaguas → percy");
check(Object.keys(mapa).length === 10, "Las 10 sedes tienen al menos 1 técnico vigente");

console.log(fails === 0 ? "\n✅ TODOS OK" : `\n❌ ${fails} fallos`);
process.exit(fails === 0 ? 0 : 1);
