// What each screen is allowed to know. A screen only ever receives the object
// built for it here, so anything left out cannot be found with dev tools. The
// TV and phone views name categories by position, because an id in the
// questions file can give a joke away.

import { buzzersOpen, clueKey, cluesLeft, findClue, sparesLeft, teamsLeft } from './game.js';
import { asked, nextInRapid, rightCount } from './rapid.js';
import { boardOf, neighbours, roundsOf } from './rounds.js';
import { maxWager, nextResult, stakesQuestions, thingsToShow } from './stakes.js';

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
    const board = boardOf(game, content);
    view.board = {
      number: content.boards.indexOf(board) + 1,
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
  if (game.phase === 'rapid') view.rapid = tvRapid(content, game);
  if (game.phase === 'final') view.final = tvFinal(content, game, session.drafts);
  if (game.phase === 'winner') view.standings = standings(game);
  return view;
}

function tvClue(content, game, now) {
  const { clue } = game;
  const found = findClue(content, clue);
  if (!found) return null;
  const { category, entry } = found;
  const columns = boardOf(game, content).categories;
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

function tvRapid(content, game) {
  const { rapidFire } = content;
  const { turn, done } = game.rapid;
  const view = {
    title: rapidFire?.title ?? '',
    rule: rapidFire?.rule ?? '',
    seconds: rapidFire?.secondsPerTeam ?? 0,
    next: nextInRapid(game)?.id ?? null,
    envelopes: (rapidFire?.sets ?? []).map((set, i) => {
      const result = done.find((r) => r.set === set.id);
      return { letter: LETTERS[i], title: set.title, team: result?.team ?? (turn?.set === set.id ? turn.team : null), right: result?.right ?? null };
    }),
    turn: null,
  };
  if (!turn) return view;

  view.turn = {
    id: turn.id,
    team: turn.team,
    title: turn.title,
    step: turn.step,
    timer: turn.timer,
    total: turn.questions.length,
    marks: turn.marks,
    right: rightCount(turn),
    points: rightCount(turn) * turn.points,
  };
  // One question at a time while the clock is on. The answers come after the bell.
  if (turn.step === 'running') view.turn.prompt = turn.questions[turn.marks.length].prompt;
  if (turn.step === 'over') view.turn.heard = turn.questions.slice(0, turn.heard).map(({ prompt, answer }) => ({ prompt, answer }));
  return view;
}

function tvFinal(content, game, drafts) {
  const { final } = game;
  const { quiz } = final;
  const view = { step: final.step, name: content.final.roundName ?? content.final.title, results: final.results };
  if (!quiz) return view;

  // Teams stake on the category alone, so nothing else goes out until the stakes are in.
  Object.assign(view, {
    category: quiz.category ?? quiz.title,
    format: quiz.format,
    toShow: thingsToShow(quiz),
    ready: game.teams.filter(({ id }) => drafts.ready[id]).map(({ id }) => id),
  });
  if (!quiz.category) view.rule = quiz.rule ?? '';
  if (final.step === 'wager') return view;

  view.title = quiz.title ?? '';
  if (quiz.format === 'order') {
    view.needed = quiz.correctNeeded;
    view.items = final.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name }));
  } else {
    view.prompt = quiz.prompt;
  }
  if (final.step !== 'reveal') return view;

  if (quiz.format === 'order') {
    view.shown = quiz.itemsOldestFirst.slice(0, final.shown).map((item, place) => ({
      letter: LETTERS[final.shuffle.indexOf(place)],
      name: item.name,
      date: item.date,
      gotIt: game.teams.filter(({ id }) => final.orders[id][place] === place).map(({ id }) => id),
    }));
  } else if (final.shown) {
    view.answer = quiz.answer;
  }
  // Stakes stay secret until everything has been shown.
  if (final.shown === view.toShow) view.wagers = final.wagers;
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
  if (game.phase === 'rapid') return { ...view, ...phoneRapid(game, me) };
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

