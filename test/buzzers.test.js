import assert from 'node:assert/strict';
import { test } from 'node:test';
import { settleStakes, startedGame } from './helpers.js';

test('twelve phones press at once: one team gets in, and every screen agrees which', async (t) => {
  const { world, host, tv } = await startedGame(t);
  const phones = await Promise.all(Array.from({ length: 12 }, (_, i) => world.connect('phone', { team: String((i % 3) + 1) })));
  const winners = new Set();
  for (let race = 0; race < 20; race += 1) {
    await host.open(['plain', 'sorting', 'gossip', 'joining', 'linking'][Math.floor(race / 2) % 5], [100, 200][race % 2]);
    await Promise.all(phones.map((phone) => phone.until((view) => view.state === 'open')));
    // A different phone goes first each time.
    const order = phones.map((_, i) => phones[(i + race * 5) % 12]);
    for (const phone of order) phone.send({ type: 'buzz', round: phone.view.round });
    await Promise.all(phones.map((phone) => phone.until((view) => view.state !== 'open')));

    const inFirst = phones.filter((phone) => phone.view.state === 'you');
    assert.equal(inFirst.length, 1, `race ${race}`);
    const { me } = inFirst[0].view;
    winners.add(me);
    for (const phone of phones.filter((p) => p !== inFirst[0])) {
      assert.equal(phone.view.state, phone.view.me === me ? 'yourTeam' : 'late');
    }
    await tv.until((view) => view.clue?.buzz === me);
    await host.until((view) => view.clue?.buzz === me);
    await host.undo();
    await host.act('close', { skip: true });
    if (race % 10 === 9) await host.act('newGame').then(() => host.act('start'));
  }
  assert.ok(winners.size > 1, 'no team wins every race');
});

test('buzzers stay locked while the host reads, then open for everyone', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  await host.act('open', { category: 'plain', points: 100 });
  for (const phone of Object.values(phones)) await phone.until((view) => view.state === 'hold');
  await tv.until((view) => view.clue?.prompt && !view.clue.live);

  phones[1].send({ type: 'buzz', round: phones[1].view.round ?? host.view.clue.round ?? 0 });
  await phones[1].until((_, { refusals }) => refusals.length === 1);
  assert.equal(host.view.clue.buzz, null);

  await host.act('openBuzzers');
  await Promise.all(Object.values(phones).map((phone) => phone.until((view) => view.state === 'open')));
  phones[3].send({ type: 'buzz', round: phones[3].view.round });
  await host.until((view) => view.clue.buzz === '3');
  await host.act('wrong');
  await phones[1].until((view) => view.state === 'open' && view.steal, 'a steal needs no second go-ahead');
});

test('a timed question gives nobody its clock until the host has read it', async (t) => {
  const { host, tv } = await startedGame(t);
  await host.act('round', { to: 'two' });
  await host.act('open', { category: 'timed', points: 100 });
  assert.equal(host.view.clue.timer.endsAt ?? null, null);
  await host.act('openBuzzers');
  await tv.until((view) => view.clue.timer?.endsAt > 0);
});

test('with the buzzers off, phones do nothing and the host runs the game alone', async (t) => {
  const { host, tv, phones } = await startedGame(t);
  assert.ok(tv.view.buzzers);
  await host.open('plain', 100);
  const { round } = await phones[1].until((view) => view.state === 'open');
  host.send({ type: 'buzzers', on: false });
  for (const phone of Object.values(phones)) await phone.until((view) => view.state === 'off');
  await tv.until((view) => !view.buzzers);
  assert.equal(tv.view.join.qr, null, 'there is nothing to scan');
  assert.equal(phones[1].view.me, null, 'the phone page no longer belongs to a team');

  phones[1].send({ type: 'buzz', round });
  await phones[1].until((_, { refusals }) => refusals.length === 1);
  assert.equal(host.view.clue.buzz, null);
  await host.act('buzz', { team: '2' });
  await host.act('right');
  assert.equal(host.view.teams[1].score, 100);
  await host.act('close');

  await host.act('round', { to: 'last' });
  phones[1].send({ type: 'stake', amount: 100 });
  await phones[1].until((_, { refusals }) => refusals.length === 2);
  host.send({ type: 'wager', team: '1', amount: 100 });
  await host.until((view) => view.stakes.entries[0].wager === 100);
  await host.act('stakesNext');
  await host.act('stakesMark', { team: '1', verdict: 'right' });
  await settleStakes(host);
  assert.equal(host.view.teams[0].score, 100);
});

test('the switch works in the middle of a clue, and it survives a restart', async (t) => {
  const { world, host, phones } = await startedGame(t);
  await host.open('plain', 100);
  host.send({ type: 'buzzers', on: false });
  await phones[1].until((view) => view.state === 'off');
  await world.restart();
  const again = await world.connect('host');
  const phone = await world.connect('phone', { team: '1' });
  assert.equal(phone.view.state, 'off');
  again.send({ type: 'buzzers', on: true });
  const { round } = await phone.until((view) => view.state === 'open');
  phone.send({ type: 'buzz', round });
  await again.until((view) => view.clue.buzz === '1');
});
