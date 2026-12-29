import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, startedGame } from './helpers.js';
import { knockOutQuiz } from './quiz.js';

/** Turns item names into the letters the screens use. */
const letters = (view, names) => names.map((name) => view.stakes.items.find((item) => item.name === name).letter);

test('three in the right place wins the wager and two loses it', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  for (const [team, points] of [['1', 1000], ['2', 800], ['3', 600]]) await host.act('score', { team, points });
  await host.act('round', { to: 'last' });

  await phones[1].until((view) => view.state === 'wager');
  phones[1].send({ type: 'wager', amount: 500 });
  await phones[1].until((view) => view.wager === 500);
  host.send({ type: 'wager', team: '2', amount: 300 });
  host.send({ type: 'wager', team: '3', amount: 99_999 });
  await host.until((view) => view.stakes.entries[2].wager !== null);
  assert.equal(host.view.stakes.entries[2].wager, 600, 'a team cannot wager more than it has');
  await host.act('stakesNext');

  await phones[1].until((view) => view.state === 'order');
  // Swapping two of five leaves exactly three in place.
  phones[1].send({ type: 'order', letters: letters(host.view, ['Ant', 'Bee', 'Cat', 'Eel', 'Dog']) });
  // Moving three around leaves exactly two in place.
  host.send({ type: 'order', team: '2', letters: letters(host.view, ['Ant', 'Bee', 'Dog', 'Eel', 'Cat']) });
  host.send({ type: 'order', team: '3', letters: letters(host.view, ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']) });
  await host.until((view) => view.stakes.entries.every((entry) => entry.order.length === 5));

  await host.act('stakesNext');
  assert.deepEqual(scores(host.view), { 1: 1000, 2: 800, 3: 600 }, 'nothing is scored before the stops are shown');
  for (let i = 0; i < 5; i += 1) await host.act('stakesNext');
  await tv.until((view) => view.stakes.shown?.length === 5);
  assert.deepEqual(tv.view.stakes.shown.map((stop) => stop.name), ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']);
  for (let i = 0; i < 3; i += 1) await host.act('stakesNext');

  assert.deepEqual(scores(host.view), { 1: 1500, 2: 500, 3: 1200 });
  const results = Object.fromEntries(host.view.stakes.results.map(({ team, correct, won }) => [team, [correct, won]]));
  assert.deepEqual(results, { 1: [3, true], 2: [2, false], 3: [5, true] });

  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings, [{ team: '1', place: 1 }, { team: '3', place: 2 }, { team: '2', place: 3 }]);
  await phones[1].until((view) => view.state === 'champion');
  await phones[2].until((view) => view.state === 'runnerUp');
});

test('no tap is lost when a team taps faster than its screens update', async (t) => {
  const { world, host, phones } = await startedGame(t);
  await host.act('score', { team: '1', points: 1000 });
  await host.act('round', { to: 'last' });
  for (let i = 0; i < 3; i += 1) host.send({ type: 'wager', team: '1', by: 100 });
  await host.until((view) => view.stakes.entries[0].wager === 300);
  await host.act('stakesNext');

  const mate = await world.connect('phone', { team: '1' });
  await phones[1].until((view) => view.state === 'order');
  await mate.until((view) => view.state === 'order');
  const [a, b, c, d, e] = letters(host.view, ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']);
  // Nobody waits for a reply, and one of the taps is an accidental double tap.
  for (const letter of [a, b, b, c, d]) phones[1].send({ type: 'order', letter, on: true });
  await phones[1].until((view) => view.order.length === 4);
  mate.send({ type: 'order', letter: e, on: true });
  await host.until((view) => view.stakes.entries[0].order.length === 5);
  assert.deepEqual(host.view.stakes.entries[0].order, [a, b, c, d, e]);

  mate.send({ type: 'order', letter: c, on: false });
  await phones[1].until((view) => !view.order.includes(c));
  assert.deepEqual(phones[1].view.order, [a, b, d, e], 'taking one out keeps the rest in order');
});

test('what the host enters for a team without a phone counts as locked in', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('score', { team: '2', points: 500 });
  await host.act('round', { to: 'last' });
  host.send({ type: 'wager', team: '2', amount: 300 });
  await tv.until((view) => view.stakes?.ready.includes('2'));
  await host.act('stakesNext');
  await tv.until((view) => view.stakes.step === 'order');
  assert.deepEqual(tv.view.stakes.ready, [], 'the next step starts with nobody locked in');

  const all = letters(host.view, ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']);
  for (const letter of all.slice(0, 4)) host.send({ type: 'order', team: '2', letter, on: true });
  await host.until((view) => view.stakes.entries[1].order.length === 4);
  assert.equal(host.view.stakes.entries[1].ready, false, 'half an order is not locked in');
  host.send({ type: 'order', team: '2', letter: all[4], on: true });
  await tv.until((view) => view.stakes?.ready.includes('2'));
});

test('a team in debt can still wager, and teams that say nothing risk nothing', async (t) => {
  const { host } = await startedGame(t);
  await host.act('score', { team: '1', points: -300 });
  await host.act('round', { to: 'last' });
  host.send({ type: 'wager', team: '1', amount: 5000 });
  await host.until((view) => view.stakes.entries[0].wager !== null);
  assert.equal(host.view.stakes.entries[0].wager, 200, 'the biggest clue is worth 200');
  await host.act('stakesNext');
  await host.act('stakesNext');
  for (let i = 0; i < 8; i += 1) await host.act('stakesNext');
  assert.deepEqual(scores(host.view), { 1: -500, 2: 0, 3: 0 });
});

test('undoing out of a step keeps what the teams entered', async (t) => {
  const { host, phones } = await startedGame(t);
  await host.act('score', { team: '1', points: 400 });
  await host.act('round', { to: 'last' });
  host.send({ type: 'wager', team: '1', amount: 400 });
  await host.until((view) => view.stakes.entries[0].wager === 400);
  await host.act('stakesNext');
  await phones[1].until((view) => view.state === 'order');
  await host.undo();
  await phones[1].until((view) => view.state === 'wager' && view.wager === 400);
});

test('a tie has two winners', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('score', { team: '1', points: 500 });
  await host.act('score', { team: '3', points: 500 });
  await host.act('round', { to: 'last' });
  for (let i = 0; i < 10; i += 1) await host.act('stakesNext');
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings.map(({ place }) => place), [1, 1, 3]);
});

test('teams see only the category before they stake, and a low score can still stake the minimum', async (t) => {
  const { host, tv, phones } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('score', { team: '1', points: 2500 });
  await host.act('round', { to: 'last' });
  await tv.until((view) => view.stakes?.step === 'pick');
  assert.equal(phones[1].view.state, 'wait');
  assert.deepEqual(host.view.stakes.choices.map(({ category }) => category), ['Animals', 'Capitals', 'Rivers'], 'the planned one comes first');
  assert.equal(tv.heard.includes('Animals'), false, 'the choice is the host\'s');

  await host.act('stakesPick', { question: 'zoo' });
  await phones[1].until((view) => view.state === 'wager');
  await tv.until((view) => view.stakes.category === 'Animals');
  for (const { heard } of [tv, ...Object.values(phones)]) {
    for (const early of ['Line them up', 'Put them in order', 'Ant', 'Capitals', 'Peru']) assert.equal(heard.includes(early), false, early);
  }
  assert.deepEqual(host.view.stakes.entries.map(({ max }) => max), [2500, 1000, 1000]);
});

test('with a plain question, teams type an answer and the host judges each one, lowest score first', async (t) => {
  const { host, tv, phones } = await startedGame(t, { content: knockOutQuiz() });
  for (const [team, points] of [['1', 900], ['2', 700], ['3', 800]]) await host.act('score', { team, points });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'capitals' });
  for (const team of ['1', '2']) host.send({ type: 'wager', team, amount: 400 });
  await host.until((view) => view.stakes.entries[1].wager === 400);
  await host.act('stakesNext');

  await phones[1].until((view) => view.state === 'answer' && view.prompt === 'Capital of Peru?');
  phones[1].send({ type: 'answer', text: '  Lima ' });
  host.send({ type: 'answer', team: '2', text: 'Quito' });
  await host.until((view) => view.stakes.entries[0].answer && view.stakes.entries[1].answer);
  assert.equal(tv.heard.includes('Quito'), false, 'answers stay secret until the results');
  assert.equal(phones[3].heard.includes('Quito'), false);

  await host.act('stakesNext');
  await tv.until((view) => view.stakes.step === 'reveal');
  for (const player of [tv, ...Object.values(phones)]) assert.equal(player.heard.includes('hidden'), false);
  host.send({ type: 'stakesJudge', rev: host.view.rev, right: true });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /answer first/);

  await host.act('stakesNext');
  await tv.until((view) => view.stakes.answer === 'hidden Lima');
  await host.act('stakesJudge', { right: false });
  await tv.until((view) => view.stakes.results.length === 1);
  assert.deepEqual(tv.view.stakes.results, [{ team: '2', won: false, points: -400, said: 'Quito' }]);
  await host.act('stakesJudge', { right: false });
  await host.act('stakesJudge', { right: true });
  assert.deepEqual(scores(host.view), { 1: 1300, 2: 300, 3: 800 });

  await host.undo();
  assert.deepEqual(scores(host.view), { 1: 900, 2: 300, 3: 800 }, 'a wrong call can be taken back');
  await host.act('stakesJudge', { right: true });
  await host.act('finish');
  await phones[1].until((view) => view.state === 'champion');
});

test('changing the question after undo clears the stakes made on the old category', async (t) => {
  const { host } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'zoo' });
  host.send({ type: 'wager', team: '1', amount: 600 });
  await host.until((view) => view.stakes.entries[0].wager === 600);
  await host.undo();
  await host.act('stakesPick', { question: 'capitals' });
  assert.equal(host.view.stakes.entries[0].wager, null);
});

test('a question that went wrong can be swapped for another, and undo brings back the stakes', async (t) => {
  const { host, phones } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'zoo' });
  host.send({ type: 'wager', team: '1', amount: 600 });
  await host.until((view) => view.stakes.entries[0].wager === 600);
  await host.act('stakesSwap');
  assert.deepEqual(host.view.stakes.choices.map(({ id, used }) => [id, used]), [['zoo', true], ['capitals', false], ['rivers', false]]);
  await host.act('stakesPick', { question: 'rivers' });
  await phones[1].until((view) => view.state === 'wager' && view.category === 'Rivers' && view.wager === 0);

  await host.undo();
  await host.undo();
  await phones[1].until((view) => view.state === 'wager' && view.category === 'Animals');
  assert.equal(phones[1].view.wager, 600);
});
