import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadContent, parseContent } from '../src/content.js';
import { setUp } from './helpers.js';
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
