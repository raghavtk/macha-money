import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startedGame } from './helpers.js';

// Every hidden string in the test quiz contains "hidden", so nothing that has
// reached a player's screen may contain it before the reveal.
const leaked = (client) => client.heard.match(/[^"]*hidden[^"]*/g) ?? [];

test('no format sends its answer, script, hint or secret title to the TV or phones early', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  const players = [tv, ...Object.values(phones)];

  for (const [index, columns] of [host.view.board.columns, null].entries()) {
    if (index === 1) await host.act('round', { to: 'two' });
    for (const { id } of columns ?? host.view.board.columns) {
      await host.open(id, 100);
      const { prompt } = host.view.clue;
      await tv.until((view) => view.clue?.prompt === prompt);
      await host.act('buzz', { team: '1' });
      await host.act('wrong');
      await phones[1].until((view) => view.state === 'locked');
      for (const player of players) assert.deepEqual(leaked(player), [], `${id} leaked`);
      await host.act('close', { skip: true });
      await tv.until((view) => view.phase === 'board');
    }
  }
  assert.ok(host.heard.includes('hidden punchline'), 'the host does get the hidden parts');
});

test('the meaning, the hint, the answer and the punchline each arrive only when shown', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.act('round', { to: 'two' });

  await host.open('words', 100);
  await host.act('show', { what: 'meaning' });
  await tv.until((view) => view.clue.meaning === 'hidden meaning');
  assert.equal(tv.heard.includes('hidden hint'), false);
  assert.equal(tv.heard.includes('hidden language'), false);
  await host.act('close', { skip: true });

  await host.open('hidden-id-gives-it-away', 100);
  await tv.until((view) => view.clue?.prompt === 'Ordinary question');
  assert.equal(tv.view.clue.format, 'text', 'the TV is not told that a punchline is coming');
  await host.act('reveal');
  await tv.until((view) => view.clue.answer === 'hidden setup');
  assert.equal(tv.heard.includes('hidden punchline'), false);
  assert.equal(tv.heard.includes('hidden title'), false);
  await host.act('punchline');
  await tv.until((view) => view.clue.punchline === 'hidden punchline');
  assert.equal(tv.view.clue.title, 'hidden title');
  assert.equal(tv.view.board.columns[1].title, 'hidden title');

  for (const phone of Object.values(phones)) assert.deepEqual(leaked(phone), []);
});

test('the stakes round keeps dates, the right order, the stakes and who was right off the TV and phones until their time', async (t) => {
  const { world, host, tv, phones } = await startedGame(t);
  await host.act('round', { to: 'last' });
  await phones[1].until((view) => view.state === 'wager');
  const mate = await world.connect('phone', { team: '1' });
  for (const phone of [phones[1], mate]) phone.send({ type: 'stake', amount: 137 });
  await phones[1].until((view) => view.ready && view.wager === 137);
  await host.act('stakesNext');
  await tv.until((view) => view.stakes.step === 'question');

  const inOrder = ['Ant', 'Bee', 'Cat', 'Dog', 'Eel'];
  assert.deepEqual([...tv.view.stakes.items.map(({ name }) => name)].sort(), inOrder);
  assert.notDeepEqual(tv.view.stakes.items.map(({ name }) => name), inOrder);
  for (const player of [tv, ...Object.values(phones)]) assert.deepEqual(leaked(player), []);
  await host.act('stakesMark', { team: '1', verdict: 'wrong' });
  await host.act('stakesMark', { team: '2', verdict: 'right' });
  await host.act('stakesMark', { team: '3', verdict: 'wrong' });
  await host.act('stakesNext');
  await tv.until((view) => view.stakes.step === 'reveal');
  for (const player of [tv, phones[2]]) assert.doesNotMatch(player.heard, /(?<!\d)137(?!\d)/); // Alone, because a time can contain it too.
  for (const player of [tv, ...Object.values(phones)]) assert.deepEqual(leaked(player), [], 'closing the answers gives nothing away');
  assert.equal(tv.view.stakes.results, undefined);
});
