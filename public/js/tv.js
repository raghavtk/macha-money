// The show. It draws whatever the server says is on, and turns "what just
// happened" into a moment. It holds no game state, so a refresh is harmless.

import { bubble, bus, gossipScene } from './art.js';
import { connect } from './conn.js';
import { $, calm, colourOf, fit, h, hexOf, keep, nextYear, paper, qrSvg, rupees, shrink, signed } from './dom.js';
import { askForCode, closeGate } from './gate.js';
import { Led, ledFonts } from './led.js';
import { sound } from './sound.js';

const stage = $('#stage');
const body = $('#body');
const [STRIP, HALF, FULL] = [18, 54, 135];

let view = null;
let clockOffset = 0;
let lastCue = null;
let scene = { key: null };
let flash = null;
let led;
let line;

// ---------------------------------------------------------------- start

const resize = () => {
  const scale = Math.min(innerWidth / 1920, innerHeight / 1080);
  const left = (innerWidth - 1920 * scale) / 2;
  const top = (innerHeight - 1080 * scale) / 2;
  stage.style.transform = `translate(${left}px, ${top}px) scale(${scale})`;
};
addEventListener('resize', resize);
resize();

ledFonts().then(() => {
  led = new Led($('#led'), { cols: 240, rows: 135, sharp: devicePixelRatio * innerWidth > 2600 ? 2 : 1 });
  line = connect({
    hello: () => ({ role: 'tv', sound: sound.ready, key: keep.get('localStorage', 'hostKey') }),
    onView: receive,
    onDenied: ({ message }, retry) => askForCode({
      title: 'TV screen', text: 'Type the host code once on this device.', secret: true, message, onCode: (code) => { keep.set('localStorage', 'hostKey', code); retry(); },
    }),
    onLine: (up, why) => { $('#lost').hidden = up; if (why) $('#lost').textContent = why; },
  });
});

function receive(next) {
  closeGate();
  const before = view;
  view = next;
  clockOffset = next.now - Date.now();
  sound.muted = next.muted;
  document.title = next.show.title;
  if (before?.show.title !== next.show.title) printPaper(next.show.title);

  // Only play something that happened while this page was watching.
  const cue = before && next.cue && next.cue.id !== lastCue ? next.cue : null;
  lastCue = next.cue?.id ?? null;

  drawTeams(cue);
  drawScene(cue);
  if (cue) react(cue);
  drawSign();
}

const team = (id) => view.teams.find((t) => t.id === id);

// ---------------------------------------------------------------- moments

function react(cue) {
  sound.play(cue.kind, Number(cue.team));
  const who = cue.team && team(cue.team);

  if (cue.kind === 'wrong') {
    flashSign(cue.canSteal ? 1100 : 1500, {
      rows: HALF,
      enter: 'cut',
      lines: [{ text: 'HOLD ON!', colour: '#ff4a3d' }, { text: `${who.name}  ${rupees(-cue.points)}`, size: 'small', colour: hexOf(who) }],
    });
  } else if (cue.kind === 'steal') {
    flashSign(800, {
      rows: HALF,
      enter: 'wipe',
      lines: [{ text: 'SEAT STOLEN!', colour: hexOf(who) }, { text: `${who.name}  +${rupees(cue.points)}`, size: 'small', colour: '#ffffff' }],
    });
    confetti(who, 150);
  } else if (cue.kind === 'right') {
    confetti(who, view.stakes ? 150 : 70);
  } else if (cue.kind === 'board' && view.phase === 'board') {
    flashSign(1500, { rows: STRIP, enter: 'wipe', lines: [{ text: view.board.name, size: 'small' }] });
  } else if (cue.kind === 'timeUp' && view.rapid) {
    flashSign(1600, { rows: STRIP, enter: 'cut', lines: [{ text: 'TIME UP', size: 'small', colour: '#ff4a3d' }] });
  } else if (cue.kind === 'punchline') {
    flash = null;
    stage.classList.remove('shake');
    void stage.offsetWidth;
    stage.classList.add('shake');
  } else if (cue.kind === 'knockOut') {
    flash = null;
    stage.classList.remove('shake');
    void stage.offsetWidth;
    stage.classList.add('shake');
  } else if (cue.kind === 'winner') {
    flash = null;
    view.standings.filter((s) => s.place === 1).forEach((s) => confetti(team(s.team), 260, true));
  } else {
    flash = null;
  }
}

function flashSign(length, message) {
  if (calm()) length = Math.max(length, 1500);
  flash = { message };
  const mine = flash;
  setTimeout(() => {
    if (flash !== mine) return;
    flash = null;
    drawSign();
  }, length);
}

// ---------------------------------------------------------------- LED sign

function drawSign() {
  if (view.phase === 'winner' && !flash) return drawWinner();
  const message = flash?.message ?? steadyMessage();
  stage.dataset.sign = message.rows;
  led.show(message);
  return undefined;
}

const kannadaTurn = () => Math.floor(Date.now() / 3500) % 2 === 1;
setInterval(() => { if (view?.ready && view.phase === 'lobby' && !flash) drawSign(); }, 500);

