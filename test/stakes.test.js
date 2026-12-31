import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scores, settleStakes, startedGame } from './helpers.js';
import { knockOutQuiz } from './quiz.js';

/** Turns item names into the letters the screens use. */
const letters = (view, names) => names.map((name) => view.stakes.items.find((item) => item.name === name).letter);

/** Opens a stakes question with these stakes in. Every team starts on 1,000. */
async function toTheQuestion(t, question, stakes, options = {}) {
  const game = await startedGame(t, { content: knockOutQuiz(), ...options });
  const { host } = game;
  for (const { id } of host.view.teams) await host.act('score', { team: id, points: 1000 });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question });
  for (const [team, amount] of Object.entries(stakes)) host.send({ type: 'wager', team, amount });
  await host.until((view) => view.stakes.entries.every((entry) => entry.wager === (stakes[entry.team] ?? null)));
  await host.act('stakesNext');
  return game;
}

test('every team answers, and nobody wins or loses until the answer is out', async (t) => {
  const { host, tv, phones } = await toTheQuestion(t, 'capitals', { 1: 300, 2: 700, 3: 1000 });
  await tv.until((view) => view.stakes.prompt === 'Capital of Peru?');
  await Promise.all(Object.values(phones).map((phone) => phone.until((view) => view.state === 'stakesAnswer')));
  phones[1].send({ type: 'buzz', round: 1 });
  await phones[1].until((_, { refusals }) => refusals.length === 1);

  await host.act('stakesMark', { team: '2', verdict: 'right' });
  await host.act('stakesMark', { team: '1', verdict: 'right' });
  await host.act('stakesMark', { team: '1', verdict: 'wrong' });
  await tv.until((view) => view.stakes.answered.length === 2);
  assert.deepEqual(host.view.stakes.unmarked, ['3']);
  host.send({ type: 'stakesNext', rev: host.view.rev });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /Mark every team first.*Indiranagar/);

  await host.act('stakesMark', { team: '3', verdict: 'right' });
  await host.act('stakesNext');
  assert.deepEqual(scores(host.view), { 1: 1000, 2: 1000, 3: 1000 }, 'the answers are closed, but nothing has moved');
  for (const player of [tv, ...Object.values(phones)]) assert.equal(player.heard.includes('hidden'), false);
  assert.equal(tv.heard.includes('"right"'), false, 'the TV does not know who was right yet');

  await host.act('stakesNext');
  await tv.until((view) => view.stakes.answer === 'hidden Lima');
  assert.equal(tv.view.stakes.results, undefined);
  await host.act('stakesNext');
  assert.deepEqual(scores(host.view), { 1: 700, 2: 1700, 3: 2000 }, 'every team wins or loses its own stake');
  await tv.until((view) => view.stakes.results);
  assert.deepEqual(tv.view.stakes.results.map(({ team, right, stake }) => [team, right, stake]), [['1', false, 300], ['2', true, 700], ['3', true, 1000]]);
  await phones[2].until((view) => view.state === 'won' && view.points === 700);
  await phones[1].until((view) => view.state === 'lost' && view.points === 300);
  await host.undo();
  assert.deepEqual(scores(host.view), { 1: 1000, 2: 1000, 3: 1000 }, 'undo takes the stakes back');
});

