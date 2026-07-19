// ============================================================
// scripts/seed_comerciales.mjs
// Crea/actualiza los usuarios COMERCIALES definitivos en la tabla `usuarios`:
//   · Carolina Vargas  (carolina.vargas@quetalcompra.com)
//   · Edwin Portilla   (edwin.portilla@quetalcompra.com)
// Genera una contraseña alfanumérica por usuario, la guarda HASHEADA (scrypt)
// y verifica que el hash valide. Imprime las credenciales al final.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/seed_comerciales.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

// El `usuario` (slug) DEBE coincidir con el de SUCURSALES_DATA en constants.ts.
const COMERCIALES = [
  { usuario: "carolina_vargas", email: "carolina.vargas@quetalcompra.com", nombre: "Carolina Vargas" },
  { usuario: "edwin_portilla",  email: "edwin.portilla@quetalcompra.com",  nombre: "Edwin Portilla" },
];

// Alfabeto sin caracteres ambiguos (0/O, 1/l/I) para que sea fácil de teclear.
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function generarPassword(len = 10) {
  const bytes = randomBytes(len);
  let pass = "";
  for (let i = 0; i < len; i++) pass += ALFABETO[bytes[i] % ALFABETO.length];
  return pass;
}

// Mismo esquema que src/lib/password.ts: scrypt(plain, saltHex, 64) → "saltHex:derivedHex".
function hashPassword(plain) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(plain, salt, 64).toString("hex")}`;
}
function verifyPassword(plain, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const derived = scryptSync(plain, salt, 64).toString("hex");
  return derived.length === hash.length &&
    timingSafeEqual(Buffer.from(derived, "hex"), Buffer.from(hash, "hex"));
}

const resultados = [];
for (const c of COMERCIALES) {
  const password = generarPassword(10);
  const password_hash = hashPassword(password);

  const { error } = await supabase.from("usuarios").upsert(
    { usuario: c.usuario, email: c.email, password_hash, updated_at: new Date().toISOString() },
    { onConflict: "usuario" }
  );
  if (error) {
    console.error(`❌ ${c.nombre}: ${error.message}`);
    continue;
  }

  // Verificación: re-leer de la BD y validar el hash contra la contraseña generada.
  const { data: row, error: errRead } = await supabase
    .from("usuarios")
    .select("email, password_hash")
    .eq("usuario", c.usuario)
    .single();

  const ok = !errRead && row && row.email === c.email && verifyPassword(password, row.password_hash);
  resultados.push({ ...c, password, ok });
}

console.log("\n=== Usuarios comerciales ===");
for (const r of resultados) {
  console.log(`\n  ${r.nombre}`);
  console.log(`    Correo:     ${r.email}`);
  console.log(`    Contraseña: ${r.password}`);
  console.log(`    Estado:     ${r.ok ? "✅ guardado y hash verificado" : "❌ revisar"}`);
}
console.log("\n(Recuerda: requiere desplegar constants.ts con su rol 'comercial' para que puedan entrar.)");