function steadyMessage() {
  const { clue, stakes, phase, show } = view;
  const strip = (cells, extra = {}) => ({ rows: STRIP, enter: 'wipe', lines: [{ size: 'small', cells }], ...extra });
  const year = String(nextYear(view.now));

  if (!view.ready) return { rows: STRIP, lines: [{ text: 'BUS IS IN THE DEPOT', size: 'small' }] };
  if (phase === 'lobby') {
    // City buses switch their sign between Kannada and English.
    return { rows: STRIP, enter: 'wipe', lines: [{ text: kannadaTurn() ? `ಕೊನೆಯ ಬಸ್ ${year}` : `LAST BUS TO ${year}`, size: 'small' }] };
  }
  if (phase === 'board') {
    const left = view.board.columns.flatMap((c) => c.slots).filter((s) => !s.played).length;
    return strip([null, { text: left ? 'PICK A TICKET' : 'ALL TICKETS SOLD' }, { text: left ? `${left} LEFT` : '' }]);
  }
  if (phase === 'clue') return clue ? clueMessage(clue) : strip([null, { text: 'NO SERVICE' }, null]);
  if (phase === 'rapid') return rapidMessage(view.rapid);
  if (phase === 'stakes') return stakesMessage(stakes, year);
  return strip([null, { text: show.title }, null]);
}

function clueMessage(clue) {
  if (clue.punchline) return { rows: HALF, enter: 'wipe', lines: [{ text: clue.punchline, colour: '#ff6fb1' }] };
  if (clue.revealed) {
    const winner = clue.winner && team(clue.winner);
    return {
      rows: HALF,
      enter: 'wipe',
      lines: [
        { text: clue.answer, lit: clue.lit },
        winner && { text: `RIGHT, RIGHT! ${winner.name}`, size: 'small', colour: hexOf(winner) },
      ].filter(Boolean),
    };
  }
  if (clue.buzz) {
    const who = team(clue.buzz);
    return { rows: HALF, enter: 'blink', lines: [{ text: who.name, colour: hexOf(who) }, { text: 'STOP REQUESTED', size: 'small' }] };
  }
  const fare = { text: rupees(clue.points) };
  const say = (middle, right) => ({ rows: STRIP, enter: 'wipe', lines: [{ size: 'small', cells: [fare, middle, right] }] });
  if (clue.timeUp) return say({ text: 'TIME UP', colour: '#ff4a3d' }, null);

  const middle = callFor(clue);
  if (!clue.timer) return say(middle, null);
  const { cell, bar } = clock(clue.timer);
  return { ...say(middle, cell), enter: 'cut', bar };
}

/** What the sign says while the teams can still go for a question. */
function callFor({ locked, live }) {
  if (locked.length === view.teams.filter((t) => !t.out).length) return { text: 'NOBODY LEFT', colour: '#ff4a3d' };
  if (locked.length) return { text: 'STEAL IT', colour: '#ffffff' };
  if (view.buzzers && !live) return { text: 'LISTEN UP', colour: '#ffffff' };
  return { text: view.buzzers ? 'BUZZ IN' : 'WHO KNOWS IT?' };
}

