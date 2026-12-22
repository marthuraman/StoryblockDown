import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { accessConfig } from "@/server/config";
import { parseJson } from "@/server/http";

const isProduction = process.env.NODE_ENV === "production";

/** The __Host- prefix stops other subdomains from planting this cookie. It requires HTTPS. */
export const SESSION_COOKIE = isProduction ? "__Host-session" : "session";
const LIFETIME_SECONDS = 7 * 24 * 60 * 60;

export const sessionCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: "strict",
  path: "/",
  maxAge: LIFETIME_SECONDS,
} as const;

const claimsSchema = z.object({ user: z.string(), expiresAt: z.number() });

/** Returns whose access key this is, or null if it matches nobody. */
export function findKeyOwner(accessKey: string): string | null {
  const digest = createHash("sha256").update(accessKey).digest();
  for (const [name, hash] of accessConfig().keyHashes) {
    if (timingSafeEqual(digest, Buffer.from(hash, "hex"))) return name;
  }
  return null;
}

export function createSession(user: string): string {
  const claims = { user, expiresAt: Date.now() + LIFETIME_SECONDS * 1000 };
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${payload}.${sign(payload, user)}`;
}

/** Returns the signed-in person's name, or null when the token is missing, altered or expired. */
export function readSession(token: string | undefined): string | null {
  // Read first, so a deployment without access keys says so instead of asking for one.
  const { keyHashes } = accessConfig();
  const [payload, signature] = token?.split(".") ?? [];
  if (!payload || !signature) return null;

  const claims = claimsSchema.safeParse(
    parseJson(Buffer.from(payload, "base64url").toString("utf8")),
  );
  if (!claims.success || claims.data.expiresAt <= Date.now()) return null;

  const { user } = claims.data;
  if (!keyHashes.has(user)) return null;
  const expected = Buffer.from(sign(payload, user));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual) ? user : null;
}

/** For rendering only: a setup problem reads as signed out and is reported on download. */
export function isSignedIn(token: string | undefined): boolean {
  try {
    return readSession(token) !== null;
  } catch {
    return false;
  }
}

/** The person's key hash is part of the signature, so replacing their key ends their sessions. */
function sign(payload: string, user: string): string {
  const { sessionSecret, keyHashes } = accessConfig();
  return createHmac("sha256", sessionSecret)
    .update(`${payload}.${keyHashes.get(user)}`)
    .digest("base64url");
}
