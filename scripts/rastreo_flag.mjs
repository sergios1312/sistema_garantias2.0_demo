// scripts/rastreo_flag.mjs [on|off] — activa/desactiva el flag rastreo_activo
// (dato en configuracion_sistema, no DDL). Con "on" imprime un caso de prueba.
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false } }
);

const accion = process.argv[2] === "on" ? "on" : "off";
const valor = accion === "on" ? "true" : "false";

const { error } = await supabase
  .from("configuracion_sistema")
  .upsert({ clave: "rastreo_activo", valor, updated_at: new Date().toISOString() }, { onConflict: "clave" });
if (error) { console.error("Error:", error.message); process.exit(1); }
console.log(`rastreo_activo = ${valor}`);

if (accion === "on") {
  const { data } = await supabase
    .from("casos")
    .select("numeracion_caso, estado_caso, equipos(serie, modelo)")
    .eq("estado_sistema", "activo")
    .not("equipo_id", "is", null)
    .neq("numeracion_caso", "0000")
    .limit(20);
  for (const c of data ?? []) {
    if (c.equipos?.serie) {
      console.log(`CASO_PRUEBA|${c.numeracion_caso}|${c.equipos.serie}|${c.estado_caso ?? ""}`);
      break;
    }
  }
}
