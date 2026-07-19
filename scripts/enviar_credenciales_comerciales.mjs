// ============================================================
// scripts/enviar_credenciales_comerciales.mjs
// Envía a los 2 usuarios comerciales (Carolina, Edwin) un correo con sus
// credenciales y su acceso de SOLO LECTURA (Casos + Estadísticas).
// Mismo SMTP que la app (nodemailer + Gmail).
//
// SEGURIDAD: por defecto corre en modo PRUEBA (dry-run): solo lista a quién
// enviaría, SIN enviar nada y SIN tocar la BD. Para enviar de verdad: --enviar.
// Con --enviar, además re-asegura (upsert) sus credenciales en `usuarios` para
// garantizar que la contraseña del correo coincide con la guardada.
//
// Requisitos en .env.local: EMAIL_USER, EMAIL_PASS, WEB_URL (link del sistema),
// NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
//
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   & "C:\Program Files\nodejs\node.exe" scripts/enviar_credenciales_comerciales.mjs            # prueba
//   & "C:\Program Files\nodejs\node.exe" scripts/enviar_credenciales_comerciales.mjs --enviar    # envía
// ============================================================

import nodemailer from "nodemailer";
import { createClient } from "@supabase/supabase-js";
import { randomBytes, scryptSync } from "node:crypto";

try { process.loadEnvFile(".env.local"); } catch {}

const ENVIAR = process.argv.includes("--enviar");
const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;
const WEB_URL = process.env.WEB_URL || process.env.APP_URL || "";

// SEGURIDAD: las contraseñas NO van en el código (este archivo está
// versionado). Con --enviar se genera una contraseña ALEATORIA nueva por
// usuario, se upsertea su hash en `usuarios` y se envía por correo.
function generarPassword() {
  // 10 caracteres alfanuméricos sin ambiguos (sin 0/O/1/l/I).
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(randomBytes(10), (b) => chars[b % chars.length]).join("");
}

const COMERCIALES = [
  { usuario: "carolina_vargas", nombre: "Carolina Vargas", email: "carolina.vargas@quetalcompra.com", password: generarPassword() },
  { usuario: "edwin_portilla",  nombre: "Edwin Portilla",  email: "edwin.portilla@quetalcompra.com",  password: generarPassword() },
];

if (!EMAIL_USER || !EMAIL_PASS) {
  console.error("❌ Faltan EMAIL_USER / EMAIL_PASS en .env.local");
  process.exit(1);
}
if (!WEB_URL) console.warn("⚠️  WEB_URL/APP_URL no está definida: el correo irá sin botón 'Ingresar'.");

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const ASUNTO = "Acceso al Sistema de Garantías QTC";

