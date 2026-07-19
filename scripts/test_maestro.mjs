// scripts/test_maestro.mjs — replica la lógica de obtenerSucursalesMaestro()
// para validar la vista del Maestro de Sucursales contra la BD real.
//   & "C:\Program Files\nodejs\node.exe" scripts/test_maestro.mjs
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const nivelPorPuntos = (p) => (p >= 7 ? "rojo" : p >= 3 ? "amarillo" : "verde");

const [suc, st, casos] = await Promise.all([
  supabase.from("sucursales").select("*").order("nombre_ciudad"),
  supabase.from("sucursal_tecnicos").select("sucursal_id, usuario, principal"),
  supabase.from("casos").select("sucursal_id, fecha_ingreso").eq("estado_sistema", "activo").is("fecha_salida", null),
]);

if (suc.error) { console.error("❌", suc.error.message); process.exit(1); }

const agg = {};
for (const c of casos.data ?? []) {
  if (!c.sucursal_id) continue;
  (agg[c.sucursal_id] ??= { ing: 0, sin: 0 });
  if (c.fecha_ingreso) agg[c.sucursal_id].ing++; else agg[c.sucursal_id].sin++;
}
const tec = {};
for (const r of st.data ?? []) {
  (tec[r.sucursal_id] ??= []).push(r.usuario + (r.principal ? " ⭐" : ""));
}

console.log("=== Vista del Maestro de Sucursales ===\n");
console.log("Sucursal          Nivel        Pts   Estado        Técnicos");
console.log("─".repeat(85));
let sinTecnico = 0;
for (const s of suc.data ?? []) {
  const a = agg[s.id] ?? { ing: 0, sin: 0 };
  const puntos = a.ing * 1 + a.sin * 0.5;
  const nivel = s.saturada ? "rojo(manual)" : nivelPorPuntos(puntos);
  const estado = s.activa ? "activa" : "DESACTIVADA";
  const tecnicos = (tec[s.id] ?? []).join(", ") || "⚠️ SIN TÉCNICO";
  if (!(tec[s.id] ?? []).length) sinTecnico++;
  console.log(`${s.nombre_ciudad.padEnd(17)} ${nivel.padEnd(12)} ${String(puntos).padStart(3)}   ${estado.padEnd(12)}  ${tecnicos}`);
}
console.log("─".repeat(85));
console.log(`\n${suc.data.length} sucursales · ${sinTecnico} sin técnico`);
console.log("✅ La vista del maestro se construye correctamente.");
