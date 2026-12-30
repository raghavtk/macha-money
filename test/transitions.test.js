// How a question arrives on the TV. What it looks like needs eyes. These check
// that every category has a transition and that a category can choose its own.

import assert from 'node:assert/strict';
import test from 'node:test';
import { TRANSITIONS } from '../public/game/questions.js';
import { pick } from '../public/js/transitions.js';
import { setUp, startedGame } from './helpers.js';
import { quiz } from './quiz.js';

const withTransition = (transition) => {
  const content = quiz();
  const file = 'categories/plain.json';
  return { ...content, [file]: { ...content[file], transition } };
};

test('a category can choose its transition', async (t) => {
  const { host, tv } = await startedGame(t, { content: withTransition('rum') });
  await host.act('open', { category: 'plain', points: 100 });
  const { clue } = await tv.until((view) => view.clue);
  assert.equal(pick(clue), 'rum');
});

test('a transition that does not exist is reported with its file', async (t) => {
  const world = await setUp(t, withTransition('fireball'));
  const host = await world.connect('host');
  assert.match(host.view.problems.join('\n'), /plain\.json.*"transition" is "fireball"/);
});

test('every transition a category may ask for exists', () => {
  for (const transition of TRANSITIONS) assert.equal(pick({ transition, format: 'text', title: '', column: 0 }), transition);
});

test('a category that chooses nothing still gets one', () => {
  for (const title of ['Something new', 'constructor', '']) {
    for (const column of [-1, 0, 3, 11]) assert.ok(TRANSITIONS.includes(pick({ format: 'text', title, column })));
  }
});
