// ============================================================
// scripts/send_passwords.mjs
// Envía a cada usuario un correo con sus nuevas credenciales de acceso
// (correo + contraseña temporal), leídas de scripts/_passwords_temporales.csv
// (generado por seed_passwords.mjs). Usa el mismo SMTP que la app (nodemailer).
//
// SEGURIDAD: por defecto corre en modo PRUEBA (dry-run): solo lista a quién
// enviaría, SIN enviar nada. Para enviar de verdad, pasa el flag --enviar.
//
// Requisitos:
//   · .env.local con EMAIL_USER y EMAIL_PASS (mismo SMTP de la app)
//   · scripts/_passwords_temporales.csv (corre antes seed_passwords.mjs)
//   · (opcional) APP_URL en .env.local → añade un botón "Ingresar" al correo
//
// Ejecutar (PowerShell, Node 22 fuera del PATH en esta máquina):
//   $env:PATH = "C:\Program Files\nodejs;$env:PATH"
//   # 1) Primero en seco (no envía, solo muestra):
//   & "C:\Program Files\nodejs\node.exe" scripts/send_passwords.mjs
//   # 2) Si la lista se ve bien, envía de verdad:
//   & "C:\Program Files\nodejs\node.exe" scripts/send_passwords.mjs --enviar
// ============================================================

import nodemailer from "nodemailer";
import { readFileSync } from "node:fs";

try {
  process.loadEnvFile(".env.local");
} catch {
  /* las variables podrían ya estar en el entorno */
}

const ENVIAR = process.argv.includes("--enviar");
const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;
const APP_URL = process.env.APP_URL || "";
const CSV_PATH = "scripts/_passwords_temporales.csv";

if (!EMAIL_USER || !EMAIL_PASS) {
  console.error("❌ Faltan EMAIL_USER / EMAIL_PASS en .env.local");
  process.exit(1);
}

// ── Leer y parsear el CSV ───────────────────────────────────
let contenido;
try {
  contenido = readFileSync(CSV_PATH, "utf8");
} catch {
  console.error(`❌ No se encontró ${CSV_PATH}. Corre primero scripts/seed_passwords.mjs`);
  process.exit(1);
}

const lineas = contenido.split(/\r?\n/).filter((l) => l.trim());
const filas = lineas
  .slice(1) // saltar header
  .map((l) => {
    const [usuario, email, password] = l.split(",");
    return { usuario, email, password };
  })
  .filter((f) => f.email && f.password);

if (filas.length === 0) {
  console.error("❌ El CSV no tiene filas válidas.");
  process.exit(1);
}

// ── Plantilla del correo ────────────────────────────────────
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

const ASUNTO = "Nuevo acceso al Sistema de Garantías QTC";

function cuerpoHtml({ email, password }) {
  const e = escapeHtml(email);
  const p = escapeHtml(password);
  const boton = APP_URL
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(APP_URL)}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:10px 20px;border-radius:8px;font-weight:600;">Ingresar al sistema</a></p>`
    : "";
  return `
  <div style="font-family:Arial,Helvetica,sans-serif;color:#1e293b;max-width:520px;margin:0 auto;line-height:1.5;">
    <h2 style="color:#4f46e5;margin-bottom:8px;">Tu acceso al sistema ha cambiado</h2>
    <p>Hola,</p>
    <p>Te informamos que el ingreso al <b>Sistema de Garantías</b> ahora se realiza con tu
       <b>correo electrónico</b> y una <b>contraseña</b>. Estas son tus credenciales:</p>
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
    <p>Puedes cambiar tu contraseña cuando quieras desde el módulo <b>“Cuenta”</b> dentro del sistema.
       Si no la cambias, esta seguirá siendo válida.</p>
    ${boton}
    <p style="color:#94a3b8;font-size:12px;margin-top:24px;">Si no esperabas este correo, ignóralo o contáctanos.</p>
  </div>`;
}

function cuerpoTexto({ email, password }) {
  return [
    "Tu acceso al Sistema de Garantías ha cambiado.",
    "",
    "El ingreso ahora es con tu correo electrónico y una contraseña:",
    "",
    `  Usuario (correo): ${email}`,
    `  Contraseña: ${password}`,
    "",
    'Puedes cambiar tu contraseña cuando quieras desde el módulo "Cuenta" dentro del sistema.',
    "Si no la cambias, esta seguirá siendo válida.",
    APP_URL ? `\nIngresar: ${APP_URL}` : "",
  ].join("\n");
}

// ── Modo PRUEBA (dry-run) ───────────────────────────────────
if (!ENVIAR) {
  console.log(`🧪 MODO PRUEBA (no se envía nada). Destinatarios (${filas.length}):`);
  for (const f of filas) console.log(`   · ${f.usuario.padEnd(16)} → ${f.email}`);
  console.log("\nPara enviar de verdad, vuelve a ejecutar con el flag:  --enviar");
  process.exit(0);
}

// ── Envío real ──────────────────────────────────────────────
const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false, // STARTTLS
  auth: { user: EMAIL_USER, pass: EMAIL_PASS },
});
const FROM = `"Sistema Garantías QTC" <${EMAIL_USER}>`;

let enviados = 0;
const fallidos = [];

for (const f of filas) {
  try {
    await transporter.sendMail({
      from: FROM,
      to: f.email,
      subject: ASUNTO,
      text: cuerpoTexto(f),
      html: cuerpoHtml(f),
    });
    enviados++;
    console.log(`✅ Enviado a ${f.email}`);
  } catch (err) {
    fallidos.push(f.email);
    console.error(`❌ Falló ${f.email}:`, err?.message || err);
  }
  // Pequeña pausa para no saturar el SMTP de Gmail.
  await new Promise((r) => setTimeout(r, 400));
}

console.log(`\n📨 Resumen: ${enviados} enviados, ${fallidos.length} fallidos.`);
if (fallidos.length) console.log("   Fallidos:", fallidos.join(", "));
