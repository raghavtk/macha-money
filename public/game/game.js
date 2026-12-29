// The rules of the game. Every function here takes a game and returns a new
// one, so the session can keep old games around for undo. Nothing in this file
// knows about sockets, files or screens. Rapid fire and the stakes round have
// files of their own.

import { addScore, inPhase, newTimer, paused, playerOf, playing, raceOf, refuse, running, teamOf, withRace, worthTo } from './basics.js';
import { freshRapid, rapidActions, rapidTimeUp } from './rapid.js';
import { boardOf, boardsOf, roundsOf } from './rounds.js';
import { allShown, heardOrder, knockOutChoices, raceOver, stakesActions, startStakes } from './stakes.js';

export const COLOURS = ['marigold', 'sky', 'parrot', 'rani', 'jacaranda', 'jasmine'];
const DEFAULT_NAMES = ['Majestic', 'Malleshwaram', 'Whitefield', 'Hebbal'];
export const MAX_NAME = 18;

export function createGame(teams = defaultTeams(3)) {
  return {
    phase: 'lobby',
    teams: teams.map((team, i) => ({ ...team, id: String(i + 1), score: 0, out: 0 })),
    round: null,
    played: {},
    sparesUsed: {},
    secretsOut: [],
    clue: null,
    rapid: freshRapid(),
    stakes: null,
    stakesUsed: [],
  };
}

export function defaultTeams(count) {
  return Array.from({ length: count }, (_, i) => ({ name: DEFAULT_NAMES[i], colour: COLOURS[i] }));
}

export const clueKey = (category, points) => `${category}:${points}`;

/** The open clue as it is written in the content folder, or null if it was removed. */
export function findClue(content, clue) {
  if (!content || !clue) return null;
  const category = boardsOf(content).flatMap((board) => board.categories).find((c) => c.id === clue.category);
  if (!category) return null;
  const entry = clue.spare === null
    ? category.clues.find((c) => c.points === clue.points)
    : category.spares?.[clue.spare];
  return entry ? { category, entry } : null;
}

export function sparesLeft(game, category) {
  return (category.spares?.length ?? 0) - (game.sparesUsed[category.id] ?? 0);
}

export function cluesLeft(game, content) {
  return boardOf(game, content).categories.reduce(
    (sum, category) => sum + category.clues.filter((c) => !game.played[clueKey(category.id, c.points)]).length,
    0,
  );
}

export function buzzersOpen(race, now) {
  if (!race?.live || race.revealed || race.buzz || race.timeUp) return false;
  return !(race.timer?.endsAt && race.timer.endsAt <= now);
}

/** The teams that have not had a go at this question yet. */
export const teamsLeft = (game, race) => playing(game).filter(({ id }) => !race.locked.includes(id));

// ---------------------------------------------------------------- actions

/**
 * Applies one action. `env` carries the outside world: { content, now, nextId, random, drafts }.
 * Returns { game, label, cue }. The label names the action on the undo button,
 * and an action without one cannot be undone. The cue tells the TV what just
 * happened, so it can play it.
 */
export function apply(game, action, env) {
  const handler = ACTIONS[action.type];
  if (!handler) refuse(`Unknown action: ${action.type}`);
  return handler(game, action, env);
}

