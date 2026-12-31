import assert from 'node:assert/strict';
import { test } from 'node:test';
import { closest } from '../public/game/rapid.js';
import { scores, startedGame } from './helpers.js';
import { quiz } from './quiz.js';

/** A game at the rapid fire round, with team 2 in last place and team 1 in first. */
async function atRapidFire(t, options) {
  const game = await startedGame(t, options);
  const { host } = game;
  for (const [team, points] of [['1', 500], ['2', -100], ['3', 300]]) await host.act('score', { team, points });
  await host.act('round', { to: 'rapid' });
  host.move = (to) => host.act('rapidMove', { turn: host.view.rapid.turn.id, to });
  host.say = (team, question, text) => host.act('rapidAnswer', { team, question, text });
  return game;
}

/** The next team plays its turn, and the host types nothing in yet. */
async function playTurn(host) {
  await host.act('rapidOpen');
  await host.act('rapidGo');
  await host.act('rapidEnd');
  await host.act('rapidClose');
}

const cellsOf = (tv, question) => tv.view.rapid.reveal.rows[question].cells;

test('the lowest score goes first, and the TV shows only the question the host is on', async (t) => {
  const { host, tv, phones } = await atRapidFire(t);
  await phones[2].until((view) => view.state === 'rapidNext');
  assert.equal(phones[1].view.state, 'wait');

  await host.act('rapidOpen');
  await phones[2].until((view) => view.state === 'rapidReady');
  await host.act('rapidGo');
  await phones[2].until((view) => view.state === 'rapidGo');
  await tv.until((view) => view.rapid.turn.prompt === 'Quick 1');

  await host.move(1);
  await tv.until((view) => view.rapid.turn.prompt === 'Quick 2');
  await host.move(0);
  await tv.until((view) => view.rapid.turn.prompt === 'Quick 1', 'the host goes back to a question the team passed');
  assert.equal(tv.heard.includes('Quick 3'), false);
  assert.deepEqual(scores(host.view), { 1: 500, 2: -100, 3: 300 }, 'nothing scores until the reveal');

  await host.act('rapidEnd');
  await host.act('rapidClose');
  assert.deepEqual(host.view.rapid.done, ['2']);
  assert.equal(host.view.rapid.next, '3');
  await phones[3].until((view) => view.state === 'rapidNext');
});

test('a finale from zero starts the teams still playing at 0, lets the lower one go first, and the winner is whoever scores more', async (t) => {
  const content = quiz();
  content['show.json'].rounds[1].fromZero = true;
  const { host, tv } = await atRapidFire(t, { content });
  assert.deepEqual(scores(host.view), { 1: 0, 2: 0, 3: 0 });
  assert.equal(host.view.rapid.next, '2', 'team 2 was lowest before the finale');

  await playTurn(host);
  await host.say('2', 0, 'hidden top 1');
  await playTurn(host);
  await host.say('3', 0, 'hidden last 1');
  await playTurn(host);
  await host.act('rapidReveal');
  while (host.view.rapid.upNext) await host.act('rapidReveal');
  assert.deepEqual(scores(host.view), { 1: 0, 2: 40, 3: 5 });
  await host.act('finish');
  await tv.until((view) => view.phase === 'winner');
  assert.equal(tv.view.standings[0].team, '2', 'team 2 was last on the boards, but won the finale');

  while (host.view.phase !== 'board') await host.undo();
  assert.deepEqual(scores(host.view), { 1: 500, 2: -100, 3: 300 }, 'undo brings the board scores back');
});

test('words that are close to a survey answer are offered first, for the host to decide', () => {
  const question = (...answers) => ({ answers: answers.map((answer, i) => ({ answer, points: 40 - i })) });
  const first = (q, text) => closest(q, text)[0];
  const breakfast = question('Eggs', 'Bacon', 'Sausage', 'Potatoes/Hash Browns', 'Juice');
  assert.deepEqual(first(breakfast, 'potato'), { answer: 'Potatoes/Hash Browns', points: 37, likely: true });
  assert.equal(first(breakfast, 'scrambled egg').answer, 'Eggs');
  assert.equal(first(breakfast, 'sausages').likely, true);
  assert.equal(first(question('Brush teeth', 'Check your outfit'), 'outfits').answer, 'Check your outfit');
  assert.equal(first(question('Nurse', 'Check phone'), 'phone').answer, 'Check phone');
  assert.equal(first(breakfast, 'Fruit salad').likely, false, 'nothing close is still offered, but not as likely');
  assert.equal(closest(breakfast, 'anything').length, 5, 'every survey answer is there to choose');
});

