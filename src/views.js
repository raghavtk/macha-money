// What each screen is allowed to know. A screen only ever receives the object
// built for it here, so anything left out cannot be found with dev tools. The
// TV and phone views name categories by position, because an id in the
// questions file can give a joke away.

import { buzzersOpen, clueKey, cluesLeft, findClue, maxWager, sparesLeft, teamsLeft } from './game.js';

const LETTERS = 'ABCDEFGHIJ';

function common(session) {
  const { content, game, now } = session;
  return {
    show: { title: content?.title ?? 'Quiz', event: content?.event ?? '' },
    ready: Boolean(content),
    phase: game.phase,
    now,
  };
}

const publicTeams = ({ game, phones }) => game.teams.map(({ id, name, colour, score }) => ({
  id, name, colour, score, phones: phones[id] ?? 0,
}));

// The title players may see. A category can hide its real one until a punchline lands.
function titleFor(game, category) {
  return category.secretTitle && game.secretsOut.includes(category.id) ? category.secretTitle : category.title;
}

// ---------------------------------------------------------------- TV

export function tvView(session) {
  const { content, game, muted, cue, join, now } = session;
  const view = { role: 'tv', ...common(session), teams: publicTeams(session), muted, cue, join };
  if (!content) return view;

  if (game.phase === 'board' || game.phase === 'clue') {
    const board = content.boards[game.board];
    view.board = {
      number: game.board + 1,
      name: board.name,
      columns: board.categories.map((category) => ({
        title: titleFor(game, category),
        slots: category.clues.map(({ points }) => {
          const played = game.played[clueKey(category.id, points)];
          return { points, played: Boolean(played), winner: played?.winner ?? null };
        }),
      })),
    };
  }
  if (game.phase === 'clue') view.clue = tvClue(content, game, now);
  if (game.phase === 'final') view.final = tvFinal(game, session.drafts);
  if (game.phase === 'winner') view.standings = standings(game);
  return view;
}

function tvClue(content, game, now) {
  const { clue } = game;
  const found = findClue(content, clue);
  if (!found) return null;
  const { category, entry } = found;
  const columns = content.boards[game.board].categories;
  const column = columns.findIndex((c) => c.id === category.id);

  const view = {
    id: clue.id,
    column,
    row: columns[column]?.clues.findIndex((c) => c.points === clue.points) ?? 0,
    title: titleFor(game, category),
    rule: category.rule ?? '',
    points: clue.points,
    spare: clue.spare !== null,
    // A punchline clue looks like any other until the punchline is out.
    format: category.format === 'punchline' ? 'text' : category.format,
    prompt: entry.prompt,
    open: buzzersOpen(clue, now) && teamsLeft(game).length > 0,
    buzz: clue.buzz?.team ?? null,
    locked: clue.locked,
    winner: clue.winner,
    timer: clue.timer,
    timeUp: clue.timeUp,
    revealed: clue.revealed,
  };
  if (category.format === 'letters') view.letters = entry.letters;
  if (entry.parts) view.parts = entry.parts;
  if (category.format === 'sort') view.names = entry.items.map((item) => item.name);
  for (const key of clue.shown) if (entry[key]) view[key] = entry[key];

  if (clue.revealed) {
    view.answer = entry.answer;
    view.lit = findAll(entry.answer, category.highlight ?? entry.letters);
    if (category.format === 'sort') view.groups = entry.items.map((item) => item.group);
    if (category.format === 'word' && entry.meaning) view.meaning = entry.meaning;
  }
  if (clue.punchline) view.punchline = entry.punchline;
  return view;
}

function tvFinal(game, drafts) {
  const { final } = game;
  const { quiz } = final;
  const view = {
    step: final.step,
    title: quiz.title,
    rule: quiz.rule ?? '',
    needed: quiz.correctNeeded,
    stops: quiz.itemsOldestFirst.length,
    results: final.results,
    ready: game.teams.filter(({ id }) => drafts.ready[id]).map(({ id }) => id),
  };
  if (final.step === 'wager') return view;

  view.items = final.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name }));
  if (final.step === 'reveal') {
    view.shown = quiz.itemsOldestFirst.slice(0, final.shown).map((item, place) => ({
      letter: LETTERS[final.shuffle.indexOf(place)],
      name: item.name,
      date: item.date,
      gotIt: game.teams.filter(({ id }) => final.orders[id][place] === place).map(({ id }) => id),
    }));
    // Wagers stay secret until every stop is known.
    if (final.shown === view.stops) view.wagers = final.wagers;
  }
  return view;
}

function standings(game) {
  const sorted = [...game.teams].sort((a, b) => b.score - a.score);
  return sorted.map((team) => ({ team: team.id, place: 1 + sorted.filter((other) => other.score > team.score).length }));
}

// ---------------------------------------------------------------- phones

export function phoneView(session, client) {
  const { content, game, now } = session;
  const teams = publicTeams(session);
  const me = game.teams.some((team) => team.id === client.team) ? client.team : null;
  const view = { role: 'phone', ...common(session), teams, me, state: 'wait' };
  if (!me) return { ...view, state: 'pick' };

  if (game.phase === 'clue') return { ...view, ...phoneClue(game, client, now) };
  if (game.phase === 'final' && content) return { ...view, ...phoneFinal(session, me) };
  if (game.phase === 'winner') {
    const { place } = standings(game).find((row) => row.team === me);
    return { ...view, state: place === 1 ? 'champion' : 'runnerUp', place };
  }
  return view;
}

