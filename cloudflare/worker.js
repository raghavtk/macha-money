// The game on Cloudflare. The worker hands out the pages, and one Durable Object is the
// room that every screen connects to. It keeps the game and the questions in its own storage.

import { Refusal } from '../public/game/basics.js';
import { parseContent } from '../public/game/questions.js';
import { Lock, newJoinCode } from '../src/lock.js';
import { qrPath } from '../src/qr.js';
import { BEAT, Room } from '../src/room.js';

const LONGEST = { host: 1_000_000, other: 16_384 };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/ws') {
      const origin = request.headers.get('origin');
      if (request.headers.get('upgrade') !== 'websocket' || origin !== url.origin) return new Response('Not found', { status: 404 });
      return env.GAME.get(env.GAME.idFromName('party')).fetch(request);
    }
    if (url.pathname === '/js/mode.js') {
      return new Response('export const SERVER = true;\n', { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' } });
    }
    // Players get the shortest address.
    return env.ASSETS.fetch(url.pathname === '/' ? new URL('/phone', url) : request);
  },
};

export class Game {
  constructor({ storage: { kv } }, { HOST_CODE }) {
    this.kv = kv;
    this.origin = '';
    if (!kv.get('joinCode')) kv.put('joinCode', newJoinCode());
    const code = kv.get('joinCode');

    this.room = new Room({
      store: {
        load: () => (kv.get('game')?.version === 5 ? kv.get('game') : null),
        save: (state) => kv.put('game', state),
      },
      links: ({ hostKey }) => {
        const link = `${this.origin}/host#${hostKey}`;
        return { join: { url: this.origin, code, qr: qrPath(`${this.origin}/#${code}`), ip: null }, hostLink: { url: link, qr: qrPath(link), addresses: [] } };
      },
      refuse: (client, hello) => this.lock.refuse(hello, client.address),
      onQuestions: (files) => this.takeQuestions(files),
    });
    this.lock = new Lock({ hostCode: HOST_CODE?.trim(), hostKey: this.room.session.hostKey, joinCode: code });

    const files = kv.get('questions');
    if (files) this.room.session.setContent(parseContent(files));
  }

  fetch(request) {
    const { 0: theirs, 1: ours } = new WebSocketPair();
    ours.accept();
    this.open(ours, { address: request.headers.get('cf-connecting-ip'), origin: new URL(request.url).origin });
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /** Brings one screen into the room. */
  open(socket, { address, origin }) {
    this.origin = origin;
    const quietly = (act) => { try { act(); } catch { /* It has already hung up. */ } };
    const client = this.room.join({
      address,
      send: (text) => quietly(() => socket.send(text)),
      drop: () => quietly(() => socket.close(1011)),
    });
    const leave = () => {
      this.room.leave(client);
      quietly(() => socket.close());
      this.keepBeat();
    };
    socket.addEventListener('close', leave);
    socket.addEventListener('error', leave);
    socket.addEventListener('message', ({ data }) => {
      const longest = client.role === 'host' ? LONGEST.host : LONGEST.other;
      if (typeof data === 'string' && data.length <= longest) this.room.hear(client, data);
    });
    this.keepBeat();
  }

  /** With nobody connected there is no beat, so Cloudflare can put the room to sleep. */
  keepBeat() {
    if (this.room.clients.size === 0) {
      clearInterval(this.beat);
      this.beat = null;
    } else {
      this.beat ??= setInterval(() => { this.room.beat(); this.keepBeat(); }, BEAT);
    }
  }

  takeQuestions(given) {
    const files = Object.fromEntries(Object.entries(typeof given === 'object' && given ? given : {}).filter(([, text]) => typeof text === 'string'));
    if (!Object.keys(files).length) throw new Refusal('There are no question files in that folder.');
    const result = parseContent(files);
    this.room.session.setContent(result);
    if (result.ok) this.kv.put('questions', files);
  }
}
