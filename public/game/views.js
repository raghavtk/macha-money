// What each screen is allowed to know. A screen only ever receives the object
// built for it here, so anything left out cannot be found with dev tools. The
// TV and phone views name categories by position, because an id in the
// content folder can give a joke away.

import { raceOf, worthTo } from './basics.js';
import { buzzersOpen, clueKey, cluesLeft, findClue, sparesLeft, teamsLeft } from './game.js';
import { answering, closest, isShown, matchOf, nextInRapid, pointsFor, questionsOf, revealSteps, sameWords } from './rapid.js';
import { boardOf, boardsOf, neighbours, roundNow, roundsOf } from './rounds.js';
import { allShown, countCorrect, cutsLast, knockOutChoices, labelOf, maxWager, stakesChoices, thingsToShow, unmarked } from './stakes.js';

const LETTERS = 'ABCDEFGHIJ';

function common(session) {
  const { content, game, buzzers, hasPhones, now } = session;
  return {
    show: { title: content?.title ?? 'Quiz', event: content?.event ?? '' },
    ready: Boolean(content),
    phase: game.phase,
    buzzers,
    hasPhones,
    now,
  };
}

const publicTeams = ({ game, phones }) => game.teams.map(({ id, name, colour, score, out }) => ({
  id, name, colour, score, out: Boolean(out), phones: phones[id] ?? 0,
}));

// The title players may see. A category can hide its real one until a punchline lands.
function titleFor(game, category) {
  return category.secretTitle && game.secretsOut.includes(category.id) ? category.secretTitle : category.title;
}

// ---------------------------------------------------------------- TV

export function tvView(session) {
  const { content, game, muted, cue, join, now } = session;
  const view = { role: 'tv', ...common(session), teams: publicTeams(session), muted, cue, join: session.buzzers ? join : { url: null, qr: null, ip: null } };
  if (!content) return view;

  if (game.phase === 'board' || game.phase === 'clue') {
    const board = boardOf(game, content);
    view.board = {
      number: boardsOf(content).indexOf(board) + 1,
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
  if (game.phase === 'stakes') view.stakes = tvStakes(session);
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
    transition: category.transition,
    row: columns[column]?.clues.findIndex((c) => c.points === clue.points) ?? 0,
    title: titleFor(game, category),
    rule: category.rule ?? '',
    points: clue.points,
    spare: clue.spare !== null,
    // A punchline clue looks like any other until the punchline is out.
    format: category.format === 'punchline' ? 'text' : category.format,
    prompt: entry.prompt,
    live: clue.live,
    open: buzzersOpen(clue, now) && teamsLeft(game, clue).length > 0,
    buzz: clue.buzz?.team ?? null,
    locked: clue.locked,
    winner: clue.winner,
    timer: clue.timer,
    timeUp: clue.timeUp,
    revealed: clue.revealed,
  };
  if (category.format === 'letters') view.letters = entry.letters;
  if (entry.parts) view.parts = entry.parts;
  // The room reads along while the host does the voice.
  if (entry.script) view.script = entry.script;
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
  const { turn, done, shown } = game.rapid;
  const questions = questionsOf(game, content);
  const view = {
    title: rapidFire?.title ?? '',
    rule: rapidFire?.rule ?? '',
    seconds: rapidFire?.secondsPerTeam ?? 0,
    total: questions.length,
    next: nextInRapid(game)?.id ?? null,
    played: done,
    turn: null,
    reveal: null,
  };
  if (turn) {
    view.turn = { id: turn.id, team: turn.team, step: turn.step, timer: turn.timer, at: turn.at };
    // One question at a time while the clock is on, and only the one the host is on.
    if (turn.step === 'running') view.turn.prompt = questions[turn.at].prompt;
  }
  if (shown === null) return view;

  // The survey stays secret. Only what a team said, and what it scored, comes out, one step at a time.
  const steps = revealSteps(game);
  view.reveal = {
    next: steps[shown] ?? null,
    last: steps[shown - 1] ?? null,
    rows: questions.map(({ prompt }, question) => ({
      prompt,
      cells: done.map((team) => {
        const cell = {};
        if (isShown(game, team, question)) cell.said = game.rapid.answers[team]?.[question] ?? '';
        if (isShown(game, team, question, 'points')) cell.points = pointsFor(game, team, question);
        return cell;
      }),
    })),
    totals: done.map((team) => questions.reduce((sum, _, question) => sum + (isShown(game, team, question, 'points') ? pointsFor(game, team, question) : 0), 0)),
  };
  return view;
}

/** What every screen may know about the stakes round itself. */
function stakesRound(content, game) {
  const { step, verdicts, settled, out } = game.stakes;
  return {
    step,
    name: roundNow(game, content)?.name ?? 'Stakes',
    last: !neighbours(game, content).next,
    knockOut: cutsLast(game, content),
    // Who has answered, but not how they did. That waits for the results.
    answered: game.teams.filter(({ id }) => verdicts[id]).map(({ id }) => id),
    settled,
    out,
  };
}

function tvStakes({ content, game, drafts }) {
  const { stakes } = game;
  const { quiz } = stakes;
  const view = stakesRound(content, game);
  if (!quiz) return view;

  // Teams stake blind, so nothing about the question goes out until the stakes are in.
  view.ready = game.teams.filter(({ id }) => drafts.ready[id]).map(({ id }) => id);
  if (stakes.step === 'wager') return view;

  Object.assign(view, { format: quiz.format, toShow: thingsToShow(quiz) });
  view.title = quiz.title ?? '';
  if (quiz.format === 'order') {
    view.needed = quiz.correctNeeded;
    view.items = stakes.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name }));
  } else {
    view.prompt = quiz.prompt;
  }
  if (stakes.step !== 'reveal') return view;

  if (quiz.format === 'order') {
    view.shown = quiz.itemsOldestFirst.slice(0, stakes.shown).map((item, place) => ({
      letter: LETTERS[stakes.shuffle.indexOf(place)],
      name: item.name,
      date: item.date,
      gotIt: game.teams.filter(({ id }) => stakes.orders[id]?.[place] === place).map(({ id }) => id),
    }));
  } else if (stakes.shown) {
    view.answer = quiz.answer;
  }
  // The stakes and who was right stay secret until they are all settled at once.
  if (stakes.settled) view.results = resultsOf(stakes);
  return view;
}

