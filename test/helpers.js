// Runs the real server and talks to it the way the screens do. Tests look only
// at what a screen receives.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { startApp } from '../src/app.js';
import { quiz } from './quiz.js';

export async function setUp(t, content = quiz()) {
  const folder = mkdtempSync(join(tmpdir(), 'party-quiz-'));
  const questions = join(folder, 'content');
  mkdirSync(join(questions, 'categories'), { recursive: true });
  /** Saves files as { name: data }, where data is an object, or text to save as it is. */
  const write = (files) => {
    for (const [name, data] of Object.entries(files)) writeFileSync(join(questions, name), typeof data === 'string' ? data : JSON.stringify(data));
  };
  write(content);

  const log = { error() {}, warn() {} };
  const start = () => startApp({ port: 0, content: questions, data: join(folder, 'data'), log });
  const world = { app: await start(), clients: [], write };

  world.connect = async (role, options = {}) => {
    const client = await connect(world.app.port, role, options);
    world.clients.push(client);
    return client;
  };
  world.restart = async () => {
    await world.app.stop();
    world.app = await start();
  };
  t.after(async () => {
    for (const client of world.clients) client.socket.terminate();
    await world.app.stop();
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
  });
  return world;
}

export async function connect(port, role, { team, name = `${role}-${Math.random()}`, key, headers } = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers });
  const waiting = new Set();
  const client = { socket, view: null, heard: '', refusals: [], denied: false };

  socket.on('message', (raw) => {
    const message = JSON.parse(raw);
    client.heard += raw;
    if (message.type === 'view') client.view = message.view;
    if (message.type === 'refused') client.refusals.push(message.message);
    if (message.type === 'denied') client.denied = true;
    for (const check of [...waiting]) check();
  });
  client.send = (message) => socket.send(JSON.stringify(message));

  /** Resolves once `test` holds for what this screen has received. */
  client.until = (test, what = test.toString()) => new Promise((resolve, reject) => {
    const check = () => {
      if (!client.view && !client.denied) return;
      if (!test(client.view, client)) return;
      waiting.delete(check);
      clearTimeout(timer);
      resolve(client.view);
    };
    const timer = setTimeout(() => {
      waiting.delete(check);
      reject(new Error(`${role} never saw: ${what}\nLast view: ${JSON.stringify(client.view)}`));
    }, 4000);
    waiting.add(check);
    check();
  });

  await new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
  client.send({ type: 'hello', role, team, client: name, key });

  if (role === 'host') {
    await client.until((view, { denied }) => view || denied, 'the first view');
    /** Does something as the host, and waits until the game has moved on. */
    client.act = async (type, extra = {}) => {
      const { rev } = client.view;
      client.send({ type, rev, ...extra });
      return client.until((view) => view.rev > rev, `${type} to take effect (refused: ${client.refusals.at(-1)})`);
    };
    /** Opens a clue and, once it has been read out, the buzzers. */
    client.open = async (category, points) => {
      await client.act('open', { category, points });
      return client.act('openBuzzers');
    };
    client.undo = () => client.act('undo', { entry: client.view.undo.id });
  } else {
    await client.until(Boolean, 'the first view');
  }
  return client;
}

export const scores = (view) => Object.fromEntries(view.teams.map(({ id, score }) => [id, score]));

/** In a stakes question, marks every team (wrong unless said otherwise) and shows everything up to who won. */
export async function settleStakes(host, verdicts = {}) {
  for (const id of host.view.stakes.unmarked) await host.act('stakesMark', { team: id, verdict: verdicts[id] ?? 'wrong' });
  while (!host.view.stakes.settled) await host.act('stakesNext');
}

/** A host, a TV and one phone per team, with the first board open. */
export async function startedGame(t, { teams = 3, content } = {}) {
  const world = await setUp(t, content);
  const host = await world.connect('host');
  if (teams !== 3) {
    host.send({ type: 'teamCount', count: teams });
    await host.until((view) => view.teams.length === teams);
  }
  const tv = await world.connect('tv');
  const phones = {};
  for (const { id } of host.view.teams) phones[id] = await world.connect('phone', { team: id });
  await host.act('start');
  return { ...world, world, host, tv, phones };
}
