// ============================================================
// scripts/crear_usuario_christhoper.mjs [--enviar]
// Da de alta al técnico Christhoper Mendoza Vera (sucursal Chiclayo):
//   1) credencial en `usuarios` (password scrypt)
//   2) asignación en `sucursal_tecnicos` (Chiclayo, principal)
//   3) (con --enviar) correo con las credenciales
// El slug DEBE coincidir con SUCURSALES_DATA en constants.ts.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/crear_usuario_christhoper.mjs            # sin enviar
//   & "C:\Program Files\nodejs\node.exe" scripts/crear_usuario_christhoper.mjs --enviar    # crea + envía correo
// ============================================================

import nodemailer from "nodemailer";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

try { process.loadEnvFile(".env.local"); } catch {}

const ENVIAR = process.argv.includes("--enviar");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;
const WEB_URL = process.env.WEB_URL || process.env.APP_URL || "";
if (!url || !key) { console.error("❌ Faltan credenciales de Supabase en .env.local"); process.exit(1); }

const U = {
  usuario: "christhoper_mendoza",
  email: "christhoper.mendoza@quetalcompra.com",
  nombre: "Christhoper Mendoza Vera",
  sucursalId: 2,
  ciudad: "Chiclayo",
};

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
function generarPassword(len = 10) {
  const bytes = randomBytes(len);
  let p = "";
  for (let i = 0; i < len; i++) p += ALFABETO[bytes[i] % ALFABETO.length];
  return p;
}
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

const supabase = createClient(url, key, { auth: { persistSession: false } });

// 1) Credencial
const password = generarPassword(10);
const { error: errU } = await supabase.from("usuarios").upsert(
  { usuario: U.usuario, email: U.email, password_hash: hashPassword(password), updated_at: new Date().toISOString() },
  { onConflict: "usuario" }
);
if (errU) { console.error("❌ usuarios:", errU.message); process.exit(1); }

// 2) Asignación a su sucursal (tabla puente)
const { error: errST } = await supabase.from("sucursal_tecnicos").upsert(
  { sucursal_id: U.sucursalId, usuario: U.usuario, principal: true },
  { onConflict: "sucursal_id,usuario" }
);

// 3) Verificación del hash
const { data: row } = await supabase.from("usuarios").select("email, password_hash").eq("usuario", U.usuario).single();
const hashOk = !!(row && row.email === U.email && verifyPassword(password, row.password_hash));

console.log("\n=== Alta de usuario ===");
console.log(`  Nombre:     ${U.nombre}`);
console.log(`  Usuario:    ${U.usuario}`);
console.log(`  Correo:     ${U.email}`);
console.log(`  Contraseña: ${password}`);
console.log(`  Credencial: ${hashOk ? "✅ guardada y hash verificado" : "❌ revisar"}`);
console.log(`  Sucursal:   ${errST ? "❌ " + errST.message : "✅ Chiclayo (sucursal_tecnicos)"}`);

// 4) Correo (solo con --enviar)
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function cuerpoHtml() {
  const n = escapeHtml(U.nombre.split(" ")[0] || U.nombre);
  const boton = WEB_URL
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(WEB_URL)}" style="background:#059669;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">Ingresar al sistema</a></p>`
    : "";
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:520px;margin:0 auto;line-height:1.5;">
    <h2 style="color:#059669;margin-bottom:8px;">Bienvenido(a) al Sistema de Garantías QTC</h2>
    <p>Hola ${n},</p>
    <p>Se ha creado tu acceso como <b>técnico de la sucursal Chiclayo</b>. El ingreso es con tu
       <b>correo electrónico</b> y una <b>contraseña</b>:</p>
    <table style="border-collapse:collapse;margin:16px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
      <tr><td style="padding:10px 16px;color:#64748b;">Usuario (correo):</td><td style="padding:10px 16px;font-weight:bold;">${escapeHtml(U.email)}</td></tr>
      <tr><td style="padding:10px 16px;color:#64748b;border-top:1px solid #e2e8f0;">Contraseña:</td><td style="padding:10px 16px;font-weight:bold;border-top:1px solid #e2e8f0;font-family:monospace;">${escapeHtml(password)}</td></tr>
    </table>
    <p>Con tu cuenta puedes gestionar los <b>casos de garantía de tu sucursal</b> (registrar ingreso/salida,
       actualizar estados, repuestos, etc.) y ver las estadísticas de tu sede.</p>
    <p>Puedes cambiar tu contraseña cuando quieras desde el módulo <b>“Cuenta”</b> dentro del sistema.</p>
    ${boton}
    <p style="color:#94a3b8;font-size:12px;margin-top:24px;">Estas credenciales son personales: no las compartas. Si no esperabas este correo, ignóralo o contáctanos.</p>
  </div>`;
}
function cuerpoTexto() {
  const n = U.nombre.split(" ")[0] || U.nombre;
  return [
    `Hola ${n},`, "",
    "Se ha creado tu acceso como técnico de la sucursal Chiclayo en el Sistema de Garantías QTC.",
    "El ingreso es con tu correo electrónico y una contraseña:", "",
    `  Usuario (correo): ${U.email}`,
    `  Contraseña: ${password}`, "",
    "Con tu cuenta puedes gestionar los casos de garantía de tu sucursal y ver sus estadísticas.",
    'Puedes cambiar tu contraseña desde el módulo "Cuenta".',
    WEB_URL ? `\nIngresar: ${WEB_URL}` : "",
    "", "Estas credenciales son personales: no las compartas.",
  ].join("\n");
}

if (ENVIAR) {
  if (!EMAIL_USER || !EMAIL_PASS) { console.error("\n❌ Faltan EMAIL_USER / EMAIL_PASS — no se envió el correo."); process.exit(1); }
  const transporter = nodemailer.createTransport({ host: "smtp.gmail.com", port: 587, secure: false, auth: { user: EMAIL_USER, pass: EMAIL_PASS } });
  try {
    await transporter.sendMail({
      from: `"Sistema Garantías QTC" <${EMAIL_USER}>`,
      to: U.email,
      subject: "Acceso al Sistema de Garantías QTC",
      text: cuerpoTexto(),
      html: cuerpoHtml(),
    });
    console.log(`\n📨 Correo enviado a ${U.email}`);
  } catch (e) {
    console.error(`\n❌ Falló el envío del correo: ${e?.message || e}`);
    process.exit(1);
  }
} else {
  console.log("\n(No se envió correo. Para enviarlo: re-ejecuta con --enviar)");
}

console.log("\n⚠️  Recuerda: para que pueda iniciar sesión, hay que DESPLEGAR constants.ts (commit + deploy).");
