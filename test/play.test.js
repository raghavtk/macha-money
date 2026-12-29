import assert from 'node:assert/strict';
import { test } from 'node:test';
import { quiz } from './quiz.js';
import { scores, startedGame } from './helpers.js';

const buzz = (phone) => phone.send({ type: 'buzz', round: phone.view.round });

test('when phones buzz together, one team gets in and every screen agrees which', async (t) => {
  const { host, tv, phones, connect } = await startedGame(t, { teams: 4 });
  const teammate = await connect('phone', { team: '1' });
  await host.open('plain', 100);
  const everyone = [...Object.values(phones), teammate];
  await Promise.all(everyone.map((phone) => phone.until((view) => view.state === 'open')));

  for (const phone of everyone) buzz(phone);
  await Promise.all(everyone.map((phone) => phone.until((view) => view.state !== 'open')));
  await tv.until((view) => view.clue.buzz);

  const first = everyone.filter((phone) => phone.view.state === 'you');
  assert.equal(first.length, 1);
  assert.equal(tv.view.clue.buzz, first[0].view.me);
  assert.equal(host.view.clue.buzz, first[0].view.me);
  for (const phone of everyone.filter((p) => p !== first[0])) {
    assert.equal(phone.view.state, phone.view.me === first[0].view.me ? 'yourTeam' : 'late');
  }
});

test('a buzz that arrives second does not take the clue, even from a phone that still shows the button', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.open('plain', 100);
  await Promise.all([phones[1], phones[2]].map((phone) => phone.until((view) => view.state === 'open')));
  const { round } = phones[1].view;
  buzz(phones[2]);
  await phones[2].until((view) => view.state === 'you');
  phones[1].send({ type: 'buzz', round });
  await phones[1].until((_, { refusals }) => refusals.length);
  assert.equal(tv.view.clue.buzz, '2');
});

test('a wrong answer deducts, locks that team out and lets another team steal', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.open('plain', 200);
  await phones[1].until((view) => view.state === 'open');
  buzz(phones[1]);
  await host.until((view) => view.clue.buzz === '1');
  await host.act('wrong');

  await phones[1].until((view) => view.state === 'locked');
  await phones[2].until((view) => view.state === 'open' && view.steal);
  assert.deepEqual(scores(host.view), { 1: -200, 2: 0, 3: 0 });
  assert.equal('answer' in tv.view.clue, false);

  phones[1].send({ type: 'buzz', round: phones[2].view.round });
  await phones[1].until((_, { refusals }) => refusals.length);
  buzz(phones[2]);
  await host.until((view) => view.clue.buzz === '2');
  await host.act('right');
  await tv.until((view) => view.clue.revealed);
  assert.deepEqual(scores(tv.view), { 1: -200, 2: 200, 3: 0 });
  assert.equal(tv.view.clue.answer, 'hidden answer 200');
});

test('when every team is wrong the buzzers stay closed and the host can reveal', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.open('plain', 100);
  for (const team of ['1', '2', '3']) {
    await host.act('buzz', { team });
    await host.act('wrong');
  }
  assert.equal(host.view.clue.nobodyLeft, true);
  await Promise.all(Object.values(phones).map((phone) => phone.until((view) => view.state === 'locked')));
  await host.act('reveal');
  await tv.until((view) => view.clue.answer);
});

test('the host can run a whole clue with no phones, by marking who buzzed', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.open('plain', 100);
  await host.act('buzz', { team: '3' });
  await host.act('right');
  await host.act('close');
  await tv.until((view) => view.phase === 'board');
  assert.deepEqual(scores(tv.view), { 1: 0, 2: 0, 3: 100 });
  assert.deepEqual(tv.view.board.columns[0].slots.map((slot) => slot.played), [true, false]);
});

test('undo puts back the score and the moment before it', async (t) => {
  const { host, phones } = await startedGame(t);
  await host.open('plain', 100);
  await host.act('buzz', { team: '1' });
  await host.act('wrong');
  await host.undo();
  assert.deepEqual(scores(host.view), { 1: 0, 2: 0, 3: 0 });
  assert.equal(host.view.clue.buzz, '1');
  assert.deepEqual(host.view.clue.locked, []);

  await host.act('right');
  assert.equal(host.view.teams[0].score, 100);
  await host.undo();
  await host.undo();
  await host.undo();
  assert.equal(host.view.phase, 'board');
  await phones[1].until((view) => view.state === 'wait');
});