/** The time left, as text for the sign and as a bar under it. */
function clock({ total, left, endsAt }) {
  const rest = endsAt ? Math.max(0, endsAt - Date.now() - clockOffset) : left;
  const seconds = Math.ceil(rest / 1000);
  return {
    cell: { text: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`, colour: seconds <= 5 ? '#ff4a3d' : undefined },
    bar: Math.round((rest / total) * 60) / 60,
  };
}

function rapidMessage({ title, next, turn }) {
  const strip = (cells, extra) => ({ rows: STRIP, enter: 'wipe', lines: [{ size: 'small', cells }], ...extra });
  if (!turn) {
    if (!next) return { rows: HALF, enter: 'wipe', lines: [{ text: title }, { text: 'END OF THE LINE', size: 'small', colour: '#ffffff' }] };
    const who = team(next);
    return { rows: HALF, enter: 'wipe', lines: [{ text: title }, { text: `${who.name}, PICK ONE`, size: 'small', colour: hexOf(who) }] };
  }
  const who = team(turn.team);
  if (turn.step === 'ready') return { rows: HALF, enter: 'wipe', lines: [{ text: who.name, colour: hexOf(who) }, { text: 'GET READY', size: 'small' }] };
  if (turn.step === 'over') return strip([{ text: `${turn.right} RIGHT`, colour: hexOf(who) }, null, { text: signed(turn.points), colour: '#5be08a' }]);
  const { cell, bar } = clock(turn.timer);
  return strip([cell, { text: turn.timer.endsAt ? 'NON-STOP' : 'HOLD ON', colour: '#ffffff' }, { text: `${turn.right} RIGHT`, colour: hexOf(who) }], { enter: 'cut', bar });
}

// The clock is drawn here from the end time the server set.
let lastSecond = null;
setInterval(() => {
  const timer = view?.clue?.timer ?? view?.rapid?.turn?.timer;
  if (!timer?.endsAt || flash) return;
  const second = Math.ceil((timer.endsAt - Date.now() - clockOffset) / 1000);
  if (second !== lastSecond && second > 0 && second <= 5) sound.play('tick');
  lastSecond = second;
  drawSign();
}, 100);

function stakesMessage(stakes, year) {
  if (stakes.out) {
    const who = team(stakes.out);
    return { rows: HALF, enter: 'blink', lines: [{ text: who.name, colour: hexOf(who) }, { text: 'THIS IS YOUR STOP', size: 'small', colour: '#ff4a3d' }] };
  }
  if (stakes.step === 'pick' || stakes.step === 'wager') {
    return { rows: HALF, enter: 'wipe', lines: [{ text: stakes.last ? `Last bus to ${year}` : stakes.name }, { text: stakes.step === 'pick' ? 'ALL ABOARD' : 'PLACE YOUR STAKES', size: 'small', colour: '#ffffff' }] };
  }
  const say = (cells, enter = 'wipe') => ({ rows: STRIP, enter, lines: [{ size: 'small', cells }] });
  const ordering = stakes.format === 'order';
  if (stakes.buzz && !stakes.revealed) {
    const who = team(stakes.buzz);
    const name = { text: who.name, colour: hexOf(who) };
    // The big sign would cover the things to put in order.
    if (ordering) return say([name, null, { text: rupees(stakes.stake) }], 'blink');
    return { rows: HALF, enter: 'blink', lines: [name, { text: `PLAYING FOR ${rupees(stakes.stake)}`, size: 'small' }] };
  }
  if (!stakes.revealed) return say([null, callFor(stakes), null]);

  const winner = stakes.winner && team(stakes.winner);
  if (!ordering) return { rows: HALF, enter: 'wipe', lines: [{ text: stakes.answer }, winner && { text: `RIGHT, RIGHT! ${winner.name}`, size: 'small', colour: hexOf(winner) }].filter(Boolean) };
  const { length } = stakes.shown;
  if (!length) return say([null, { text: 'DOORS CLOSING' }, null]);
  if (length < stakes.toShow) return say([null, { text: `STOP ${length} OF ${stakes.toShow}` }, null]);
  return say([null, winner ? { text: winner.name, colour: hexOf(winner) } : { text: 'NOBODY GOT IT' }, null]);
}

/** The whole wall is one LED board: fireworks made of bulbs, and a name. */
function drawWinner() {
  stage.dataset.sign = FULL;
  const winners = view.standings.filter((s) => s.place === 1).map((s) => team(s.team));
  const year = String(nextYear(view.now));
  const colours = [...winners.map(hexOf), '#ff9a2e', '#ffffff'];
  const cards = [`HAPPY ${year}!`, 'ಹೊಸ ವರ್ಷದ ಶುಭಾಶಯಗಳು'].map((wish) => {
    const card = new Led(document.createElement('canvas'), { cols: 240, rows: 135, pitch: 1 });
    card.compose({
      rows: 104,
      lines: [
        { text: winners.length > 1 ? 'IT IS A TIE' : 'THE WINNER', size: 'small', colour: '#ffffff' },
        ...winners.map((w) => ({ text: w.name, colour: hexOf(w) })),
        { text: wish, size: 'small' },
      ],
    });
    return card.frame.canvas;
  });
  const bursts = Array.from({ length: 9 }, (_, i) => ({ x: 20 + ((i * 83) % 200), y: 12 + ((i * 37) % 60), at: i * 0.42, colour: colours[i % colours.length] }));
  led.play(`winner:${view.cue?.id}:${winners.map((w) => w.name + w.colour).join()}`, (ctx, t) => {
    for (const burst of bursts) {
      const age = (t - burst.at + 3.8) % 3.8;
      if (t < burst.at || age > 1.7) continue;
      const reach = 34 * (1 - (1 - age / 1.7) ** 3);
      ctx.fillStyle = burst.colour;
      for (let ray = 0; ray < 18; ray += 1) {
        const angle = (ray / 18) * Math.PI * 2 + burst.x;
        for (let back = 0; back < 3; back += 1) {
          const r = reach - back * 3.2;
          if (r < 0 || (age > 1.1 && (ray + back + Math.floor(age * 14)) % 3)) continue;
          ctx.fillRect(Math.round(burst.x + Math.cos(angle) * r), Math.round(burst.y + Math.sin(angle) * r + age * age * 7), 1, 1);
        }
      }
    }
    const card = cards[Math.floor(t / 4) % 2];
    // The name keeps a dark edge, so it reads through the fireworks.
    ctx.globalCompositeOperation = 'destination-out';
    for (const [x, y] of [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [1, -1], [-1, 1]]) ctx.drawImage(card, x, y + 3);
    ctx.globalCompositeOperation = 'source-over';
    if (t > 0.9 || Math.floor(t * 4) % 2 === 0) ctx.drawImage(card, 0, 3);
  });
}

// ---------------------------------------------------------------- teams

const shownScores = new Map();

function drawTeams(cue) {
  const strip = $('#teams');
  const { clue, stakes, phase, rapid } = view;
  const race = clue ?? stakes;
  const playing = rapid?.turn?.team;
  strip.hidden = !view.ready;
  const up = phase === 'winner'
    ? view.standings.filter((s) => s.place === 1).map((s) => s.team)
    : [race?.revealed ? race.winner : race?.buzz, playing ?? rapid?.next].filter((id) => id && id !== stakes?.out);
  strip.classList.toggle('live', up.length > 0 && phase !== 'winner');

  if (strip.children.length !== view.teams.length) {
    strip.replaceChildren(...view.teams.map((t) => h('div', { class: 'plate', data: { team: t.id } },
      h('div', { class: 'number' }, t.id),
      h('div', { class: 'words' }, h('div', { class: 'name' }), h('div', { class: 'score' })))));
    shownScores.clear();
  }

  for (const t of view.teams) {
    const plate = $(`[data-team='${t.id}']`, strip);
    plate.style.setProperty('--c', colourOf(t));
    plate.classList.toggle('up', up.includes(t.id));
    plate.classList.toggle('off', Boolean(race && !race.revealed && race.locked.includes(t.id)));
    const name = $('.name', plate);
    if (name.textContent !== t.name) {
      name.textContent = t.name;
      shrink(name);
    }
    const score = $('.score', plate);
    plate.classList.toggle('gone', t.out);
    const instead = t.out ? 'Off the bus'
      : phase === 'lobby' ? (!view.buzzers ? 'Ready' : t.phones ? `${t.phones} aboard` : 'No phones yet')
        : stakes?.step === 'wager' && stakes.ready.includes(t.id) ? 'Locked in' : null;
    if (instead) {
      // Stops a score that is still rolling from writing over the words.
      shownScores.delete(t.id);
      score.textContent = instead;
    } else rollScore(score, t, cue);
    fitScore(score);
  }
}

// The plates get narrower when something needs the corner.
new ResizeObserver(() => document.querySelectorAll('.plate .name').forEach((name) => shrink(name))).observe($('#teams'));

const fitScore = (el) => { el.style.fontSize = /^[₹−\d]/.test(el.textContent) && el.textContent.length < 9 ? '' : '44px'; };

function rollScore(el, t, cue) {
  const from = shownScores.get(t.id);
  shownScores.set(t.id, t.score);
  if (from === undefined || from === t.score || !cue || calm() || document.hidden) {
    el.textContent = rupees(t.score);
    return;
  }
  if (cue.kind !== 'undo') {
    const change = t.score - from;
    const tag = h('div', { class: `delta ${change < 0 ? 'down' : ''}` }, signed(change));
    el.closest('.plate').append(tag);
    setTimeout(() => tag.remove(), 1500);
  }
  const start = performance.now();
  const step = (time) => {
    if (shownScores.get(t.id) !== t.score || !el.isConnected) return;
    const p = Math.min(1, Math.max(0, time - start) / 420);
    el.textContent = rupees(Math.round((from + (t.score - from) * (1 - (1 - p) ** 3)) / 10) * 10);
    if (p < 1) requestAnimationFrame(step);
    else el.textContent = rupees(t.score);
  };
  requestAnimationFrame(step);
  setTimeout(() => { if (shownScores.get(t.id) === t.score) el.textContent = rupees(t.score); }, 500);
}

// ---------------------------------------------------------------- scenes

function drawScene(cue) {
  const name = view.ready ? view.phase : 'closed';
  stage.dataset.scene = name;
  const { key, build, update } = SCENES[name]();
  if (scene.key !== key) {
    const from = scene.name;
    const el = h('div', { class: `scene ${name}` });
    body.replaceChildren(el);
    scene = { key, name, el };
    build(el, { from, cue });
  }
  update?.(scene.el, cue);
}

const SCENES = {
  closed: () => ({
    key: 'closed',
    build: (el) => el.append(h('p', {}, 'The questions are not ready yet. The host screen says why.')),
  }),

  lobby: () => ({
    key: `lobby:${view.show.title}:${view.join.url}:${view.buzzers}`,
    build(el) {
      const words = view.show.title.split(' ');
      const title = h('h1', { class: 'painted' }, words.map((word) => h('span', {}, word)));
      const left = h('div', { style: { 'align-self': 'center', 'min-width': '0' } }, title, h('p', { class: 'when' }, view.show.event));
      const right = view.join.qr
        ? h('div', { class: `pass paper torn ${view.join.code ? 'coded' : ''}`, style: { '--paper': 'var(--paper-3)' } },
          h('h2', {}, 'Scan for your buzzer'), qrSvg(view.join.qr), h('p', { class: 'site' }, view.join.url.replace(/^https?:\/\//, '')), view.join.code && h('p', {}, `Code ${view.join.code}`))
        : view.buzzers && h('div', { class: 'pass paper torn' }, h('h2', {}, 'No Wi-Fi found'), h('p', { style: { 'white-space': 'normal' } }, 'The host marks who was first.'));
      el.classList.toggle('alone', !right);
      el.append(...[left, right].filter(Boolean));
      if (view.join.qr) shrink($('.site', el), 20);
      const longest = Math.max(...words.map((word) => word.length), words.length * 2.4);
      title.style.fontSize = `${Math.min(340, Math.floor(1760 / longest))}px`;
    },
  }),

  board: () => ({
    key: `board:${view.board.number}:${view.buzzers}:${JSON.stringify(view.board.columns.map((c) => [c.title, c.slots.map((s) => s.points)]))}`,
    build(el, { cue }) {
      const { columns } = view.board;
      el.style.setProperty('--cols', columns.length);
      const titles = columns.map((column) => h('h2', {}, column.title));
      el.append(
        h('div', { class: 'titles' }, titles),
        h('div', { class: 'rack' }, columns.map((column, x) => h('div', { class: 'column' },
          column.slots.map((slot, y) => h('div', { class: 'slot', style: { '--paper': paper(y), '--n': x + y } }))))),
      );
      if (view.join.qr) el.append(h('div', { class: 'join-corner' }, qrSvg(view.join.qr, 1), h('b', {}, 'Scan to join')));
      const rows = Math.max(...columns.map((c) => c.slots.length));
      if (rows > 5) el.querySelectorAll('.column').forEach((c) => { c.style.gridAutoRows = `${Math.floor(555 / rows) - 11}px`; });
      titles.forEach((t) => { for (let size = 50; size > 22; size -= 1) { t.style.fontSize = `${size}px`; if (t.scrollWidth <= t.clientWidth + 1 && t.offsetHeight <= 128) break; } });
      if (cue?.kind === 'board') el.classList.add('deal');
    },
    update(el) {
      view.board.columns.forEach((column, x) => column.slots.forEach((slot, y) => {
        const cell = el.querySelectorAll('.column')[x].children[y];
        const state = slot.played ? `gone:${slot.winner}` : 'here';
        if (cell.dataset.state === state) return;
        cell.dataset.state = state;
        cell.classList.toggle('gone', slot.played);
        const winner = slot.winner && team(slot.winner);
        cell.replaceChildren(...(slot.played
          ? [h('div', { class: 'stub' }), winner && h('div', { class: 'punch', style: { '--c': colourOf(winner) } })].filter(Boolean)
          : [h('div', { class: 'pad' }, h('i'), h('b', {}, rupees(slot.points)))]));
      }));
    },
  }),

  clue: () => ({
    key: view.clue ? `clue:${view.clue.id}:${view.clue.prompt}:${view.clue.spare}` : 'clue:none',
    build(el, { from, cue }) {
      const { clue } = view;
      if (!clue) return el.append(h('div', { class: 'missing' }, 'This clue has gone.'));
      el.classList.add(clue.format === 'script' ? 'gossip' : 'plain');
      const ticket = h('div', { class: 'ticket', style: { '--paper': paper(clue.row) } }, (BODIES[clue.format] ?? BODIES.text)(clue));
      el.append(ticket);
      ticket.querySelectorAll('[data-fit]').forEach((box) => fit(box, Number(box.dataset.fit)));
      if (cue?.kind === 'open' && !calm()) flyIn(ticket, clue, from);
      return undefined;
    },
    update(el, cue) {
      const { clue } = view;
      if (!clue) return;
      el.classList.toggle('joined', clue.revealed);
      el.classList.toggle('deal-in', cue?.kind === 'right' || cue?.kind === 'steal' || cue?.kind === 'reveal');
      $('.ticket', el).classList.toggle('hush', clue.revealed);
      LATE[clue.format]?.(el, clue);
      const heading = $('header h2', el);
      if (heading && heading.dataset.title !== clue.title) {
        // The category had another name all along.
        const old = heading.dataset.title;
        heading.dataset.title = clue.title;
        heading.replaceChildren(h('span', { class: 'old' }, h('s', {}, old), h('em', {}, clue.title)));
      }
    },
  }),

  rapid: () => {
    const { turn } = view.rapid;
    const part = turn?.step ?? 'pick';
    return {
      key: `rapid:${part}:${turn?.id}`,
      build(el) { RAPID[part].build(el, view.rapid); },
      update(el) { RAPID[part].update?.(el, view.rapid); },
    };
  },

  stakes: () => {
    const { stakes } = view;
    const racing = { text: ['text', 'text'], order: ['order', 'stops'] };
    const part = racing[stakes.format]?.[['question', 'reveal'].indexOf(stakes.step)] ?? stakes.step;
    return {
      key: `stakes:${part}:${view.buzzers}`,
      build(el) { STAKES[part].build(el, stakes); },
      update(el, cue) { STAKES[part].update?.(el, stakes, cue); },
    };
  },

  winner: () => ({ key: 'winner', build() {} }),
};

/** The ticket tears off its pad and flies to the middle. */
function flyIn(ticket, clue, from) {
  const cols = view.board.columns.length;
  const width = (1840 - 16 * (cols - 1)) / cols;
  const x = 40 + clue.column * (width + 16) + width / 2 - 960;
  const y = 312 + clue.row * 111 + 50 - 520;
  const start = from === 'board'
    ? `translate(${x}px, ${y}px) scale(${width / 1720}, .15) rotate(-7deg)`
    : 'translateY(-500px) rotate(5deg)';
  ticket.animate([
    { transform: start, transformOrigin: '50% 50%' },
    { transform: 'scale(1.03) rotate(.8deg)', transformOrigin: '50% 50%', offset: 0.72 },
    { transform: 'none', transformOrigin: '50% 50%' },
  ], { duration: 360, easing: 'cubic-bezier(.2,.75,.3,1)' });
}

// ---------------------------------------------------------------- clue formats

const heading = (clue) => h('header', {},
  h('h2', { data: { title: clue.title } }, clue.spare ? `${clue.title} (spare)` : clue.title), h('p', {}, clue.rule), h('div', { class: 'fare' }, rupees(clue.points)));
const sheet = (clue, ...ask) => h('div', { class: 'sheet paper torn' }, heading(clue), ...ask);
const box = (max, text, cls = 'prompt') => h('div', { class: `fitbox ${cls}`, data: { fit: max } }, h('span', {}, text));

const BODIES = {
  text: (clue) => sheet(clue, h('div', { class: 'ask' }, box(150, clue.prompt))),
  letters: (clue) => sheet(clue, h('div', { class: 'ask letters' }, h('div', { class: 'route' }, clue.letters), box(112, clue.prompt))),
  sort: (clue) => sheet(clue, h('div', { class: 'ask sorting', style: { '--n': clue.names.length } },
    clue.names.map((name) => h('div', { class: 'card' }, h('strong', {}, name),
      h('div', {}, h('div', { class: 'box' }, 'Pokémon'), h('div', { class: 'box' }, 'Pharmacy')))))),
  pair: (clue) => h('div', { class: 'halves' },
    h('div', { class: 'paper' }, h('header', {}, h('h2', { data: { title: clue.title } }, clue.title), h('p', {}, clue.rule)), box(104, clue.parts[0])),
    h('div', { class: 'paper' }, h('header', { class: 'end' }, h('div', { class: 'fare' }, rupees(clue.points))), box(104, clue.parts[1]))),
  trio: (clue) => sheet(clue, h('div', { class: 'ask links' },
    h('ul', {}, clue.parts.map((part) => h('li', {}, h('span', { data: { part: '' } }, part)))),
    h('svg', { viewBox: '0 0 520 420', preserveAspectRatio: 'xMaxYMid meet' },
      h('path', { svg: true, d: 'M0 70h110q60 0 90 50l70 90h90', stroke: '#c4161c' }),
      h('path', { svg: true, d: 'M0 210h360', stroke: '#1f6fd0' }),
      h('path', { svg: true, d: 'M0 350h110q60 0 90-50l70-90h90', stroke: '#0a7443' }),
      h('circle', { svg: true, class: 'hub', cx: 400, cy: 210, r: 104 }),
      h('text', { svg: true, class: 'mark', x: 400, y: 264 }, '?')))),
  review: (clue) => sheet(clue, h('div', { class: 'ask review' }, h('div', { class: 'slip' },
    h('div', { class: 'who' }, h('i', {}, 'A'), 'Anonymous', h('div', { class: 'stars', role: 'img', 'aria-label': 'One star out of five' },
      Array.from({ length: 5 }, (_, i) => h('svg', { viewBox: '0 0 24 24' },
        h('path', { svg: true, d: 'M12 1.8l3.1 6.6 7.2.9-5.3 5 1.4 7.1L12 17.9l-6.4 3.5L7 14.300 1.700 9.300l7.200-.900z', fill: i ? 'none' : '#f3a712', stroke: i ? '#b9b3c9' : '#c98200', 'stroke-width': 1.6, 'stroke-linejoin': 'round' }))))),
    box(104, `“${clue.prompt}”`)))),
  word: (clue) => sheet(clue, h('div', { class: 'ask word' }, box(300, clue.prompt, 'big'), h('div', { class: 'slips' }))),
  script: (clue) => [gossipScene(), bubble(), h('div', { class: 'caption paper torn', style: { '--paper': paper(clue.row) } },
    h('div', {}, h('h2', {}, clue.prompt), h('p', {}, clue.rule)), h('div', { class: 'fare' }, rupees(clue.points)))],
};

// Things that turn up on a clue after it has opened.
const LATE = {
  sort(el, clue) {
    // One size for every name, so a long one does not make its own card look different.
    const names = [...el.querySelectorAll('.card strong')];
    for (let size = 104; size > 30 && names.some((name) => name.scrollWidth > name.clientWidth); size -= 2) {
      names.forEach((name) => { name.style.fontSize = `${size}px`; });
    }
    if (!clue.groups) return el.querySelectorAll('.stamp').forEach((stamp) => stamp.remove());
    return el.querySelectorAll('.card').forEach((card, i) => {
      if ($('.stamp', card)) return;
      const group = clue.groups[i];
      card.append(h('div', { class: `stamp ${group}`, style: { '--n': i } }, group === 'pokemon' ? 'POKÉMON' : 'PHARMACY'));
    });
  },
  trio(el, clue) {
    $('.mark', el).textContent = clue.revealed ? '!' : '?';
    el.querySelectorAll('[data-part]').forEach((part) => {
      for (let size = 80; size > 34 && part.offsetWidth > part.parentElement.clientWidth; size -= 2) part.style.fontSize = `${size}px`;
    });
  },
  word(el, clue) {
    const slips = [clue.meaning && `“${clue.meaning}”`, clue.hint && `Hint: ${clue.hint}`].filter(Boolean);
    const row = $('.slips', el);
    if (row.dataset.now === slips.join('|')) return;
    row.dataset.now = slips.join('|');
    row.replaceChildren(...slips.map((text) => h('span', {}, text)));
  },
};

// ---------------------------------------------------------------- rapid fire

const MARKS = { right: 'M4 13l5.500 5.500L20 7', wrong: 'M6 6l12 12M18 6L6 18', pass: 'M5 12h14' };
const MARK_NAMES = { right: 'Right', wrong: 'Wrong', pass: 'Passed' };
const mark = (kind) => h('svg', { viewBox: '0 0 24 24', class: `mark-${kind}`, role: 'img', 'aria-label': MARK_NAMES[kind] },
  h('path', { svg: true, d: MARKS[kind], fill: 'none', stroke: 'currentColor', 'stroke-width': 3.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));

const RAPID = {
  pick: {
    build: (el, { envelopes }) => el.append(h('div', { class: 'envelopes', style: { '--n': envelopes.length } },
      envelopes.map(({ letter, title }, i) => h('div', { class: 'envelope', style: { '--paper': paper(i) } }, h('div', { class: 'flap' }), h('div', { class: 'seal' }, letter), h('p', {}, title))))),
    update(el, { envelopes }) {
      el.querySelectorAll('.envelope').forEach((envelope, i) => {
        const { title, team: id, right } = envelopes[i];
        const who = id && team(id);
        envelope.classList.toggle('used', Boolean(who));
        if (who) envelope.style.setProperty('--c', colourOf(who));
        $('p', envelope).replaceChildren(who ? who.name : title, who ? h('b', {}, `${right} right`) : '');
      });
    },
  },
  ready: {
    build: (el, { title, seconds, turn }) => el.append(h('div', { class: 'intro' },
      h('h2', {}, turn.title || title), h('p', {}, h('b', {}, `${seconds} seconds, ${turn.total} questions`)), h('p', {}, 'Say pass to skip. Wrong answers cost nothing.'))),
  },
  running: {
    build(el, { turn }) {
      el.classList.add('clue');
      el.append(h('div', { class: 'ticket express', style: { '--c': colourOf(team(turn.team)) } }, h('div', { class: 'sheet paper torn' },
        h('header', {}, h('h2', {}, turn.title), h('div', { class: 'fare' })), h('div', { class: 'ask' }),
        h('div', { class: 'coupons' }, Array.from({ length: turn.total }, (_, i) => h('div', { class: 'coupon' }, i + 1))))));
    },
    update(el, { turn }) {
      const at = turn.marks.length;
      const ask = $('.ask', el);
      el.querySelectorAll('.coupon').forEach((coupon, i) => {
        const state = turn.marks[i] ?? (i === at ? 'now' : '');
        if (coupon.dataset.state === state) return;
        coupon.dataset.state = state;
        coupon.replaceChildren(i < at ? mark(state) : String(i + 1));
      });
      if (ask.dataset.now === `${at}:${turn.prompt}`) return;
      ask.dataset.now = `${at}:${turn.prompt}`;
      $('.sheet', el).style.setProperty('--paper', paper(at));
      $('.fare', el).textContent = `${at + 1} of ${turn.total}`;
      const question = box(150, turn.prompt);
      ask.replaceChildren(question);
      fit(question, 150);
    },
  },
  over: {
    build: (el, { turn }) => el.append(h('ol', { class: 'tally', style: { '--rows': Math.ceil(turn.total / 2) } })),
    update(el, { turn }) {
      const key = JSON.stringify([turn.marks, turn.heard]);
      const list = $('.tally', el);
      if (list.dataset.now === key) return;
      list.classList.toggle('settled', Boolean(list.dataset.now));
      list.dataset.now = key;
      list.replaceChildren(...turn.heard.map(({ prompt, answer }, i) => h('li', { class: 'heard paper', data: { mark: turn.marks[i] ?? '' }, style: { '--n': i, '--c': colourOf(team(turn.team)) } },
        h('div', { class: 'tick' }, turn.marks[i] ? mark(turn.marks[i]) : ''), h('div', {}, h('p', {}, prompt), h('strong', {}, answer)))));
      list.querySelectorAll('strong, p').forEach((text) => shrink(text, 18));
    },
  },
};

// ---------------------------------------------------------------- the stakes round

const STAKES = {
  pick: {
    build: (el, stakes) => el.append(h('div', { class: 'intro' }, h('h2', {}, stakes.name),
      h('p', {}, 'You see the category and stake your points in secret. Then one question goes up, and the first team in plays for its stake.'),
      stakes.knockOut && h('p', {}, h('b', {}, 'Afterwards, the lowest score gets off the bus.')))),
  },
  wager: {
    build: (el, stakes) => el.append(h('div', { class: 'intro' }, h('p', {}, h('b', {}, `${stakes.name}. The category is`)),
      h('div', { class: 'category paper torn' }, h('h2', {}, stakes.category)),
      h('p', {}, `The first team in answers for its stake. Right wins it, wrong loses it.${stakes.knockOut ? ' Last place gets off the bus.' : ''}`))),
    update(el) {
      shrink($('.category h2', el), 40);
    },
  },
  text: {
    build(el, stakes) {
      el.classList.add('clue');
      const ticket = h('div', { class: 'ticket', style: { '--paper': 'var(--paper-3)' } }, h('div', { class: 'sheet paper torn' },
        h('header', {}, h('h2', {}, stakes.category), h('p', {}, 'First team in answers for its stake.')), h('div', { class: 'ask' }, box(170, stakes.prompt))));
      el.append(ticket);
      fit($('.fitbox', ticket), 170);
    },
    update: (el, stakes) => $('.ticket', el).classList.toggle('hush', stakes.revealed),
  },
  order: {
    build(el, stakes) {
      el.append(h('p', { class: 'hint', style: { top: '184px' } }, `First team in: say the letters, oldest to newest. ${stakes.needed} in the right spot wins.`),
        h('div', { class: 'route picks', style: { top: '60px' } }, h('div', { class: 'stops', style: { '--n': stakes.items.length } },
          stakes.items.map((item, i) => h('div', { class: 'stop' }, h('div', { class: 'here paper', style: { '--paper': paper(i) } }, h('b', {}, item.letter), h('strong', {}, item.name), h('i', { class: 'said' })))))));
    },
    /** Shows the order the team is calling out, as the host taps it in. */
    update(el, stakes) {
      el.querySelectorAll('.said').forEach((mark, i) => {
        const at = stakes.said?.indexOf(stakes.items[i].letter) ?? -1;
        mark.textContent = at < 0 ? '' : at + 1;
        mark.style.setProperty('--c', stakes.buzz ? colourOf(team(stakes.buzz)) : '');
      });
    },
  },
  stops: {
    build(el, stakes) {
      el.append(h('div', { class: 'route' },
        h('div', { class: 'ends' }, h('span', {}, 'Oldest'), h('span', {}, 'Newest')),
        h('div', { class: 'road' }), bus(),
        h('div', { class: 'stops', style: { '--n': stakes.toShow } }, Array.from({ length: stakes.toShow }, () => h('div', { class: 'stop unknown' }, h('div', { class: 'pin' }), h('div', { class: 'here' }, h('b', {}, '?')))))));
    },
    update(el, stakes, cue) {
      el.querySelectorAll('.stop').forEach((stop, i) => {
        const item = stakes.shown[i];
        const state = item ? item.letter : '?';
        if (stop.dataset.state === state) return;
        stop.dataset.state = state;
        stop.className = `stop ${item ? 'known' : 'unknown'} ${item && cue?.kind === 'stop' && i === stakes.shown.length - 1 ? 'fresh' : ''}`;
        const here = item
          ? h('div', { class: 'here paper', style: { '--paper': paper(i) } }, h('b', {}, item.letter), h('strong', {}, item.name), h('time', {}, item.date),
            h('div', { class: 'got' }, item.gotIt.map((id) => h('i', { style: { '--c': colourOf(team(id)) } }, id))))
          : h('div', { class: 'here' }, h('b', {}, '?'));
        stop.replaceChildren(h('div', { class: 'pin' }), here);
      });
      const at = stakes.shown.length;
      const width = 1800 / stakes.toShow;
      $('.bus', el).style.transform = `translateX(${at ? (at - 0.5) * width - 110 : -210}px)`;
    },
  },
};

// ---------------------------------------------------------------- paper and confetti

/** Prints the show's name faintly across every ticket. */
function printPaper(title) {
  const safe = title.toUpperCase().replace(/[<>&"']/g, '');
  const width = safe.length * 15 + 40;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='56'><g fill='#221642' fill-opacity='.075' font-family='Arial' font-weight='700' font-size='19'><text x='6' y='21'>${safe}</text><text x='${6 - width / 2}' y='49'>${safe}</text><text x='${6 + width / 2}' y='49'>${safe}</text></g></svg>`;
  document.documentElement.style.setProperty('--underprint', `url("data:image/svg+xml,${encodeURIComponent(svg)}")`);
}

let scraps = [];
let raining = false;

/** Punched ticket scraps, thrown from the team's plate. */
function confetti(who, count, everywhere = false) {
  if (calm() || document.hidden) return;
  const plate = $(`[data-team='${who.id}']`).getBoundingClientRect();
  const scale = stage.getBoundingClientRect().width / 1920;
  const x = (plate.left + plate.width / 2 - stage.getBoundingClientRect().left) / scale;
  const css = getComputedStyle(document.documentElement);
  const colours = [hexOf(who), hexOf(who), '#fff', ...[1, 2, 3, 4, 5].map((n) => css.getPropertyValue(`--paper-${n}`))];
  for (let i = 0; i < count; i += 1) {
    scraps.push({
      x: everywhere ? Math.random() * 1920 : x, y: everywhere ? -Math.random() * 900 : 930,
      vx: (Math.random() - 0.5) * (everywhere ? 200 : 1300), vy: everywhere ? 200 + Math.random() * 200 : -700 - Math.random() * 900,
      w: 14 + Math.random() * 20, h: 10 + Math.random() * 12, spin: Math.random() * 6, turn: (Math.random() - 0.5) * 12, colour: colours[i % colours.length], round: i % 4 === 0,
    });
  }
  if (!raining) {
    raining = true;
    let last = performance.now();
    const ctx = $('#confetti').getContext('2d');
    const step = (time) => {
      const dt = Math.min(0.04, (time - last) / 1000);
      last = time;
      ctx.clearRect(0, 0, 1920, 1080);
      scraps = scraps.filter((s) => s.y < 1120);
      for (const s of scraps) {
        s.vy = Math.min(s.vy + 1700 * dt, 430);
        s.vx *= 1 - 1.4 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.spin += s.turn * dt;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.spin);
        ctx.scale(1, Math.cos(s.spin * 2.3));
        ctx.fillStyle = s.colour;
        if (s.round) {
          ctx.beginPath();
          ctx.arc(0, 0, s.h / 1.6, 0, 7);
          ctx.fill();
        } else ctx.fillRect(-s.w / 2, -s.h / 2, s.w, s.h);
        ctx.restore();
      }
      if (scraps.length) requestAnimationFrame(step);
      else {
        raining = false;
        ctx.clearRect(0, 0, 1920, 1080);
      }
    };
    requestAnimationFrame(step);
  }
}

// ---------------------------------------------------------------- the one click

const unlock = async () => {
  const ok = await sound.unlock();
  $('#unlock').hidden = ok;
  line?.send({ type: 'sound', on: ok });
};
addEventListener('pointerdown', unlock);
addEventListener('keydown', unlock);
$('#unlock').addEventListener('click', () => document.documentElement.requestFullscreen?.().catch(() => {}));

let idle;
const wake = () => {
  document.body.classList.remove('idle');
  clearTimeout(idle);
  idle = setTimeout(() => document.body.classList.add('idle'), 2500);
};
addEventListener('pointermove', wake);
wake();