const resultsOf = ({ verdicts, wagers }) => Object.keys(wagers).map((team) => ({ team, right: verdicts[team] === 'right', stake: wagers[team] }));

/** Teams still playing come first, by score. The others follow, and whoever went out first is last. */
function standings(game) {
  const order = (a, b) => (b.out || Infinity) - (a.out || Infinity) || b.score - a.score;
  const sorted = [...game.teams].sort(order);
  return sorted.map((team) => ({ team: team.id, place: 1 + sorted.filter((other) => order(other, team) < 0).length }));
}

// ---------------------------------------------------------------- phones

export function phoneView(session, client) {
  const { content, game, now } = session;
  const teams = publicTeams(session);
  const me = game.teams.some((team) => team.id === client.team) ? client.team : null;
  const view = { role: 'phone', ...common(session), teams, me, state: 'wait' };
  if (!session.buzzers) return { ...view, me: null, state: 'off' };
  if (!me) return { ...view, state: 'pick' };

  if (game.phase !== 'winner' && teams.find(({ id }) => id === me).out) return { ...view, state: 'out' };
  if (raceOf(game)) return { ...view, ...phoneRace(game, client, now) };
  if (game.phase === 'rapid') return { ...view, ...phoneRapid(game, me) };
  if (game.phase === 'stakes' && content) return { ...view, ...phoneStakes(session, me, client) };
  if (game.phase === 'winner') {
    const { place } = standings(game).find((row) => row.team === me);
    return { ...view, state: place === 1 ? 'champion' : 'runnerUp', place };
  }
  return view;
}

/** A clue, or a stakes question while the teams race for it. */
function phoneRace(game, client, now) {
  const race = raceOf(game);
  const points = worthTo(game, client.team);
  if (race.buzz && !race.revealed) {
    if (race.buzz.team === client.team) return { state: race.buzz.client === client.id ? 'you' : 'yourTeam', points };
    if (!race.locked.includes(client.team)) return { state: 'late', by: race.buzz.team, points };
  }
  if (race.winner === client.team) return { state: 'won', points };
  if (race.revealed) return { state: 'wait' };
  if (race.locked.includes(client.team)) return { state: 'locked', points };
  if (!race.live) return { state: 'hold', points };
  if (race.timeUp || !buzzersOpen(race, now)) return { state: 'timeUp' };
  return { state: 'open', round: race.round, points, steal: race.locked.length > 0 };
}

function phoneRapid(game, me) {
  const { turn, shown } = game.rapid;
  if (!turn) return { state: shown === null && nextInRapid(game)?.id === me ? 'rapidNext' : 'wait' };
  if (turn.team !== me || turn.step === 'over') return { state: 'wait' };
  return { state: turn.step === 'ready' ? 'rapidReady' : 'rapidGo' };
}

function phoneStakes(session, me, client) {
  const { content, game, drafts } = session;
  const { stakes } = game;
  if (stakes.step === 'wager') {
    // A phone sees its own entry, but never what a teammate has entered until they disagree.
    const mine = drafts.entries[me]?.[client.id];
    return {
      state: 'wager',
      wager: drafts.wagers[me] ?? 0,
      max: maxWager(game, content, me),
      ready: Boolean(drafts.ready[me]),
      mine: mine ?? null,
      mismatch: drafts.mismatch[me] ?? null,
    };
  }
  if (stakes.step === 'question') return { state: 'stakesAnswer' };
  if (!stakes.settled || !(me in stakes.wagers)) return { state: 'wait' };
  return { state: stakes.verdicts[me] === 'right' ? 'won' : 'lost', points: stakes.wagers[me] };
}

