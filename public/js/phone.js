// The buzzer. The server decides who was first; this page only asks, and then
// shows the answer as loudly as it can.

import { connect } from './conn.js';
import { $, colourOf, h, hexOf, keep, rupees, signed } from './dom.js';
import { Led, ledFonts } from './led.js';

// The tab remembers its own team, and the phone remembers the last one, so a
// refresh or a second scan of the code goes straight back to the button.
const remember = (key, value) => { keep.set('sessionStorage', key, value); keep.set('localStorage', key, value); };
const recall = (key) => keep.get('sessionStorage', key) ?? keep.get('localStorage', key);
let id = keep.get('sessionStorage', 'phone');
if (!id) {
  id = Math.random().toString(36).slice(2, 12);
  keep.set('sessionStorage', 'phone', id);
}
let myTeam = recall('team') || null;

let view = null;
let shown = '';
let sent = false;
let led;
const main = $('#main');

const line = connect({
  hello: () => ({ role: 'phone', team: myTeam, client: id }),
  onView: (next) => { view = next; draw(); },
  onRefused: () => { sent = false; $('.sent')?.classList.remove('sent'); },
  onLine: (up) => { $('#lost').hidden = up; if (!up) { sent = false; $('.sent')?.classList.remove('sent'); } },
});

ledFonts().then(() => {
  led = new Led($('#led'), { cols: 132, rows: 24, pitch: 6 });
  if (view) sign();
});

const teamList = () => view.teams;
const team = (teamId) => view.teams.find((t) => t.id === teamId);
const buzzPattern = { open: [35], you: [90, 50, 90, 50, 200], yourTeam: [90], late: [25], locked: [260], won: [60, 40, 60], rapidPick: [90], rapidGo: [200], champion: [100, 60, 100, 60, 400] };

// ---------------------------------------------------------------- drawing

function draw() {
  const { state, me } = view;
  document.title = me ? `${team(me).name}: buzzer` : view.show.title;
  const mine = me && team(me);
  document.body.className = `s-${state}`;
  document.body.style.setProperty('--c', mine ? colourOf(mine) : 'var(--mustard)');
  document.body.style.setProperty('--by', view.by ? colourOf(team(view.by)) : 'transparent');
  $('#me').hidden = !mine;
  if (mine) {
    $('#who').textContent = mine.name;
    $('#score').textContent = view.phase === 'lobby' ? '' : rupees(mine.score);
  }

  // A screen is rebuilt only when it becomes a different one. Rebuilding under a
  // finger loses the tap, and teammates change these screens all the time.
  const parts = [state, view.round, mine?.name, mine?.colour, view.points, view.place, view.by && team(view.by).name, view.phase === 'lobby',
    (view.items ?? (state === 'pick' ? teamList() : [])).map((item) => item.letter ?? item.id).join(), view.max, view.category, view.prompt];
  const key = JSON.stringify(parts);
  const before = shown && JSON.parse(shown)[0];
  if (key !== shown) {
    shown = key;
    sent = false;
    main.replaceChildren(SCREENS[state]());
  }
  main.firstChild.update?.();
  if (before && before !== state && buzzPattern[state]) navigator.vibrate?.(buzzPattern[state]);
  if (led) sign();
}

function sign() {
  const { state, me } = view;
  const colour = me ? hexOf(team(me)) : undefined;
  const text = {
    pick: 'TICKETS PLEASE', wait: view.phase === 'lobby' ? 'YOU ARE ON' : 'WATCH THE TV', open: view.steal ? 'STEAL IT' : 'BUZZ IN', you: 'YOU ARE FIRST', yourTeam: 'YOUR TEAM IS IN',
    late: 'TOO LATE', locked: 'HOLD ON!', timeUp: 'TIME UP', won: 'RIGHT, RIGHT!', wager: 'YOUR STAKE', order: 'IN ORDER', answer: 'YOUR ANSWER', off: 'WATCH THE TV', out: 'LAST STOP', rapidPick: 'YOUR TURN', rapidReady: 'GET READY', rapidGo: 'NON-STOP', stakesWon: 'RIGHT, RIGHT!', stakesLost: 'HOLD ON!', champion: 'WINNER', runnerUp: 'LAST STOP',
  }[state];
  const alarm = ['late', 'locked', 'timeUp', 'stakesLost', 'out'].includes(state);
  led.show({ rows: 24, enter: 'wipe', lines: [{ text, colour: alarm ? '#ff4a3d' : ['open', 'won', 'stakesWon', 'champion', 'rapidPick', 'rapidGo'].includes(state) ? colour : undefined }] });
}

