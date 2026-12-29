// The hosted site has no server: the host's tab runs the game and the TV's tab follows it.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { quiz } from './quiz.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const questions = () => Object.fromEntries(Object.entries(quiz()).map(([name, data]) => [name, typeof data === 'string' ? data : JSON.stringify(data)]));

// Just enough of a browser: storage that outlives a tab, and locks that end with one.
const kept = new Map();
let locks = [];
let timers = [];
const real = {};
before(() => {
  real.navigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  real.setInterval = globalThis.setInterval;
  globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) };
  globalThis.setInterval = (...args) => { const timer = real.setInterval(...args); timers.push(timer); return timer; };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      locks: {
        query: async () => ({ held: locks.map((name) => ({ name })) }),
        request(name, options, run = options) {
          if (options.ifAvailable && locks.includes(name)) return run(null);
          if (locks.includes(name)) return undefined;
          locks.push(name);
          return run({ name });
        },
      },
    },
  });
});
after(() => {
  timers.forEach(clearInterval);
  globalThis.setInterval = real.setInterval;
  Object.defineProperty(globalThis, 'navigator', real.navigator);
});

async function tab(role) {
  const { followHere } = await import('../public/js/solo.js');
  const { runHere } = await import('../public/js/solo-host.js');
  const screen = { view: null, up: null, why: null, refusals: [], heard: '' };
  const line = (role === 'host' ? runHere : followHere)({
    hello: () => ({ role, sound: false }),
    onView: (view) => { screen.view = view; screen.heard += JSON.stringify(view); },
    onRefused: (text) => screen.refusals.push(text),
    onLine: (up, why) => { screen.up = up; screen.why = why; },
  });
  screen.until = async (check) => {
    const end = Date.now() + 3000;
    while (!(screen.view && check(screen.view))) {
      if (Date.now() > end) throw new Error(`${role} never saw ${check}\n${JSON.stringify(screen.view)}`);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
    return screen.view;
  };
  screen.send = (type, extra = {}) => line.send({ type, rev: screen.view.rev, ...extra });
  screen.act = async (type, extra) => {
    const { rev } = screen.view;
    screen.send(type, extra);
    await screen.until((view) => view.rev > rev);
  };
  return screen;
}

test('the host\'s tab runs a whole question, the TV follows without the answer, and a refresh brings it back', async (t) => {
  const channels = [];
  const Channel = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class extends Channel { constructor(name) { super(name); channels.push(this); } };
  t.after(() => { channels.forEach((channel) => channel.close()); globalThis.BroadcastChannel = Channel; });

  const early = await tab('tv');
  await new Promise((resolve) => { setTimeout(resolve, 20); });
  assert.equal(early.up, false);
  assert.match(early.why, /host screen/);

  const host = await tab('host');
  await host.until((view) => !view.ready);
  host.send('questions', { files: questions() });
  await host.until((view) => view.ready && view.tvs === 1);
  assert.equal(host.view.hasPhones, false);

  await host.act('start');
  await host.act('open', { category: 'plain', points: 100 });
  await early.until((view) => view.clue?.prompt === 'Plain question 100');
  assert.equal(early.heard.includes('hidden'), false, 'no answer reaches the TV before the reveal');
  await host.act('buzz', { team: '2' });
  await host.act('right');
  await early.until((view) => view.teams[1].score === 100 && view.clue.answer);
  host.send('buzzers', { on: true });
  await host.until((view) => !view.buzzers);

  const second = await tab('host');
  assert.equal(second.up, false);
  assert.match(second.why, /already open/);

  // The tab closes, and a new one opens.
  channels[1].close();
  locks = locks.filter((name) => !name.endsWith(':host'));
  const again = await tab('host');
  await again.until((view) => view.ready && view.phase === 'clue');
  assert.equal(again.view.teams[1].score, 100);
  await again.act('undo', { entry: again.view.undo.id });
  assert.equal(again.view.teams[1].score, 0);
});

test('the pages find all their files from any folder of any website', () => {
  const missing = [];
  const seen = new Set();
  const visit = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    if (!existsSync(join(PUBLIC, path)) || !statSync(join(PUBLIC, path)).size) return void missing.push(path);
    if (!/\.(html|css|js)$/.test(path) || path.startsWith('vendor/')) return;
    const text = readFileSync(join(PUBLIC, path), 'utf8');
    const links = path.endsWith('.html') ? text.matchAll(/(?:href|src)="([^"#]+)"/g)
      : path.endsWith('.css') ? text.matchAll(/url\(([^)"'#][^)]*)\)/g)
        : text.matchAll(/(?:from|import\()\s*'([^']+)'/g);
    for (const [, link] of links) {
      if (link.startsWith('/')) missing.push(`${path} points at ${link}, which only works at the top of a site`);
      else visit(posix.normalize(posix.join(posix.dirname(path), link)));
    }
  };
  visit('index.html');
  assert.deepEqual(missing, []);
  assert.ok(seen.has('game/session.js') && seen.has('fonts/anek-latin.woff2'), 'it followed the links all the way');
});