export const toLetters = (stakes, order) => order.map((item) => LETTERS[stakes.shuffle.indexOf(item)]);
export const fromLetters = (stakes, letters) => letters.map((letter) => stakes.shuffle[LETTERS.indexOf(letter)]);

// ---------------------------------------------------------------- host

export function hostView(session) {
  const { content, game, history, muted, join, phones, now } = session;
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
    picksQuestions: Boolean(session.picksQuestions),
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
  if (game.phase === 'stakes') view.stakes = hostStakes(session);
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
    live: clue.live,
    open: buzzersOpen(clue, now) && teamsLeft(game, clue).length > 0,
    nobodyLeft: teamsLeft(game, clue).length === 0,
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
  const { turn, done, shown, answers } = game.rapid;
  const teams = answering(game);
  const steps = revealSteps(game);
  const questions = questionsOf(game, content).map((question, i) => ({
    prompt: question.prompt,
    note: question.hostNote,
    survey: [...question.answers].sort((a, b) => b.points - a.points),
    // In the order the teams played, so a repeat is flagged on the team that said it second.
    said: teams.map((team, k) => {
      const text = answers[team]?.[i] ?? '';
      const match = matchOf(question, text);
      const words = sameWords(text);
      const repeats = words ? teams.slice(0, k).filter((other) => sameWords(answers[other]?.[i] ?? '') === words) : [];
      return { team, text, points: match?.points ?? 0, match: Boolean(match), repeats, shown: isShown(game, team, i), closest: words && !match ? closest(question, text) : [] };
    }),
  }));
  return {
    title: rapidFire?.title ?? 'This round is no longer in the questions',
    rule: rapidFire?.hostRule ?? rapidFire?.rule,
    seconds: rapidFire?.secondsPerTeam,
    next: nextInRapid(game)?.id ?? null,
    done,
    questions,
    blank: questions.reduce((sum, { said }) => sum + said.filter(({ team, text }) => done.includes(team) && !text).length, 0),
    turn: turn && { id: turn.id, team: turn.team, step: turn.step, at: turn.at, timer: turn.timer, live: Boolean(turn.timer.endsAt) },
    shown,
    steps: steps.length,
    upNext: shown === null ? null : steps[shown] ?? null,
  };
}

function hostStakes({ content, game, drafts }) {
  const { stakes } = game;
  const { quiz } = stakes;
  const choices = stakesChoices(game, content);
  const view = stakesRound(content, game);
  if (!quiz) {
    view.choices = choices.map(({ question: q, used }) => ({
      id: q.id,
      used,
      category: labelOf(q),
      prompt: q.format === 'order' ? `${q.title}: ${q.itemsOldestFirst.length} things to put in order` : q.prompt,
      answer: q.answer,
      note: q.hostNote,
    }));
    return view;
  }
  const ordering = quiz.format === 'order';
  // Once the answers are closed, the order each team gave is settled.
  const orderOf = (id) => stakes.orders[id] ?? drafts.orders[id] ?? [];
  return {
    ...view,
    format: quiz.format,
    category: labelOf(quiz),
    title: quiz.title,
    rule: quiz.rule,
    prompt: quiz.prompt,
    answer: quiz.answer,
    note: quiz.hostNote,
    needed: quiz.correctNeeded,
    items: ordering ? stakes.shuffle.map((item, i) => ({ letter: LETTERS[i], name: quiz.itemsOldestFirst[item].name })) : [],
    solution: ordering ? quiz.itemsOldestFirst.map((item, place) => ({ ...item, letter: LETTERS[stakes.shuffle.indexOf(place)] })) : [],
    toShow: thingsToShow(quiz),
    shown: stakes.shown,
    done: allShown(game),
    unmarked: unmarked(game).map(({ id }) => id),
    canSwap: ['wager', 'question'].includes(stakes.step) && !Object.keys(stakes.verdicts).length && choices.some(({ used }) => !used),
    goingOut: knockOutChoices(game, content).map(({ id }) => id),
    entries: game.teams.filter(({ id, out }) => !out || id === stakes.out).map(({ id }) => ({
      team: id,
      wager: (stakes.step === 'wager' ? drafts : stakes).wagers[id] ?? null,
      max: maxWager(game, content, id),
      order: toLetters(stakes, orderOf(id)),
      correct: countCorrect(orderOf(id)),
      verdict: stakes.verdicts[id] ?? null,
      ready: Boolean(drafts.ready[id]),
      entered: Object.values(drafts.entries[id] ?? {}),
      mismatch: drafts.mismatch[id]?.amounts ?? null,
    })),
  };
}

/** Where the letters are in the answer. "CC OO" finds both pairs. */
function findAll(text, letters) {
  if (!letters) return [];
  const found = [];
  const haystack = text.toLowerCase();
  for (const needle of letters.toLowerCase().split(/\s+/).filter(Boolean)) {
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
      found.push([at, at + needle.length]);
    }
  }
  return found.sort(([a], [b]) => a - b);
}