const shout = (big, small) => h('div', { class: 'shout' }, h('strong', {}, big), small && h('span', {}, small));
const quiet = (text, small) => h('div', { class: 'press' }, h('div', { class: 'knob' }, text, small && h('small', {}, small)));

const SCREENS = {
  pick() {
    const el = h('div', { class: 'pick' }, h('h1', {}, 'Pick your team'),
      view.teams.map((t) => h('button', { data: { team: t.id }, onclick: () => join(t.id) }, h('span'), h('small'))),
      h('p', {}, 'Any number of phones can join a team. Keep this page open and your screen on.'));
    el.update = () => view.teams.forEach((t) => {
      const button = $(`[data-team='${t.id}']`, el);
      button.style.setProperty('--c', colourOf(t));
      $('span', button).textContent = t.name;
      $('small', button).textContent = t.phones ? `${t.phones} on board` : '';
    });
    return el;
  },

  wait: () => quiet(view.phase === 'lobby' ? 'You are in' : 'Eyes on the TV', view.phase === 'lobby' ? 'This turns into your buzzer when a ticket opens.' : null),
  timeUp: () => quiet('Time up'),
  off: () => quiet('Buzzers are off', 'Watch the TV. The host marks who was first.'),
  out: () => shout('YOU’RE OUT', 'This is your stop. Heckle the others.'),

  open() {
    const button = h('button', { class: 'press', 'aria-label': 'Buzz' }, h('div', { class: 'knob' }, 'BUZZ', h('small', {}, view.steal ? `Steal ${rupees(view.points)}` : `For ${rupees(view.points)}`)));
    // Down, not up: the race is won on the way in.
    button.addEventListener('pointerdown', (event) => event.isPrimary && buzz(button));
    button.addEventListener('click', () => buzz(button));
    return button;
  },

  you: () => shout('YOU’RE IN', 'Say your answer out loud'),
  yourTeam: () => shout('TEAM IN', 'A teammate got there first. Help them answer.'),
  late: () => shout('TOO LATE', `${team(view.by).name} got in first. If they get it wrong, you can steal.`),
  locked: () => shout('LOCKED OUT', `That cost you ${rupees(view.points)}. You are back on the next ticket.`),
  won: () => shout(signed(view.points), 'Right, right!'),
  rapidPick: () => shout('PICK ONE', 'Choose an envelope on the TV and tell the host.'),
  rapidReady: () => shout('READY?', 'Your whole team can answer. Say pass to skip.'),
  rapidGo: () => shout('SHOUT!', 'Say your answers out loud. Say pass to skip.'),
  stakesWon: () => shout(signed(view.points), 'You called it'),
  stakesLost: () => shout(view.points ? rupees(-view.points) : '₹0', view.points ? 'Not this time' : 'Nothing staked, nothing lost'),
  champion: () => shout('YOU WON', 'Drinks are on everyone else'),
  runnerUp: () => shout(`No. ${view.place}`, 'Same bus next year?'),

  wager() {
    let dragging = false;
    const title = h('h1');
    const amount = h('div', { class: 'amount' });
    const lock = h('button', { class: 'lock', onclick: () => line.send({ type: 'ready', on: !view.ready }) });
    const slider = h('input', { type: 'range', min: '0', max: String(view.max), step: view.max % 100 ? '1' : '100', 'aria-label': 'Your stake' });
    const show = (wager) => { slider.value = wager; amount.textContent = rupees(wager); };
    const set = (wager) => { show(wager); line.send({ type: 'wager', amount: wager }); };
    slider.addEventListener('input', () => { dragging = true; amount.textContent = rupees(snap(Number(slider.value))); });
    slider.addEventListener('change', () => { dragging = false; set(snap(Number(slider.value))); });
    const el = h('div', { class: 'form' }, title, amount, h('p', {}, `On ${view.category}. You can go up to ${rupees(view.max)}.`), slider,
      h('div', { class: 'row' },
        h('button', { onclick: () => set(0) }, 'Nothing'), h('button', { onclick: () => set(snap(view.max / 2)) }, 'Half'), h('button', { onclick: () => set(view.max) }, 'All in')),
      lock);
    el.update = () => {
      title.textContent = view.ready ? 'Locked in' : 'How much are you staking?';
      lock.textContent = view.ready ? 'Change it' : 'Lock it in';
      if (!dragging) show(view.wager);
    };
    return el;
  },

  answer() {
    const title = h('h1', {}, view.prompt);
    const note = h('p');
    const input = h('input', { type: 'text', maxlength: '60', placeholder: 'Your answer', 'aria-label': 'Your answer', autocomplete: 'off', autocapitalize: 'sentences', enterkeyhint: 'done' });
    const lock = h('button', { class: 'lock', onclick: () => { input.blur(); line.send({ type: 'ready', on: !view.ready }); } });
    input.addEventListener('input', () => { line.send({ type: 'answer', text: input.value }); lock.disabled = !input.value.trim(); });
    input.addEventListener('keydown', (event) => event.key === 'Enter' && input.blur());
    const el = h('div', { class: 'form' }, title, input, note, lock);
    el.update = () => {
      // Never change the text under somebody who is typing it.
      if (document.activeElement !== input) input.value = view.answer;
      input.readOnly = view.ready;
      note.textContent = view.ready ? 'Locked in. The host has it.' : 'Your whole team shares this answer.';
      lock.textContent = view.ready ? 'Change it' : 'Lock it in';
      lock.disabled = !view.ready && !input.value.trim();
    };
    return el;
  },

  order() {
    const { items } = view;
    const title = h('h1');
    const lock = h('button', { class: 'lock', onclick: () => line.send({ type: 'ready', on: !view.ready }) });
    // Shown at once, without waiting for the server. Its next view settles it.
    const change = (message, order) => {
      if (!line.send({ type: 'order', ...message })) return;
      view = { ...view, order, ready: false };
      draw();
    };
    const tap = (letter) => {
      const { order } = view;
      const on = !order.includes(letter);
      change({ letter, on }, on ? [...order, letter] : order.filter((l) => l !== letter));
    };
    const stops = items.map(({ letter, name }) => h('button', { onclick: () => tap(letter) }, h('i'), name));
    const el = h('div', { class: 'form' }, title, h('div', { class: 'stops' }, stops),
      h('div', { class: 'row', style: { 'grid-template-columns': '1fr 2fr' } }, h('button', { onclick: () => change({ letters: [] }, []) }, 'Start over'), lock));
    el.update = () => {
      const { order, ready } = view;
      const full = order.length === items.length;
      title.textContent = ready ? 'Locked in' : full ? 'Happy with that?' : order.length ? 'What came next?' : 'Tap the oldest first';
      lock.textContent = ready ? 'Change it' : 'Lock it in';
      lock.disabled = !full;
      items.forEach(({ letter, name }, i) => {
        const at = order.indexOf(letter);
        stops[i].classList.toggle('on', at >= 0);
        stops[i].setAttribute('aria-label', at >= 0 ? `${name}, number ${at + 1}` : name);
        $('i', stops[i]).textContent = at >= 0 ? at + 1 : '';
      });
    };
    return el;
  },
};

const snap = (value) => (value >= view.max ? view.max : Math.round(value / 100) * 100);

function buzz(button) {
  if (sent || view.state !== 'open') return;
  sent = line.send({ type: 'buzz', round: view.round });
  if (!sent) return;
  button.classList.add('sent');
  navigator.vibrate?.(20);
}

function join(teamId) {
  myTeam = teamId;
  remember('team', teamId);
  line.send({ type: 'join', team: teamId });
}

$('#change').addEventListener('click', () => {
  myTeam = null;
  remember('team', '');
  line.send({ type: 'join', team: null });
});

// ---------------------------------------------------------------- keeping the screen on

// Phones go to sleep between clues. The proper wake lock needs https, which a
// laptop on home Wi-Fi does not have, so NoSleep falls back to a silent video.
const noSleep = window.NoSleep && new window.NoSleep();
const stayAwake = () => noSleep && !noSleep.isEnabled && noSleep.enable()?.catch?.(() => {});
document.addEventListener('click', stayAwake);
document.addEventListener('contextmenu', (event) => event.preventDefault());
