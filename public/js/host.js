// The host's controls. The screen always answers two questions: what do I say,
// and what do I press next. Every change goes to the server and comes back as
// a new view; nothing here is the truth.

import { connect } from './conn.js';
import { $, colourOf, h, keep, paper, qrSvg, rupees, shrink, signed } from './dom.js';
import { askForCode, closeGate } from './gate.js';
import { SERVER } from './mode.js';

const COLOURS = ['marigold', 'sky', 'parrot', 'rani', 'jacaranda', 'jasmine'];
const GUARD = 350;

let view = null;
let line;
let dockKey = '';
let dockChanged = 0;
let armed = true;
let clockOffset = 0;
let picked = false;

// The key arrives in the link once, then lives in this browser.
if (location.hash.length > 1) {
  keep.set('localStorage', 'hostKey', location.hash.slice(1));
  history.replaceState(null, '', location.pathname);
}

line = connect({
  hello: () => ({ role: 'host', key: keep.get('localStorage', 'hostKey') }),
  onView: (next) => { closeGate(); view = next; clockOffset = next.now - Date.now(); draw(); if (picked) questionsArrived(); },
  onRefused: toast,
  onLine: (up, why) => { $('#lost').hidden = up; if (why) $('#lost').textContent = why; },
  onDenied: ({ ask, message }, retry) => (ask ? askForCode({
    title: 'Host screen', text: 'Type the host code to get the answers and the controls.', secret: true, message, onCode: (code) => { keep.set('localStorage', 'hostKey', code); retry(); },
  }) : document.body.replaceChildren(h('div', { class: 'denied' },
    h('h1', {}, 'This is the host\'s screen'),
    h('p', {}, 'Open it on the laptop that runs the game. To host from this phone, press More on the laptop\'s host screen and scan the code there.'),
    h('p', {}, h('a', { href: '/', style: { color: 'var(--mustard)' } }, 'Here to play? Get your buzzer.'))))),
});

const act = (type, extra = {}) => {
  if (!line.send({ type, rev: view.rev, ...extra })) toast('Not connected. Try again in a second.');
};
const team = (id) => view.teams.find((t) => t.id === id);
const playing = () => view.teams.filter((t) => !t.out);
const teamStyle = (t) => ({ '--c': colourOf(t) });

function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3200);
}

// ---------------------------------------------------------------- drawing

const drawn = {};
/** Redraws a part only when its data changed, and never under a typing finger. */
function part(id, data, build) {
  const key = JSON.stringify(data);
  const el = $(`#${id}`);
  if (drawn[id] === key) return false;
  const typing = el.contains(document.activeElement) && document.activeElement.matches('input:not([type=file])');
  if (typing && drawn[`${id}:kind`] === data.kind) {
    document.activeElement.addEventListener('blur', () => setTimeout(draw), { once: true });
    return false;
  }
  drawn[id] = key;
  drawn[`${id}:kind`] = data.kind;
  el.replaceChildren(...[build()].flat(Infinity).filter(Boolean));
  fitNames(el);
  return true;
}

/** Team names get smaller rather than being cut off. */
const fitNames = (el) => el.querySelectorAll('.scores small, .team span').forEach((name) => shrink(name));
addEventListener('resize', () => fitNames(document));

