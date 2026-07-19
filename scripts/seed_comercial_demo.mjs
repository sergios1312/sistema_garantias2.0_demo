// ============================================================
// scripts/seed_comercial_demo.mjs
// Crea/actualiza el usuario PROVISIONAL "comercial_demo" en la tabla `usuarios`
// para probar el rol "comercial" (solo lectura global).
// Borrar este usuario (y el de constants.ts) cuando se creen los definitivos.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/seed_comercial_demo.mjs
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { randomBytes, scryptSync } from "node:crypto";

try { process.loadEnvFile(".env.local"); } catch {}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

const USUARIO = "comercial_demo";
const EMAIL = "comercial.demo@quetalcompra.com";
// SEGURIDAD: contraseña aleatoria por corrida (este archivo está versionado;
// nunca hardcodear credenciales). Se imprime una sola vez al final.
const PASSWORD = randomBytes(8).toString("base64url");

// Mismo esquema que src/lib/password.ts: scrypt(plain, saltHex, 64) → "saltHex:derivedHex".
function hashPassword(plain) {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(plain, salt, 64).toString("hex")}`;
}

const { error } = await supabase.from("usuarios").upsert(
  {
    usuario: USUARIO,
    email: EMAIL,
    password_hash: hashPassword(PASSWORD),
    updated_at: new Date().toISOString(),
  },
  { onConflict: "usuario" }
);

if (error) {
  console.error("❌ Error al crear el usuario provisional:", error.message);
  process.exit(1);
}

console.log("✅ Usuario provisional 'comercial_demo' creado/actualizado.");
console.log(`   Correo:     ${EMAIL}`);
console.log(`   Contraseña: ${PASSWORD}`);
console.log("   (Requiere desplegar los cambios del rol 'comercial' + constants.ts para poder entrar.)");