const ACTIONS = {
  ...rapidActions,
  ...stakesActions,

  start(game, _, env) {
    inPhase(game, 'lobby');
    return { ...enter(game, roundsOf(env.content)[0], env), label: 'start the game' };
  },

  round(game, { to }, env) {
    canLeave(game, env.content);
    const round = roundsOf(env.content).find(({ id }) => id === to) ?? refuse('That round is no longer in the questions.');
    return enter(game, round, env);
  },

  /** After the last round, whatever kind it was. */
  finish(game, _, env) {
    canLeave(game, env.content);
    return { game: { ...game, phase: 'winner' }, label: 'show the winner', cue: { kind: 'winner' } };
  },

  open(game, { category: categoryId, points }, env) {
    inPhase(game, 'board');
    const category = boardOf(game, env.content).categories.find((c) => c.id === categoryId);
    if (!category?.clues.some((c) => c.points === points)) refuse('That clue is no longer in the questions.');
    if (game.played[clueKey(categoryId, points)]) refuse('That clue has been played.');
    return {
      game: { ...game, phase: 'clue', clue: newClue(category, points, null, env) },
      label: `open ${category.title} for ${points}`,
      cue: { kind: 'open' },
    };
  },

  /** The host has read the question out. The buzzers come alive, and so does the clock if there is one. */
  openBuzzers(game, _, env) {
    const race = raceOf(game);
    if (!race || race.live || race.buzz || race.revealed) refuse('There are no locked buzzers to open.');
    return {
      game: withRace(game, { live: true, round: env.nextId(), timer: running(race.timer, env.now) }),
      label: race.timer ? 'start the clock' : 'open the buzzers',
      cue: { kind: 'live' },
    };
  },

  // A buzz comes from a phone with the round it was looking at, or from the
  // host marking a team by hand. The host may overrule a timer that ran out.
  buzz(game, { team, round, client = null }, env) {
    const race = raceOf(game);
    const { name } = playerOf(game, team);
    const byHost = round === undefined;
    if (!race || race.revealed) refuse('There is no question to buzz on.');
    if (race.buzz) refuse('Someone buzzed first.');
    if (race.locked.includes(team)) refuse(`${name} already got this one wrong. Undo that first if it was a mistake.`);
    if (!byHost && (round !== race.round || !buzzersOpen(race, env.now))) refuse('The buzzers are closed.');
    return {
      game: withRace(game, { buzz: { id: env.nextId(), team, client }, timer: paused(race.timer, env.now) }),
      label: `${name}'s buzz`,
      cue: { kind: 'buzz', team },
    };
  },

  right(game, _, env) {
    const race = raceOf(game);
    if (!race?.buzz) refuse('Nobody has buzzed yet.');
    if (race.revealed) refuse('The answer is already out.');
    const { team } = race.buzz;
    const points = worthTo(game, team);
    const heard = game.clue ? {} : heardOrder(race, team, env.drafts);
    return {
      game: withRace(addScore(game, team, points), { winner: team, ...heard, ...answerOut(game, env) }),
      label: `right answer for ${teamOf(game, team).name}`,
      cue: { kind: race.locked.length ? 'steal' : 'right', team, points },
    };
  },

  wrong(game, _, env) {
    const race = raceOf(game);
    if (!race?.buzz) refuse('Nobody has buzzed yet.');
    if (race.revealed) refuse('The answer is already out.');
    const { team } = race.buzz;
    const points = worthTo(game, team);
    const heard = game.clue ? {} : heardOrder(race, team, env.drafts);
    const locked = [...race.locked, team];
    const canSteal = locked.length < playing(game).length;
    return {
      game: withRace(addScore(game, team, -points), {
        buzz: null,
        locked,
        ...heard,
        live: true,
        round: env.nextId(),
        timer: canSteal && !race.timeUp ? running(race.timer, env.now) : race.timer,
      }),
      label: `wrong answer for ${teamOf(game, team).name}`,
      cue: { kind: 'wrong', team, points, canSteal },
    };
  },

  reveal(game, _, env) {
    const race = raceOf(game);
    if (!race || race.revealed) refuse('There is nothing to reveal.');
    return { game: withRace(game, { buzz: null, ...answerOut(game, env) }), label: 'reveal the answer', cue: { kind: 'reveal' } };
  },

  show(game, { what }, env) {
    const found = findClue(env.content, game.clue);
    if (!['meaning', 'hint'].includes(what) || !found?.entry[what]) refuse('There is nothing to show.');
    if (game.clue.shown.includes(what)) refuse('That is already on the TV.');
    return {
      game: { ...game, clue: { ...game.clue, shown: [...game.clue.shown, what] } },
      label: `show the ${what}`,
      cue: { kind: 'show' },
    };
  },

  punchline(game, _, env) {
    const found = findClue(env.content, game.clue);
    if (!found?.entry.punchline || !game.clue.revealed) refuse('Reveal the answer first.');
    if (game.clue.punchline) refuse('The punchline is already out.');
    const { id } = found.category;
    return {
      game: {
        ...game,
        secretsOut: game.secretsOut.includes(id) ? game.secretsOut : [...game.secretsOut, id],
        clue: { ...game.clue, punchline: true },
      },
      label: 'show the punchline',
      cue: { kind: 'punchline' },
    };
  },

  bonus(game, { team }, env) {
    const found = findClue(env.content, game.clue);
    if (found?.category.format !== 'punchline' || !game.clue.revealed) refuse('There is no bonus on this clue.');
    if (game.clue.bonus) refuse('The bonus has been given.');
    const { name } = playerOf(game, team);
    const points = found.category.punchlineBonus ?? 100;
    return {
      game: { ...addScore(game, team, points), clue: { ...game.clue, bonus: team } },
      label: `punchline bonus for ${name}`,
      cue: { kind: 'bonus', team, points },
    };
  },

  restartTimer(game, _, env) {
    const { clue } = game;
    if (!clue?.timer || clue.revealed || clue.buzz) refuse('There is no timer to restart.');
    return {
      game: { ...game, clue: { ...clue, timeUp: false, live: true, round: env.nextId(), timer: running({ ...clue.timer, left: clue.timer.total }, env.now) } },
      label: 'restart the timer',
      cue: { kind: 'timer' },
    };
  },

  timeUp(game) {
    if (game.rapid.turn?.timer.endsAt) return { game: rapidTimeUp(game), label: null, cue: { kind: 'timeUp' } };
    if (!game.clue?.timer || game.clue.buzz || game.clue.revealed) refuse('The timer is not running.');
    return {
      game: { ...game, clue: { ...game.clue, timeUp: true, timer: { ...game.clue.timer, left: 0, endsAt: null } } },
      label: null,
      cue: { kind: 'timeUp' },
    };
  },

  spare(game, _, env) {
    const { clue } = game;
    const found = findClue(env.content, clue);
    if (!found) refuse('This clue is no longer in the questions. Go back to the board.');
    if (clue.winner) refuse('Someone already won this clue.');
    if (sparesLeft(game, found.category) < 1) refuse(`There are no spares left in ${found.category.title}.`);
    const { id } = found.category;
    const used = game.sparesUsed[id] ?? 0;
    return {
      game: {
        ...game,
        sparesUsed: { ...game.sparesUsed, [id]: used + 1 },
        clue: newClue(found.category, clue.points, used, env),
      },
      label: 'swap in the spare',
      cue: { kind: 'open' },
    };
  },

  close(game, { skip = false }) {
    inPhase(game, 'clue');
    const { clue } = game;
    return {
      game: {
        ...game,
        phase: 'board',
        clue: null,
        played: { ...game.played, [clueKey(clue.category, clue.points)]: { winner: clue.winner } },
      },
      label: skip ? 'skip the clue' : 'close the clue',
      cue: { kind: 'close' },
    };
  },

  score(game, { team, points }) {
    const { name, score } = teamOf(game, team);
    if (!Number.isSafeInteger(points)) refuse('A score should be a whole number.');
    return {
      game: addScore(game, team, points - score),
      label: `score change for ${name}`,
      cue: { kind: 'score', team },
    };
  },

  newGame(game) {
    return { game: createGame(game.teams), label: 'start a new game', cue: { kind: 'board' } };
  },
};

