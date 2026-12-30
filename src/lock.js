// Who may come in when the game is on the internet, where anyone can find the page.
// The host and TV screens need the host code. A phone needs the code on the TV, which
// is inside the QR code, so nobody at the party has to type it.

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const SHORTEST_HOST_CODE = 8;
const WAIT = 60_000;
// Phones on one Wi-Fi share an address, so a few typing mistakes must not lock out the room.
const TRIES = { host: 8, join: 40 };
const WRONG = { host: 'That is not the host code.', join: 'That is not the code on the TV.' };

export const newJoinCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (byte) => LETTERS[byte % LETTERS.length]).join('');

export class Lock {
  constructor({ hostCode = '', hostKey, joinCode, clock = Date.now }) {
    this.hostKeys = hostCode.length >= SHORTEST_HOST_CODE ? [hostKey, hostCode] : [hostKey];
    this.joinCode = joinCode;
    this.clock = clock;
    this.misses = new Map();
  }

  /** Null if the screen may come in. Otherwise which code to ask for, and why the last one failed. */
  refuse({ role, key, code }, address) {
    const ask = role === 'phone' ? 'join' : 'host';
    const given = String((ask === 'join' ? code : key) ?? '').trim();
    const slot = `${ask} ${address}`;
    const misses = this.missesFrom(slot);
    if (misses >= TRIES[ask]) return { ask, message: 'Too many wrong codes. Wait a minute, then try again.' };
    if (ask === 'join' ? given.toUpperCase() === this.joinCode : this.hostKeys.includes(given)) return null;
    if (ask === 'host' && this.hostKeys.length === 1) {
      return { ask, message: `There is no host code yet. In Cloudflare, add a secret called HOST_CODE with ${SHORTEST_HOST_CODE} or more characters.` };
    }
    if (!given) return { ask };
    this.misses.set(slot, { count: misses + 1, until: this.clock() + WAIT });
    return { ask, message: WRONG[ask] };
  }

  missesFrom(slot) {
    for (const [other, { until }] of this.misses) if (until <= this.clock()) this.misses.delete(other);
    return this.misses.get(slot)?.count ?? 0;
  }
}
