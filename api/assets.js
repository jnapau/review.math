const crypto = require('node:crypto');
const { env, getSession, json, readBody } = require('./_lib');

const BUCKET = 'review-assets';
const MAX_IMAGE_BYTES = 2_800_000;

function headers(key, extra = {}) {
  const out = { apikey: key, ...extra };
  if (key.split('.').length === 3) out.Authorization = `Bearer ${key}`;
  return out;
}

function ownerPrefix(username) {
  const owner = crypto.createHash('sha256').update(String(username).toLowerCase()).digest('hex').slice(0, 20);
  return `users/${owner}/`;
}

function safePath(path, username) {
  return typeof path === 'string' && path.startsWith(ownerPrefix(username)) &&
    !path.includes('..') && !path.includes('\\') && path.split('/').length === 3;
}

function objectUrl(url, path = '') {
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return `${url}/storage/v1/object/${BUCKET}${path ? `/${encoded}` : ''}`;
}

module.exports = async function handler(req, res) {
  const cfg = env();
  if (!cfg.configured) return json(res, 503, { error: 'Cloud storage is not configured.' });
  const session = getSession(req);
  if (!session) return json(res, 401, { error: 'Not signed in.' });

  if (req.method === 'GET') {
    const path = new URL(req.url, 'http://localhost').searchParams.get('path');
    if (!safePath(path, session.u)) return json(res, 404, { error: 'Photo not found.' });
    try {
      const upstream = await fetch(objectUrl(cfg.url, path), { headers: headers(cfg.key) });
      if (!upstream.ok) return json(res, upstream.status === 404 ? 404 : 502, { error: 'Could not load photo.' });
      const bytes = Buffer.from(await upstream.arrayBuffer());
      res.statusCode = 200;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/webp');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.end(bytes);
    } catch (e) {
      console.error('asset GET failed:', e.message);
      return json(res, 502, { error: 'Could not load photo.' });
    }
  }

  if (req.method === 'POST') {
    let body;
    try { body = await readBody(req, 3_900_000); }
    catch (e) { return json(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'Invalid photo upload.' }); }
    const type = body?.type;
    const base64 = body?.base64;
    if (!['image/webp', 'image/jpeg'].includes(type) || typeof base64 !== 'string' ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length > 3_800_000) {
      return json(res, 400, { error: 'Choose a supported image up to 2.8 MB after compression.' });
    }
    const bytes = Buffer.from(base64, 'base64');
    if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return json(res, 413, { error: 'That image is too large after compression.' });

    const ext = type === 'image/jpeg' ? 'jpg' : 'webp';
    const id = crypto.randomUUID();
    const path = `${ownerPrefix(session.u)}${id}.${ext}`;
    try {
      const upstream = await fetch(objectUrl(cfg.url, path), {
        method: 'POST',
        headers: headers(cfg.key, { 'Content-Type': type, 'x-upsert': 'false' }),
        body: bytes,
      });
      if (!upstream.ok) {
        console.error('asset POST failed:', upstream.status, await upstream.text());
        return json(res, 502, { error: 'Photo upload failed. Check that the review-assets bucket exists.' });
      }
      return json(res, 201, { id, path, name: String(body.name || 'Reference photo').slice(0, 120), type, size: bytes.length });
    } catch (e) {
      console.error('asset POST failed:', e.message);
      return json(res, 502, { error: 'Could not reach cloud storage.' });
    }
  }

  if (req.method === 'DELETE') {
    const path = new URL(req.url, 'http://localhost').searchParams.get('path');
    if (!safePath(path, session.u)) return json(res, 404, { error: 'Photo not found.' });
    try {
      const upstream = await fetch(objectUrl(cfg.url), {
        method: 'DELETE',
        headers: headers(cfg.key, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ prefixes: [path] }),
      });
      if (!upstream.ok) return json(res, 502, { error: 'Photo delete failed.' });
      return json(res, 200, { ok: true });
    } catch (e) {
      console.error('asset DELETE failed:', e.message);
      return json(res, 502, { error: 'Could not reach cloud storage.' });
    }
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return json(res, 405, { error: 'Method not allowed.' });
};
