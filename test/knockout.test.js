import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, startedGame } from './helpers.js';
import { knockOutQuiz } from './quiz.js';

/** Plays the first stakes round up to the choice of who goes out. Nobody stakes, so the scores stay. */
async function toTheCut(t, start = { 1: 900, 2: 100, 3: 500 }, options = {}) {
  const game = await startedGame(t, { content: knockOutQuiz(), ...options });
  const { host } = game;
  for (const [team, points] of Object.entries(start)) await host.act('score', { team, points });
  await host.act('round', { to: 'cut' });
  await host.act('stakesPick', { question: 'capitals' });
  for (let i = 0; i < 3; i += 1) await host.act('stakesNext');
  for (const _ of host.view.teams) await host.act('stakesJudge', { right: false });
  return game;
}

test('after the first stakes round the last team goes out, and the others play on', async (t) => {
  const { host, tv, phones } = await toTheCut(t);
  assert.deepEqual(host.view.stakes.goingOut, ['2']);
  host.send({ type: 'round', rev: host.view.rev, to: 'rapid' });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /who goes out/);

  await host.act('knockOut', { team: '2' });
  await tv.until((view) => view.stakes?.out === '2');
  assert.deepEqual(tv.view.teams.map(({ out }) => out), [false, true, false]);
  await phones[2].until((view) => view.state === 'out');

  // Rapid fire is over once the two teams that are left have played.
  await host.act('round', { to: 'rapid' });
  for (const envelope of ['x', 'y']) {
    assert.notEqual(host.view.rapid.next, '2');
    await host.act('rapidOpen', { set: envelope });
    await host.act('rapidGo');
    const { id } = host.view.rapid.turn;
    for (const question of [0, 1, 2]) await host.act('rapidMark', { turn: id, question, mark: 'pass' });
    await host.act('rapidClose');
  }
  assert.equal(host.view.rapid.next, null);

  await host.act('round', { to: 'two' });
  await host.open('doubles', 100);
  const { round } = await phones[1].until((view) => view.state === 'open');
  phones[2].send({ type: 'buzz', round });
  await phones[2].until((_, { refusals }) => refusals.length === 1);
  assert.equal(host.view.clue.buzz, null, 'a team that is out cannot buzz');
  for (const team of ['1', '3']) {
    await host.act('buzz', { team });
    await host.act('wrong');
  }
  assert.equal(host.view.clue.nobodyLeft, true, 'two wrong answers are all there can be');
});

test('the last stakes round is between the teams still in, and whoever went out finishes last', async (t) => {
  const { host, tv, phones } = await toTheCut(t);
  await host.act('knockOut', { team: '2' });
  await host.act('score', { team: '3', points: -400 });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'rivers' });
  await phones[1].until((view) => view.state === 'wager');
  assert.equal(phones[2].view.state, 'out');
  assert.deepEqual(host.view.stakes.entries.map(({ team }) => team), ['1', '3']);
  host.send({ type: 'wager', team: '2', amount: 100 });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /out of the game/);

  for (let i = 0; i < 3; i += 1) await host.act('stakesNext');
  await host.act('stakesJudge', { right: false });
  await host.act('stakesJudge', { right: true });
  assert.deepEqual(host.view.stakes.goingOut, [], 'nobody goes out of the last round');
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  // Team 2 has more points than team 3, but it left first.
  assert.deepEqual(scores(host.view), { 1: 900, 2: 100, 3: -400 });
  assert.deepEqual(tv.view.standings, [{ team: '1', place: 1 }, { team: '3', place: 2 }, { team: '2', place: 3 }]);
});

test('a tie for last is the host\'s choice, and a team that is not last is safe', async (t) => {
  const { host } = await toTheCut(t, { 1: 100, 2: 100, 3: 500 });
  assert.deepEqual(host.view.stakes.goingOut, ['1', '2']);
  host.send({ type: 'knockOut', rev: host.view.rev, team: '3' });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /last place/);
  await host.act('knockOut', { team: '1' });
  assert.deepEqual(host.view.teams.map(({ out }) => out), [true, false, false]);
});

test('the host can keep everyone in', async (t) => {
  const { host } = await toTheCut(t);
  await host.act('knockOut');
  assert.deepEqual(host.view.teams.map(({ out }) => out), [false, false, false]);
  await host.act('round', { to: 'rapid' });
  assert.equal(host.view.phase, 'rapid');
});

test('going out can be undone, and it survives a restart', async (t) => {
  const { world, host, phones } = await toTheCut(t);
  await host.act('knockOut', { team: '2' });
  await phones[2].until((view) => view.state === 'out');
  await world.restart();
  const again = await world.connect('host');
  const phone = await world.connect('phone', { team: '2' });
  assert.deepEqual(again.view.teams.map(({ out }) => out), [false, true, false]);
  assert.equal(phone.view.state, 'out');
  await again.undo();
  await phone.until((view) => view.state !== 'out');
  assert.deepEqual(again.view.stakes.goingOut, ['2']);
});

test('undoing from the next round goes back to the answers the teams gave', async (t) => {
  const { host } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('round', { to: 'cut' });
  await host.act('stakesPick', { question: 'capitals' });
  await host.act('stakesNext');
  host.send({ type: 'answer', team: '1', text: 'Lima' });
  await host.until((view) => view.stakes.entries[0].answer === 'Lima');
  await host.act('stakesNext');
  await host.act('stakesNext');
  for (let i = 0; i < 3; i += 1) await host.act('stakesJudge', { right: i === 0 });
  await host.act('knockOut');
  await host.act('round', { to: 'rapid' });
  while (host.view.stakes?.step !== 'answer') await host.undo();
  assert.equal(host.view.stakes.entries[0].answer, 'Lima');
});

test('with four teams, three are left for the end', async (t) => {
  const { host } = await toTheCut(t, { 1: 900, 2: 700, 3: 500, 4: 300 }, { teams: 4 });
  await host.act('knockOut', { team: '4' });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'zoo' });
  assert.deepEqual(host.view.stakes.entries.map(({ team }) => team), ['1', '2', '3']);
});
