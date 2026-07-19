// scripts/test_fase_c.mts — verifica el helper de permiso y la resolución
// de sucursales por técnico (Fase C, C1+C2).
//   & "C:\Program Files\nodejs\node.exe" --experimental-strip-types scripts/test_fase_c.mts
import { createClient } from "@supabase/supabase-js";
import { noPerteneceASucursal } from "../src/lib/permisos.ts";

try { process.loadEnvFile(".env.local"); } catch {}

let fails = 0;
const eq = (a: unknown, e: unknown, m: string) => {
  if (a === e) console.log(`✓ ${m}`);
  else { fails++; console.error(`✗ ${m}: obtuvo ${a}, esperaba ${e}`); }
};

// ── Helper de permiso (reemplaza caso.sucursal_id !== user.id_db) ──
eq(noPerteneceASucursal([1], 1), false, "técnico de [1] SÍ accede a caso de sede 1");
eq(noPerteneceASucursal([1], 2), true, "técnico de [1] NO accede a caso de sede 2");
eq(noPerteneceASucursal([1, 2], 2), false, "técnico de [1,2] SÍ accede a sede 2 (cobertura temporal)");
eq(noPerteneceASucursal([], 1), true, "sin sucursales → no accede");
eq(noPerteneceASucursal([1], null), true, "caso sin sucursal → no accede");
eq(noPerteneceASucursal(undefined, 1), true, "sucursales undefined → no accede (defensivo)");

// ── Resolución real desde la tabla puente ──
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } }
);
for (const [usuario, esperado] of [["chiclayo", 2], ["lima", 1], ["bellavista", 4], ["jose_callirgos", 1]] as [string, number][]) {
  const { data } = await supabase.from("sucursal_tecnicos").select("sucursal_id").eq("usuario", usuario);
  const ids = (data ?? []).map((r: any) => r.sucursal_id);
  eq(ids.length === 1 && ids[0] === esperado, true, `resolver "${usuario}" → [${esperado}]  (obtuvo [${ids}])`);
}

console.log(fails === 0 ? "\n✅ TODOS OK" : `\n❌ ${fails} fallos`);
process.exit(fails === 0 ? 0 : 1);
