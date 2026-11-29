import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';

const root = resolve('.');
const base = '/lanapp-auth-pages/';
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (!url.pathname.startsWith(base)) { res.writeHead(404).end(); return; }
  let relative;
  try { relative = decodeURIComponent(url.pathname.slice(base.length)); }
  catch { res.writeHead(400).end(); return; }
  if (!relative || relative.endsWith('/')) relative += 'index.html';
  const path = resolve(root, relative);
  if (!path.startsWith(root + sep) || relative.split('/').some(part => part.startsWith('.')) || relative.startsWith('node_modules/')) {
    res.writeHead(404).end(); return;
  }
  try {
    const body = await readFile(path);
    res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end(); }
}).listen(4173, '127.0.0.1', () => console.log('Preview: http://127.0.0.1:4173/lanapp-auth-pages/login/'));
