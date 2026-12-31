// The buzzer. The server decides who was first; this page only asks, and then
// shows the answer as loudly as it can.

import { connect } from './conn.js';
import { $, colourOf, h, hexOf, inPoints, keep, num, shrink, signed } from './dom.js';
import { askForCode, closeGate } from './gate.js';
import { Led, ledFonts } from './led.js';
import { SERVER } from './mode.js';

// Without a server there is nothing to buzz.
if (!SERVER) location.replace('index.html');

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

// On the internet, the code that players scan carries the way in.
if (location.hash.length > 1) {
  keep.set('localStorage', 'joinCode', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}

let view = null;
let shown = '';
let sent = false;
let led;
const main = $('#main');

const line = connect({
  hello: () => ({ role: 'phone', team: myTeam, client: id, code: keep.get('localStorage', 'joinCode') }),
  onView: (next) => { closeGate(); view = next; draw(); },
  onDenied: ({ message }, retry) => askForCode({
    title: 'Join the game', text: 'Scan the code on the TV, or type it here.', message, onCode: (code) => { keep.set('localStorage', 'joinCode', code); retry(); },
  }),
  onRefused: () => { sent = false; $('.sent')?.classList.remove('sent'); },
  onLine: (up) => { $('#lost').hidden = up; if (!up) { sent = false; $('.sent')?.classList.remove('sent'); } },
});

ledFonts().then(() => {
  led = new Led($('#led'), { cols: 132, rows: 24, pitch: 6 });
  if (view) sign();
});

const teamList = () => view.teams;
const team = (teamId) => view.teams.find((t) => t.id === teamId);
const buzzPattern = { open: [35], you: [90, 50, 90, 50, 200], yourTeam: [90], late: [25], locked: [260], won: [60, 40, 60], rapidNext: [90], rapidGo: [200], champion: [100, 60, 100, 60, 400] };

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
    $('#score').textContent = view.phase === 'lobby' ? '' : num(mine.score);
    shrink($('#who'));
  }

  // A screen is rebuilt only when it becomes a different one. Rebuilding under a
  // finger loses the tap, and teammates change these screens all the time.
  const parts = [state, view.round, mine?.name, mine?.colour, view.points, view.place, view.by && team(view.by).name, view.phase === 'lobby',
    (state === 'pick' ? teamList() : []).map(({ id: teamId }) => teamId).join(), view.max];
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
    pick: 'TICKETS PLEASE', wait: view.phase === 'lobby' ? 'YOU ARE ON' : 'WATCH THE TV', hold: 'NOT YET', open: view.steal ? 'STEAL IT' : 'BUZZ IN', you: 'YOU ARE FIRST', yourTeam: 'YOUR TEAM IS IN',
    late: 'TOO LATE', locked: 'HOLD ON!', timeUp: 'TIME UP', won: 'RIGHT, RIGHT!', lost: 'HARD LUCK', stakesAnswer: 'YOUR ANSWER', wager: 'YOUR STAKE', off: 'WATCH THE TV', out: 'LAST STOP', rapidNext: 'YOUR TURN', rapidReady: 'GET READY', rapidGo: 'NON-STOP', champion: 'WINNER', runnerUp: 'LAST STOP',
  }[state];
  const clash = state === 'wager' && !view.ready && view.mine === null && view.mismatch;
  const alarm = ['late', 'locked', 'timeUp', 'out', 'lost'].includes(state) || clash;
  led.show({ rows: 24, enter: 'wipe', lines: [{ text: clash ? 'NOT MATCHING' : text, colour: alarm ? '#ff4a3d' : ['open', 'won', 'champion', 'rapidNext', 'rapidGo'].includes(state) ? colour : undefined }] });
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
  hold: () => quiet('Listen up', 'Your buzzer opens when the host has read the question.'),
  timeUp: () => quiet('Time up'),
  off: () => quiet('Watch the TV', 'This game is played without this page.'),
  out: () => shout('YOU’RE OUT', 'This is your stop. Heckle the others.'),

  open() {
    const button = h('button', { class: 'press', 'aria-label': 'Buzz' }, h('div', { class: 'knob' }, 'BUZZ', h('small', {}, view.steal ? `Steal ${num(view.points)}` : inPoints(view.points))));
    // Down, not up: the race is won on the way in.
    button.addEventListener('pointerdown', (event) => event.isPrimary && buzz(button));
    button.addEventListener('click', () => buzz(button));
    return button;
  },

  you: () => shout('YOU’RE IN', 'Say your answer out loud'),
  yourTeam: () => shout('TEAM IN', 'A teammate got there first. Help them answer.'),
  late: () => shout('TOO LATE', `${team(view.by).name} got in first. If they get it wrong, you can steal.`),
  locked: () => shout('LOCKED OUT', `That cost you ${inPoints(view.points)}.${view.phase === 'stakes' ? '' : ' You are back on the next ticket.'}`),
  won: () => shout(signed(view.points), 'Right, right!'),
  lost: () => shout(signed(-view.points), 'Not this time.'),
  stakesAnswer: () => shout('ANSWER', 'Every team answers. When it is your turn, say yours out loud.'),
  rapidNext: () => shout('UP NEXT', 'Your team plays next. The host starts your turn.'),
  rapidReady: () => shout('READY?', 'Send your answers on WhatsApp, with the question number. Say “next” to move on.'),
  rapidGo: () => shout('TYPE!', 'Send your answers on WhatsApp, with the question number. Say “next” to move on.'),
  champion: () => shout('YOU WON', 'Drinks are on everyone else'),
  runnerUp: () => shout(`No. ${view.place}`, 'Same bus next year?'),

  wager() {
    let dragging = false;
    let chosen = view.mine ?? view.wager;
    let mismatchSeen = view.mismatch?.id ?? null;
    const locked = () => view.ready || view.mine !== null;
    const title = h('h1');
    const amount = h('div', { class: 'amount' });
    const note = h('p');
    const lock = h('button', { class: 'lock', onclick: () => {
      settle();
      line.send(locked() ? { type: 'ready', on: false } : { type: 'stake', amount: chosen });
    } });
    const slider = h('input', { type: 'range', min: '0', max: String(view.max), step: view.max % 100 ? '1' : '100', 'aria-label': 'Your stake' });
    const show = (wager) => { slider.value = wager; amount.textContent = num(wager); };
    const set = (wager) => { chosen = wager; show(wager); };
    slider.addEventListener('input', () => { dragging = true; amount.textContent = num(snap(Number(slider.value))); });
    // Some phones miss the end of a drag, so locking in also takes the number on the screen.
    const settle = () => { if (dragging) { dragging = false; set(snap(Number(slider.value))); } };
    slider.addEventListener('change', () => { dragging = true; settle(); });
    const quick = [['Nothing', () => 0], ['Half', () => snap(view.max / 2)], ['All in', () => view.max]]
      .map(([label, value]) => h('button', { onclick: () => set(value()) }, label));
    const el = h('div', { class: 'form' }, title, amount, note, slider, h('div', { class: 'row' }, quick), lock);
    el.update = () => {
      const waiting = !view.ready && view.mine !== null;
      const clash = !locked() && view.mismatch;
      title.textContent = view.ready ? 'Locked in' : waiting ? 'Waiting for a teammate' : clash ? 'Not matching' : 'How much are you staking?';
      title.classList.toggle('bad', Boolean(clash));
      const alone = (team(view.me)?.phones ?? 0) < 2;
      note.textContent = view.ready ? `Your team stakes ${inPoints(view.wager)}. The question comes next.`
        : waiting ? `Another phone on your team has to lock in the same stake.${alone ? ' Yours is the only one, so tell the host your stake.' : ''}`
          : clash ? `Your team entered ${view.mismatch.amounts.map(num).join(' and ')}. Agree on one, then lock it in again.`
            : `You can go up to ${inPoints(view.max)}. Two of you must lock in the same stake. The question comes after.`;
      if (view.ready) set(view.wager);
      else if (waiting) set(view.mine);
      else if (!dragging) show(chosen);
      for (const control of [slider, ...quick]) control.disabled = locked();
      lock.textContent = locked() ? 'Change it' : 'Lock it in';
      if (clash && view.mismatch.id !== mismatchSeen) navigator.vibrate?.([260, 80, 260]);
      mismatchSeen = view.mismatch?.id ?? null;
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
