// Diagnóstico 2 (solo lectura): ¿el repuesto YC.JG.ZS003399.10 (id 10457)
// ya está añadido al caso donde el buscador dice "Sin resultados"?
// El dropdown de ModalDetalleCaso excluye los repuestos ya agregados
// (idsAgregados) — un "Sin resultados" engañoso si el item ya está en la tabla.
// Uso: & "C:\Program Files\nodejs\node.exe" scripts/diagnostico_caso_3399.mjs
import { createClient } from "@supabase/supabase-js";

process.loadEnvFile(".env.local");
const db = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const REP_ID = 10457; // YC.JG.ZS003399.10

// 1) Casos que YA tienen el repuesto añadido
const { data: filas, error } = await db
  .from("caso_repuestos")
  .select("caso_id, cantidad")
  .eq("repuesto_id", REP_ID);
if (error) throw error;
console.log(`1) caso_repuestos con repuesto ${REP_ID}:`, JSON.stringify(filas));

// 2) Detalle de esos casos + TODOS sus repuestos (para comparar con la captura)
for (const f of filas ?? []) {
  const { data: caso } = await db
    .from("casos")
    .select("id, numeracion_caso, cliente, modelo, serie, estado_caso")
    .eq("id", f.caso_id)
    .single();
  console.log(`\n2) Caso ${caso?.numeracion_caso} (id ${caso?.id}) — ${caso?.cliente} — ${caso?.modelo} — serie ${caso?.serie}`);
  const { data: reps } = await db
    .from("caso_repuestos")
    .select("repuesto_id, cantidad, repuestos(codigo, nombre_traducido, nombre)")
    .eq("caso_id", f.caso_id)
    .order("id", { ascending: true });
  for (const r of reps ?? []) {
    console.log(`   ${r.repuestos?.codigo}  x${r.cantidad}  ${r.repuestos?.nombre_traducido || r.repuestos?.nombre}`);
  }
}
console.log("\nListo.");
