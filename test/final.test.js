import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, startedGame } from './helpers.js';

/** Turns item names into the letters the screens use. */
const letters = (view, names) => names.map((name) => view.final.items.find((item) => item.name === name).letter);

test('three in the right place wins the wager and two loses it', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  for (const [team, points] of [['1', 1000], ['2', 800], ['3', 600]]) await host.act('score', { team, points });
  await host.act('final');

  await phones[1].until((view) => view.state === 'wager');
  phones[1].send({ type: 'wager', amount: 500 });
  await phones[1].until((view) => view.wager === 500);
  host.send({ type: 'wager', team: '2', amount: 300 });
  host.send({ type: 'wager', team: '3', amount: 99_999 });
  await host.until((view) => view.final.entries[2].wager !== null);
  assert.equal(host.view.final.entries[2].wager, 600, 'a team cannot wager more than it has');
  await host.act('finalNext');

  await phones[1].until((view) => view.state === 'order');
  // Swapping two of five leaves exactly three in place.
  phones[1].send({ type: 'order', letters: letters(host.view, ['Ant', 'Bee', 'Cat', 'Eel', 'Dog']) });
  // Moving three around leaves exactly two in place.
  host.send({ type: 'order', team: '2', letters: letters(host.view, ['Ant', 'Bee', 'Dog', 'Eel', 'Cat']) });
  host.send({ type: 'order', team: '3', letters: letters(host.view, ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']) });
  await host.until((view) => view.final.entries.every((entry) => entry.order.length === 5));

  await host.act('finalNext');
  assert.deepEqual(scores(host.view), { 1: 1000, 2: 800, 3: 600 }, 'nothing is scored before the stops are shown');
  for (let i = 0; i < 5; i += 1) await host.act('finalNext');
  await tv.until((view) => view.final.shown?.length === 5);
  assert.deepEqual(tv.view.final.shown.map((stop) => stop.name), ['Ant', 'Bee', 'Cat', 'Dog', 'Eel']);
  for (let i = 0; i < 3; i += 1) await host.act('finalNext');

  assert.deepEqual(scores(host.view), { 1: 1500, 2: 500, 3: 1200 });
  const results = Object.fromEntries(host.view.final.results.map(({ team, correct, won }) => [team, [correct, won]]));
  assert.deepEqual(results, { 1: [3, true], 2: [2, false], 3: [5, true] });

  await host.act('finalNext');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings, [{ team: '1', place: 1 }, { team: '3', place: 2 }, { team: '2', place: 3 }]);
  await phones[1].until((view) => view.state === 'champion');
  await phones[2].until((view) => view.state === 'runnerUp');
});

test('a team in debt can still wager, and teams that say nothing risk nothing', async (t) => {
  const { host } = await startedGame(t);
  await host.act('score', { team: '1', points: -300 });
  await host.act('final');
  host.send({ type: 'wager', team: '1', amount: 5000 });
  await host.until((view) => view.final.entries[0].wager !== null);
  assert.equal(host.view.final.entries[0].wager, 200, 'the biggest clue on the last board is worth 200');
  await host.act('finalNext');
  await host.act('finalNext');
  for (let i = 0; i < 8; i += 1) await host.act('finalNext');
  assert.deepEqual(scores(host.view), { 1: -500, 2: 0, 3: 0 });
});

test('undoing out of a step keeps what the teams entered', async (t) => {
  const { host, phones } = await startedGame(t);
  await host.act('score', { team: '1', points: 400 });
  await host.act('final');
  host.send({ type: 'wager', team: '1', amount: 400 });
  await host.until((view) => view.final.entries[0].wager === 400);
  await host.act('finalNext');
  await phones[1].until((view) => view.state === 'order');
  await host.undo();
  await phones[1].until((view) => view.state === 'wager' && view.wager === 400);
});

test('a tie has two winners', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('score', { team: '1', points: 500 });
  await host.act('score', { team: '3', points: 500 });
  await host.act('final');
  for (let i = 0; i < 11; i += 1) await host.act('finalNext');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings.map(({ place }) => place), [1, 1, 3]);
});
