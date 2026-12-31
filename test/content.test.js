import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseContent } from '../public/game/questions.js';
import { loadContent } from '../src/content.js';
import { setUp, startedGame } from './helpers.js';
import { knockOutQuiz, quiz } from './quiz.js';

const parse = (files) => parseContent(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, typeof data === 'string' ? data : JSON.stringify(data)])));

const problemsAfter = (edit, files = quiz()) => {
  edit(files);
  const result = parse(files);
  assert.equal(result.ok, false);
  return result.problems.join('\n');
};

const PLAIN = 'categories/plain.json';

test('a category moves to another board, and to other points, by moving its name', async (t) => {
  const content = quiz();
  const [one, , two] = content['show.json'].rounds;
  one.categories = ['timed', 'words'];
  two.categories = ['plain', 'gossip'];
  two.points = [500, 1000];
  const { host, tv } = await startedGame(t, { content });
  await tv.until((view) => view.board);
  assert.deepEqual(tv.view.board.columns.map(({ title }) => title), ['Timed', 'Words']);
  await host.act('round', { to: 'two' });
  await tv.until((view) => view.board?.name === 'Board 2');
  assert.deepEqual(tv.view.board.columns.map(({ title }) => title), ['Plain', 'Gossip']);
  await host.open('plain', 1000);
  await tv.until((view) => view.clue?.prompt === 'Plain question 200', 'the second question in the second row');
  await host.act('buzz', { team: '1' });
  await host.act('right');
  assert.equal(host.view.teams[0].score, 1000);
});

test('questions beyond the last row are backups, and a category can have none', async (t) => {
  const content = quiz();
  content[PLAIN].clues.push({ prompt: 'One too many', answer: 'hidden extra' });
  const { host, tv } = await startedGame(t, { content });
  await host.open('plain', 100);
  await host.act('spare');
  await tv.until((view) => view.clue?.prompt === 'Plain spare question');
  await host.act('spare');
  await tv.until((view) => view.clue?.prompt === 'One too many');
  assert.equal(host.view.clue.spares, 0);
  await host.act('close');
  await host.open('sorting', 100);
  assert.equal(host.view.clue.spares, 0);
});

test('a category left off every board, or with too few questions, is only a warning', () => {
  const files = quiz();
  files['show.json'].rounds[0].categories = ['plain'];
  files[PLAIN].clues.pop();
  const { ok, warnings } = parse(files);
  assert.equal(ok, true);
  assert.ok(warnings.some((warning) => /gossip\.json is not on any board/.test(warning)), warnings.join('\n'));
  assert.ok(warnings.some((warning) => /plain\.json has 1 questions for 2 rows/.test(warning)), warnings.join('\n'));
});

test('broken JSON is reported with its file and the line it breaks on', () => {
  const files = quiz();
  const lines = JSON.stringify(files[PLAIN], null, 2).split('\n');
  const at = lines.findIndex((line) => line.includes('"Plain question 100"'));
  lines[at] = lines[at].replace(/,$/, '');
  files[PLAIN] = lines.join('\n');
  const { ok, problems } = parse(files);
  assert.equal(ok, false);
  assert.ok(problems[0].includes(PLAIN), problems[0]);
  // The parser notices a missing comma at the start of the next line.
  assert.match(problems[0], new RegExp(`line ${at + 2}\\b`));
});

test('a missing piece is reported by file and question', () => {
  assert.match(problemsAfter((f) => { delete f[PLAIN].clues[1].answer; }), /plain\.json, question 2.*answer/);
  assert.match(problemsAfter((f) => { delete f[PLAIN].spares[0].prompt; }), /plain\.json, spare 1.*prompt/);
  assert.match(problemsAfter((f) => f['categories/joining.json'].clues[0].parts.pop()), /joining\.json, question 1.*2 pieces/);
  assert.match(problemsAfter((f) => { f['categories/sorting.json'].clues[0].items[0].group = 'pokeman'; }), /sorting\.json.*Aa.*pokeman/);
  assert.match(problemsAfter((f) => { f['categories/gossip.json'].format = 'gossip'; }), /gossip\.json.*format.*gossip/);
});

test('mistakes in the list of rounds are spelled out', () => {
  const rounds = (edit) => problemsAfter((f) => edit(f['show.json'].rounds));
  assert.match(rounds((r) => r[0].categories.push('plane')), /Board 1.*no categories\/plane\.json/);
  assert.match(rounds((r) => r[2].categories.push('plain')), /Board 2.*plain.*already/);
  assert.match(rounds((r) => { r[0].points = [100, 100]; }), /Board 1.*points/);
  assert.match(rounds((r) => { r[1].type = 'rapidd'; }), /Quick ones.*rapidd/);
  assert.match(rounds((r) => { r[3].question = 'zoology'; }), /Last one.*zoology/);
  assert.match(rounds((r) => { delete r[2].id; delete r[0].id; r[2].name = 'Board 1'; }), /two rounds are called "Board 1"/);
});

