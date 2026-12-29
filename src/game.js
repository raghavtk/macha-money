// The rules of the game. Every function here takes a game and returns a new
// one, so the session can keep old games around for undo. Nothing in this file
// knows about sockets, files or screens.

export const COLOURS = ['marigold', 'sky', 'parrot', 'rani', 'jacaranda', 'jasmine'];
const DEFAULT_NAMES = ['Majestic', 'Malleshwaram', 'Whitefield', 'Hebbal'];
export const MAX_NAME = 18;

/** An action that the rules do not allow. The message is written for the host. */
export class Refusal extends Error {}

const refuse = (message) => {
  throw new Refusal(message);
};

export function createGame(teams = defaultTeams(3)) {
  return {
    phase: 'lobby',
    teams: teams.map((team, i) => ({ ...team, id: String(i + 1), score: 0 })),
    board: 0,
    played: {},
    sparesUsed: {},
    secretsOut: [],
    clue: null,
    final: null,
  };
}

export function defaultTeams(count) {
  return Array.from({ length: count }, (_, i) => ({ name: DEFAULT_NAMES[i], colour: COLOURS[i] }));
}

export const clueKey = (category, points) => `${category}:${points}`;

/** The open clue as it is written in the questions file, or null if it was removed. */
export function findClue(content, clue) {
  if (!content || !clue) return null;
  const category = content.boards.flatMap((board) => board.categories).find((c) => c.id === clue.category);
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
  const board = content.boards[game.board];
  return board.categories.reduce(
    (sum, category) => sum + category.clues.filter((c) => !game.played[clueKey(category.id, c.points)]).length,
    0,
  );
}

export function buzzersOpen(clue, now) {
  if (!clue || clue.revealed || clue.buzz || clue.timeUp) return false;
  return !(clue.timer?.endsAt && clue.timer.endsAt <= now);
}

export function teamsLeft(game) {
  return game.teams.filter((team) => !game.clue.locked.includes(team.id));
}

/** The most a team may wager: its score, or the biggest clue on the last board if that is more. */
export function maxWager(game, content, teamId) {
  const biggest = Math.max(...content.boards.at(-1).categories.flatMap((c) => c.clues.map((clue) => clue.points)));
  return Math.max(teamOf(game, teamId).score, biggest);
}

export function countCorrect(order) {
  // Items are stored by their true position, so item n belongs in place n.
  return order.filter((item, place) => item === place).length;
}

// ---------------------------------------------------------------- actions

/**
 * Applies one action. `env` carries the outside world: { content, now, nextId, random, drafts }.
 * Returns { game, label, cue }. The label names the action on the undo button.
 * The cue tells the TV what just happened, so it can play it.
 */
export function apply(game, action, env) {
  const handler = ACTIONS[action.type];
  if (!handler) refuse(`Unknown action: ${action.type}`);
  return handler(game, action, env);
}

