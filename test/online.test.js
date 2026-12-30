// The game as Cloudflare runs it: the same room, behind a lock, with its own storage.
// Cloudflare itself is stood in for by a store and by sockets that only pass messages.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../cloudflare/worker.js';
import { quiz } from './quiz.js';

const HOST_CODE = 'majestic-stand-42';
const files = Object.fromEntries(Object.entries(quiz()).map(([name, data]) => [name, typeof data === 'string' ? data : JSON.stringify(data)]));

function setUp(t, env = { HOST_CODE }) {
  const kept = new Map();
  const kv = { get: (key) => structuredClone(kept.get(key)), put: (key, value) => kept.set(key, structuredClone(value)) };
  const world = { screens: [] };
  const wake = () => new Game({ storage: { kv } }, env);
  world.game = wake();
  world.connect = (role, hello = {}, address = '1.1.1.1') => {
    const listeners = {};
    const screen = { view: null, denied: null, refused: null, heard: '', open: true };
    const socket = {
      addEventListener: (type, listener) => { listeners[type] = listener; },
      send(text) {
        const message = JSON.parse(text);
        screen.heard += text;
        if (message.type === 'view') screen.view = message.view;
        if (message.type === 'denied') screen.denied = message;
        if (message.type === 'refused') screen.refused = message.message;
      },
      close() { screen.open = false; },
    };
    world.game.open(socket, { address, origin: 'https://quiz.example' });
    screen.send = (message) => listeners.message({ data: JSON.stringify(message) });
    screen.act = (type, extra) => screen.send({ type, rev: screen.view.rev, ...extra });
    screen.leave = () => listeners.close();
    screen.send({ type: 'hello', role, client: role, ...hello });
    world.screens.push(screen);
    return screen;
  };
  const sleep = () => {
    for (const screen of world.screens.splice(0)) screen.leave();
    world.game.room.session.stop();
  };
  /** Cloudflare can stop a room at any time and start it again from what it kept. */
  world.restart = () => { sleep(); world.game = wake(); };
  t.after(sleep);
  return world;
}

const ready = (t) => {
  const world = setUp(t);
  const host = world.connect('host', { key: HOST_CODE });
  host.send({ type: 'questions', files });
  return { ...world, world, host, code: host.view.join.code };
};

test('the host and TV screens open only with the host code', (t) => {
  const { connect } = setUp(t);
  for (const role of ['host', 'tv']) {
    for (const key of [undefined, '', 'guess']) {
      const stranger = connect(role, { key });
      assert.equal(stranger.denied.ask, 'host');
      assert.equal(stranger.view, null);
      stranger.send({ type: 'start' });
      stranger.send({ type: 'questions', files });
      assert.equal(stranger.view, null);
    }
    assert.equal(connect(role, { key: HOST_CODE }).view.role, role);
  }
});

test('until a proper host code is set, nobody can open the host screen', (t) => {
  for (const code of [undefined, '', 'short']) {
    const { connect } = setUp(t, { HOST_CODE: code });
    const { view, denied } = connect('host', { key: code });
    assert.equal(view, null);
    assert.match(denied.message, /HOST_CODE/);
  }
});

test('a phone gets in with the code on the TV, in capitals or not', (t) => {
  const { connect, code } = ready(t);
  const tv = connect('tv', { key: HOST_CODE });
  assert.equal(tv.view.join.code, code);
  assert.equal(connect('phone').denied.ask, 'join');
  assert.equal(connect('phone', { code: 'ZZZZZ' }).view, null);
  assert.equal(connect('phone', { code }).view.role, 'phone');
  assert.equal(connect('phone', { code: ` ${code.toLowerCase()} ` }).view.role, 'phone');
});

test('the code to host from a phone works, and only the host screen has it', (t) => {
  const { connect, host, code } = ready(t);
  const key = host.view.hostLink.url.split('#')[1];
  assert.equal(connect('host', { key }).view.role, 'host');
  const [tv, phone] = [connect('tv', { key: HOST_CODE }), connect('phone', { code })];
  host.act('start');
  for (const screen of [tv, phone]) for (const secret of [key, HOST_CODE]) assert.ok(!screen.heard.includes(secret));
  assert.ok(!phone.heard.includes(code));
});

test('guessing the host code gets slower, without locking out anyone else', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1e12 });
  const { connect, code } = ready(t);
  for (let i = 0; i < 20; i += 1) connect('host', { key: `guess ${i}` }, '6.6.6.6');
  assert.equal(connect('host', { key: HOST_CODE }, '6.6.6.6').view, null);
  assert.equal(connect('phone', { code }, '6.6.6.6').view.role, 'phone');
  assert.equal(connect('host', { key: HOST_CODE }, '2.2.2.2').view.role, 'host');
  t.mock.timers.tick(61_000);
  assert.equal(connect('host', { key: HOST_CODE }, '6.6.6.6').view.role, 'host');
});

test('only the host can bring the questions, and bad ones do not replace good ones', (t) => {
  const { connect, host, code } = ready(t);
  assert.equal(host.view.ready, true);
  for (const screen of [connect('tv', { key: HOST_CODE }), connect('phone', { code })]) {
    screen.send({ type: 'questions', files: { 'show.json': '{' } });
    assert.deepEqual(host.view.problems, []);
  }
  host.send({ type: 'questions', files: { 'show.json': '{' } });
  assert.ok(host.view.problems.length > 0);
  assert.equal(host.view.ready, true);
  host.send({ type: 'questions', files: 'nonsense' });
  assert.match(host.refused, /no question files/);
});

test('a whole buzz works, and the room comes back as it was after a restart', (t) => {
  const { world, connect, host, code } = ready(t);
  const phones = ['1', '2'].map((team) => connect('phone', { code, team, client: team }));
  host.act('start');
  const [column] = host.view.board.columns;
  host.act('open', { category: column.id, points: column.slots[0].points });
  for (const phone of phones) assert.equal(phone.view.state, 'hold');
  host.act('openBuzzers');
  const { round } = phones[1].view;
  phones[1].send({ type: 'buzz', round });
  phones[0].send({ type: 'buzz', round });
  assert.equal(host.view.clue.buzz, '2');
  assert.equal(phones[1].view.state, 'you');

  const before = host.view;
  world.restart();
  const back = world.connect('host', { key: HOST_CODE }).view;
  assert.deepEqual([back.clue, back.teams.map(({ score }) => score), back.undo, back.join.code], [before.clue, before.teams.map(({ score }) => score), before.undo, code]);
  assert.equal(world.connect('phone', { code, team: '2', client: '2' }).view.state, 'you');
});

test('a phone that goes silent is dropped, and one that answers stays', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const { connect, host, code } = ready(t);
  const [silent, awake] = ['1', '2'].map((team) => connect('phone', { code, team, client: team }));
  for (let i = 0; i < 6; i += 1) {
    t.mock.timers.tick(3000);
    for (const screen of [host, awake]) screen.send({ type: 'beat' });
  }
  assert.equal(silent.open, false);
  assert.equal(awake.open, true);
  assert.deepEqual(host.view.teams.map(({ phones }) => phones).slice(0, 2), [0, 1]);
});
