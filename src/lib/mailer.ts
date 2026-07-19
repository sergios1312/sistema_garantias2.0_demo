// ============================================================
// src/lib/mailer.ts — Singleton SMTP compartido (Nodemailer)
// SERVER ONLY — importar solo desde módulos de servidor.
//
// Antes había dos instancias independientes de createTransport:
//   · src/lib/email.ts        (pedidos / transferencias)
//   · src/lib/notify-casos.ts (reportes de casos)
// Ahora ambos importan `transporter` y `FROM` desde aquí.
// Para cambiar el proveedor SMTP se toca solo este archivo.
// ============================================================
import "server-only";
import nodemailer from "nodemailer";

export const transporter = nodemailer.createTransport({
  host: "smtp.gmail.com",
  port: 587,
  secure: false, // STARTTLS
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export const FROM = `"Sistema Garantías QTC" <${process.env.EMAIL_USER}>`;
