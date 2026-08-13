/**
 * Zero-dependency server: static files for the game, plus the two-player room
 * relay under /api. ES modules do not load over file://, so the game needs to
 * be served — `npm start`, then open the printed address.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { handleApi, startRoomReaper } from './server/rooms.mjs';

const ROOT = resolve(import.meta.dirname);
const PORT = Number(process.env.PORT) || 5173;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

export const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (await handleApi(request, response, url)) return;

  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const filePath = join(ROOT, normalize(decodeURIComponent(requested)));

  if (!filePath.startsWith(ROOT)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  try {
    const body = await readFile(filePath);
    response.writeHead(200, {
      'content-type': TYPES[extname(filePath)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
    response.end(body);
  } catch {
    response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

// Only listen when run directly, so tests can import the server and pick a port.
if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  startRoomReaper();
  server.listen(PORT, () => {
    console.log(`Budget Siege → http://localhost:${PORT}`);
    console.log(`Shape logging → http://localhost:${PORT}/?debug=1`);
    console.log('Online play  → open the same address on both machines');
    for (const address of localAddresses()) {
      console.log(`               http://${address}:${PORT} (same network)`);
    }
  });
}

function localAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((entry) => entry && entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
}