function draw() {
  document.title = `Host: ${view.show.title}`;
  const undo = $('#undo');
  undo.disabled = !view.undo;
  $('.what', undo).textContent = view.undo ? `Undo: ${view.undo.label}` : 'Nothing to undo';
  const mute = $('#mute');
  if (mute.dataset.off !== String(view.muted)) {
    mute.dataset.off = String(view.muted);
    mute.classList.toggle('on', view.muted);
    mute.setAttribute('aria-label', view.muted ? 'Sound is off. Turn it on' : 'Sound is on. Turn it off');
    mute.replaceChildren(h('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
      h('path', { svg: true, d: 'M3 9v6h4l6 5V4L7 9z', fill: 'currentColor' }),
      h('path', { svg: true, d: view.muted ? 'M16.500 9l5 6m0-6l-5 6' : 'M16.500 8.500a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12', fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' })),
    h('span', {}, view.muted ? 'Sound off' : 'Sound on'), h('kbd', {}, 'M'));
  }

  part('alerts', { problems: view.problems, notice: view.notice, tvs: view.tvs, quiet: view.tvs > 0 && !view.tvSound && !view.muted, lobby: view.phase === 'lobby' }, alerts);
  const race = view.clue ?? view.stakes;
  document.body.dataset.phase = view.phase;
  $('#scores').hidden = view.phase === 'lobby';
  part('scores', { teams: view.teams, locked: race?.locked }, () => view.teams.map((t) => h('button', {
    style: teamStyle(t), class: t.out ? 'gone' : race?.locked.includes(t.id) ? 'out' : '', 'aria-label': `${t.name}, ${rupees(t.score)}${t.out ? ', out of the game' : ''}. Edit score`, onclick: () => editScore(t.id),
  }, h('small', {}, t.name), h('b', {}, t.out ? 'Out' : rupees(t.score)))));

  const screen = view.ready ? SCREENS[view.phase]() : SCREENS.broken();
  const { turn } = view.rapid ?? {};
  const place = `${view.phase}:${view.clue?.id ?? view.stakes?.step ?? (turn ? turn.id + turn.step : view.board?.id)}`;
  part('main', { kind: place, ...screen.data }, screen.main);
  if (drawn.place !== place) $('#main').scrollTop = 0;
  drawn.place = place;

  if (part('dock', { kind: 'dock', ...screen.dockData }, screen.dock)) {
    // In rapid fire the buttons look the same for every question, but a new question makes them new.
    const shape = [turn?.marks.length, ...[...$('#dock').querySelectorAll('button')].map((b) => b.textContent)].join('|');
    if (shape !== dockKey) dockChanged = performance.now();
    dockKey = shape;
  }
}

function alerts() {
  const out = [];
  if (view.problems.length) {
    out.push(h('div', { class: 'alert', role: 'alert' },
      view.ready ? 'The questions have a problem. The game carries on with the last good version.' : `The questions have a problem. ${view.picksQuestions ? 'Fix them, then choose the folder again.' : 'Fix them and save, and the game picks it up.'}`,
      h('ul', {}, view.problems.slice(0, 6).map((p) => h('li', {}, p))), view.problems.length > 6 && h('p', {}, `And ${view.problems.length - 6} more.`)));
  }
  if (view.notice) out.push(h('div', { class: 'alert' }, view.notice));
  if (view.phase !== 'lobby') {
    if (!view.tvs) out.push(h('div', { class: 'alert mild' }, 'The TV page is not open. ', openTv()));
    else if (!view.tvSound && !view.muted) out.push(h('div', { class: 'alert mild' }, 'The TV is silent. Click once on the TV page to turn the sound on.'));
  }
  return out;
}

// ---------------------------------------------------------------- dock pieces

const say = (text, colour) => h('div', { class: 'say', style: colour ? { '--c': colour } : {} }, h('i'), text);
const main = (label, run, { key = ' ', cls = '', small, wait } = {}) => h('button', { class: `main ${cls}`, data: { key }, onclick: guarded(run, wait) }, h('span', {}, label), small && h('small', {}, small), h('kbd', {}, key === ' ' ? 'Space' : key.toUpperCase()));
const minor = (label, run, disabled) => h('button', { class: 'minor', disabled: Boolean(disabled), onclick: guarded(run) }, label);
const row = (...items) => h('div', { class: 'row' }, items);
const teamButtons = (run, off = []) => h('div', { class: 'row teams' }, playing().map((t) => h('button', {
  class: 'team', style: teamStyle(t), data: { key: t.id }, disabled: off.includes(t.id), onclick: guarded(() => run(t.id)),
}, h('span', {}, t.name), h('kbd', {}, t.id))));

/** A second tap in the same place must not land on a button that just appeared there. */
const guarded = (run, wait = GUARD) => (event) => {
  if (event.isTrusted && event.detail > 0 && performance.now() - dockChanged < wait) return;
  run();
};

/** The TV page, for the laptop. The tab has a name, so a second click finds the first one. */
const openTv = () => (SERVER && !view.picksQuestions
  ? ['On the laptop, open ', h('a', { href: 'tv', target: 'tv' }, `localhost:${location.port || 80}/tv`)]
  : h('a', { href: 'tv.html', target: 'tv' }, 'Open the TV page'));

/** On a website the questions come from a folder on the laptop, because the site itself is public. */
function questionPicker(label) {
  const input = h('input', { type: 'file', webkitdirectory: true, class: 'hush' });
  input.addEventListener('change', async () => {
    const all = [...input.files].map((file) => ({ file, path: file.webkitRelativePath }));
    const [show] = all.filter(({ path }) => path.endsWith('/show.json')).sort((a, b) => a.path.length - b.path.length);
    const folder = show ? show.path.slice(0, -'show.json'.length) : '';
    const files = {};
    for (const { file, path } of show ? all : []) {
      const name = path.startsWith(folder) ? path.slice(folder.length) : '';
      if (/^(categories\/)?[^/]+\.json$/.test(name)) files[name] = await file.text();
    }
    picked = line.send({ type: 'questions', files });
    input.value = '';
    if (!picked) toast('Not connected. Try again in a second.');
  });
  return [h('label', { class: 'picker' }, label, input), h('p', { class: 'note' }, view.hasPhones
    ? 'They go to your own Cloudflare account. The TV and the phones only get what is on show.'
    : 'They stay in this browser. The browser may call this an upload, but nothing is sent anywhere.')];
}
function questionsArrived() {
  picked = false;
  toast(view.problems.length ? 'Those questions have a problem.' : 'Questions loaded.');
}

// ---------------------------------------------------------------- screens

/** The way out of a round: on to the next one, or to the winner after the last. */
function onward(button, finished) {
  const { next } = view.rounds;
  if (next) return button(`${finished ? 'Go' : 'Move on'} to ${next.name}`, () => act('round', { to: next.id }));
  return button(finished ? 'Show the winner' : 'Skip to the winner', () => act('finish'));
}
const whereAmI = (name) => {
  const { previous } = view.rounds;
  return h('div', { class: 'where' }, h('h1', {}, name), previous && h('button', { onclick: () => act('round', { to: previous.id }) }, `Back to ${previous.name}`));
};

const SCREENS = {
  broken: () => ({
    data: { problems: view.problems.length },
    main: () => (!view.picksQuestions ? h('h1', {}, 'Waiting for the questions') : h('div', { class: 'steps' }, h('h1', {}, 'Choose the questions'),
      h('p', {}, 'Pick the content folder on this laptop, the one with show.json in it.'), questionPicker('Choose the folder'))),
    dockData: {},
    dock: () => say(view.picksQuestions ? 'The game starts once it has its questions.' : 'The game starts once they are fixed.'),
  }),

  lobby() {
    const phones = view.teams.reduce((sum, t) => sum + t.phones, 0) + view.unassigned;
    return {
      data: { buzzers: view.buzzers, teams: view.teams, tvs: view.tvs, tvSound: view.tvSound, join: view.join.url, unassigned: view.unassigned, warnings: view.warnings, addresses: view.hostLink?.addresses },
      main: () => h('div', { class: 'steps' },
        h('section', {}, h('h2', {}, 'TV'),
          view.tvs
            ? h('p', { class: view.tvSound ? 'good' : 'todo' }, view.tvSound ? 'Open, with sound' : 'Open, but silent. Click once on the TV page.')
            : h('p', { class: 'todo' }, openTv(), ' and drag it to the TV.')),
        h('section', {}, h('h2', {}, 'Teams'),
          h('div', { class: 'seg' }, [3, 4].map((n) => h('button', { 'aria-pressed': String(view.teams.length === n), onclick: () => act('teamCount', { count: n }) }, `${n} teams`))),
          view.teams.map((t) => teamRow(t))),
        !view.hasPhones && h('section', {}, h('h2', {}, 'Buzzers'), h('p', {}, 'Use BuzzIn or raised hands, then press 1 to 4 for the team that was first.')),
        view.hasPhones && h('section', {}, h('h2', {}, 'Phone buzzers'), buzzerSwitch(),
          view.buzzers && h('p', { class: phones ? 'good' : 'todo' }, phones ? `${phones} connected${view.unassigned ? `, ${view.unassigned} still picking a team` : ''}` : 'Players scan the code on the TV. No phones? Press 1 to 4 when a team shouts.'),
          view.buzzers && addressPicker()),
        view.picksQuestions && h('section', {}, h('h2', {}, 'Questions'), questionPicker('Choose the questions again')),
        view.warnings.length > 0 && h('section', {}, h('h2', {}, 'Worth a look in the questions'), view.warnings.map((w) => h('p', { class: 'note' }, w)))),
      dockData: { ready: true },
      dock: () => main('Start the game', () => act('start')),
    };
  },

  board() {
    const { board } = view;
    return {
      data: { board },
      main: () => [
        whereAmI(board.name),
        h('div', { class: 'shelf' }, board.columns.map((column) => h('section', {}, h('h3', {}, column.title),
          h('div', { class: 'fares' }, column.slots.map((slot, y) => h('button', {
            style: { '--paper': paper(y) }, disabled: slot.played, 'aria-label': `${column.title}, ${slot.points}${slot.played ? ', played' : ''}`,
            onclick: () => act('open', { category: column.id, points: slot.points }),
          }, rupees(slot.points))))))),
      ],
      dockData: { left: board.left, id: board.id, next: view.rounds.next },
      dock: () => (board.left
        ? [say(`Tap the ticket they pick. ${board.left} left.`, 'var(--go)'), onward(minor, false)]
        : [say('That was the last ticket.'), onward(main, true)]),
    };
  },

  rapid() {
    const { rapid } = view;
    const { timer, ...turn } = rapid.turn ?? {};
    return {
      data: { rapid: { ...rapid, turn }, teams: view.teams },
      main: () => rapidNotes(rapid),
      dockData: { rapid: { ...rapid, turn }, teams: view.teams, next: view.rounds.next },
      dock: () => rapidDock(rapid),
    };
  },

  clue() {
    const { clue } = view;
    const { timer, ...still } = clue;
    return { data: { clue: { ...still, buzz: null, locked: null, open: null } }, main: () => clueNotes(clue), dockData: { clue: still, buzzers: view.buzzers, timed: Boolean(timer), teams: view.teams.map(({ id, name, colour }) => [id, name, colour]) }, dock: () => clueDock(clue) };
  },

  stakes() {
    const { stakes } = view;
    return { data: { stakes, buzzers: view.buzzers }, main: () => stakesNotes(stakes), dockData: { stakes, buzzers: view.buzzers, teams: view.teams, next: view.rounds.next }, dock: () => stakesDock(stakes) };
  },

  winner() {
    const first = view.standings.filter((s) => s.place === 1).map((s) => team(s.team).name).join(' and ');
    return {
      data: { standings: view.standings, teams: view.teams },
      main: () => h('div', { class: 'clue' }, h('h1', {}, `${first} won`), h('ul', { class: 'key-list' }, view.standings.map((s) => h('li', {}, h('b', {}, s.place), team(s.team).name, h('span', {}, rupees(team(s.team).score)))))),
      dockData: {},
      dock: () => [say('That is the game. Happy New Year.', 'var(--go)'), minor('Start a new game', confirmNew)],
    };
  },
};

function teamRow(t) {
  const input = h('input', { value: t.name, maxlength: '18', 'aria-label': `Name of team ${t.id}`, autocomplete: 'off', enterkeyhint: 'done' });
  input.addEventListener('input', () => act('team', { team: t.id, name: input.value }));
  input.addEventListener('keydown', (event) => event.key === 'Enter' && input.blur());
  return h('div', { class: 'teamrow', style: teamStyle(t) },
    h('div', { class: 'n' }, t.id), input, h('div', { class: 'count' }, view.buzzers && (t.phones === 1 ? '1 phone' : `${t.phones} phones`)),
    h('div', { class: 'swatches' }, COLOURS.map((colour) => h('button', {
      style: { '--c': `var(--${colour})` }, 'aria-label': `${colour}`, 'aria-pressed': String(colour === t.colour), onclick: () => act('team', { team: t.id, colour }),
    }))));
}

/** Turns every phone in the room on or off. Off, the host presses the team that was first. */
const buzzerSwitch = () => [
  h('div', { class: 'seg' }, [true, false].map((on) => h('button', { 'aria-pressed': String(view.buzzers === on), onclick: () => act('buzzers', { on }) }, on ? 'On' : 'Off'))),
  !view.buzzers && h('p', { class: 'note' }, 'Buzzers are gone from every screen, and the TV only shows the questions. Use BuzzIn or raised hands, then press 1 to 4 for the team that was first.'),
];

function addressPicker() {
  const addresses = view.hostLink?.addresses ?? [];
  if (addresses.length < 2) return null;
  return h('div', { style: { 'margin-top': '10px' } }, h('p', {}, 'If the code does not open on phones, try another address:'),
    h('div', { class: 'seg', style: { 'margin-top': '6px' } }, addresses.map(({ ip, name }) => h('button', { 'aria-pressed': String(ip === view.join.ip), title: name, onclick: () => act('address', { ip }) }, ip))));
}

// ---------------------------------------------------------------- a clue

function clueNotes(clue) {
  if (clue.missing) return h('div', { class: 'clue' }, h('h1', {}, 'This clue is no longer in the questions'), h('p', {}, 'Go back to the board and pick another.'));
  const canShow = (what, label) => clue[what] && h('div', {}, h('span', {}, `${label}: `, h('b', {}, clue[what])),
    clue.shown.includes(what) ? h('span', { class: 'good' }, 'On the TV') : h('button', { disabled: clue.revealed, onclick: () => act('show', { what }) }, 'Show on TV'));
  return h('div', { class: 'clue' },
    h('div', { class: 'head' }, h('span', {}, `${clue.title}${clue.secretTitle ? ` (${clue.secretTitle})` : ''}${clue.isSpare ? ', spare' : ''}`), h('span', {}, rupees(clue.points))),
    clue.rule && h('p', { class: 'note' }, clue.rule),
    clue.script
      ? h('div', { class: 'script' }, clue.script.map((text) => h('p', {}, text)))
      : h('p', { class: 'ask' }, clue.letters && h('span', { class: 'letters' }, `${clue.letters}  `), clue.prompt),
    h('div', { class: `answer ${clue.punchline ? '' : 'pinned'}` }, h('span', {}, clue.revealed ? 'Answer, on the TV' : 'Answer'), h('strong', {}, clue.answer)),
    clue.items && h('ul', { class: 'key-list', style: { margin: 0 } }, clue.items.map((item) => h('li', {}, item.name, h('span', {}, item.group === 'pokemon' ? 'Pokémon' : 'Pharmacy')))),
    clue.punchline && h('div', { class: 'answer second' }, h('span', {}, clue.punchlineOut ? 'Punchline, on the TV' : 'Punchline, for after the answer'), h('strong', {}, clue.punchline)),
    clue.note && h('p', { class: 'note' }, clue.note),
    (clue.meaning || clue.hint) && h('div', { class: 'shows' }, canShow('meaning', 'Meaning'), canShow('hint', 'Hint')));
}

function clueDock(clue) {
  const back = () => act('close');
  if (clue.missing) return [say('This clue has gone.'), main('Back to the board', back)];

  if (clue.revealed) {
    const winner = clue.winner && team(clue.winner);
    const status = say(winner ? `${winner.name} got it.` : 'Nobody got it.', winner && colourOf(winner));
    const spare = !winner && minor(clue.spares ? 'Swap in the spare' : 'No spare left', () => act('spare'), !clue.spares);
    if (clue.format !== 'punchline') return [status, main('Back to the board', back), spare];
    const bonus = clue.bonus
      ? say(`${team(clue.bonus).name} got the +${clue.bonusPoints}.`, colourOf(team(clue.bonus)))
      : [h('div', { class: 'say' }, 'Who said the punchline first? ', h('span', { class: 'whole' }, `+${rupees(clue.bonusPoints)}`)), teamButtons((id) => act('bonus', { team: id }))];
    return clue.punchlineOut
      ? [bonus, main('Back to the board', back)]
      : [bonus, main('Land the punchline', () => act('punchline')), minor('Skip the punchline', back)];
  }

  const extras = row(
    minor(clue.spares ? 'Swap in the spare' : 'No spare left', () => act('spare'), !clue.spares),
    minor('Skip this clue', () => act('close', { skip: true })),
  );

  return raceDock(clue, () => clue.points, extras);
}

/** The buttons while the teams race for a question. `worth` is what a team plays for, and `heard` is what it has said. */
function raceDock(race, worth, extras, heard) {
  if (race.buzz) {
    const who = team(race.buzz);
    return [
      say(`${who.name} ${view.buzzers ? 'buzzed' : 'was'} first.`, colourOf(who)),
      heard,
      row(
        main('Wrong', () => act('wrong'), { key: 'w', cls: 'wrong', small: signed(-worth(who.id)) }),
        main('Right', () => act('right'), { key: 'r', cls: 'right', small: signed(worth(who.id)) }),
      ),
    ];
  }

  // The answer cannot be taken back once the room has seen it. So it has a key of its own, and it
  // ignores a slow double tap on the button that opened the buzzers.
  const reveal = main('Reveal the answer', () => act('reveal'), { key: 'a', wait: 1200 });
  if (race.nobodyLeft) return [say('Everyone is locked out.', 'var(--stop)'), reveal, extras];

  if (!race.live && (view.buzzers || race.timer)) {
    return view.buzzers
      ? [say(race.script ? 'They can buzz in while you read, so open the buzzers first.' : 'Read it out. The buzzers are locked.'), main('Open the buzzers', () => act('openBuzzers')), extras]
      : [say('Read it out, then start the clock.'), main('Start the clock', () => act('openBuzzers')), extras];
  }

  const steal = race.locked.length > 0;
  return [
    race.timeUp ? say('Time is up.', 'var(--stop)')
      : say(!view.buzzers ? (steal ? 'Who wants to steal?' : 'Who was first?') : steal ? 'Buzzers are open for a steal.' : 'Buzzers are open.', 'var(--go)'),
    teamButtons((id) => act('buzz', { team: id }), race.locked),
    reveal,
    race.timeUp && minor('Give them the full time again', () => act('restartTimer')),
    extras,
  ];
}

// ---------------------------------------------------------------- rapid fire

const TICKS = { right: 'Right', wrong: 'Wrong', pass: 'Passed' };
const tick = (mark) => h('span', { class: `tick ${mark === 'right' ? 'yes' : ''}` }, TICKS[mark]);

function rapidNotes(rapid) {
  const { turn } = rapid;
  if (!turn) {
    return [whereAmI(rapid.title), h('div', { class: 'entries' },
      rapid.rule && h('p', { class: 'note' }, rapid.rule),
      view.teams.filter((t) => !t.out || rapid.done.some((r) => r.team === t.id)).map((t) => {
        const result = rapid.done.find((r) => r.team === t.id);
        const next = rapid.next === t.id;
        return h('div', { class: 'entry', style: teamStyle(t) }, h('div', { class: 'line' }, t.name,
          result ? h('span', {}, `${result.right} right, ${signed(result.points)}`)
            : next ? h('span', { class: 'good' }, 'Picks now')
              : h('button', { onclick: () => act('rapidTeam', { team: t.id }) }, 'Go next instead')));
      }))];
  }

  const who = team(turn.team);
  if (turn.step === 'over') {
    const toggle = (question) => act('rapidMark', { turn: turn.id, question, mark: turn.marks[question] === 'right' ? 'wrong' : 'right' });
    return h('div', { class: 'entries' }, h('h1', {}, `${turn.right} right, ${signed(turn.right * turn.points)}`),
      h('p', { class: 'note' }, 'Tap a question to change its mark. The points follow.'),
      turn.questions.slice(0, turn.asked).map((q, i) => h('button', { class: 'marked', 'aria-pressed': String(turn.marks[i] === 'right'), onclick: () => toggle(i) },
        h('span', {}, q.prompt, h('strong', {}, q.answer)),
        turn.marks[i] === undefined ? h('span', { class: 'tick bell' }, 'Bell rang. Right?') : tick(turn.marks[i]))));
  }

  const at = turn.marks.length;
  const [now, next] = turn.questions.slice(at);
  const ready = turn.step === 'ready';
  return h('div', { class: 'clue' },
    h('div', { class: 'head' }, h('span', {}, `${who.name}, question ${at + 1} of ${turn.questions.length}`), h('span', { class: 'clock', data: { clock: '' } }, clockText())),
    ready && h('p', { class: 'note' }, 'This is the first question. The TV shows it when you start the clock.'),
    h('p', { class: 'ask quick' }, now.prompt),
    h('div', { class: 'answer pinned' }, h('span', {}, 'Answer'), h('strong', {}, now.answer)),
    now.hostNote && h('p', { class: 'note' }, now.hostNote),
    !ready && next && h('p', { class: 'upnext' }, 'Next: ', next.prompt));
}

function rapidDock(rapid) {
  const { turn } = rapid;
  if (!turn) {
    if (!rapid.next) return [say('Every team has played.', 'var(--go)'), onward(main, true)];
    const who = team(rapid.next);
    return [say(`Which envelope does ${who.name} want?`, colourOf(who)),
      row(rapid.sets.map((set, i) => {
        const key = 'abcdefghij'[i];
        return h('button', { class: 'team envelope', style: { '--c': paper(i) }, data: { key }, disabled: Boolean(set.used), onclick: guarded(() => act('rapidOpen', { set: set.id })) }, h('span', {}, set.title), h('kbd', {}, key.toUpperCase()));
      })),
      onward(minor, false)];
  }

  const who = team(turn.team);
  if (turn.step === 'ready') return [say(`${who.name}, ${rapid.seconds} seconds.`, colourOf(who)), main('Start the clock', () => act('rapidGo'))];
  if (turn.step === 'over') return [say(`${who.name} is done.`, colourOf(who)), main('Back to the envelopes', () => act('rapidClose'))];
  const mark = (as) => () => act('rapidMark', { turn: turn.id, question: turn.marks.length, mark: as });
  return [
    row(
      main('Wrong', mark('wrong'), { key: 'w', cls: 'wrong', small: rupees(0) }),
      main('Pass', mark('pass'), { key: 'p', cls: 'pass', small: rupees(0) }),
      main('Right', mark('right'), { key: 'r', cls: 'right', small: signed(turn.points) }),
    ),
    turn.live ? minor('Stop the clock', () => act('rapidStop')) : main('Carry on', () => act('rapidGo')),
  ];
}

function clockText() {
  const timer = view.rapid?.turn?.timer;
  if (!timer) return '';
  const left = Math.ceil((timer.endsAt ? Math.max(0, timer.endsAt - Date.now() - clockOffset) : timer.left) / 1000);
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}${timer.endsAt || view.rapid.turn.step === 'ready' ? '' : ', stopped'}`;
}
setInterval(() => { const el = $('[data-clock]'); if (el && view.rapid?.turn) el.textContent = clockText(); }, 200);

// ---------------------------------------------------------------- the stakes round

function entryCard(entry, state, ...tools) {
  const t = team(entry.team);
  return h('div', { class: 'entry', style: teamStyle(t) },
    h('div', { class: 'line' }, t.name, h('span', { class: entry.ready ? 'good' : '' }, entry.ready ? 'Locked in' : state)), tools);
}

function typed(value, label, placeholder, save, extra = {}) {
  const input = h('input', { value, placeholder, 'aria-label': label, enterkeyhint: 'done', autocomplete: 'off', ...extra });
  input.addEventListener('change', () => save(input.value));
  input.addEventListener('keydown', (event) => event.key === 'Enter' && input.blur());
  return input;
}

function stakesNotes(stakes) {
  if (stakes.step === 'pick') {
    return h('div', { class: 'entries' }, h('h1', {}, stakes.name),
      h('p', { class: 'note' }, 'Pick the question. The teams only see its category until their stakes are in.'),
      stakes.choices.map((choice) => h('div', { class: `entry choice ${choice.used ? 'used' : ''}` }, h('div', { class: 'line' }, choice.category, choice.used && h('span', {}, 'Used')), h('p', {}, choice.prompt), choice.answer && h('p', {}, 'Answer: ', h('b', {}, choice.answer)), choice.note && h('p', { class: 'note' }, choice.note))));
  }

  const question = stakes.format === 'order'
    ? h('ul', { class: 'key-list' }, stakes.solution.map((item, i) => h('li', { class: stakes.step === 'reveal' && i < stakes.shown ? 'done' : '' }, h('b', {}, item.letter), item.name, h('span', {}, item.date))))
    : h('div', { class: 'answer' }, h('span', {}, stakes.prompt), h('strong', {}, stakes.answer));

  if (stakes.step === 'wager') {
    return h('div', { class: 'entries' }, h('h1', {}, stakes.category),
      h('p', { class: 'note' }, view.buzzers ? 'Phones can enter their own stake. For a team without one, type it here.' : 'Type in what each team stakes.'),
      stakes.entries.map((entry) => {
        const { name } = team(entry.team);
        const set = (amount) => act('wager', { team: entry.team, amount });
        const add = (by) => act('wager', { team: entry.team, by });
        const input = typed(entry.wager === null ? '' : String(entry.wager), `Stake for ${name}`, 'No stake', (text) => text.trim() && set(Number(text.replace(/[^\d]/g, ''))), { inputmode: 'numeric' });
        return entryCard(entry, `Up to ${rupees(entry.max)}`,
          h('div', { class: 'tools' }, h('button', { onclick: () => add(-100), 'aria-label': `${name}, 100 less` }, '−100'), input,
            h('button', { onclick: () => add(100), 'aria-label': `${name}, 100 more` }, '+100'), h('button', { onclick: () => set(entry.max) }, 'All in')));
      }));
  }

  const outcome = ({ team: id, wager }) => {
    if (stakes.winner === id) return `Right, ${signed(wager)}`;
    if (stakes.locked.includes(id)) return `Wrong, ${signed(-wager)}`;
    return `Staked ${rupees(wager)}`;
  };
  const answering = stakes.revealed ? undefined : stakes.entries.find((entry) => entry.team === stakes.buzz);
  const card = (entry) => (entry === answering
    ? entryCard(entry, `Playing for ${rupees(entry.wager)}`, stakes.format === 'order' && letterPad(stakes, entry))
    : entryCard(entry, outcome(entry)));
  // The team that is answering comes first, so its letters are in reach on a phone.
  return h('div', { class: 'entries' }, answering && card(answering), stakes.format === 'order' && h('h1', {}, 'The right order'), question, stakes.note && h('p', { class: 'note' }, stakes.note),
    stakes.entries.filter((entry) => entry !== answering).map(card));
}

/** Where the host taps in the order a team is calling out. The TV shows it as it fills up. */
const letterPad = (stakes, { team: id, order }) => h('div', { class: 'tools order', style: { '--n': stakes.items.length } },
  stakes.items.map(({ letter }) => h('button', { class: `pick ${order.includes(letter) ? 'used' : ''}`, data: { key: letter.toLowerCase() }, onclick: () => act('order', { team: id, letter, on: !order.includes(letter) }) },
    letter, order.includes(letter) && h('sup', {}, order.indexOf(letter) + 1))),
  h('button', { onclick: () => act('order', { team: id, letters: [] }) }, 'Clear'));

function stakesDock(stakes) {
  const go = (label) => main(label, () => act('stakesNext'));
  if (stakes.step === 'pick') {
    const left = stakes.choices.filter(({ used }) => !used);
    return [say(left.length ? 'Which category?' : 'Every question has been used.'), left.map(({ id, category }, i) => (i ? minor : main)(category, () => act('stakesPick', { question: id }))), onward(minor, false)];
  }
  const swap = stakes.canSwap && minor('Use a different question', () => act('stakesSwap'));
  if (stakes.step === 'wager') {
    const missing = stakes.entries.filter((entry) => entry.wager === null).map((entry) => team(entry.team).name).join(', ');
    return [say(missing ? `No stake yet: ${missing}. That counts as zero.` : 'Every team has a stake.', missing ? undefined : 'var(--go)'), go('Show the question'), swap];
  }
  if (stakes.step === 'question') {
    const { order = [], correct } = stakes.entries.find((entry) => entry.team === stakes.buzz) ?? {};
    const full = order.length === stakes.items.length;
    const heard = stakes.format === 'order' && say(full ? `${correct} in the right spot. It takes ${stakes.needed}.` : 'Tap the letters as they say them.', !full ? undefined : correct >= stakes.needed ? 'var(--go)' : 'var(--stop)');
    return raceDock(stakes, (id) => stakes.entries.find((entry) => entry.team === id).wager, swap, heard);
  }
  if (!stakes.done) return [say(stakes.winner ? `${team(stakes.winner).name} got it.` : 'Nobody got it.', stakes.winner && colourOf(team(stakes.winner))), go(`Show stop ${stakes.shown + 1}`)];
  if (stakes.goingOut.length) {
    const keep = minor('Keep everyone in', () => act('knockOut'));
    if (stakes.goingOut.length > 1) return [say('Tied for last. Who goes out?', 'var(--stop)'), row(stakes.goingOut.map((id) => minor(`Knock out ${team(id).name}`, () => act('knockOut', { team: id })))), keep];
    const last = team(stakes.goingOut[0]);
    return [say(`${last.name} is last, on ${rupees(last.score)}.`, colourOf(last)), main(`Knock out ${last.name}`, () => act('knockOut', { team: last.id }), { cls: 'wrong' }), keep];
  }
  if (stakes.out) return [say(`${team(stakes.out).name} is out.`, 'var(--stop)'), onward(main, true)];
  return [say(stakes.winner ? `${team(stakes.winner).name} got it.` : 'Nobody got it.', stakes.winner && colourOf(team(stakes.winner))), onward(main, true)];
}

// ---------------------------------------------------------------- sheets

const sheet = $('#sheet');
function openSheet(...children) {
  sheet.replaceChildren(h('div', { class: 'stack' }, children, h('button', { onclick: () => sheet.close() }, 'Close')));
  if (!sheet.open) sheet.showModal();
}
sheet.addEventListener('click', (event) => event.target === sheet && sheet.close());

function editScore(id) {
  const t = team(id);
  let score = t.score;
  const input = h('input', { value: String(score), inputmode: 'text', 'aria-label': `Score for ${t.name}` });
  const save = h('button', { class: 'primary' });
  const show = () => {
    input.value = String(score);
    save.textContent = `Set to ${rupees(score)}`;
  };
  input.addEventListener('input', () => {
    const typed = Number(input.value.replace('−', '-').replace(/[^\d-]/g, ''));
    if (Number.isSafeInteger(typed)) score = typed;
    save.textContent = `Set to ${rupees(score)}`;
  });
  const commit = () => {
    if (score !== t.score) act('score', { team: id, points: score });
    sheet.close();
  };
  save.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => event.key === 'Enter' && commit());
  show();
  openSheet(h('h2', {}, `${t.name}: ${rupees(t.score)}`),
    h('div', { class: 'row' }, [-500, -100, 100, 500].map((step) => h('button', { onclick: () => { score += step; show(); } }, signed(step).replace('₹', '')))), input, save);
}

function confirmNew() {
  openSheet(h('h2', {}, 'Start a new game?'), h('p', {}, 'Scores and played clues are cleared. Team names stay. Undo brings this game back.'),
    h('button', { class: 'danger', onclick: () => { act('newGame'); sheet.close(); } }, 'Start a new game'));
}

$('#menu').addEventListener('click', () => {
  const link = view.hostLink;
  const quiet = h('button', { onclick: () => { act('mute', { on: !view.muted }); sheet.close(); } }, view.muted ? 'Turn the sound on' : 'Turn the sound off');
  const questions = view.picksQuestions && [h('h2', {}, 'Questions'), questionPicker('Choose the questions again')];
  const fresh = view.phase !== 'lobby' && h('button', { onclick: confirmNew }, 'Start a new game');
  if (!view.hasPhones) return openSheet(quiet, questions, fresh);
  return openSheet(quiet, h('h2', {}, 'Phone buzzers'), h('div', { class: 'seg' }, [true, false].map((on) => h('button', { 'aria-pressed': String(view.buzzers === on), onclick: () => { act('buzzers', { on }); sheet.close(); } }, on ? 'On' : 'Off'))),
    h('h2', {}, 'Host from your phone'),
    link ? [h('p', { class: 'soft' }, 'Scan this with your own phone. Keep it off the TV: it opens the answers.'), qrSvg(link.qr)] : h('p', {}, 'No Wi-Fi found on this laptop.'),
    addressPicker(), questions, fresh);
});

// ---------------------------------------------------------------- top bar and keys

$('#undo').addEventListener('click', (event) => {
  if (!armed && event.detail > 0) return;
  undo();
});
function undo() {
  if (!view.undo) return;
  armed = false;
  setTimeout(() => { armed = true; }, GUARD);
  act('undo', { entry: view.undo.id });
}
$('#mute').addEventListener('click', () => act('mute', { on: !view.muted }));

let lastKey = { key: '', at: 0 };
addEventListener('keydown', (event) => {
  if (!view || sheet.open || event.repeat || event.target.tagName === 'INPUT') return;
  const key = event.key.toLowerCase();
  const isUndo = key === 'u' || (key === 'z' && (event.ctrlKey || event.metaKey));
  if ((event.ctrlKey || event.metaKey || event.altKey) && !isUndo) return;
  const button = document.querySelector(`[data-key="${CSS.escape(isUndo ? 'u' : key)}"]:not(:disabled)`);
  if (key === ' ') event.preventDefault();
  if (!button) return;
  event.preventDefault();
  // The same key twice in a blink is a slip, not two decisions.
  const now = performance.now();
  const slip = key === lastKey.key && now - lastKey.at < GUARD;
  lastKey = { key, at: now };
  if (!slip) button.click();
});

// With the TV page and this page on one laptop, it is easy to leave the keys in the wrong window.
const keyboard = matchMedia('(min-width: 940px) and (hover: hover) and (pointer: fine)');
const focusCheck = () => { $('#asleep').hidden = document.hasFocus() || !keyboard.matches; };
addEventListener('focus', focusCheck);
addEventListener('blur', () => setTimeout(focusCheck, 50));
$('#asleep').addEventListener('click', focusCheck);
document.addEventListener('click', (event) => event.target.closest?.('button')?.blur());
