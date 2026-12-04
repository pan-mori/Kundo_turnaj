// Generic JSON-document API for tournaments.
//
// Routes (all under /api, see vercel.json rewrite):
//   GET    /api/tournaments        -> list summaries [{id,name,discipline,createdAt}]
//   POST   /api/tournaments        -> create (body = full tournament object)
//   GET    /api/tournaments/:id    -> full tournament object
//   PUT    /api/tournaments/:id    -> replace stored tournament object
//   DELETE /api/tournaments/:id    -> remove
//   GET    /api/health             -> { ok, storage }
//
// The client builds the full tournament object (groups, bracket, players); the
// server just persists it. This keeps the backend tiny and generic.

import { listTournaments, getTournament, putTournament, deleteTournament, storageKind } from '../lib/store.js';

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const parts = url.pathname.replace(/^\/+|\/+$/g, '').split('/'); // e.g. ["api","tournaments","abc"]

    // Drop leading "api" segment.
    if (parts[0] === 'api') parts.shift();

    const [resource, id] = parts;

    if (resource === 'health') {
      return json(res, 200, { ok: true, storage: storageKind() });
    }

    if (resource !== 'tournaments') {
      return json(res, 404, { error: 'Not found' });
    }

    // Collection: /api/tournaments
    if (!id) {
      if (req.method === 'GET') {
        return json(res, 200, await listTournaments());
      }
      if (req.method === 'POST') {
        const auth = writeAuth(req);
        if (!auth.ok) return json(res, auth.status, { error: auth.error });
        const t = sanitize(await readBody(req));
        if (!t) return json(res, 400, { error: 'Invalid tournament payload' });
        await putTournament(t);
        return json(res, 201, t);
      }
      return methodNotAllowed(res, ['GET', 'POST']);
    }

    // Item: /api/tournaments/:id
    if (req.method === 'GET') {
      const t = await getTournament(id);
      if (!t) return json(res, 404, { error: 'Tournament not found' });
      return json(res, 200, t);
    }
    if (req.method === 'PUT') {
      const auth = writeAuth(req);
      if (!auth.ok) return json(res, auth.status, { error: auth.error });
      const t = sanitize(await readBody(req));
      if (!t) return json(res, 400, { error: 'Invalid tournament payload' });
      t.id = id; // URL is the source of truth for the id
      await putTournament(t);
      return json(res, 200, t);
    }
    if (req.method === 'DELETE') {
      const auth = writeAuth(req);
      if (!auth.ok) return json(res, auth.status, { error: auth.error });
      const existed = await deleteTournament(id);
      if (!existed) return json(res, 404, { error: 'Tournament not found' });
      return json(res, 200, { ok: true });
    }
    return methodNotAllowed(res, ['GET', 'PUT', 'DELETE']);
  } catch (err) {
    console.error('[api] error', err);
    return json(res, 500, { error: 'Internal error', detail: String(err && err.message || err) });
  }
}

// ---- Helpers ---------------------------------------------------------------

// Any write (create / edit / delete) requires the KUNDO_DELETE_PASSWORD
// password, sent as the x-kundo-password header. Reads (GET) stay open, so
// visitors see everything read-only. If the password is NOT configured:
// refuse on Vercel (so production is never openly writable), but allow locally
// for dev/tests.
function writeAuth(req) {
  const expected = process.env.KUNDO_DELETE_PASSWORD;
  if (expected) {
    const got = req.headers['x-kundo-password'] || '';
    return got === expected ? { ok: true } : { ok: false, status: 403, error: 'Špatné heslo' };
  }
  if (process.env.VERCEL) {
    return { ok: false, status: 503, error: 'Úpravy nejsou nakonfigurované (chybí KUNDO_DELETE_PASSWORD).' };
  }
  return { ok: true };
}

function sanitize(body) {
  if (!body || typeof body !== 'object') return null;
  if (typeof body.name !== 'string' || !body.name.trim()) return null;
  const discipline = body.discipline === 'puklir' ? 'puklir' : 'mec';
  return {
    id: typeof body.id === 'string' && body.id ? body.id : genId(),
    name: body.name.trim().slice(0, 120),
    discipline,
    createdAt: body.createdAt || new Date().toISOString(),
    players: Array.isArray(body.players) ? body.players : [],
    groups: Array.isArray(body.groups) ? body.groups : [],
    bracket: body.bracket && typeof body.bracket === 'object' ? body.bracket : { rounds: [] },
    winner: body.winner ?? null,
  };
}

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function json(res, status, payload) {
  const text = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

function methodNotAllowed(res, allowed) {
  res.setHeader('Allow', allowed.join(', '));
  return json(res, 405, { error: 'Method not allowed' });
}

async function readBody(req) {
  // Vercel may pre-parse JSON into req.body; our dev server does not.
  if (req.body != null) {
    if (typeof req.body === 'string') {
      try { return JSON.parse(req.body); } catch { return null; }
    }
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return null;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return null;
  }
}
