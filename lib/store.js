// Storage adapter for tournaments.
//
// Each tournament is its OWN blob: t/<id>.json. There is NO mutable index blob
// — the list is derived from the tournament blobs themselves, so a deleted
// tournament simply disappears and a created one appears (no stale index to get
// stuck under Vercel Blob's eventual consistency). Saving a tournament
// overwrites only its own blob and never touches another's.
//
// Production (Vercel): Vercel Blob (OIDC when the store is connected).
// Local dev / tests: the same files under .data/t/.

import { promises as fs } from 'node:fs';
import path from 'node:path';

const BLOB_PREFIX = 'kundo/t/';
const LOCAL_DIR = process.env.KUNDO_DATA_DIR || '.data';
const localTDir = () => path.join(process.cwd(), LOCAL_DIR, 't');
const tFile = (id) => path.join(localTDir(), `${id}.json`);

// Use Vercel Blob when a static token is present, or the store is connected via
// OIDC (BLOB_STORE_ID) and we're on Vercel (token injected at runtime).
// Locally (plain `node`) neither holds, so we fall back to local files.
function useBlob() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return true;
  if (process.env.BLOB_STORE_ID && (process.env.VERCEL || process.env.VERCEL_OIDC_TOKEN)) return true;
  return false;
}

function summary(t) {
  return t && { id: t.id, name: t.name, discipline: t.discipline, createdAt: t.createdAt };
}

// ---- Vercel Blob backend ---------------------------------------------------

async function blobGet(id) {
  const { get } = await import('@vercel/blob');
  // useCache:false -> read the latest from origin (the public CDN URL is stale).
  const res = await get(`${BLOB_PREFIX}${id}.json`, { access: 'public', useCache: false });
  if (!res || res.statusCode !== 200 || !res.stream) return null;
  return new Response(res.stream).json();
}

async function blobPut(t) {
  const { put } = await import('@vercel/blob');
  await put(`${BLOB_PREFIX}${t.id}.json`, JSON.stringify(t), {
    access: 'public',
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  });
}

async function blobDel(id) {
  const { del } = await import('@vercel/blob');
  await del(`${BLOB_PREFIX}${id}.json`);
}

async function blobList() {
  const { list } = await import('@vercel/blob');
  const out = [];
  let cursor;
  do {
    const page = await list({ prefix: BLOB_PREFIX, cursor, limit: 1000 });
    out.push(...page.blobs);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const ids = out
    .map(b => b.pathname.slice(BLOB_PREFIX.length).replace(/\.json$/, ''))
    .filter(Boolean);
  const tournaments = await Promise.all(ids.map(id => blobGet(id).catch(() => null)));
  return tournaments.map(summary).filter(Boolean);
}

// ---- Local file backend ----------------------------------------------------

async function fileGet(id) {
  try {
    return JSON.parse(await fs.readFile(tFile(id), 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

async function filePut(t) {
  await fs.mkdir(localTDir(), { recursive: true });
  await fs.writeFile(tFile(t.id), JSON.stringify(t, null, 2), 'utf8');
}

async function fileDel(id) {
  try {
    await fs.unlink(tFile(id));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

async function fileList() {
  let names;
  try {
    names = await fs.readdir(localTDir());
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const ids = names.filter(n => n.endsWith('.json')).map(n => n.replace(/\.json$/, ''));
  const tournaments = await Promise.all(ids.map(fileGet));
  return tournaments.map(summary).filter(Boolean);
}

// ---- Public API ------------------------------------------------------------

export async function listTournaments() {
  const list = useBlob() ? await blobList() : await fileList();
  return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function getTournament(id) {
  return useBlob() ? blobGet(id) : fileGet(id);
}

export async function putTournament(t) {
  if (useBlob()) await blobPut(t); else await filePut(t);
  return t;
}

export async function deleteTournament(id) {
  const existed = Boolean(await getTournament(id));
  if (useBlob()) await blobDel(id); else await fileDel(id);
  return existed;
}

export function storageKind() {
  return useBlob() ? 'vercel-blob' : 'local-file';
}