function phoneClue(game, client, now) {
  const { clue } = game;
  const { points } = clue;
  if (clue.buzz && !clue.revealed) {
    if (clue.buzz.team === client.team) return { state: clue.buzz.client === client.id ? 'you' : 'yourTeam', points };
    if (!clue.locked.includes(client.team)) return { state: 'late', by: clue.buzz.team, points };
  }
  if (clue.winner === client.team) return { state: 'won', points };
  if (clue.revealed) return { state: 'wait' };
  if (clue.locked.includes(client.team)) return { state: 'locked', points };
  if (clue.timeUp || !buzzersOpen(clue, now)) return { state: 'timeUp' };
  return { state: 'open', round: clue.round, points, steal: clue.locked.length > 0 };
}

function phoneFinal(session, me) {
  const { content, game, drafts } = session;
  const { final } = game;
  const ready = Boolean(drafts.ready[me]);
  if (final.step === 'wager') {
    return { state: 'wager', wager: drafts.wagers[me] ?? 0, max: maxWager(game, content, me), ready };
  }
  if (final.step === 'order') {
    return {
      state: 'order',
      items: final.shuffle.map((item, i) => ({ letter: LETTERS[i], name: final.quiz.itemsOldestFirst[item].name })),
      order: toLetters(final, drafts.orders[me] ?? []),
      needed: final.quiz.correctNeeded,
      ready,
    };
  }
  const result = final.results.find((r) => r.team === me);
  return result ? { state: result.won ? 'finalWon' : 'finalLost', points: Math.abs(result.points) } : { state: 'wait' };
}

export const toLetters = (final, order) => order.map((item) => LETTERS[final.shuffle.indexOf(item)]);
export const fromLetters = (final, letters) => letters.map((letter) => final.shuffle[LETTERS.indexOf(letter)]);

// ---------------------------------------------------------------- host

export function hostView(session) {
  const { content, game, history, drafts, muted, join, phones, now } = session;
  const last = history.at(-1);
  const view = {
    role: 'host',
    ...common(session),
    rev: session.rev,
    teams: publicTeams(session),
    undo: last ? { id: last.id, label: last.label } : null,
    muted,
    join,
    problems: session.problems,
    warnings: session.warnings,
    notice: session.notice,
    unassigned: phones.none ?? 0,
    tvs: session.tvs,
    tvSound: session.tvSound,
    hostLink: session.hostLink,
  };
  if (!content) return view;

  const board = content.boards[game.board];
  view.board = {
    index: game.board,
    name: board.name,
    left: cluesLeft(game, content),
    all: content.boards.map((b) => b.name),
    columns: board.categories.map((category) => ({
      id: category.id,
      title: category.secretTitle ? `${category.title} (${category.secretTitle})` : category.title,
      slots: category.clues.map(({ points }) => ({ points, played: Boolean(game.played[clueKey(category.id, points)]) })),
    })),
  };
  if (game.phase === 'clue') view.clue = hostClue(session, now);
  if (game.phase === 'final') view.final = hostFinal(session);
  if (game.phase === 'winner') view.standings = standings(game);
  return view;
}

function hostClue({ content, game }, now) {
  const { clue } = game;
  const found = findClue(content, clue);
  const state = {
    id: clue.id,
    points: clue.points,
    buzz: clue.buzz?.team ?? null,
    locked: clue.locked,
    winner: clue.winner,
    revealed: clue.revealed,
    shown: clue.shown,
    punchlineOut: clue.punchline,
    bonus: clue.bonus,
    timer: clue.timer,
    timeUp: clue.timeUp,
    open: buzzersOpen(clue, now) && teamsLeft(game).length > 0,
    nobodyLeft: teamsLeft(game).length === 0,
  };
  if (!found) return { ...state, missing: true };
  const { category, entry } = found;
  return {
    ...state,
    title: category.title,
    secretTitle: category.secretTitle,
    rule: category.hostRule ?? category.rule,
    format: category.format,
    bonusPoints: category.punchlineBonus ?? 100,
    isSpare: clue.spare !== null,
    spares: sparesLeft(game, category),
    prompt: entry.prompt,
    letters: entry.letters,
    answer: entry.answer,
    script: entry.script,
    items: entry.items,
    meaning: entry.meaning,
    hint: entry.hint,
    punchline: entry.punchline,
    note: entry.hostNote,
  };
}

function hostFinal({ content, game, drafts }) {
  const { final } = game;
  const { quiz } = final;
  return {
    step: final.step,
    title: quiz.title,
    rule: quiz.rule,
    needed: quiz.correctNeeded,
    items: final.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name })),
    solution: quiz.itemsOldestFirst.map((item, place) => ({ ...item, letter: LETTERS[final.shuffle.indexOf(place)] })),
    shown: final.shown,
    results: final.results,
    entries: game.teams.map(({ id }) => ({
      team: id,
      wager: (final.step === 'wager' ? drafts.wagers[id] : final.wagers[id]) ?? null,
      max: maxWager(game, content, id),
      order: toLetters(final, (final.step === 'reveal' ? final.orders[id] : drafts.orders[id]) ?? []),
      ready: Boolean(drafts.ready[id]),
    })),
  };
}

function findAll(text, part) {
  if (!part) return [];
  const found = [];
  const [haystack, needle] = [text.toLowerCase(), part.toLowerCase()];
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    found.push([at, at + needle.length]);
  }
  return found;
}
