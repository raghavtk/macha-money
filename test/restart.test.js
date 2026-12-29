import assert from 'node:assert/strict';
import { test } from 'node:test';
import { knockOutQuiz, quiz } from './quiz.js';
import { startedGame } from './helpers.js';

const withoutClock = ({ now, tvs, tvSound, unassigned, join, hostLink, notice, ...view }) => ({
  ...view,
  teams: view.teams.map(({ phones, ...team }) => team),
});

test('restarting the server in the middle of a steal brings back every screen as it was', async (t) => {
  const { world, host, tv, phones } = await startedGame(t);
  await host.act('score', { team: '3', points: 450 });
  await host.open('plain', 200);
  await host.act('buzz', { team: '1' });
  await host.act('wrong');
  await tv.until((view) => view.clue?.locked.length === 1);
  await phones[2].until((view) => view.state === 'open');
  const before = { host: withoutClock(host.view), tv: withoutClock(tv.view), phone: withoutClock(phones[2].view) };

  await world.restart();
  const again = await world.connect('host');
  assert.deepEqual(withoutClock(again.view), before.host);
  assert.deepEqual(withoutClock((await world.connect('tv')).view), before.tv);
  const phone = await world.connect('phone', { team: '2' });
  assert.deepEqual(withoutClock(phone.view), before.phone);

  phone.send({ type: 'buzz', round: phone.view.round });
  await again.until((view) => view.clue.buzz === '2');
  await again.undo();
  await again.undo();
  assert.equal(again.view.teams[0].score, 0, 'undo still reaches back past the restart');
});

test('restarting in the middle of a stakes question keeps the stakes, the order given so far and the race', async (t) => {
  const { world, host, tv } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'zoo' });
  host.send({ type: 'wager', team: '1', amount: 300 });
  host.send({ type: 'wager', team: '2', amount: 500 });
  await host.until((view) => view.stakes.entries[1].wager === 500);
  await host.act('stakesNext');
  await host.act('buzz', { team: '1' });
  const letter = host.view.stakes.solution[0].letter;
  host.send({ type: 'order', team: '1', letter, on: true });
  await tv.until((view) => view.stakes.said?.length === 1);
  const before = { host: withoutClock(host.view), tv: withoutClock(tv.view) };

  await world.restart();
  const again = await world.connect('host');
  assert.deepEqual(withoutClock(again.view), before.host);
  assert.deepEqual(withoutClock((await world.connect('tv')).view), before.tv);
  await again.act('wrong');
  const phone = await world.connect('phone', { team: '2' });
  assert.equal(phone.view.points, 500);
  phone.send({ type: 'buzz', round: phone.view.round });
  await again.until((view) => view.stakes.buzz === '2');
});

test('a running clock carries on from where it stopped', async (t) => {
  const { world, host } = await startedGame(t);
  await host.act('round', { to: 'two' });
  await host.open('timed', 100);
  await world.restart();
  const { now, clue } = (await world.connect('tv')).view;
  const left = clue.timer.endsAt - now;
  assert.ok(left > 25_000 && left <= 30_000, `${left} ms left`);
});

test('an edit to the questions shows up in a running game, and a broken edit does not stop it', async (t) => {
  const { world, host, tv } = await startedGame(t);
  await host.open('plain', 100);
  const edited = quiz();
  edited['categories/plain.json'].clues[0].prompt = 'A better question';
  world.write(edited);
  await tv.until((view) => view.clue?.prompt === 'A better question');

  world.write({ 'show.json': '{ "title": "Test Quiz", ' });
  await host.until((view) => view.problems.length === 1);
  assert.equal(tv.view.clue.prompt, 'A better question');
  assert.equal('problems' in tv.view, false);

  edited['show.json'].rounds[0].categories.shift();
  world.write(edited);
  await host.until((view) => view.clue.missing);
  await host.act('close');
  assert.equal(host.view.phase, 'board');
});