test('the host sees what a near miss could count as, and one tap gives the points', async (t) => {
  const { host } = await atRapidFire(t);
  await playTurn(host);
  await host.say('2', 0, 'hidden tops 1');
  const [said] = host.view.rapid.questions[0].said;
  assert.deepEqual([said.points, said.closest[0].answer, said.closest[0].likely], [0, 'hidden Top 1', true]);
  await host.say('2', 0, said.closest[0].answer);
  assert.deepEqual(host.view.rapid.questions[0].said[0].points, 40);
  assert.deepEqual(host.view.rapid.questions[0].said[0].closest, [], 'a match needs no help');
});

test('a typed answer matches the survey whatever its case, spaces or punctuation', async (t) => {
  const { host } = await atRapidFire(t);
  await playTurn(host);
  await host.say('2', 0, '  HIDDEN   top 1 ');
  await host.say('2', 1, 'hidden middle-2!');
  await host.say('2', 2, 'Something else');
  const said = host.view.rapid.questions.map((question) => question.said[0]);
  assert.deepEqual(said.map(({ text, points, match }) => [text, points, match]), [
    ['hidden Top 1', 40, true],
    ['hidden Middle 2', 25, true],
    ['Something else', 0, false],
  ]);
  assert.deepEqual(host.view.rapid.questions[0].survey.map(({ answer }) => answer), ['hidden Top 1', 'hidden Middle 1', 'hidden Last 1'], 'the host gets the survey to pick from');

  host.send({ type: 'rapidAnswer', team: '3', question: 0, text: 'hidden Top 1' });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /has not played/);
});

test('either side of a slash in a survey answer counts as that answer', async (t) => {
  const content = quiz();
  content['rapid-fire.json'].questions[0].answers[0].answer = 'hidden Doctor/Dentist';
  const { host } = await atRapidFire(t, { content });
  await playTurn(host);
  for (const [text, points] of [['dentist', 40], ['doctor', 0], ['Hidden doctor', 40], ['nope', 0], ['hidden doctor / dentist', 40]]) {
    await host.say('2', 0, text);
    assert.equal(host.view.rapid.questions[0].said[0].points, points, text);
  }
});

test('while the next team plays, the host sees what the last one said and a repeat is flagged', async (t) => {
  const { host } = await atRapidFire(t);
  await playTurn(host);
  await host.say('2', 0, 'hidden top 1');
  await host.act('rapidOpen');
  await host.act('rapidGo');
  const [before] = host.view.rapid.questions[0].said;
  assert.deepEqual([before.team, before.text], ['2', 'hidden Top 1']);

  await host.say('3', 0, 'Hidden Top 1');
  assert.deepEqual(host.view.rapid.questions[0].said[1].repeats, ['2']);
  await host.say('3', 0, 'hidden Last 1');
  assert.deepEqual(host.view.rapid.questions[0].said[1].repeats, []);
});

