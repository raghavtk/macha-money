// The host's controls. The screen always answers two questions: what do I say,
// and what do I press next. Every change goes to the server and comes back as
// a new view; nothing here is the truth.

import { connect } from './conn.js';
import { $, colourOf, h, inPoints, keep, num, paper, qrSvg, shrink, signed } from './dom.js';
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
  const race = view.clue;
  document.body.dataset.phase = view.phase;
  $('#scores').hidden = view.phase === 'lobby';
  part('scores', { teams: view.teams, locked: race?.locked }, () => view.teams.map((t) => h('button', {
    style: teamStyle(t), class: t.out ? 'gone' : race?.locked.includes(t.id) ? 'out' : '', 'aria-label': `${t.name}, ${inPoints(t.score)}${t.out ? ', out of the game' : ''}. Edit score`, onclick: () => editScore(t.id),
  }, h('small', {}, t.name), h('b', {}, t.out ? 'Out' : num(t.score)))));

  const screen = view.ready ? SCREENS[view.phase]() : SCREENS.broken();
  const { turn, shown } = view.rapid ?? {};
  const revealing = shown !== undefined && shown !== null;
  const place = `${view.phase}:${view.clue?.id ?? view.stakes?.step ?? (turn ? turn.id + turn.step : revealing ? 'reveal' : view.board?.id)}`;
  part('main', { kind: place, ...screen.data }, screen.main);
  if (drawn.place !== place) $('#main').scrollTop = 0;
  drawn.place = place;
  // In the reveal, what goes on the TV next stays in sight.
  if (revealing && drawn.shown !== shown) $('#main .said.next')?.scrollIntoView({ block: 'nearest' });
  drawn.shown = shown;

  if (part('dock', { kind: 'dock', ...screen.dockData }, screen.dock)) {
    // In rapid fire the buttons look the same for every question, but a new question makes them new.
    const shape = [turn?.at, shown, ...[...$('#dock').querySelectorAll('button')].map((b) => b.textContent)].join('|');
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
          }, num(slot.points))))))),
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
      main: () => h('div', { class: 'clue' }, h('h1', {}, `${first} won`), h('ul', { class: 'key-list' }, view.standings.map((s) => h('li', {}, h('b', {}, s.place), team(s.team).name, h('span', {}, num(team(s.team).score)))))),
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
    h('div', { class: 'head' }, h('span', {}, `${clue.title}${clue.secretTitle ? ` (${clue.secretTitle})` : ''}${clue.isSpare ? ', spare' : ''}`), h('span', {}, num(clue.points))),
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
      : [h('div', { class: 'say' }, 'Who said the punchline first? ', h('span', { class: 'whole' }, `+${num(clue.bonusPoints)}`)), teamButtons((id) => act('bonus', { team: id }))];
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

const surveyOf = (survey) => h('p', { class: 'survey' }, survey.map(({ answer, points }) => h('span', {}, answer, h('b', {}, num(points)))));
const suggestions = (i, survey) => h('datalist', { id: `survey-${i}` }, survey.map(({ answer }) => h('option', { value: answer })));

/** Where the host types what a team said. The box suggests the survey's answers as you type. */
function answerBox(i, said, next) {
  const t = team(said.team);
  const save = (text) => act('rapidAnswer', { team: said.team, question: i, text });
  const input = typed(said.text, `${t.name}, question ${i + 1}`, 'What they said', save, { list: `survey-${i}`, disabled: said.shown });
  // Picking a suggestion finishes the answer.
  input.addEventListener('input', (event) => event.inputType === 'insertReplacementText' && input.blur());
  let status = h('span', {}, 'No answer');
  if (said.text) status = said.match ? h('span', { class: 'good' }, inPoints(said.points)) : h('span', {}, 'Not on the survey, 0');
  // Not word for word on the survey: the host decides whether it means one of them.
  const countAs = !said.shown && said.closest.length > 0 && h('div', { class: 'count-as' }, h('span', {}, 'Count it as:'),
    said.closest.map(({ answer, points, likely }) => h('button', { class: likely ? 'likely' : '', onclick: () => save(answer) },
      answer, h('b', {}, num(points)), likely && h('small', {}, 'likely'))));
  return h('div', { class: `said ${next ? 'next' : ''}`, style: teamStyle(t) },
    h('div', { class: 'line' }, t.name, said.shown ? h('span', {}, 'On the TV, ', status) : status),
    input,
    countAs,
    said.repeats.length > 0 && h('p', { class: 'repeat' }, `Same as ${said.repeats.map((id) => team(id).name).join(' and ')}`));
}