test('problems in rapid fire and the stakes questions are spelled out', () => {
  assert.match(problemsAfter((f) => { delete f['rapid-fire.json'].questions[1].answers[2].points; }), /rapid-fire\.json.*question 2.*hidden Last 2.*points/);
  assert.match(problemsAfter((f) => { f['rapid-fire.json'].questions[0].answers.push({ answer: 'HIDDEN top 1!', points: 3 }); }), /rapid-fire\.json.*question 1.*twice/);
  assert.match(problemsAfter((f) => { f['rapid-fire.json'].questions[2].answers = []; }), /rapid-fire\.json.*question 3.*answers/);
  assert.match(problemsAfter((f) => { f['rapid-fire.json'] = { title: 'Old', secondsPerTeam: 60, pointsPerAnswer: 100, sets: [] }; }), /rapid-fire\.json.*envelopes.*README/);
  assert.match(problemsAfter((f) => { f['rapid-fire.json'].secondsPerTeam = 'sixty'; }), /rapid-fire\.json.*secondsPerTeam/);
  assert.match(problemsAfter((f) => { delete f['rapid-fire.json']; }), /rapid-fire\.json.*missing/);
  assert.match(problemsAfter((f) => { f['stakes.json'].questions[0].correctNeeded = 9; }), /stakes\.json.*zoo.*correctNeeded/);
  assert.match(problemsAfter((f) => { f['stakes.json'].questions[0].itemsAsShown = ['Ant', 'Bee', 'Cat', 'Dog', 'Emu']; }), /stakes\.json.*zoo.*itemsAsShown/);
  assert.match(problemsAfter((f) => { delete f['stakes.json'].questions[1].answer; }, knockOutQuiz()), /stakes\.json.*capitals.*answer/);
  assert.match(problemsAfter((f) => { f['stakes.json'].questions.length = 1; delete f['show.json'].rounds[1].question; }, knockOutQuiz()), /2 stakes rounds but only 1/);
});

test('a link can have three or four clues', () => {
  const files = quiz();
  files['categories/linking.json'].clues[1].parts = ['w', 'x', 'y', 'z'];
  assert.equal(parse(files).ok, true);
  assert.match(problemsAfter((f) => { f['categories/linking.json'].clues[1].parts = ['v', 'w', 'x', 'y', 'z']; }), /linking\.json, question 2.*3 or 4/);
});

test('letters can ask for more than one pair, and each one lights up in the answer', async (t) => {
  const content = quiz();
  content['categories/doubles.json'].clues[0].letters = 'EN DD';
  assert.deepEqual(parse(content).warnings, []);
  const { host, tv } = await startedGame(t, { content });
  await host.act('round', { to: 'two' });
  await host.open('doubles', 100);
  await host.act('reveal');
  const { clue } = await tv.until((view) => view.clue?.revealed);
  assert.equal(clue.answer, 'hidden: hidden');
  assert.deepEqual(clue.lit, [[2, 4], [4, 6], [10, 12], [12, 14]]);
});

test('a stakes question needs no category, because the teams never see one', () => {
  const files = knockOutQuiz();
  for (const question of files['stakes.json'].questions) delete question.category;
  const result = parse(files);
  assert.equal(result.ok, true, result.problems?.join('\n'));
});

test('every problem is listed at once', () => {
  const problems = problemsAfter((files) => {
    delete files['show.json'].title;
    delete files['categories/doubles.json'].clues[0].letters;
    delete files['stakes.json'].questions[0].itemsOldestFirst[2].date;
  });
  assert.equal(problems.split('\n').length, 3, problems);
});

test('rapid fire and the stakes are optional, and the rounds are played in the order listed', async (t) => {
  const content = quiz();
  const [one, rapid, two] = content['show.json'].rounds;
  content['show.json'].rounds = [two, one, rapid];
  delete content['stakes.json'];
  const { host } = await startedGame(t, { content });
  assert.equal(host.view.board.name, 'Board 2');
  await host.act('round', { to: host.view.rounds.next.id });
  assert.deepEqual([host.view.rounds.previous.name, host.view.rounds.next.name], ['Board 2', 'Quick ones']);
  await host.act('round', { to: host.view.rounds.next.id });
  assert.equal(host.view.phase, 'rapid');
  assert.equal(host.view.rounds.next, null);
  await host.act('finish');
  assert.equal(host.view.phase, 'winner');
});

test('an empty or missing folder says what it needs', () => {
  assert.match(loadContent('no/such/folder').problems[0], /show\.json/);
});

test('starting with broken questions shows the host why, and fixing them is enough to go on', async (t) => {
  const world = await setUp(t, { 'show.json': '{ "title": "Test Quiz" }' });
  const host = await world.connect('host');
  const tv = await world.connect('tv');
  assert.ok(host.view.problems.some((problem) => problem.includes('rounds')));
  assert.equal(tv.view.ready, false);
  world.write(quiz());
  await tv.until((view) => view.ready);
  await host.act('start');
});
