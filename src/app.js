// Serves the three screens and carries messages between them and the session.

import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import { WebSocketServer } from 'ws';
import { loadContent, stampOf } from './content.js';
import { Refusal } from './basics.js';
import { isLoopback, lanAddresses } from './net.js';
import { Session } from './session.js';
import { FileStore } from './store.js';
import { hostView, phoneView, tvView } from './views.js';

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
const BEAT = 3000;

export async function startApp({
  port = 2027,
  content = join(ROOT, 'content'),
  data = join(ROOT, 'data'),
  log = console,
} = {}) {
  const clients = new Set();
  let addresses = lanAddresses();
  let actualPort = port;

  const session = new Session({ store: new FileStore(data), onChange: () => broadcast() });

  // -------------------------------------------------------------- views

  const phonesByTeam = () => {
    const count = {};
    for (const { role, team } of clients) if (role === 'phone') count[team ?? 'none'] = (count[team ?? 'none'] ?? 0) + 1;
    return count;
  };

  const joinInfo = () => {
    const chosen = addresses.find(({ ip }) => ip === session.address) ?? addresses[0];
    if (!chosen) return { url: null, qr: null, ip: null };
    const url = `http://${chosen.ip}:${actualPort}`;
    return { url, qr: qrPath(url), ip: chosen.ip };
  };

  function describe() {
    const tvs = [...clients].filter(({ role }) => role === 'tv');
    const join = joinInfo();
    const hostUrl = join.url ? `${join.url}/host#${session.hostKey}` : null;
    return {
      content: session.content,
      problems: session.problems,
      warnings: session.warnings,
      notice: session.notice,
      game: session.game,
      history: session.history,
      drafts: session.drafts,
      muted: session.muted,
      buzzers: session.buzzers,
      cue: session.cue,
      rev: session.rev,
      now: Date.now(),
      phones: phonesByTeam(),
      join,
      tvs: tvs.length,
      tvSound: tvs.some(({ sound }) => sound),
      hostLink: hostUrl && { url: hostUrl, qr: qrPath(hostUrl), addresses },
    };
  }

  function viewFor(client, state) {
    if (client.role === 'host') return hostView(state);
    if (client.role === 'tv') return tvView(state);
    return phoneView(state, client);
  }

  function broadcast() {
    const state = describe();
    for (const client of clients) if (client.role) send(client, { type: 'view', view: viewFor(client, state) });
  }

  const send = (client, message) => {
    if (client.socket.readyState === 1) client.socket.send(JSON.stringify(message));
  };

  // -------------------------------------------------------------- files

  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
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
    const local = isLoopback(request.socket.remoteAddress) && isLocalName(request.headers.host);
    const client = { socket, role: null, id: null, team: null, sound: false, alive: true };
    clients.add(client);
    socket.on('pong', () => { client.alive = true; });
    socket.on('error', () => {});
    socket.on('close', () => {
      clients.delete(client);
      if (client.role) broadcast();
    });
    socket.on('message', (raw) => {
      client.alive = true;
      let message;
      try {
        message = JSON.parse(raw);
      } catch {
        return;
      }
      if (typeof message !== 'object' || message === null) return;
      try {
        receive(client, message, local);
      } catch (error) {
        if (!(error instanceof Refusal)) log.error(error);
        send(client, { type: 'refused', message: error instanceof Refusal ? error.message : 'That did not work. Try again.' });
      }
    });
  });

  function receive(client, message, local) {
    if (message.type === 'hello') {
      if (message.role === 'host' && !local && message.key !== session.hostKey) {
        return send(client, { type: 'denied' });
      }
      client.role = ['host', 'tv'].includes(message.role) ? message.role : 'phone';
      client.id = String(message.client ?? '').slice(0, 40) || null;
      client.team = session.game.teams.some(({ id }) => id === message.team) ? message.team : null;
      client.sound = Boolean(message.sound);
      return broadcast();
    }
    if (client.role === 'host') return session.host(message);
    if (client.role === 'phone') return session.phone(client, message);
    if (client.role === 'tv' && message.type === 'sound') {
      client.sound = Boolean(message.on);
      return broadcast();
    }
    return undefined;
  }

  // -------------------------------------------------------------- upkeep

  const beat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        client.socket.terminate();
        continue;
      }
      client.alive = false;
      client.socket.ping();
      send(client, { type: 'beat' });
    }
    const latest = lanAddresses();
    if (JSON.stringify(latest) !== JSON.stringify(addresses)) {
      addresses = latest;
      broadcast();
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
  broadcast();

  return {
    port: actualPort,
    session,
    links: () => ({ tv: `http://localhost:${actualPort}/tv`, host: `http://localhost:${actualPort}/host`, phones: joinInfo().url }),
    async stop() {
      clearInterval(beat);
      clearInterval(watch);
      session.stop();
      for (const { socket } of clients) socket.terminate();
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

/** A QR code as one SVG path on a grid of modules, so the page can style it. */
const qrCache = new Map();
function qrPath(text) {
  if (!qrCache.has(text)) {
    const code = qrcode(0, 'M');
    code.addData(text);
    code.make();
    const size = code.getModuleCount();
    let path = '';
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (code.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    qrCache.set(text, { size, path });
  }
  return qrCache.get(text);
}