test('things to put in order: the host taps in what each team says, then the stops come out one by one', async (t) => {
  const { host, tv } = await toTheQuestion(t, 'zoo', { 1: 500, 2: 300 });
  await tv.until((view) => view.stakes.step === 'question');
  // Moving three around leaves two in place, and swapping two leaves three.
  const two = letters(host.view, ['Ant', 'Bee', 'Dog', 'Eel', 'Cat']);
  const three = letters(host.view, ['Ant', 'Bee', 'Cat', 'Eel', 'Dog']);
  // The host does not wait between taps, and one of them is an accidental double tap.
  for (const letter of [two[0], two[1], two[1], ...two.slice(2)]) host.send({ type: 'order', team: '1', letter, on: true });
  host.send({ type: 'order', team: '2', letters: three });
  await host.until((view) => view.stakes.entries[0].order.length === 5 && view.stakes.entries[1].correct === 3);
  assert.deepEqual(host.view.stakes.entries[0].order, two);
  assert.equal(host.view.stakes.entries[0].correct, 2);
  assert.equal(host.view.stakes.needed, 3);
  assert.equal('said' in tv.view.stakes, false);

  await settleStakes(host, { 1: 'wrong', 2: 'right' });
  host.send({ type: 'order', team: '1', letters: three });
  await host.until((_, { refusals }) => refusals.length === 1, 'an order cannot change once the answers are closed');
  await tv.until((view) => view.stakes.shown?.length === 5);
  assert.deepEqual(tv.view.stakes.shown.map(({ name, gotIt }) => [name, gotIt]), [['Ant', ['1', '2']], ['Bee', ['1', '2']], ['Cat', ['2']], ['Dog', []], ['Eel', []]]);
  assert.deepEqual(scores(host.view), { 1: 500, 2: 1300, 3: 1000 });
});

test('no tap is lost when the host sets a stake faster than the screen updates', async (t) => {
  const { host } = await startedGame(t);
  await host.act('score', { team: '1', points: 1000 });
  await host.act('round', { to: 'last' });
  for (let i = 0; i < 3; i += 1) host.send({ type: 'wager', team: '1', by: 100 });
  await host.until((view) => view.stakes.entries[0].wager === 300);
});

test('two phones on a team must lock in the same stake, or both enter it again', async (t) => {
  const { world, host, tv, phones } = await startedGame(t);
  await host.act('score', { team: '1', points: 1000 });
  await host.act('round', { to: 'last' });
  const [first, second] = [phones[1], await world.connect('phone', { team: '1' })];
  await second.until((view) => view.state === 'wager');

  first.send({ type: 'stake', amount: 500 });
  await first.until((view) => view.mine === 500);
  assert.equal(first.view.ready, false, 'one phone is not enough');
  assert.equal(second.view.mine, null, 'a teammate does not see the other entry');
  await host.until((view) => view.stakes.entries[0].entered.length === 1);
  assert.equal(host.view.stakes.entries[0].wager, null);

  second.send({ type: 'stake', amount: 300 });
  await second.until((view) => view.mismatch);
  assert.deepEqual(second.view.mismatch.amounts, [500, 300]);
  await first.until((view) => view.mismatch && view.mine === null && !view.ready, 'both enter it again');
  assert.deepEqual(tv.view.stakes.ready, []);
  assert.equal(phones[2].view.mismatch, null, 'the other teams are not told');

  first.send({ type: 'stake', amount: 5000 });
  second.send({ type: 'stake', amount: 1000 });
  await first.until((view) => view.ready && view.wager === 1000, 'a stake above the most a team can stake counts as the most');
  await tv.until((view) => view.stakes.ready.includes('1'));
  assert.equal(first.view.mismatch, null);

  second.send({ type: 'ready', on: false });
  await first.until((view) => !view.ready && view.mine === null, 'changing it opens it up for the whole team');
  await host.until((view) => view.stakes.entries[0].wager === null);
});

test('a phone that takes back its stake before a teammate agrees leaves the team unlocked', async (t) => {
  const { world, host, phones } = await startedGame(t);
  await host.act('round', { to: 'last' });
  const second = await world.connect('phone', { team: '1' });
  phones[1].send({ type: 'stake', amount: 100 });
  await phones[1].until((view) => view.mine === 100);
  phones[1].send({ type: 'ready', on: false });
  await phones[1].until((view) => view.mine === null);
  second.send({ type: 'stake', amount: 200 });
  await second.until((view) => view.mine === 200);
  assert.equal(second.view.mismatch, null, 'a stake that was taken back cannot clash');
  phones[1].send({ type: 'ready', on: true });
  await phones[1].until((_, { refusals }) => refusals.length === 1);
});

test('a stake the host enters counts as locked in', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('score', { team: '2', points: 500 });
  await host.act('round', { to: 'last' });
  host.send({ type: 'wager', team: '2', amount: 300 });
  await tv.until((view) => view.stakes?.ready.includes('2'));
});