test('the reveal goes question by question, each answer and then its points, and only the points move the score', async (t) => {
  const { host, tv } = await atRapidFire(t);
  host.send({ type: 'rapidReveal', rev: host.view.rev });
  await host.until((_, { refusals }) => refusals.length === 1);
  assert.match(host.refusals[0], /has not played/);

  for (let turn = 0; turn < 3; turn += 1) await playTurn(host);
  assert.deepEqual(host.view.rapid.done, ['2', '3', '1']);
  await host.say('2', 0, 'hidden top 1');
  await host.say('3', 0, 'nope');
  await host.say('1', 0, 'hidden last 1');
  await host.say('2', 1, 'hidden middle 2');
  assert.equal(host.view.rapid.blank, 5);

  await host.act('rapidReveal');
  await tv.until((view) => view.rapid.reveal);
  assert.deepEqual(cellsOf(tv, 0), [{}, {}, {}]);
  assert.deepEqual(tv.view.rapid.reveal.rows.map(({ prompt }) => prompt), ['Quick 1', 'Quick 2', 'Quick 3']);

  await host.act('rapidReveal');
  await tv.until((view) => cellsOf({ view }, 0)[0].said === 'hidden Top 1');
  assert.equal(scores(host.view)[2], -100, 'the answer comes first, on its own');
  await host.act('rapidReveal');
  await tv.until((view) => cellsOf({ view }, 0)[0].points === 40);
  assert.equal(scores(host.view)[2], -60);
  assert.deepEqual(tv.view.rapid.reveal.totals, [40, 0, 0]);

  host.send({ type: 'rapidAnswer', team: '2', question: 0, text: 'hidden middle 1' });
  await host.until((_, { refusals }) => refusals.length === 2);
  assert.match(host.refusals[1], /on the TV already/);

  await host.act('rapidReveal');
  await host.act('rapidReveal');
  await tv.until((view) => cellsOf({ view }, 0)[1].points === 0);
  assert.equal(cellsOf(tv, 0)[1].said, 'nope', 'an answer that is not on the survey still shows, for 0');
  assert.equal(scores(host.view)[3], 300);

  await host.act('rapidReveal');
  await host.act('rapidReveal');
  assert.equal(scores(host.view)[1], 505);
  await host.undo();
  assert.equal(scores(host.view)[1], 500, 'undo takes the points back off the TV');
  await host.act('rapidReveal');

  // Question 2: team 2 first again.
  await host.act('rapidReveal');
  await tv.until((view) => cellsOf({ view }, 1)[0].said === 'hidden Middle 2');
  while (host.view.rapid.upNext) await host.act('rapidReveal');
  await tv.until((view) => !view.rapid.reveal.next);
  assert.deepEqual(cellsOf(tv, 2), [{ said: '', points: 0 }, { said: '', points: 0 }, { said: '', points: 0 }]);
  assert.deepEqual(tv.view.rapid.reveal.totals, [65, 0, 5]);
  assert.deepEqual(scores(host.view), { 1: 505, 2: -35, 3: 300 });
  assert.equal(tv.heard.includes('hidden Middle 1'), false, 'the survey answers nobody said stay secret');
});

test('when the clock runs out the turn is over, and the host can still type in what was said', async (t) => {
  const content = quiz();
  content['rapid-fire.json'].secondsPerTeam = 0.4;
  const { host, tv } = await atRapidFire(t, { content });
  await host.act('rapidOpen');
  await host.act('rapidGo');
  await host.until((view) => view.rapid.turn.step === 'over');
  await tv.until((view) => view.rapid.turn.step === 'over' && view.rapid.turn.prompt === undefined);
  await host.say('2', 0, 'hidden top 1');
  assert.equal(host.view.rapid.questions[0].said[0].points, 40);
});

test('undoing the end of a turn waits for the host to restart the clock', async (t) => {
  const { host } = await atRapidFire(t);
  await host.act('rapidOpen');
  await host.act('rapidGo');
  await host.act('rapidEnd');
  await host.undo();
  assert.equal(host.view.rapid.turn.step, 'running');
  assert.equal(host.view.rapid.turn.live, false);
  await host.act('rapidGo');
  assert.equal(host.view.rapid.turn.live, true);
});

test('a restart in the middle of a turn keeps the question and stops the clock', async (t) => {
  const { world, host } = await atRapidFire(t);
  await host.act('rapidOpen');
  await host.act('rapidGo');
  await host.move(2);
  await world.restart();
  const { rapid } = (await world.connect('host')).view;
  assert.equal(rapid.turn.at, 2);
  assert.equal(rapid.turn.live, false);
  assert.ok(rapid.turn.timer.left > 55_000);
});

test('a phone cannot buzz during rapid fire', async (t) => {
  const { host, phones } = await atRapidFire(t);
  await host.act('rapidOpen');
  await host.act('rapidGo');
  phones[1].send({ type: 'buzz', round: 1 });
  await phones[1].until((_, { refusals }) => refusals.length === 1);
});

test('no question, answer or survey goes out before its time', async (t) => {
  const { host, tv, phones } = await atRapidFire(t);
  await host.act('rapidOpen');
  await tv.until((view) => view.rapid.turn?.step === 'ready');
  assert.equal(tv.heard.includes('Quick 1'), false, 'the first question waits for the clock');
  await host.act('rapidGo');
  await tv.until((view) => view.rapid.turn.prompt === 'Quick 1');
  assert.equal(tv.heard.includes('Quick 2'), false);
  await host.say('2', 0, 'hidden top 1');
  await host.act('rapidEnd');
  await host.act('rapidClose');
  await playTurn(host);
  await playTurn(host);
  await host.act('rapidReveal');
  await tv.until((view) => view.rapid.reveal);
  for (const player of [tv, ...Object.values(phones)]) assert.equal(player.heard.includes('hidden'), false);
});
