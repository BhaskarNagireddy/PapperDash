import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getStore } from '@netlify/blobs';
import { json, newToken, sha256 } from './_waitlist.mjs';

// Pre-launch accounts on Netlify Blobs (store "papperdash-accounts"), one blob
// per user/session/token so concurrent signups cannot overwrite each other.
// Passwords: scrypt with per-user salt, never stored in plain text.
// Sessions: random token in an HttpOnly cookie; only its SHA-256 is stored.
// When the core backend (Postgres on a VPS) is deployed, accounts migrate there
// and these functions are retired; ordering stays closed until then.
const scryptAsync = promisify(scrypt);
export const accounts = () => getStore({ name: 'papperdash-accounts', consistency: 'strong' });
const userKey = (email) => `user/${sha256(email)}.json`;
export const SESSION_COOKIE = 'pd_session';
const SESSION_MS = 30 * 24 * 3600 * 1000;

export const publicUser = (u) => ({ id: u.id, email: u.email, roles: ['customer'], locale: u.locale, emailVerified: Boolean(u.emailVerified) });
export const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$${salt}$${hash.toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const [, n, salt, hex] = String(stored ?? '').split('$');
  if (!salt || !hex) return false;
  const hash = await scryptAsync(password, salt, 64, { N: Number(n) || 16384, r: 8, p: 1 });
  const expected = Buffer.from(hex, 'hex');
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}

export async function getUser(email) {
  return accounts().get(userKey(email), { type: 'json' }).catch(() => null);
}
export async function saveUser(user) {
  await accounts().setJSON(userKey(user.email), user);
  return user;
}
export async function createUser({ email, password, locale }) {
  const now = new Date().toISOString();
  const user = {
    id: `usr_${randomBytes(9).toString('base64url')}`,
    email, locale, emailVerified: false,
    passwordHash: await hashPassword(password),
    failedLogins: 0, lockedUntil: null,
    createdAt: now, updatedAt: now,
  };
  await saveUser(user);
  return user;
}
export const checkPassword = (user, password) => verifyPassword(password, user.passwordHash);
export async function setPassword(user, password) {
  user.passwordHash = await hashPassword(password);
  user.failedLogins = 0;
  user.lockedUntil = null;
  user.updatedAt = new Date().toISOString();
  await saveUser(user);
}

// One-time tokens (email verification, password reset): only the hash is stored.
export async function issueToken(kind, email, ttlMs) {
  const token = newToken();
  await accounts().setJSON(`token/${kind}/${sha256(token)}.json`, {
    email, expiresAt: new Date(Date.now() + ttlMs).toISOString(),
  });
  return token;
}
export async function consumeToken(kind, token) {
  if (!token || String(token).length < 20) return null;
  const key = `token/${kind}/${sha256(token)}.json`;
  const record = await accounts().get(key, { type: 'json' }).catch(() => null);
  if (!record) return null;
  await accounts().delete(key);
  if (Date.parse(record.expiresAt) < Date.now()) return null;
  return record.email;
}

export async function issueSession(user) {
  const token = newToken();
  const expiresAt = new Date(Date.now() + SESSION_MS).toISOString();
  await accounts().setJSON(`session/${sha256(token)}.json`, { email: user.email, expiresAt });
  return { token, expiresAt };
}
export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`;
}
export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
export function sessionTokenFrom(req) {
  const cookie = req.headers.get('cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === SESSION_COOKIE) return rest.join('=');
  }
  return null;
}
export async function currentUser(req) {
  const token = sessionTokenFrom(req);
  if (!token) return null;
  const session = await accounts().get(`session/${sha256(token)}.json`, { type: 'json' }).catch(() => null);
  if (!session || Date.parse(session.expiresAt) < Date.now()) return null;
  return getUser(session.email);
}
export async function deleteSession(req) {
  const token = sessionTokenFrom(req);
  if (token) await accounts().delete(`session/${sha256(token)}.json`).catch(() => {});
}
export async function deleteAllSessions(email) {
  const s = accounts();
  const { blobs } = await s.list({ prefix: 'session/' });
  await Promise.all(blobs.map(async (b) => {
    const session = await s.get(b.key, { type: 'json' }).catch(() => null);
    if (session?.email === email) await s.delete(b.key);
  }));
}
export { json };