function cuerpoHtml({ nombre, email, password }) {
  const n = escapeHtml(nombre.split(" ")[0] || nombre);
  const e = escapeHtml(email);
  const p = escapeHtml(password);
  const boton = WEB_URL
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(WEB_URL)}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">Ingresar al sistema</a></p>`
    : "";
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:520px;margin:0 auto;line-height:1.5;">
    <h2 style="color:#4f46e5;margin-bottom:8px;">Bienvenido(a) al Sistema de Garantías QTC</h2>
    <p>Hola ${n},</p>
    <p>Se ha creado tu acceso al <b>Sistema de Garantías</b> con un perfil de <b>consulta (solo lectura)</b>.
       El ingreso es con tu <b>correo electrónico</b> y una <b>contraseña</b>:</p>
    <table style="border-collapse:collapse;margin:16px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;">
      <tr>
        <td style="padding:10px 16px;color:#64748b;">Usuario (correo):</td>
        <td style="padding:10px 16px;font-weight:bold;">${e}</td>
      </tr>
      <tr>
        <td style="padding:10px 16px;color:#64748b;border-top:1px solid #e2e8f0;">Contraseña:</td>
        <td style="padding:10px 16px;font-weight:bold;border-top:1px solid #e2e8f0;font-family:monospace;">${p}</td>
      </tr>
    </table>
    <p>Con tu cuenta puedes <b>consultar</b>:</p>
    <ul style="padding-left:18px;margin:8px 0;">
      <li><b>Casos</b> de todas las sucursales (incluye descargar los PDF e imágenes ya generados).</li>
      <li><b>Estadísticas</b> de todas las sucursales.</li>
    </ul>
    <p style="color:#475569;">Tu perfil es de <b>solo lectura</b>: puedes ver y descargar la información, pero no modificarla.</p>
    <p>Puedes cambiar tu contraseña cuando quieras desde el módulo <b>“Cuenta”</b> dentro del sistema.
       Si no la cambias, esta seguirá siendo válida.</p>
    ${boton}
    <p style="color:#94a3b8;font-size:12px;margin-top:24px;">Estas credenciales son personales: no las compartas. Si no esperabas este correo, ignóralo o contáctanos.</p>
  </div>`;
}

function cuerpoTexto({ nombre, email, password }) {
  const n = nombre.split(" ")[0] || nombre;
  return [
    `Hola ${n},`,
    "",
    "Se ha creado tu acceso al Sistema de Garantías QTC con un perfil de consulta (solo lectura).",
    "El ingreso es con tu correo electrónico y una contraseña:",
    "",
    `  Usuario (correo): ${email}`,
    `  Contraseña: ${password}`,
    "",
    "Con tu cuenta puedes consultar:",
    "  - Casos de todas las sucursales (incluye descargar los PDF e imágenes ya generados).",
    "  - Estadísticas de todas las sucursales.",
    "",
    "Tu perfil es de solo lectura: puedes ver y descargar la información, pero no modificarla.",
    "",
    'Puedes cambiar tu contraseña cuando quieras desde el módulo "Cuenta". Si no la cambias, seguirá siendo válida.',
    WEB_URL ? `\nIngresar: ${WEB_URL}` : "",
    "",
    "Estas credenciales son personales: no las compartas.",
  ].join("\n");
}

// ── Modo PRUEBA (dry-run) ───────────────────────────────────
if (!ENVIAR) {
  console.log(`🧪 MODO PRUEBA (no envía, no toca la BD). Destinatarios (${COMERCIALES.length}):`);
  for (const c of COMERCIALES) console.log(`   · ${c.nombre.padEnd(18)} → ${c.email}`);
  console.log(`\n   WEB_URL: ${WEB_URL || "(no definida)"}`);
  console.log("\nPara enviar de verdad, vuelve a ejecutar con el flag:  --enviar");
  process.exit(0);
}

// ── Envío real ──────────────────────────────────────────────
// 1) Guardar las credenciales NUEVAS en `usuarios` (el correo y la BD siempre
//    coinciden porque la contraseña se genera y persiste en esta misma corrida).
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("❌ Sin NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY no se puede guardar la nueva contraseña. Abortando para no enviar credenciales que no funcionen.");
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });
const hashPassword = (plain) => {
  const salt = randomBytes(16).toString("hex");
  return `${salt}:${scryptSync(plain, salt, 64).toString("hex")}`;
};
// Solo se envía el correo a quienes se les pudo guardar la contraseña nueva.
const destinatarios = [];
for (const c of COMERCIALES) {
  const { error } = await supabase.from("usuarios").upsert(
    { usuario: c.usuario, email: c.email, password_hash: hashPassword(c.password), updated_at: new Date().toISOString() },
    { onConflict: "usuario" }
  );
  if (error) {
    console.error(`⚠️  No se pudo guardar la credencial de ${c.email} (NO se le enviará correo): ${error.message}`);
  } else {
    destinatarios.push(c);
  }
}

// 2) Enviar correos.
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false, // STARTTLS
  auth: { user: EMAIL_USER, pass: EMAIL_PASS },
});
const FROM = `"Sistema Garantías QTC" <${EMAIL_USER}>`;

let enviados = 0;
const fallidos = [];
for (const c of destinatarios) {
  try {
    await transporter.sendMail({
      from: FROM,
      to: c.email,
      subject: ASUNTO,
      text: cuerpoTexto(c),
      html: cuerpoHtml(c),
    });
    enviados++;
    console.log(`✅ Enviado a ${c.email}`);
  } catch (err) {
    fallidos.push(c.email);
    console.error(`❌ Falló ${c.email}:`, err?.message || err);
  }
  await new Promise((r) => setTimeout(r, 400));
}

console.log(`\n📨 Resumen: ${enviados} enviados, ${fallidos.length} fallidos.`);
if (fallidos.length) console.log("   Fallidos:", fallidos.join(", "));
