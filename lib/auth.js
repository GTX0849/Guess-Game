// Admin login. The password lives in the ADMIN_PASSWORD environment variable
// (set it in Vercel → Project → Settings → Environment Variables).
// A successful login returns a signed token that expires after a few days.

import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_DAYS = 3;

function password() {
  const p = process.env.ADMIN_PASSWORD;
  if (p) return p;
  if (process.env.VERCEL) return null; // never fall back to a default on the live site
  return "admin"; // local development only
}

const sign = (data, key) => createHmac("sha256", key).update(data).digest("base64url");

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Returns a token if the password is right, otherwise null. */
export function login(attempt) {
  const key = password();
  if (!key) throw Object.assign(new Error("ADMIN_PASSWORD is not set on the server."), { status: 500 });
  if (!safeEqual(attempt, key)) return null;
  const expires = String(Date.now() + TOKEN_DAYS * 864e5);
  return `${expires}.${sign(expires, key)}`;
}

export function isAdmin(req) {
  const key = password();
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  const [expires, sig] = token.split(".");
  if (!key || !expires || !sig) return false;
  return Number(expires) > Date.now() && safeEqual(sig, sign(expires, key));
}
