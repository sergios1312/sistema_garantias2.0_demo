// ============================================================
// scripts/cleanup_comercial_demo.mjs
// Elimina el usuario PROVISIONAL 'comercial_demo' de la tabla `usuarios`.
// (En el código ya se quitó de SUCURSALES_DATA en constants.ts.)
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/cleanup_comercial_demo.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const { error, count } = await supabase
  .from("usuarios")
  .delete({ count: "exact" })
  .eq("usuario", "comercial_demo");

if (error) {
  console.error("❌ Error al eliminar comercial_demo:", error.message);
  process.exit(1);
}

console.log(`✅ 'comercial_demo' eliminado de la tabla 'usuarios' (filas afectadas: ${count ?? "?"}).`);
