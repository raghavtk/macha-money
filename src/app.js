// The laptop server. It serves the three screens and carries their messages to the room.

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadContent, stampOf } from './content.js';
import { isLoopback, lanAddresses } from './net.js';
import { qrPath } from './qr.js';
import { BEAT, Room } from './room.js';
import { FileStore } from './store.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');
const PAGES = { '/': 'phone.html', '/tv': 'tv.html', '/host': 'host.html' };
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

export async function startApp({
  port = 2027,
  content = join(ROOT, 'content'),
  data = join(ROOT, 'data'),
  log = console,
} = {}) {
  let addresses = lanAddresses();
  let actualPort = port;

  const joinInfo = ({ address }) => {
    const chosen = addresses.find(({ ip }) => ip === address) ?? addresses[0];
    if (!chosen) return { url: null, qr: null, ip: null };
    const url = `http://${chosen.ip}:${actualPort}`;
    return { url, qr: qrPath(url), ip: chosen.ip };
  };

  const room = new Room({
    store: new FileStore(data),
    log,
    links(session) {
      const join = joinInfo(session);
      const url = join.url && `${join.url}/host#${session.hostKey}`;
      return { join, hostLink: url && { url, qr: qrPath(url), addresses } };
    },
    // On the laptop itself the host needs no key. Anywhere else, the key is in the code under More.
    refuse: (client, { role, key }) => (role === 'host' && !client.local && key !== room.session.hostKey ? {} : null),
  });
  const { session } = room;

  // -------------------------------------------------------------- files

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    if (pathname === '/js/mode.js') {
      response.writeHead(200, { 'content-type': TYPES['.js'], 'cache-control': 'no-cache' });
      return response.end('export const SERVER = true;\n');
    }
    const name = PAGES[pathname] ?? decodePath(pathname);
    const file = name && normalize(join(PUBLIC, name));
    const allowed = file?.startsWith(PUBLIC + sep) && TYPES[extname(file)];
    let size;
    try {
      size = allowed && statSync(file).size;
    } catch {
      size = undefined;
    }
    if (request.method !== 'GET' || !size) {
      response.writeHead(404, { 'content-type': 'text/plain' });
      return response.end('Not found');
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)],
      'content-length': size,
      'cache-control': extname(file) === '.woff2' ? 'public, max-age=86400' : 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    return createReadStream(file).pipe(response);
  });

  // -------------------------------------------------------------- sockets

  const sockets = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
    // A web page from somewhere else must not be able to talk to the game.
    verifyClient: ({ origin, req }) => !origin || sameHost(origin, req.headers.host),
  });

  sockets.on('connection', (socket, request) => {
    const client = room.join({
      local: isLoopback(request.socket.remoteAddress) && isLocalName(request.headers.host),
      send: (text) => socket.readyState === 1 && socket.send(text),
      drop: () => socket.terminate(),
      nudge: () => socket.ping(),
    });
    socket.on('pong', () => { client.quiet = 0; });
    socket.on('error', () => {});
    socket.on('close', () => room.leave(client));
    socket.on('message', (text) => room.hear(client, text));
  });

  // -------------------------------------------------------------- upkeep

  const beat = setInterval(() => {
    room.beat();
    const latest = lanAddresses();
    if (JSON.stringify(latest) !== JSON.stringify(addresses)) {
      addresses = latest;
      room.broadcast();
    }
  }, BEAT);

  const readQuestions = () => {
    const result = loadContent(content);
    session.setContent(result);
    if (!result.ok) {
      log.error(`\nThere is a problem in ${content}:`);
      for (const problem of result.problems) log.error(`  - ${problem}`);
      log.error(session.content ? 'The game carries on with the last good version.\n' : 'Fix it and save. The game picks it up by itself.\n');
    }
    for (const warning of result.warnings) log.warn(`Check this: ${warning}`);
  };
  let stamp = stampOf(content);
  readQuestions();
  const watch = setInterval(() => {
    const latest = stampOf(content);
    if (latest === stamp) return;
    stamp = latest;
    readQuestions();
  }, 700);

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', resolve);
  });
  actualPort = server.address().port;
  room.broadcast();

  return {
    port: actualPort,
    session,
    links: () => ({ tv: `http://localhost:${actualPort}/tv`, host: `http://localhost:${actualPort}/host`, phones: joinInfo(session).url }),
    async stop() {
      clearInterval(beat);
      clearInterval(watch);
      session.stop();
      for (const client of room.clients) client.drop();
      sockets.close();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function decodePath(pathname) {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

function sameHost(origin, host) {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const isLocalName = (host = '') => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host);
