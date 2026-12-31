import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, settleStakes, startedGame } from './helpers.js';
import { knockOutQuiz } from './quiz.js';

/** Plays a stakes question with no stakes, so the scores stay as they are. */
async function playStakes(host, round, question) {
  await host.act('round', { to: round });
  await host.act('stakesPick', { question });
  await host.act('stakesNext');
  await settleStakes(host);
}

/** Plays the first stakes round up to the choice of who goes out. */
async function toTheCut(t, start = { 1: 900, 2: 100, 3: 500 }, options = {}) {
  const game = await startedGame(t, { content: knockOutQuiz(), ...options });
  for (const [team, points] of Object.entries(start)) await game.host.act('score', { team, points });
  await playStakes(game.host, 'cut', 'capitals');
  return game;
}

async function playRapid(host, turns) {
  await host.act('round', { to: 'rapid' });
  const played = [];
  for (let i = 0; i < turns; i += 1) {
    played.push(host.view.rapid.next);
    await host.act('rapidOpen');
    await host.act('rapidGo');
    await host.act('rapidEnd');
    await host.act('rapidClose');
  }
  return played;
}

test('after the first stakes round the last team goes out, and the others play on', async (t) => {
  const { host, tv, phones } = await toTheCut(t);
  assert.deepEqual(host.view.stakes.goingOut, ['2']);
  host.send({ type: 'round', rev: host.view.rev, to: 'two' });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /who goes out/);

  await host.act('knockOut', { team: '2' });
  await tv.until((view) => view.stakes?.out === '2');
  assert.deepEqual(tv.view.teams.map(({ out }) => out), [false, true, false]);
  await phones[2].until((view) => view.state === 'out');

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

test('two boards, then one stakes round that knocks out last place, leaves two teams for rapid fire', async (t) => {
  const content = knockOutQuiz();
  const [one, cut, two, , rapid] = content['show.json'].rounds;
  content['show.json'].rounds = [one, two, cut, rapid];
  const { host } = await startedGame(t, { content });
  for (const [team, points] of Object.entries({ 1: 900, 2: 100, 3: 500 })) await host.act('score', { team, points });
  await host.act('round', { to: 'two' });
  await playStakes(host, 'cut', 'capitals');
  assert.deepEqual(host.view.stakes.goingOut, ['2']);
  await host.act('knockOut', { team: '2' });
  assert.deepEqual(await playRapid(host, 2), ['3', '1']);
  assert.equal(host.view.rapid.next, null, 'the team that went out does not get a turn');
});

test('with three teams, two play the second stakes and the rapid fire finale, and whoever went out finishes last', async (t) => {
  const { host, tv, phones } = await toTheCut(t);
  await host.act('knockOut', { team: '2' });
  await host.act('score', { team: '3', points: -400 });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'rivers' });
  await phones[1].until((view) => view.state === 'wager');
  assert.equal(phones[2].view.state, 'out');
  assert.equal(tv.view.stakes.knockOut, false, 'the TV does not promise a knock-out');
  assert.deepEqual(host.view.stakes.entries.map(({ team }) => team), ['1', '3']);
  host.send({ type: 'wager', team: '2', amount: 100 });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /out of the game/);

  await host.act('stakesNext');
  host.send({ type: 'stakesMark', team: '2', verdict: 'right' });
  await host.until((_, { refusals }) => refusals.length === 2);
  assert.match(host.refusals[1], /out of the game/);
  await settleStakes(host);
  assert.deepEqual(host.view.stakes.goingOut, [], 'the finale needs two teams');

  assert.deepEqual(await playRapid(host, 2), ['3', '1'], 'the lowest score goes first');
  assert.equal(host.view.rapid.next, null);
  assert.deepEqual(host.view.rapid.questions[0].said.map(({ team }) => team), ['3', '1'], 'the team that went out has no answers to type in');
  await host.act('rapidReveal');
  await tv.until((view) => view.rapid.reveal);
  assert.deepEqual(tv.view.rapid.played, ['3', '1'], 'only the two finalists are on the reveal board');
  assert.equal(host.view.rounds.next, null, 'rapid fire is the last round');
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  // Team 2 has more points than team 3, but it left first.
  assert.deepEqual(scores(host.view), { 1: 900, 2: 100, 3: -400 });
  assert.deepEqual(tv.view.standings, [{ team: '1', place: 1 }, { team: '3', place: 2 }, { team: '2', place: 3 }]);
  await phones[1].until((view) => view.state === 'champion');
  await phones[3].until((view) => view.state === 'runnerUp');
});

test('with four teams, one goes out after each board, so two are left for the finale', async (t) => {
  const { host, tv } = await toTheCut(t, { 1: 900, 2: 700, 3: 500, 4: 300 }, { teams: 4 });
  await host.act('knockOut', { team: '4' });
  await playStakes(host, 'last', 'rivers');
  await tv.until((view) => view.stakes.knockOut);
  assert.deepEqual(host.view.stakes.goingOut, ['3']);
  await host.act('knockOut', { team: '3' });
  assert.deepEqual(await playRapid(host, 2), ['2', '1']);
  assert.equal(host.view.rapid.next, null);
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings.map(({ team }) => team), ['1', '2', '3', '4']);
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
  await host.act('round', { to: 'two' });
  assert.equal(host.view.phase, 'board');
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

test('undoing from the next round goes back to the stakes the teams made', async (t) => {
  const { host } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('round', { to: 'cut' });
  await host.act('stakesPick', { question: 'capitals' });
  host.send({ type: 'wager', team: '1', amount: 400 });
  await host.until((view) => view.stakes.entries[0].wager === 400);
  await host.act('stakesNext');
  await settleStakes(host);
  await host.act('knockOut');
  await host.act('round', { to: 'two' });
  while (host.view.stakes?.step !== 'wager') await host.undo();
  assert.equal(host.view.stakes.entries[0].wager, 400);
});