function phoneRapid(game, me) {
  const { turn } = game.rapid;
  if (!turn) return { state: nextInRapid(game)?.id === me ? 'rapidPick' : 'wait' };
  if (turn.team !== me || turn.step === 'over') return { state: 'wait' };
  return { state: turn.step === 'ready' ? 'rapidReady' : 'rapidGo' };
}

function phoneFinal(session, me) {
  const { content, game, drafts } = session;
  const { final } = game;
  const ready = Boolean(drafts.ready[me]);
  if (final.step === 'pick') return { state: 'wait' };
  if (final.step === 'wager') {
    return { state: 'wager', category: final.quiz.category ?? final.quiz.title, wager: drafts.wagers[me] ?? 0, max: maxWager(game, content, me), ready };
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
  if (final.step === 'answer') return { state: 'answer', prompt: final.quiz.prompt, answer: drafts.answers[me] ?? '', ready };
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

  view.rounds = { all: roundsOf(content).map(({ name }) => name), ...neighbours(game, content) };
  const board = boardOf(game, content);
  view.board = {
    id: game.round,
    name: board.name,
    left: cluesLeft(game, content),
    columns: board.categories.map((category) => ({
      id: category.id,
      title: category.secretTitle ? `${category.title} (${category.secretTitle})` : category.title,
      slots: category.clues.map(({ points }) => ({ points, played: Boolean(game.played[clueKey(category.id, points)]) })),
    })),
  };
  if (game.phase === 'clue') view.clue = hostClue(session, now);
  if (game.phase === 'rapid') view.rapid = hostRapid(session);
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

function hostRapid({ content, game }) {
  const { rapidFire } = content;
  const { turn, done } = game.rapid;
  return {
    title: rapidFire?.title ?? 'This round is no longer in the questions file',
    rule: rapidFire?.hostRule ?? rapidFire?.rule,
    seconds: rapidFire?.secondsPerTeam,
    next: nextInRapid(game)?.id ?? null,
    done,
    sets: (rapidFire?.sets ?? []).map(({ id, title }) => ({ id, title, used: done.find((r) => r.set === id)?.team ?? null })),
    turn: turn && { ...turn, asked: asked(turn), right: rightCount(turn), live: Boolean(turn.timer.endsAt) },
  };
}

function hostFinal({ content, game, drafts }) {
  const { final } = game;
  const { quiz } = final;
  const view = { step: final.step, name: content.final.roundName ?? content.final.title };
  if (!quiz) {
    view.choices = stakesQuestions(content).map((q) => ({
      category: q.category ?? q.title,
      prompt: q.format === 'order' ? `${q.title ?? 'Put in order'}: ${q.itemsOldestFirst.length} things to put in order` : q.prompt,
      answer: q.answer,
      note: q.hostNote,
    }));
    return view;
  }
  const ordering = quiz.format === 'order';
  const live = (step, drafted, closed) => (final.step === step ? drafted : closed);
  return {
    ...view,
    format: quiz.format,
    category: quiz.category ?? quiz.title,
    title: quiz.title,
    rule: quiz.rule,
    prompt: quiz.prompt,
    answer: quiz.answer,
    note: quiz.hostNote,
    needed: quiz.correctNeeded,
    items: ordering ? final.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name })) : [],
    solution: ordering ? quiz.itemsOldestFirst.map((item, place) => ({ ...item, letter: LETTERS[final.shuffle.indexOf(place)] })) : [],
    toShow: thingsToShow(quiz),
    shown: final.shown,
    results: final.results,
    nextResult: nextResult(game)?.id ?? null,
    entries: game.teams.map(({ id }) => ({
      team: id,
      wager: live('wager', drafts.wagers[id], final.wagers[id]) ?? null,
      max: maxWager(game, content, id),
      order: toLetters(final, live('order', drafts.orders[id], final.orders[id]) ?? []),
      answer: live('answer', drafts.answers[id], final.answers[id]) ?? '',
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
