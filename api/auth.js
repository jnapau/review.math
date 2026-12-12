const {
  env, safeEq, getSession, setSessionCookie, clearSessionCookie,
  json, readBody, checkRateLimit, recordFailure, clearFailures,
} = require('./_lib');

module.exports = async function handler(req, res) {
  const cfg = env();

  if (req.method === 'GET') {
    if (!cfg.configured) return json(res, 200, { configured: false, authenticated: false });
    const sess = getSession(req);
    return json(res, 200, sess
      ? { configured: true, authenticated: true, user: sess.u }
      : { configured: true, authenticated: false });
  }

  if (req.method === 'DELETE') {
    clearSessionCookie(res, req);
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST') {
    if (!cfg.configured) return json(res, 503, { error: 'Cloud login is not configured yet.' });
    const rl = await checkRateLimit(req);
    if (rl.blocked) return json(res, 429, { error: `Too many wrong attempts. Try again in ${rl.mins} min.` });

    let body;
    try { body = await readBody(req, 16 * 1024); }
    catch { return json(res, 400, { error: 'Invalid request' }); }

    const u = String(body.username || '').trim();
    const p = String(body.password || '');
    const userOk = safeEq(u.toLowerCase(), cfg.user.toLowerCase());
    const passOk = safeEq(p, cfg.pass);

    if (!userOk || !passOk) {
      await recordFailure(req, rl);
      return json(res, 401, { error: 'Wrong username or password.' });
    }

    await clearFailures(req);
    setSessionCookie(res, req, cfg.user);
    return json(res, 200, { ok: true, user: cfg.user });
  }

  res.setHeader('Allow', 'GET, POST, DELETE');
  return json(res, 405, { error: 'Method not allowed' });
};
