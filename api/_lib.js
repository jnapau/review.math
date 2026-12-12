const crypto = require('node:crypto');

const COOKIE = 'rm_session';
const SESSION_DAYS = 30;
const RL_MAX = 5;
const RL_WINDOW_MS = 15 * 60 * 1000;

function env() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const user = (process.env.AUTH_USER || '').trim();
  const pass = (process.env.AUTH_PASS || '').replace(/\r?\n$/, '');
  const secret = (process.env.AUTH_SECRET || '').trim();
  return { url, key, user, pass, secret, configured: !!(url && key && user && pass && secret) };
}

function sbHeaders(key, extra = {}) {
  const h = { apikey: key, ...extra };
  // Legacy service_role JWTs require Authorization: Bearer; modern sb_secret_ keys use apikey only.
  if (key.split('.').length === 3) h.Authorization = `Bearer ${key}`;
  return h;
}

async function sbGet(id) {
  const { url, key } = env();
  const res = await fetch(`${url}/rest/v1/app_data?id=eq.${encodeURIComponent(id)}&select=data,updated_at`, {
    headers: sbHeaders(key, { Accept: 'application/json' }),
  });
  if (!res.ok) throw new Error(`Supabase GET ${res.status}: ${await res.text()}`);
  const rows = await res.json();
  return rows[0] || null;
}

async function sbUpsert(id, data, updatedAt = Date.now()) {
  const { url, key } = env();
  const res = await fetch(`${url}/rest/v1/app_data?on_conflict=id`, {
    method: 'POST',
    headers: sbHeaders(key, {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    }),
    body: JSON.stringify({ id, data, updated_at: updatedAt }),
  });
  if (!res.ok) throw new Error(`Supabase UPSERT ${res.status}: ${await res.text()}`);
}

async function sbDelete(id) {
  const { url, key } = env();
  await fetch(`${url}/rest/v1/app_data?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: sbHeaders(key),
  });
}

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest();
}

function safeEq(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

function sign(payload) {
  const { secret } = env();
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const { secret, user } = env();
  const expected = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  if (!safeEq(sig, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (!data.u || !data.exp || Date.now() > data.exp) return null;
    if (data.u.toLowerCase() !== user.toLowerCase()) return null;
    return data;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function getSession(req) {
  return verify(parseCookies(req)[COOKIE]);
}

function setSessionCookie(res, req, username) {
  const maxAge = SESSION_DAYS * 86400;
  const token = sign({ u: username, exp: Date.now() + maxAge * 1000 });
  const secure = process.env.VERCEL || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

function clearSessionCookie(res, req) {
  const secure = process.env.VERCEL || req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

function json(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

async function readBody(req, maxBytes = 4 * 1024 * 1024) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  let size = 0;
  for await (const ch of req) {
    size += ch.length;
    if (size > maxBytes) throw new Error('PAYLOAD_TOO_LARGE');
    chunks.push(ch);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  const ip = Array.isArray(xff) ? xff[0] : (xff || '').split(',')[0].trim();
  return ip || req.socket?.remoteAddress || 'unknown';
}

function rlKey(req) {
  return 'rl:' + crypto.createHash('sha256').update(clientIp(req)).digest('hex').slice(0, 24);
}

async function checkRateLimit(req) {
  try {
    const row = await sbGet(rlKey(req));
    if (!row || !row.data) return { blocked: false, count: 0 };
    const { count = 0, resetAt = 0 } = row.data;
    if (Date.now() > resetAt) return { blocked: false, count: 0 };
    if (count >= RL_MAX) {
      const mins = Math.max(1, Math.ceil((resetAt - Date.now()) / 60000));
      return { blocked: true, mins, count };
    }
    return { blocked: false, count, resetAt };
  } catch {
    return { blocked: false, count: 0 };
  }
}

async function recordFailure(req, prev) {
  try {
    const now = Date.now();
    const count = (prev.resetAt && now <= prev.resetAt ? prev.count : 0) + 1;
    const resetAt = prev.resetAt && now <= prev.resetAt ? prev.resetAt : now + RL_WINDOW_MS;
    await sbUpsert(rlKey(req), { count, resetAt }, now);
  } catch {}
}

async function clearFailures(req) {
  try { await sbDelete(rlKey(req)); } catch {}
}

module.exports = {
  env, sbGet, sbUpsert, safeEq, getSession, setSessionCookie, clearSessionCookie,
  json, readBody, checkRateLimit, recordFailure, clearFailures,
};