/** Every question, with what each team that has played said to it. */
function answerSheet(rapid) {
  if (!rapid.questions[0]?.said.length) return null;
  const { upNext } = rapid;
  return [
    rapid.shown === null && h('p', { class: 'note' }, 'Type what each team said. The box suggests the survey answers. Anything else scores 0.'),
    rapid.questions.map((question, i) => h('section', { class: 'survey-q' },
      h('h3', {}, `${i + 1}. ${question.prompt}`), surveyOf(question.survey), suggestions(i, question.survey),
      question.said.map((said) => answerBox(i, said, upNext?.question === i && upNext.team === said.team)))),
  ];
}

function rapidNotes(rapid) {
  const { turn } = rapid;
  if (rapid.shown !== null) return h('div', { class: 'entries' }, h('h1', {}, `${rapid.title}: the reveal`), answerSheet(rapid));
  if (!turn) {
    return [whereAmI(rapid.title), h('div', { class: 'entries' },
      rapid.rule && h('p', { class: 'note' }, rapid.rule),
      view.teams.filter((t) => !t.out).map((t) => {
        const played = rapid.done.includes(t.id);
        return h('div', { class: 'entry', style: teamStyle(t) }, h('div', { class: 'line' }, t.name,
          played ? h('span', {}, 'Has played')
            : rapid.next === t.id ? h('span', { class: 'good' }, 'Goes next')
              : h('button', { onclick: () => act('rapidTeam', { team: t.id }) }, 'Go next instead')));
      }),
      answerSheet(rapid))];
  }

  const who = team(turn.team);
  if (turn.step === 'over') return h('div', { class: 'entries' }, h('h1', {}, `${who.name} is done`), answerSheet(rapid));

  const { at } = turn;
  const question = rapid.questions[at];
  const ready = turn.step === 'ready';
  const mine = question.said.find((said) => said.team === turn.team);
  const earlier = question.said.filter((said) => said.team !== turn.team && said.text);
  return h('div', { class: 'clue' },
    h('div', { class: 'head' }, h('span', {}, `${who.name}, question ${at + 1} of ${rapid.questions.length}`), h('span', { class: 'clock', data: { clock: '' } }, clockText())),
    ready && h('p', { class: 'note' }, 'This is the first question. The TV shows it when you start the clock.'),
    h('p', { class: 'ask quick' }, question.prompt),
    // So the host can tell a team that it is repeating an answer.
    earlier.map((said) => h('div', { class: 'earlier', style: teamStyle(team(said.team)) }, `${team(said.team).name} said `, h('b', {}, said.text))),
    surveyOf(question.survey),
    question.note && h('p', { class: 'note' }, question.note),
    mine && [suggestions(at, question.survey), answerBox(at, mine)],
    h('div', { class: 'jumps' }, rapid.questions.map((q, i) => h('button', {
      'aria-pressed': String(i === at),
      'aria-label': `Question ${i + 1}`,
      class: q.said.find((said) => said.team === turn.team)?.text ? 'has' : '',
      disabled: ready || i === at,
      onclick: () => act('rapidMove', { turn: turn.id, to: i }),
    }, String(i + 1)))));
}

