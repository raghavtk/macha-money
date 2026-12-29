import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, startedGame } from './helpers.js';
import { quiz } from './quiz.js';

/** A game at the rapid fire round, with team 2 in last place. */
async function atRapidFire(t, options) {
  const game = await startedGame(t, options);
  const { host } = game;
  for (const [team, points] of [['1', 500], ['2', -100], ['3', 300]]) await host.act('score', { team, points });
  await host.act('round', { to: 'rapid' });
  host.mark = (question, mark) => host.act('rapidMark', { turn: host.view.rapid.turn.id, question, mark });
  return game;
}

const secondsLeft = ({ now, rapid }) => (rapid.turn.timer.endsAt - now) / 1000;

test('the lowest score picks first, and only the team playing scores', async (t) => {
  const { host, tv, phones } = await atRapidFire(t);
  await phones[2].until((view) => view.state === 'rapidPick');
  assert.equal(phones[1].view.state, 'wait');

  await host.act('rapidOpen', { set: 'y' });
  await phones[2].until((view) => view.state === 'rapidReady');
  await host.act('rapidGo');
  await phones[2].until((view) => view.state === 'rapidGo');
  await tv.until((view) => view.rapid.turn.prompt === 'Quick y1');

  await host.mark(0, 'right');
  await tv.until((view) => view.rapid.turn.prompt === 'Quick y2');
  await host.mark(1, 'pass');
  await host.mark(2, 'right');
  assert.equal(host.view.rapid.turn.step, 'over', 'the turn ends with the last question');
  assert.deepEqual(scores(host.view), { 1: 500, 2: 100, 3: 300 }, 'nothing is deducted for a pass');

  await host.act('rapidClose');
  await tv.until((view) => !view.rapid.turn);
  assert.deepEqual(tv.view.rapid.envelopes[1], { letter: 'B', title: 'Envelope y', team: '2', right: 2 });
  await phones[3].until((view) => view.state === 'rapidPick');
  assert.equal(host.view.rapid.next, '3');
});

test('right adds points, wrong and pass cost nothing, and every screen can tell the three apart', async (t) => {
  const { host, tv, phones } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  await host.mark(0, 'wrong');
  await host.mark(1, 'pass');
  assert.equal(scores(host.view)[2], -100, 'neither one moves the score');
  await host.mark(2, 'right');
  assert.equal(scores(host.view)[2], 0);

  await tv.until((view) => view.rapid.turn.step === 'over');
  assert.deepEqual(tv.view.rapid.turn.marks, ['wrong', 'pass', 'right']);
  assert.equal(tv.view.rapid.turn.points, 100);
  assert.equal(phones[2].heard.includes('hidden'), false);

  await host.mark(1, 'right');
  assert.equal(scores(host.view)[2], 100, 'a pass can be corrected to right');
  await host.undo();
  assert.equal(scores(host.view)[2], 0);
  assert.deepEqual(host.view.rapid.turn.marks, ['wrong', 'pass', 'right']);
});

test('the host can change who goes next, but nobody plays twice and no envelope is reused', async (t) => {
  const { host } = await atRapidFire(t);
  await host.act('rapidTeam', { team: '1' });
  assert.equal(host.view.rapid.next, '1');
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  for (let i = 0; i < 3; i += 1) await host.mark(i, 'pass');
  await host.act('rapidClose');
  assert.equal(host.view.rapid.next, '2');

  host.send({ type: 'rapidTeam', rev: host.view.rev, team: '1' });
  host.send({ type: 'rapidOpen', rev: host.view.rev, set: 'x' });
  await host.until((_, { refusals }) => refusals.length === 2);
  assert.match(host.refusals[0], /had its turn/);
  assert.match(host.refusals[1], /used/);
});

test('when the clock runs out, the question in the air can still be marked and any mark can be changed', async (t) => {
  const content = quiz();
  content['rapid-fire.json'].secondsPerTeam = 0.4;
  const { host, tv } = await atRapidFire(t, { content });
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  await host.mark(0, 'right');
  await host.until((view) => view.rapid.turn.step === 'over');

  await host.mark(1, 'right');
  assert.equal(scores(host.view)[2], 100, 'the last answer beat the bell');
  await host.mark(0, 'pass');
  assert.equal(scores(host.view)[2], 0);

  const { id } = host.view.rapid.turn;
  host.send({ type: 'rapidMark', turn: id, question: 2, mark: 'right' });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /not been asked/);

  await tv.until((view) => view.rapid.turn.right === 1);
  assert.deepEqual(tv.view.rapid.turn.heard.map(({ prompt }) => prompt), ['Quick x1', 'Quick x2']);
});

test('undoing a mark mid-turn gives the time back and keeps the clock running', async (t) => {
  const { host, tv } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  await host.mark(0, 'pass');
  await host.undo();
  await tv.until((view) => view.rapid.turn.prompt === 'Quick x1' && view.rapid.turn.timer.endsAt);
  assert.ok(secondsLeft(tv.view) > 58);
  await host.mark(0, 'right');
  assert.equal(scores(host.view)[2], 0, 'from -100, one right answer');
});

test('undoing after the turn is over waits for the host to restart the clock', async (t) => {
  const { host } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  for (let i = 0; i < 3; i += 1) await host.mark(i, 'right');
  await host.undo();
  assert.equal(host.view.rapid.turn.step, 'running');
  assert.equal(host.view.rapid.turn.live, false);
  await host.act('rapidGo');
  assert.equal(host.view.rapid.turn.live, true);
});

test('a restart in the middle of a turn keeps the marks and stops the clock', async (t) => {
  const { world, host } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  await host.mark(0, 'right');
  await world.restart();
  const { rapid, teams } = (await world.connect('host')).view;
  assert.deepEqual(rapid.turn.marks, ['right']);
  assert.equal(rapid.turn.live, false);
  assert.ok(rapid.turn.timer.left > 55_000);
  assert.equal(teams[1].score, 0);
});

test('a phone cannot buzz during rapid fire', async (t) => {
  const { host, phones } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await host.act('rapidGo');
  phones[1].send({ type: 'buzz', round: 1 });
  await phones[1].until((_, { refusals }) => refusals.length === 1);
});

test('no question or answer goes out before its time', async (t) => {
  const { host, tv, phones } = await atRapidFire(t);
  await host.act('rapidOpen', { set: 'x' });
  await tv.until((view) => view.rapid.turn?.step === 'ready');
  assert.equal(tv.heard.includes('Quick x1'), false, 'the first question waits for the clock');
  await host.act('rapidGo');
  await host.mark(0, 'right');
  await tv.until((view) => view.rapid.turn.prompt === 'Quick x2');
  assert.equal(tv.heard.includes('Quick x3'), false);
  for (const player of [tv, ...Object.values(phones)]) assert.equal(player.heard.includes('hidden'), false);

  await host.mark(1, 'pass');
  await host.mark(2, 'pass');
  await tv.until((view) => view.rapid.turn.heard?.length === 3);
  assert.equal(tv.view.rapid.turn.heard[1].answer, 'hidden quick answer x2');
  assert.equal(tv.heard.includes('hidden rule'), false);
});
