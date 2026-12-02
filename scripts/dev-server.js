// Local dev server: serves the static frontend and routes /api/* to the same
// handler Vercel uses. Lets us run and Playwright-test the full app without the
// Vercel CLI. Storage falls back to a local file when BLOB_READ_WRITE_TOKEN is
// not set (see lib/store.js).

import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import apiHandler from '../api/index.js';
import { storageKind } from '../lib/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
    return apiHandler(req, res);
  }

  // Static files.
  let pathname = url.pathname;
  if (pathname === '/') pathname = '/index.html';
  const filePath = path.normalize(path.join(ROOT, pathname));
  if (!filePath.startsWith(ROOT)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }

  try {
    const content = await fs.readFile(filePath);
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(content);
  } catch {
    // Fall back to index.html so client-side routing still works.
    try {
      const html = await fs.readFile(path.join(ROOT, 'index.html'));
      res.statusCode = 200;
      res.setHeader('Content-Type', MIME['.html']);
      res.end(html);
    } catch {
      res.statusCode = 404;
      res.end('Not found');
    }
  }
});

server.listen(PORT, () => {
  console.log(`Dev server running at http://localhost:${PORT} (storage: ${storageKind()})`);
});