function rapidDock(rapid) {
  const { turn } = rapid;
  if (rapid.shown !== null) {
    const step = rapid.upNext;
    if (!step) return [say('Everything is on the TV.', 'var(--go)'), onward(main, true)];
    const who = team(step.team);
    const said = rapid.questions[step.question].said.find((each) => each.team === step.team);
    const reveal = () => act('rapidReveal');
    if (step.part === 'answer') return [say(`Question ${step.question + 1}: ${who.name} said “${said.text || 'nothing'}”`, colourOf(who)), main('Show the answer', reveal)];
    return [say(`Survey says: ${inPoints(said.points)} for ${who.name}`, colourOf(who)), main('Show the points', reveal, { cls: said.points ? 'right' : 'wrong', small: signed(said.points) })];
  }

  if (!turn) {
    if (rapid.next) {
      const who = team(rapid.next);
      return [say(`${who.name} goes next.`, colourOf(who)), main(`Start ${who.name}'s turn`, () => act('rapidOpen')), onward(minor, false)];
    }
    if (!rapid.done.length) return [say('Nobody is left to play.'), onward(main, true)];
    const { blank } = rapid;
    return [
      say(blank ? `Every team has played. ${blank} ${blank === 1 ? 'answer is' : 'answers are'} still empty, and score 0.` : 'Every answer is in.', blank ? undefined : 'var(--go)'),
      main('Start the reveal', () => act('rapidReveal')),
      onward(minor, false),
    ];
  }

  const who = team(turn.team);
  if (turn.step === 'ready') return [say(`${who.name}, ${rapid.seconds} seconds.`, colourOf(who)), main('Start the clock', () => act('rapidGo'))];
  if (turn.step === 'over') return [say(`${who.name} is done. Type in what they said, now or later.`, colourOf(who)), main('Close the turn', () => act('rapidClose'))];

  const count = rapid.questions.length;
  const to = (by) => (turn.at + by + count) % count;
  const move = (by) => () => act('rapidMove', { turn: turn.id, to: to(by) });
  const end = minor('They have answered everything. End the turn', () => act('rapidEnd'));
  if (!turn.live) {
    return [say('The clock is stopped.', 'var(--stop)'), main('Carry on', () => act('rapidGo')),
      count > 1 && row(minor(`Back to ${to(-1) + 1}`, move(-1)), minor(`On to ${to(1) + 1}`, move(1))), end];
  }
  return [
    count > 1 && row(
      main('Back', move(-1), { key: 'b', cls: 'pass', small: `Question ${to(-1) + 1}` }),
      main('Next', move(1), { cls: 'right', small: `Question ${to(1) + 1}` }),
    ),
    row(minor('Stop the clock', () => act('rapidStop')), end),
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
      h('p', { class: 'note' }, 'Pick the question. The teams see nothing of it until their stakes are in.'),
      stakes.choices.map((choice) => h('div', { class: `entry choice ${choice.used ? 'used' : ''}` }, h('div', { class: 'line' }, choice.category, choice.used && h('span', {}, 'Used')), h('p', {}, choice.prompt), choice.answer && h('p', {}, 'Answer: ', h('b', {}, choice.answer)), choice.note && h('p', { class: 'note' }, choice.note))));
  }

  const question = stakes.format === 'order'
    ? h('ul', { class: 'key-list' }, stakes.solution.map((item, i) => h('li', { class: stakes.step === 'reveal' && i < stakes.shown ? 'done' : '' }, h('b', {}, item.letter), item.name, h('span', {}, item.date))))
    : h('div', { class: 'answer' }, h('span', {}, stakes.prompt), h('strong', {}, stakes.answer));

  if (stakes.step === 'wager') {
    return h('div', { class: 'entries' }, h('h1', {}, stakes.category),
      h('p', { class: 'note' }, view.buzzers ? 'A team locks in when two of its phones enter the same stake. For a team without two phones, type it here.' : 'Type in what each team stakes.'),
      stakes.entries.map((entry) => {
        const { name } = team(entry.team);
        const set = (amount) => act('wager', { team: entry.team, amount });
        const add = (by) => act('wager', { team: entry.team, by });
        const input = typed(entry.wager === null ? '' : String(entry.wager), `Stake for ${name}`, 'No stake', (text) => text.trim() && set(Number(text.replace(/[^\d]/g, ''))), { inputmode: 'numeric' });
        let state = `Up to ${inPoints(entry.max)}`;
        if (entry.entered.length) state = `One phone says ${num(entry.entered[0])}. Waiting for a second`;
        else if (entry.mismatch) state = `Not matching: ${entry.mismatch.map(num).join(' and ')}`;
        return entryCard(entry, state,
          h('div', { class: 'tools' }, h('button', { onclick: () => add(-100), 'aria-label': `${name}, 100 less` }, '−100'), input,
            h('button', { onclick: () => add(100), 'aria-label': `${name}, 100 more` }, '+100'), h('button', { onclick: () => set(entry.max) }, 'All in')));
      }));
  }

  const marking = stakes.step === 'question';
  const card = (entry) => {
    const said = stakes.format === 'order' && entry.order.length === stakes.items.length
      && h('p', { class: entry.correct >= stakes.needed ? 'good' : 'note' }, `${entry.order.join(' ')}: ${entry.correct} in the right spot. It takes ${stakes.needed}.`);
    if (!marking) return entryCard(entry, outcomeOf(entry, stakes.settled), said);
    return entryCard(entry, `Staked ${num(entry.wager)}`, stakes.format === 'order' && letterPad(stakes, entry), said, verdictButtons(entry));
  };
  return h('div', { class: 'entries' }, stakes.format === 'order' && h('h1', {}, 'The right order'), question, stakes.note && h('p', { class: 'note' }, stakes.note),
    marking && h('p', { class: 'note' }, 'Each team says its answer out loud. Mark it right or wrong. Nobody wins or loses until the answer is out.'),
    stakes.entries.map(card));
}