test('undoing a wrong call also takes back a buzz that came in after it', async (t) => {
  const { host } = await startedGame(t);
  await host.open('plain', 100);
  await host.act('buzz', { team: '1' });
  await host.act('wrong');
  const wrongCall = host.view.undo.id;
  await host.act('buzz', { team: '2' });
  await host.act('undo', { entry: wrongCall });
  assert.equal(host.view.clue.buzz, '1');
  assert.deepEqual(scores(host.view), { 1: 0, 2: 0, 3: 0 });
});

test('undo reverses a score edit and a new game, and keeps team names', async (t) => {
  const { host } = await startedGame(t);
  await host.act('score', { team: '2', points: 750 });
  await host.act('newGame');
  assert.equal(host.view.phase, 'lobby');
  host.send({ type: 'team', team: '2', name: 'Bus Stop' });
  await host.until((view) => view.teams[1].name === 'Bus Stop');
  await host.undo();
  assert.equal(host.view.phase, 'board');
  assert.equal(host.view.teams[1].score, 750);
  assert.equal(host.view.teams[1].name, 'Bus Stop');
  await host.undo();
  assert.equal(host.view.teams[1].score, 0);
});

test('a tap meant for an older screen is refused instead of judging the wrong team', async (t) => {
  const { host } = await startedGame(t);
  await host.open('plain', 100);
  await host.act('buzz', { team: '1' });
  const { rev } = host.view;
  await host.act('wrong');
  await host.act('buzz', { team: '2' });
  host.send({ type: 'wrong', rev });
  await host.until((_, { refusals }) => refusals.length);
  assert.deepEqual(scores(host.view), { 1: -100, 2: 0, 3: 0 });
  assert.equal(host.view.clue.buzz, '2');
});

test('the spare replaces the clue for the same points and can be used once', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.open('plain', 200);
  await host.act('buzz', { team: '1' });
  await host.act('wrong');
  await host.act('spare');
  await tv.until((view) => view.clue.prompt === 'Plain spare question');
  assert.equal(tv.view.clue.points, 200);
  assert.equal(host.view.clue.spares, 0);
  await phones[1].until((view) => view.state === 'open');
  host.send({ type: 'spare', rev: host.view.rev });
  await host.until((_, { refusals }) => refusals.length);
  await host.undo();
  await tv.until((view) => view.clue.prompt === 'Plain question 200');
  assert.equal(host.view.clue.spares, 1);
});

test('the punchline bonus goes to one team, on top of the clue', async (t) => {
  const { host } = await startedGame(t);
  await host.act('round', { to: 'two' });
  await host.open('hidden-id-gives-it-away', 200);
  await host.act('buzz', { team: '1' });
  await host.act('right');
  await host.act('bonus', { team: '2' });
  assert.deepEqual(scores(host.view), { 1: 200, 2: 100, 3: 0 });
  host.send({ type: 'bonus', team: '3', rev: host.view.rev });
  await host.until((_, { refusals }) => refusals.length);
  assert.equal(host.view.teams[2].score, 0);
});

test('when the time runs out the phones close, and the host can still accept an answer', async (t) => {
  const content = quiz();
  content.boards[1].categories[2].timerSeconds = 0.2;
  const { host, tv, phones } = await startedGame(t, { content });
  await host.act('round', { to: 'two' });
  await host.open('timed', 100);
  const { round } = await phones[1].until((view) => view.state === 'open');
  await phones[1].until((view) => view.state === 'timeUp');
  await tv.until((view) => view.clue.timeUp);
  phones[1].send({ type: 'buzz', round });
  await phones[1].until((_, { refusals }) => refusals.length);
  await host.act('buzz', { team: '1' });
  await host.act('right');
  assert.equal(host.view.teams[0].score, 100);
});

test('the clock stops while a team answers', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('round', { to: 'two' });
  await host.open('timed', 100);
  await tv.until((view) => view.clue?.timer?.endsAt);
  await host.act('buzz', { team: '1' });
  await tv.until((view) => view.clue.buzz);
  assert.equal(tv.view.clue.timer.endsAt, null);
  assert.ok(tv.view.clue.timer.left > 25_000 && tv.view.clue.timer.left <= 30_000);
});