const ACTIONS = {
  start(game) {
    inPhase(game, 'lobby');
    return { game: { ...game, phase: 'board', board: 0 }, label: 'start the game', cue: { kind: 'board' } };
  },

  open(game, { category: categoryId, points }, env) {
    inPhase(game, 'board');
    const category = env.content.boards[game.board].categories.find((c) => c.id === categoryId);
    if (!category?.clues.some((c) => c.points === points)) refuse('That clue is no longer in the questions file.');
    if (game.played[clueKey(categoryId, points)]) refuse('That clue has been played.');
    return {
      game: { ...game, phase: 'clue', clue: newClue(category, points, null, env) },
      label: `open ${category.title} for ${points}`,
      cue: { kind: 'open' },
    };
  },

  // A buzz comes from a phone with the round it was looking at, or from the
  // host marking a team by hand. The host may overrule a timer that ran out.
  buzz(game, { team, round, client = null }, env) {
    const { clue } = game;
    const { name } = teamOf(game, team);
    const byHost = round === undefined;
    if (!clue || clue.revealed) refuse('There is no clue to buzz on.');
    if (clue.buzz) refuse('Someone buzzed first.');
    if (clue.locked.includes(team)) refuse(`${name} already got this one wrong. Undo that first if it was a mistake.`);
    if (!byHost && (round !== clue.round || !buzzersOpen(clue, env.now))) refuse('The buzzers are closed.');
    return {
      game: { ...game, clue: { ...clue, buzz: { id: env.nextId(), team, client }, timer: paused(clue.timer, env.now) } },
      label: `${name}'s buzz`,
      cue: { kind: 'buzz', team },
    };
  },

  right(game, _, env) {
    const { clue } = game;
    if (!clue?.buzz) refuse('Nobody has buzzed yet.');
    const { team } = clue.buzz;
    const stolen = clue.locked.length > 0;
    return {
      game: { ...addScore(game, team, clue.points), clue: { ...clue, winner: team, revealed: true, timer: paused(clue.timer, env.now) } },
      label: `right answer for ${teamOf(game, team).name}`,
      cue: { kind: stolen ? 'steal' : 'right', team, points: clue.points },
    };
  },

  wrong(game, _, env) {
    const { clue } = game;
    if (!clue?.buzz) refuse('Nobody has buzzed yet.');
    if (clue.revealed) refuse('The answer is already out.');
    const { team } = clue.buzz;
    const locked = [...clue.locked, team];
    const canSteal = locked.length < game.teams.length;
    return {
      game: {
        ...addScore(game, team, -clue.points),
        clue: {
          ...clue,
          buzz: null,
          locked,
          round: env.nextId(),
          timer: canSteal && !clue.timeUp ? running(clue.timer, env.now) : clue.timer,
        },
      },
      label: `wrong answer for ${teamOf(game, team).name}`,
      cue: { kind: 'wrong', team, points: clue.points, canSteal },
    };
  },

  reveal(game, _, env) {
    const { clue } = game;
    if (!clue || clue.revealed) refuse('There is nothing to reveal.');
    return {
      game: { ...game, clue: { ...clue, buzz: null, revealed: true, timer: paused(clue.timer, env.now) } },
      label: 'reveal the answer',
      cue: { kind: 'reveal' },
    };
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
    const points = found.category.punchlineBonus ?? 100;
    return {
      game: { ...addScore(game, team, points), clue: { ...game.clue, bonus: team } },
      label: `punchline bonus for ${teamOf(game, team).name}`,
      cue: { kind: 'bonus', team, points },
    };
  },

  restartTimer(game, _, env) {
    const { clue } = game;
    if (!clue?.timer || clue.revealed || clue.buzz) refuse('There is no timer to restart.');
    return {
      game: { ...game, clue: { ...clue, timeUp: false, round: env.nextId(), timer: running({ ...clue.timer, left: clue.timer.total }, env.now) } },
      label: 'restart the timer',
      cue: { kind: 'timer' },
    };
  },

  timeUp(game) {
    if (!game.clue?.timer || game.clue.buzz || game.clue.revealed) refuse('The timer is not running.');
    return {
      game: { ...game, clue: { ...game.clue, timeUp: true, timer: { ...game.clue.timer, left: 0, endsAt: null } } },
      label: 'time up',
      cue: { kind: 'timeUp' },
    };
  },

  spare(game, _, env) {
    const { clue } = game;
    const found = findClue(env.content, clue);
    if (!found) refuse('This clue is no longer in the questions file. Go back to the board.');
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

  board(game, { to }, env) {
    inPhase(game, 'board');
    if (!env.content.boards[to]) refuse('There is no such board.');
    return { game: { ...game, board: to }, label: `go to board ${to + 1}`, cue: { kind: 'board' } };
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

  final(game, _, env) {
    inPhase(game, 'board');
    // The round keeps its own copy, so an edit to the file cannot reorder it halfway through.
    const quiz = structuredClone(env.content.final);
    return {
      game: {
        ...game,
        phase: 'final',
        final: {
          step: 'wager',
          quiz,
          shuffle: shuffled(quiz.itemsOldestFirst.length, quiz.correctNeeded, env.random),
          wagers: {},
          orders: {},
          shown: 0,
          results: [],
        },
      },
      label: 'start the final',
      cue: { kind: 'final' },
    };
  },

  finalNext(game, _, env) {
    inPhase(game, 'final');
    const { final } = game;
    const total = final.quiz.itemsOldestFirst.length;
    const update = (changes) => ({ ...game, final: { ...final, ...changes } });

    if (final.step === 'wager') {
      const wagers = Object.fromEntries(game.teams.map(({ id }) => [id, env.drafts.wagers[id] ?? 0]));
      return { game: update({ step: 'order', wagers }), label: 'close the wagers', cue: { kind: 'finalOrder' } };
    }
    if (final.step === 'order') {
      const orders = Object.fromEntries(game.teams.map(({ id }) => [id, env.drafts.orders[id] ?? []]));
      return { game: update({ step: 'reveal', orders }), label: 'close the orders', cue: { kind: 'finalReveal' } };
    }
    if (final.shown < total) {
      return { game: update({ shown: final.shown + 1 }), label: `show stop ${final.shown + 1}`, cue: { kind: 'stop' } };
    }
    const waiting = game.teams.filter(({ id }) => !final.results.some((result) => result.team === id));
    if (waiting.length) {
      const team = waiting.reduce((low, next) => (next.score < low.score ? next : low));
      const correct = countCorrect(final.orders[team.id]);
      const won = correct >= final.quiz.correctNeeded;
      const points = won ? final.wagers[team.id] : -final.wagers[team.id];
      return {
        game: { ...addScore(game, team.id, points), final: { ...final, results: [...final.results, { team: team.id, correct, won, points }] } },
        label: `final result for ${team.name}`,
        cue: { kind: won ? 'finalWon' : 'finalLost', team: team.id, points: Math.abs(points) },
      };
    }
    return { game: { ...game, phase: 'winner' }, label: 'show the winner', cue: { kind: 'winner' } };
  },

  newGame(game) {
    return { game: createGame(game.teams), label: 'start a new game', cue: { kind: 'board' } };
  },
};

// ---------------------------------------------------------------- timers

/** Stops a running timer and remembers what was left. */
export function paused(timer, now) {
  if (!timer?.endsAt) return timer;
  return { ...timer, left: Math.max(0, timer.endsAt - now), endsAt: null };
}

export function running(timer, now) {
  return timer ? { ...timer, endsAt: now + timer.left } : timer;
}

// ---------------------------------------------------------------- helpers

function newClue(category, points, spare, env) {
  const total = category.timerSeconds ? category.timerSeconds * 1000 : 0;
  return {
    id: env.nextId(),
    round: env.nextId(),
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
    timer: total ? running({ total, left: total, endsAt: null }, env.now) : null,
  };
}

export function teamOf(game, id) {
  return game.teams.find((team) => team.id === id) ?? refuse('That team is not playing.');
}

function addScore(game, id, points) {
  teamOf(game, id);
  return { ...game, teams: game.teams.map((team) => (team.id === id ? { ...team, score: team.score + points } : team)) };
}

function inPhase(game, phase) {
  if (game.phase !== phase) refuse('That does not work on this screen.');
}

/** A shuffle in which the order on screen would never win the wager by itself. */
function shuffled(length, needed, random = Math.random) {
  for (;;) {
    const order = Array.from({ length }, (_, i) => i);
    for (let i = length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (countCorrect(order) < Math.min(needed, 2)) return order;
  }
}
