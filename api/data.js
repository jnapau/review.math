const { env, sbGet, sbUpsert, getSession, json, readBody } = require('./_lib');

function hint(err) {
  const m = String(err.message || '');
  if (m.includes('404')) return 'Cloud sync is not set up yet. Run supabase/schema.sql in your Supabase SQL Editor, then sync again.';
  if (m.includes('401') || m.includes('403')) return 'Supabase rejected the API key — check SUPABASE_SERVICE_ROLE_KEY.';
  return 'Could not reach cloud database.';
}

module.exports = async function handler(req, res) {
  const cfg = env();
  if (!cfg.configured) return json(res, 503, { error: 'Cloud sync not configured' });

  const sess = getSession(req);
  if (!sess) return json(res, 401, { error: 'Not signed in' });

  const rowId = `user:${sess.u.toLowerCase()}`;

  if (req.method === 'GET') {
    try {
      const row = await sbGet(rowId);
      if (!row) return json(res, 200, { data: null, updatedAt: 0 });
      return json(res, 200, { data: row.data, updatedAt: Number(row.updated_at || row.data?.updatedAt || 0) });
    } catch (e) {
      console.error('data GET failed:', e.message);
      return json(res, 502, { error: hint(e) });
    }
  }

  if (req.method === 'PUT') {
    let body;
    try { body = await readBody(req, 4 * 1024 * 1024); }
    catch (e) { return json(res, e.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400, { error: 'Invalid data' }); }

    const data = body && typeof body === 'object' && body.data && typeof body.data === 'object' ? body.data : body;
    if (!data || !Array.isArray(data.courses) || !Array.isArray(data.items)) {
      return json(res, 400, { error: 'Invalid reviewer payload' });
    }

    const updatedAt = Number(data.updatedAt) || Date.now();
    try {
      await sbUpsert(rowId, data, updatedAt);
      return json(res, 200, { ok: true, updatedAt });
    } catch (e) {
      console.error('data PUT failed:', e.message);
      return json(res, 502, { error: hint(e) });
    }
  }

  res.setHeader('Allow', 'GET, PUT');
  return json(res, 405, { error: 'Method not allowed' });
};
