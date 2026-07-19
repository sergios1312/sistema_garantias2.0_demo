import "server-only";
import { scrypt, randomBytes, timingSafeEqual } from "crypto";
import { promisify } from "util";

// ============================================================
// src/lib/password.ts
// Hashing de contraseñas con scrypt (nativo de Node, sin dependencias).
// Formato almacenado: "<salt_hex>:<derivedKey_hex>".
//
// scrypt es una función de derivación de clave resistente a fuerza bruta
// (recomendada por OWASP). El salt es único por contraseña y se guarda
// junto al hash. La verificación es de tiempo constante (timingSafeEqual).
// ============================================================

const scryptAsync = promisify(scrypt);
const KEY_LEN = 64;       // longitud de la clave derivada (bytes)
const SALT_LEN = 16;      // longitud del salt (bytes)

// Alfabeto sin caracteres ambiguos (0/O, 1/l/I) para contraseñas temporales
// que se comparten por correo y se teclean a mano.
const ALFABETO_TEMP = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/**
 * Genera una contraseña temporal aleatoria (crypto-seguro) para el alta de un
 * usuario. El usuario la cambia luego desde el módulo "Cuenta". Mismo criterio
 * que los scripts de alta (scripts/crear_usuario_*.mjs).
 */
export function generarPasswordTemporal(len = 10): string {
  const bytes = randomBytes(len);
  let p = "";
  for (let i = 0; i < len; i++) p += ALFABETO_TEMP[bytes[i] % ALFABETO_TEMP.length];
  return p;
}

/** Genera el hash scrypt de una contraseña en texto plano. */
export async function hashPassword(plain: string): Promise<string> {
  const salt = randomBytes(SALT_LEN).toString("hex");
  const derived = (await scryptAsync(plain, salt, KEY_LEN)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

/**
 * Verifica una contraseña en texto plano contra un hash almacenado.
 * Devuelve false (sin lanzar) si el formato es inválido.
 */
export async function verifyPassword(
  plain: string,
  stored: string | null | undefined
): Promise<boolean> {
  if (!stored) return false;
  const sep = stored.indexOf(":");
  if (sep <= 0) return false;

  const salt = stored.slice(0, sep);
  const keyHex = stored.slice(sep + 1);
  if (!salt || !keyHex) return false;

  let keyBuf: Buffer;
  try {
    keyBuf = Buffer.from(keyHex, "hex");
  } catch {
    return false;
  }
  if (keyBuf.length === 0) return false;

  const derived = (await scryptAsync(plain, salt, keyBuf.length)) as Buffer;
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}