test('a team in debt can still stake', async (t) => {
  const { host } = await startedGame(t);
  await host.act('score', { team: '1', points: -300 });
  await host.act('round', { to: 'last' });
  host.send({ type: 'wager', team: '1', amount: 5000 });
  await host.until((view) => view.stakes.entries[0].wager !== null);
  assert.equal(host.view.stakes.entries[0].wager, 200, 'the biggest clue is worth 200');
});

test('undoing back to the stakes keeps them', async (t) => {
  const { host, phones } = await toTheQuestion(t, 'capitals', { 1: 400 });
  await phones[1].until((view) => view.state === 'stakesAnswer');
  await host.undo();
  await phones[1].until((view) => view.state === 'wager' && view.wager === 400);
  await host.act('stakesNext');
  await settleStakes(host, { 1: 'right' });
  assert.equal(scores(host.view)[1], 1400);
});

test('a tie has two winners', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('score', { team: '1', points: 500 });
  await host.act('score', { team: '3', points: 500 });
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  assert.deepEqual(tv.view.standings.map(({ place }) => place), [1, 1, 3]);
});

test('an order question can set the order its items are shown in', async (t) => {
  const content = knockOutQuiz();
  const shown = ['Cat', 'Eel', 'Ant', 'Dog', 'Bee'];
  content['stakes.json'].questions[0].itemsAsShown = shown;
  const { host, tv } = await startedGame(t, { content });
  await host.act('round', { to: 'last' });
  await host.act('stakesPick', { question: 'zoo' });
  await host.act('stakesNext');
  await tv.until((view) => view.stakes.items);
  assert.deepEqual(tv.view.stakes.items.map(({ letter, name }) => `${letter} ${name}`), ['A Cat', 'B Eel', 'C Ant', 'D Dog', 'E Bee']);
  assert.deepEqual(host.view.stakes.solution.map(({ letter }) => letter), ['C', 'E', 'A', 'D', 'B'], 'the host sees the right order by letter');
});

test('teams stake blind, without even the category, and a low score can still stake the minimum', async (t) => {
  const { host, tv, phones } = await startedGame(t, { content: knockOutQuiz() });
  await host.act('score', { team: '1', points: 2500 });
  await host.act('round', { to: 'last' });
  await tv.until((view) => view.stakes?.step === 'pick');
  assert.equal(phones[1].view.state, 'wait');
  assert.deepEqual(host.view.stakes.choices.map(({ category }) => category), ['Animals', 'Capitals', 'Rivers'], 'the planned one comes first');

  await host.act('stakesPick', { question: 'zoo' });
  await phones[1].until((view) => view.state === 'wager');
  await tv.until((view) => view.stakes.step === 'wager');
  assert.equal(tv.view.stakes.format, undefined, 'not even the kind of question');
  for (const { heard } of [tv, ...Object.values(phones)]) {
    for (const early of ['Animals', 'Line them up', 'Put them in order', 'Ant', 'Capitals', 'Peru']) assert.equal(heard.includes(early), false, early);
  }
  assert.deepEqual(host.view.stakes.entries.map(({ max }) => max), [2500, 1000, 1000]);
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

test('a question that went wrong can be swapped until a team is marked, and undo brings back the stakes', async (t) => {
  const { host, phones } = await toTheQuestion(t, 'zoo', { 1: 600 });
  await host.act('stakesSwap');
  assert.deepEqual(host.view.stakes.choices.map(({ id, used }) => [id, used]), [['zoo', true], ['capitals', false], ['rivers', false]]);
  await host.act('stakesPick', { question: 'rivers' });
  await phones[1].until((view) => view.state === 'wager' && view.wager === 0);

  await host.undo();
  await host.undo();
  await phones[1].until((view) => view.state === 'stakesAnswer');
  assert.equal(host.view.stakes.entries[0].wager, 600);
  await host.act('stakesMark', { team: '1', verdict: 'right' });
  assert.equal(host.view.stakes.canSwap, false);
  host.send({ type: 'stakesSwap', rev: host.view.rev });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /too late/);
});
