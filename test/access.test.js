import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { setUp } from './helpers.js';

// To the server, a phone on the Wi-Fi differs from the laptop in the address it asked for.
const fromWifi = { headers: { Host: '192.168.1.50:2027' } };

test('the host screen opens on the laptop, and elsewhere only with the key', async (t) => {
  const world = await setUp(t);
  const laptop = await world.connect('host');
  assert.equal(laptop.view.role, 'host');
  assert.equal((await world.connect('host', fromWifi)).view, null);
  assert.equal((await world.connect('host', { ...fromWifi, key: 'guess' })).view, null);
  const key = world.app.session.hostKey;
  assert.equal((await world.connect('host', { ...fromWifi, key })).view.role, 'host');
});

test('a phone or TV cannot do the host\'s job', async (t) => {
  const world = await setUp(t);
  const host = await world.connect('host');
  await host.act('start');
  const phone = await world.connect('phone', { team: '1' });
  const tv = await world.connect('tv');
  for (const client of [phone, tv]) {
    client.send({ type: 'score', team: '1', points: 9999 });
    client.send({ type: 'open', category: 'plain', points: 100, rev: host.view.rev });
  }
  await phone.until((_, { refusals }) => refusals.length === 2);
  host.send({ type: 'mute', on: true });
  await tv.until((view) => view.muted);
  assert.equal(host.view.phase, 'board');
  assert.equal(host.view.teams[0].score, 0);
});

test('the questions, the saved game and the code are not served', async (t) => {
  const { app } = await setUp(t);
  const get = (path) => fetch(`http://127.0.0.1:${app.port}${path}`).then(({ status }) => status);
  for (const path of ['/content/questions.json', '/questions.json', '/data/game.json', '/server.js',
    '/..%2fcontent%2fquestions.json', '/%2e%2e/content/questions.json', '/..%5ccontent%5cquestions.json', '/%']) {
    assert.equal(await get(path), 404, path);
  }
  for (const page of ['/', '/tv', '/host']) assert.equal(await get(page), 200, page);
});

test('a page from another site cannot connect', async (t) => {
  const { app } = await setUp(t);
  const socket = new WebSocket(`ws://127.0.0.1:${app.port}/ws`, { origin: 'http://elsewhere.example' });
  await assert.rejects(new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  }));
});

test('the mute switch and the phone count reach the screens that show them', async (t) => {
  const world = await setUp(t);
  const host = await world.connect('host');
  const tv = await world.connect('tv');
  await world.connect('phone', { team: '2' });
  await world.connect('phone', { team: '2' });
  await tv.until((view) => view.teams[1].phones === 2);
  await host.until((view) => view.teams[1].phones === 2 && view.tvs === 1);
  tv.send({ type: 'sound', on: true });
  await host.until((view) => view.tvSound);
});
