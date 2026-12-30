// The game without a server. The host's tab runs it, keeps it in this browser, and
// passes each view on to the TV tab. Both tabs have to be in the same browser. Phones
// cannot join, so whoever was first is marked with keys 1 to 4.

import { Refusal } from '../game/basics.js';
import { parseContent } from '../game/questions.js';
import { Session } from '../game/session.js';
import { hostView, tvView } from '../game/views.js';
import { CHANNEL, HOST_LOCK, TV_LOCK } from './solo.js';

const GAME = 'macha-money:game';
const QUESTIONS = 'macha-money:questions';
const NOWHERE = { url: null, qr: null, ip: null };

export function runHere({ onView, onRefused, onLine }) {
  const channel = new BroadcastChannel(CHANNEL);
  const loud = new Set();
  let tvs = [];
  let session = null;

  const store = {
    notice: null,
    failing: false,
    load() {
      try {
        const saved = JSON.parse(localStorage.getItem(GAME));
        if (saved === null || (saved.version === 5 && saved.game)) return saved;
      } catch { /* Not something this version can read. */ }
      this.notice = 'The saved game could not be read, so this is a new one.';
      return null;
    },
    save(state) {
      try {
        localStorage.setItem(GAME, JSON.stringify(state));
        this.failing = false;
      } catch {
        if (!this.failing) onRefused('This browser cannot save the game. Do not refresh this page.');
        this.failing = true;
      }
    },
  };

  // What a screen gets is a copy, the same as if it had come over a wire.
  const copy = (value) => JSON.parse(JSON.stringify(value));

  function share() {
    if (!session) return;
    const state = session.describe({ phones: {}, join: NOWHERE, tvs: tvs.length, tvSound: tvs.some((id) => loud.has(id)), hostLink: null, picksQuestions: true });
    channel.postMessage({ to: 'tv', view: copy(tvView(state)) });
    onView(copy(hostView(state)));
  }

  function load(files) {
    const result = parseContent(files);
    session.setContent(result);
    if (!result.ok) return;
    try {
      localStorage.setItem(QUESTIONS, JSON.stringify(files));
    } catch {
      onRefused('This browser cannot keep the questions. Choose them again if you refresh this page.');
    }
  }

  channel.onmessage = ({ data }) => {
    if (data.to !== 'host') return;
    if (data.type === 'sound' || data.type === 'hello') loud[data.sound ? 'add' : 'delete'](data.id);
    countTvs().then(share);
  };

  // An open TV tab holds a lock, and the browser lets go of it even if the tab crashes.
  async function countTvs() {
    const { held } = await navigator.locks.query();
    const now = held.filter(({ name }) => name.startsWith(TV_LOCK)).map(({ name }) => name.slice(TV_LOCK.length));
    const changed = now.join() !== tvs.join();
    tvs = now;
    return changed;
  }

  function begin() {
    session = new Session({ store, hasPhones: false, onChange: share });
    let files = null;
    try {
      files = JSON.parse(localStorage.getItem(QUESTIONS));
    } catch { /* They will be asked for again. */ }
    if (files) load(files);
    onLine(true);
    countTvs().then(share);
    setInterval(() => countTvs().then((changed) => changed && share()), 1500);
  }

  // Two host tabs would be two games with one name, so the second waits for the first to close.
  navigator.locks.request(HOST_LOCK, { ifAvailable: true }, (lock) => {
    if (lock) return hold();
    onLine(false, 'The host screen is already open in another tab. Use that one, or close it to carry on here.');
    navigator.locks.request(HOST_LOCK, hold);
    return undefined;
  });
  function hold() {
    begin();
    return new Promise(() => {});
  }

  return {
    send(message) {
      if (!session) return false;
      queueMicrotask(() => {
        try {
          if (message.type === 'questions') load(message.files);
          else session.host(message);
        } catch (error) {
          if (!(error instanceof Refusal)) console.error(error);
          onRefused(error instanceof Refusal ? error.message : 'That did not work. Try again.');
        }
      });
      return true;
    },
  };
}
