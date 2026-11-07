import "server-only";
import { createCipheriv, createDecipheriv, randomBytes, timingSafeEqual, createHmac, scryptSync } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Field-level encryption for sensitive values (payroll IDs, phone numbers,
 * bank details) on top of the database's own encryption at rest.
 *
 * AES-256-GCM (authenticated encryption, NIST SP 800-38D) with a fresh 96-bit
 * IV per value. Output: "v1:<iv>:<tag>:<ciphertext>" (base64url). The version
 * prefix allows key rotation: new values use the active key, old values stay
 * readable with their own key until re-encrypted.
 */
const ALGO = "aes-256-gcm";

function key(version: string): Buffer {
  const k = Buffer.from(env.encryptionKey(version), "base64");
  if (k.length !== 32) throw new Error(`Encryption key ${version} must be 32 bytes (base64).`);
  return k;
}

export function encryptField(plain: string | null | undefined, aad = "yantra"): string | null {
  if (plain === null || plain === undefined || plain === "") return null;
  const version = env.encryptionActive();
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, key(version), iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [version, iv.toString("base64url"), tag.toString("base64url"), ct.toString("base64url")].join(":");
}

export function decryptField(stored: string | null | undefined, aad = "yantra"): string | null {
  if (!stored) return null;
  const [version, iv, tag, ct] = stored.split(":");
  if (!version || !iv || !tag || !ct) throw new Error("Malformed encrypted value");
  const decipher = createDecipheriv(ALGO, key(version), Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** Shows only the last 4 characters ("•••• 4417"). */
export function mask(plain: string | null): string {
  if (!plain) return "";
  return `•••• ${plain.slice(-4)}`;
}

/**
 * Clock-station PINs are hashed with scrypt (memory-hard) and a per-PIN salt.
 * The PIN itself is never stored.
 */
export function hashPin(pin: string): string {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("PIN must be 4 to 8 digits");
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = scryptSync(pin, Buffer.from(salt, "base64url"), expected.length, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return timingSafeEqual(expected, actual);
}

/** Signs webhook payloads and public links so they cannot be forged. */
export function hmac(secret: string, data: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}
