// The game and everyone connected to it. The laptop and Cloudflare each carry the
// messages in their own way, and both hand them to a room.

import { Refusal } from '../public/game/basics.js';
import { Session } from '../public/game/session.js';
import { hostView, phoneView, tvView } from '../public/game/views.js';

export const BEAT = 3000;
const SILENT_BEATS = 3;

export class Room {
  /**
   * `links(session)` gives the addresses the screens show.
   * `refuse(client, hello)` gives a reason to keep a screen out, or nothing.
   * `onQuestions(files)` takes questions from the host screen, where that is how they arrive.
   */
  constructor({ store, links, refuse = () => null, onQuestions = null, log = console }) {
    Object.assign(this, { links, refuse, onQuestions, log });
    this.clients = new Set();
    this.session = new Session({ store, onChange: () => this.broadcast() });
  }

  // -------------------------------------------------------------- coming and going

  /** `send` takes text. `drop` hangs up. `nudge`, if given, asks a quiet screen for a sign of life. */
  join({ send, drop, nudge, ...about }) {
    const client = { ...about, send, drop, nudge, role: null, id: null, team: null, sound: false, quiet: 0 };
    this.clients.add(client);
    return client;
  }

  leave(client) {
    if (this.clients.delete(client) && client.role) this.broadcast();
  }

  /** Tells every screen the line is alive, and hangs up on the ones that have gone quiet. */
  beat() {
    for (const client of [...this.clients]) {
      client.quiet += 1;
      if (client.quiet > SILENT_BEATS) {
        client.drop();
        this.leave(client);
        continue;
      }
      client.nudge?.();
      this.tell(client, { type: 'beat' });
    }
  }

  // -------------------------------------------------------------- talking

  tell(client, message) {
    client.send(JSON.stringify(message));
  }

  broadcast() {
    const state = this.describe();
    for (const client of this.clients) if (client.role) this.tell(client, { type: 'view', view: viewFor(client, state) });
  }

  describe() {
    const phones = {};
    const tvs = [];
    for (const client of this.clients) {
      if (client.role === 'phone') phones[client.team ?? 'none'] = (phones[client.team ?? 'none'] ?? 0) + 1;
      if (client.role === 'tv') tvs.push(client);
    }
    return this.session.describe({
      phones,
      tvs: tvs.length,
      tvSound: tvs.some(({ sound }) => sound),
      picksQuestions: Boolean(this.onQuestions),
      ...this.links(this.session),
    });
  }

  // -------------------------------------------------------------- listening

  hear(client, text) {
    client.quiet = 0;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return;
    }
    if (typeof message !== 'object' || message === null) return;
    try {
      this.receive(client, message);
    } catch (error) {
      if (!(error instanceof Refusal)) this.log.error(error);
      this.tell(client, { type: 'refused', message: error instanceof Refusal ? error.message : 'That did not work. Try again.' });
    }
  }

  receive(client, message) {
    if (message.type === 'beat') return undefined;
    if (message.type === 'hello') return this.greet(client, message);
    if (client.role === 'host') {
      if (message.type === 'questions' && this.onQuestions) return this.onQuestions(message.files);
      return this.session.host(message);
    }
    if (client.role === 'phone') return this.session.phone(client, message);
    if (client.role === 'tv' && message.type === 'sound') {
      client.sound = Boolean(message.on);
      return this.broadcast();
    }
    return undefined;
  }

  greet(client, hello) {
    const role = ['host', 'tv'].includes(hello.role) ? hello.role : 'phone';
    const denied = this.refuse(client, { ...hello, role });
    if (denied) return this.tell(client, { type: 'denied', ...denied });
    client.role = role;
    client.id = String(hello.client ?? '').slice(0, 40) || null;
    client.team = this.session.game.teams.some(({ id }) => id === hello.team) ? hello.team : null;
    client.sound = Boolean(hello.sound);
    return this.broadcast();
  }
}

function viewFor(client, state) {
  if (client.role === 'host') return hostView(state);
  if (client.role === 'tv') return tvView(state);
  return phoneView(state, client);
}
