import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContent, parseContent } from '../src/content.js';
import { setUp, startedGame } from './helpers.js';
import { quiz } from './quiz.js';

const problemsAfter = (edit) => {
  const content = quiz();
  edit(content);
  const result = parseContent(JSON.stringify(content));
  assert.equal(result.ok, false);
  return result.problems.join('\n');
};

test('a well-formed file loads, however many clues and spares it has', () => {
  const content = quiz();
  content.boards[0].categories[0].clues.push({ points: 900, prompt: 'Extra', answer: 'hidden extra' });
  delete content.boards[0].categories[0].spares;
  content.boards[1].categories.pop();
  assert.equal(parseContent(JSON.stringify(content)).ok, true);
});

test('broken JSON is reported with the line it breaks on', () => {
  const lines = JSON.stringify(quiz(), null, 2).split('\n');
  const at = lines.findIndex((line) => line.includes('"Plain question 100"'));
  lines[at] = lines[at].replace(/,$/, '');
  const { ok, problems } = parseContent(lines.join('\n'));
  assert.equal(ok, false);
  // The parser notices a missing comma at the start of the next line.
  assert.match(problems[0], new RegExp(`line ${at + 2}\\b`));
});

test('a missing piece is reported by board, category and clue', () => {
  const missing = problemsAfter((content) => { delete content.boards[0].categories[0].clues[1].answer; });
  for (const part of ['Board 1', 'Plain', '200', 'answer']) assert.ok(missing.includes(part), missing);
  assert.match(problemsAfter((c) => c.boards[0].categories[3].clues[0].parts.pop()), /Joining.*100.*2 pieces/);
  assert.match(problemsAfter((c) => { c.boards[0].categories[1].clues[0].items[0].group = 'pokeman'; }), /Sorting.*Aa.*pokeman/);
  assert.match(problemsAfter((c) => { c.boards[0].categories[2].format = 'gossip'; }), /Gossip.*format.*gossip/);
  assert.match(problemsAfter((c) => { c.boards[0].categories[0].clues[1].points = 100; }), /Plain.*100/);
  assert.match(problemsAfter((c) => { c.final.correctNeeded = 9; }), /Final round.*correctNeeded/);
});

test('problems in rapid fire, the stand-in questions and the round order are spelled out', () => {
  assert.match(problemsAfter((c) => { delete c.rapidFire.sets[1].questions[2].answer; }), /Rapid fire.*Envelope y.*question 3.*answer/);
  assert.match(problemsAfter((c) => { c.rapidFire.secondsPerTeam = 'sixty'; }), /Rapid fire.*secondsPerTeam/);
  assert.match(problemsAfter((c) => { c.final.alternates = [{ category: 'Maps', format: 'text', prompt: 'Where?' }]; }), /Final round.*alternate 1.*answer/);
  assert.match(problemsAfter((c) => { c.roundOrder[1] = 'rapidd'; }), /Round order.*rapidd.*rapid,/);
  assert.match(problemsAfter((c) => { c.roundOrder = ['last', 'one', 'two', 'rapid']; }), /Round order.*last.*last round/);
});

test('rapid fire and the round order are optional, and a round left out of the order is only a warning', () => {
  const content = quiz();
  delete content.rapidFire;
  delete content.roundOrder;
  assert.equal(parseContent(JSON.stringify(content)).ok, true);
  const short = quiz();
  short.roundOrder = ['one', 'last'];
  const { ok, warnings } = parseContent(JSON.stringify(short));
  assert.equal(ok, true);
  assert.equal(warnings.filter((warning) => /not be played/.test(warning)).length, 2);
});

test('the rounds are offered in the order the file gives', async (t) => {
  const content = quiz();
  content.roundOrder = ['two', 'one', 'rapid', 'last'];
  const { host } = await startedGame(t, { content });
  assert.equal(host.view.board.name, 'Board 2');
  assert.equal(host.view.rounds.next.name, 'Board 1');
  await host.act('round', { to: host.view.rounds.next.id });
  await host.act('round', { to: host.view.rounds.next.id });
  assert.equal(host.view.phase, 'rapid');
  assert.deepEqual([host.view.rounds.previous.name, host.view.rounds.next.name], ['Board 1', 'Last one']);
});

test('every problem is listed at once', () => {
  const problems = problemsAfter((content) => {
    delete content.title;
    delete content.boards[1].categories[0].clues[0].letters;
    delete content.final.itemsOldestFirst[2].date;
  });
  assert.equal(problems.split('\n').length, 3);
});

test('a file that is missing says so', () => {
  assert.match(loadContent('no/such/questions.json').problems[0], /does not exist/);
});

test('starting with a broken file shows the host why, and fixing it is enough to go on', async (t) => {
  const world = await setUp(t, '{ "title": "Test Quiz" }');
  const host = await world.connect('host');
  const tv = await world.connect('tv');
  assert.ok(host.view.problems.some((problem) => problem.includes('boards')));
  assert.equal(tv.view.ready, false);
  world.write(quiz());
  await tv.until((view) => view.ready);
  await host.act('start');
});
