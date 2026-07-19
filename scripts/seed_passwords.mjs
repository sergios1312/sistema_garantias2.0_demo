// ============================================================
// scripts/seed_passwords.mjs
// Genera una contraseña TEMPORAL por usuario, la hashea (scrypt, MISMO
// formato que src/lib/password.ts → "saltHex:derivedHex") y hace upsert
// en la tabla `usuarios`. Escribe las temporales en claro en
// scripts/_passwords_temporales.csv (NO se commitea) para que puedas
// enviarlas por correo. Las contraseñas en claro se generan AQUÍ, en tu
// entorno; nunca se guardan en la BD ni en el repositorio.
//
// Requisitos:
//   · .env.local con NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
//   · Tabla `usuarios` ya creada (ejecuta antes sql/usuarios.sql)
//
// Ejecutar (PowerShell, Node 22 fuera del PATH en esta máquina):
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/seed_passwords.mjs
//
// Es idempotente por `usuario`: re-ejecutarlo REGENERA todas las temporales.
// ============================================================

import { createClient } from "@supabase/supabase-js";
import { randomBytes, scryptSync } from "node:crypto";
import { writeFileSync } from "node:fs";

// Cargar .env.local (Node >= 20.6).
try {
  process.loadEnvFile(".env.local");
} catch {
  /* las variables podrían ya estar en el entorno */
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Faltan NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY en .env.local");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });

// slug (usuario) → correo. DEBE coincidir con SUCURSALES_DATA (src/lib/constants.ts).
const USUARIOS = [
  { usuario: "admin",           email: "sergio.araujo@quetalcompra.com" },
  { usuario: "admin_oficina",   email: "jesus.tapia@quetalcompra.com" },
  { usuario: "admin_oficina2",  email: "jannyna.rojas@quetalcompra.com" },
  { usuario: "admin_oficina3",  email: "fernando.chung@quetalcompra.com" },
  { usuario: "admin_almacen",   email: "wilber.mallma@quetalcompra.com" },
  { usuario: "lima",            email: "gabriel.castro@quetalcompra.com" },
  { usuario: "chiclayo",        email: "cesar.flores@quetalcompra.com" },
  { usuario: "ica",             email: "victor.vicerrel@quetalcompra.com" },
  { usuario: "bellavista",      email: "jerson.silva@quetalcompra.com" },
  { usuario: "nueva_cajamarca", email: "wilson.carhuancho@quetalcompra.com" },
  { usuario: "pucallpa",        email: "jhon.duendez@quetalcompra.com" },
  { usuario: "jaen",            email: "mariano.vega@quetalcompra.com" },
  { usuario: "huanuco",         email: "nando.martinez@quetalcompra.com" },
  { usuario: "yurimaguas",      email: "percy.saucedo@quetalcompra.com" },
  { usuario: "piura",           email: "jim.davila@quetalcompra.com" },
  { usuario: "jose_callirgos",  email: "jose.callirgos@quetalcompra.com" },
  { usuario: "juan_cairampoma", email: "juan.cairampoma@quetalcompra.com" },
  { usuario: "david_revilla",   email: "david.revilla@quetalcompra.com" },
];

// Alfabeto sin caracteres ambiguos (l 1 I O 0 o).
const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PASS_LEN = 10;

// Selección uniforme con rejection sampling (evita sesgo de módulo).
function generarPassword() {
  const len = ALPHABET.length;
  const max = 256 - (256 % len);
  let out = "";
  while (out.length < PASS_LEN) {
    const buf = randomBytes(PASS_LEN * 2);
    for (let i = 0; i < buf.length && out.length < PASS_LEN; i++) {
      if (buf[i] < max) out += ALPHABET[buf[i] % len];
    }
  }
  return out;
}

// Mismo esquema que src/lib/password.ts: scrypt(plain, saltHex, 64) → "saltHex:derivedHex".
function hashPassword(plain) {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plain, salt, 64);
  return `${salt}:${derived.toString("hex")}`;
}

const filas = [];
const csv = ["usuario,email,password_temporal"];
for (const u of USUARIOS) {
  const pass = generarPassword();
  filas.push({
    usuario: u.usuario,
    email: u.email,
    password_hash: hashPassword(pass),
    updated_at: new Date().toISOString(),
  });
  csv.push(`${u.usuario},${u.email},${pass}`);
}

const { error } = await supabase
  .from("usuarios")
  .upsert(filas, { onConflict: "usuario" });

if (error) {
  console.error("❌ Error al hacer upsert en 'usuarios':", error.message);
  process.exit(1);
}

writeFileSync("scripts/_passwords_temporales.csv", csv.join("\n") + "\n", "utf8");
console.log(`✅ ${filas.length} usuarios poblados/actualizados en la tabla 'usuarios'.`);
console.log("📄 Temporales (en claro) escritas en scripts/_passwords_temporales.csv");
console.log("   → Úsalo para el envío de correos y BÓRRALO después. Está en .gitignore.");
