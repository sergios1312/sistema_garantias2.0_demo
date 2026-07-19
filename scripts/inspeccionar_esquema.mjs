// scripts/inspeccionar_esquema.mjs (SOLO LECTURA — diagnóstico)
// Muestra la estructura real y datos actuales de sucursales/usuarios
// para escribir la migración de la Fase A con exactitud.
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/inspeccionar_esquema.mjs
import { createClient } from "@supabase/supabase-js";
try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = createClient(url, key, { auth: { persistSession: false } });

console.log("\n===== TABLA: sucursales (todas las filas) =====");
const { data: suc, error: e1 } = await supabase.from("sucursales").select("*").order("id");
if (e1) console.error("Error:", e1.message);
else {
  console.log("Columnas:", suc.length ? Object.keys(suc[0]).join(", ") : "(sin filas)");
  console.log("Filas:", suc.length);
  for (const s of suc) console.log(JSON.stringify(s));
}

console.log("\n===== TABLA: usuarios (columnas + muestra) =====");
const { data: usr, error: e2 } = await supabase.from("usuarios").select("*").limit(3);
if (e2) console.error("Error:", e2.message);
else {
  console.log("Columnas:", usr.length ? Object.keys(usr[0]).join(", ") : "(sin filas)");
  // No imprimo password_hash por seguridad; solo las claves y el usuario/email.
  for (const u of usr) console.log(`usuario=${u.usuario} email=${u.email}`);
  const { count } = await supabase.from("usuarios").select("usuario", { count: "exact", head: true });
  console.log("Total usuarios:", count);
}

console.log("\n===== TABLA: sucursal_tecnicos (estructura + datos) =====");
const { data: st, error: e3 } = await supabase.from("sucursal_tecnicos").select("*");
if (e3) console.log(`No existe (o sin acceso): ${e3.message}`);
else {
  console.log("Columnas:", st.length ? Object.keys(st[0]).join(", ") : "(existe pero sin filas — no se ven columnas)");
  console.log("Filas:", st.length);
  for (const r of st) console.log(JSON.stringify(r));
}