// ---------------------------------------------------------------- helpers

/** What changes on a question when its race ends and the answer may come out. */
function answerOut(game, env) {
  const race = raceOf(game);
  return { revealed: true, timer: paused(race.timer, env.now), ...(game.clue ? {} : raceOver(race)) };
}

/** Refuses while the round on the TV still has something to settle. */
function canLeave(game, content) {
  if (!['board', 'rapid', 'stakes'].includes(game.phase)) refuse('That does not work on this screen.');
  if (game.phase === 'rapid' && game.rapid.turn) refuse('Finish this envelope first.');
  if (game.phase !== 'stakes' || game.stakes.step === 'pick') return;
  if (!allShown(game)) refuse('Finish the stakes first.');
  if (knockOutChoices(game, content).length) refuse('Decide who goes out first.');
}

function enter(game, round, env) {
  const next = { ...game, round: round.id };
  const label = `go to ${round.name}`;
  if (round.kind === 'stakes') return { game: startStakes(next, env), label, cue: { kind: 'stakes' } };
  return { game: { ...next, phase: round.kind }, label, cue: { kind: round.kind } };
}

function newClue(category, points, spare, env) {
  return {
    id: env.nextId(),
    round: env.nextId(),
    live: false,
    category: category.id,
    points,
    spare,
    buzz: null,
    locked: [],
    winner: null,
    revealed: false,
    shown: [],
    punchline: false,
    bonus: null,
    timeUp: false,
    timer: category.timerSeconds ? newTimer(category.timerSeconds) : null,
  };
}