function outcomeOf({ verdict, wager }, settled) {
  const right = verdict === 'right';
  if (!settled) return `Staked ${num(wager)}, marked ${verdict}`;
  return `${right ? 'Right' : 'Wrong'}, ${signed(right ? wager : -wager)}`;
}

/** What the host made of a team's answer. Either one can be tapped again to change it. */
const verdictButtons = ({ team: id, verdict }) => h('div', { class: 'verdicts' },
  ['wrong', 'right'].map((mark) => h('button', { class: mark, 'aria-pressed': String(verdict === mark), onclick: () => act('stakesMark', { team: id, verdict: mark }) },
    mark === 'right' ? 'Right' : 'Wrong')));

/** Where the host taps in the order a team calls out, to count how many are in the right spot. */
const letterPad = (stakes, { team: id, order }) => h('div', { class: 'tools order', style: { '--n': stakes.items.length } },
  stakes.items.map(({ letter }) => h('button', { class: `pick ${order.includes(letter) ? 'used' : ''}`, onclick: () => act('order', { team: id, letter, on: !order.includes(letter) }) },
    letter, order.includes(letter) && h('sup', {}, order.indexOf(letter) + 1))),
  h('button', { onclick: () => act('order', { team: id, letters: [] }) }, 'Clear'));

function stakesDock(stakes) {
  const go = (label, options) => main(label, () => act('stakesNext'), options);
  if (stakes.step === 'pick') {
    const left = stakes.choices.filter(({ used }) => !used);
    return [say(left.length ? 'Which question?' : 'Every question has been used.'), left.map(({ id, category }, i) => (i ? minor : main)(category, () => act('stakesPick', { question: id }))), onward(minor, false)];
  }
  const swap = stakes.canSwap && minor('Use a different question', () => act('stakesSwap'));
  if (stakes.step === 'wager') {
    const missing = stakes.entries.filter((entry) => entry.wager === null).map((entry) => team(entry.team).name).join(', ');
    return [say(missing ? `No stake yet: ${missing}. That counts as zero.` : 'Every team has a stake.', missing ? undefined : 'var(--go)'), go('Show the question'), swap];
  }
  if (stakes.step === 'question') {
    if (stakes.unmarked.length) return [say(`Mark each team as it answers. Still to go: ${stakes.unmarked.map((id) => team(id).name).join(', ')}.`), swap];
    return [say('Every team has answered.', 'var(--go)'), go(stakes.format === 'order' ? 'Show the right order' : 'Close the answers')];
  }
  if (!stakes.done) {
    const next = stakes.format === 'order' ? `Show stop ${stakes.shown + 1} of ${stakes.toShow}` : 'Reveal the answer';
    return [say(stakes.shown ? 'Keep going.' : 'Now the answer.'), go(next)];
  }
  if (!stakes.settled) return [say('The answer is out. Now the stakes.'), go('Show who won their stakes')];
  if (stakes.goingOut.length) {
    const keep = minor('Keep everyone in', () => act('knockOut'));
    if (stakes.goingOut.length > 1) return [say('Tied for last. Who goes out?', 'var(--stop)'), row(stakes.goingOut.map((id) => minor(`Knock out ${team(id).name}`, () => act('knockOut', { team: id })))), keep];
    const last = team(stakes.goingOut[0]);
    return [say(`${last.name} is last, on ${inPoints(last.score)}.`, colourOf(last)), main(`Knock out ${last.name}`, () => act('knockOut', { team: last.id }), { cls: 'wrong' }), keep];
  }
  if (stakes.out) return [say(`${team(stakes.out).name} is out.`, 'var(--stop)'), onward(main, true)];
  const winners = stakes.entries.filter(({ verdict }) => verdict === 'right').map(({ team: id }) => team(id).name);
  return [say(winners.length ? `Right: ${winners.join(', ')}.` : 'Nobody got it.', winners.length ? 'var(--go)' : undefined), onward(main, true)];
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
    save.textContent = `Set to ${num(score)}`;
  };
  input.addEventListener('input', () => {
    const typed = Number(input.value.replace('−', '-').replace(/[^\d-]/g, ''));
    if (Number.isSafeInteger(typed)) score = typed;
    save.textContent = `Set to ${num(score)}`;
  });
  const commit = () => {
    if (score !== t.score) act('score', { team: id, points: score });
    sheet.close();
  };
  save.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => event.key === 'Enter' && commit());
  show();
  openSheet(h('h2', {}, `${t.name}: ${num(t.score)}`),
    h('div', { class: 'row' }, [-500, -100, 100, 500].map((step) => h('button', { onclick: () => { score += step; show(); } }, signed(step)))), input, save);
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
