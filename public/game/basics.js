// The few things every round's rules are built from.

/** An action that the rules do not allow. The message is written for the host. */
export class Refusal extends Error {}

export const refuse = (message) => {
  throw new Refusal(message);
};

export function teamOf(game, id) {
  return game.teams.find((team) => team.id === id) ?? refuse('That team is not playing.');
}

/** The teams still in the game. A team that was knocked out has `out` set to its turn: 1 went first. */
export const playing = (game) => game.teams.filter(({ out }) => !out);

/** A team that can still win or lose points on a question. */
export function playerOf(game, id) {
  const team = teamOf(game, id);
  return team.out ? refuse(`${team.name} is out of the game.`) : team;
}

export function addScore(game, id, points) {
  teamOf(game, id);
  return { ...game, teams: game.teams.map((team) => (team.id === id ? { ...team, score: team.score + points } : team)) };
}

export function inPhase(game, phase) {
  if (game.phase !== phase) refuse('That does not work on this screen.');
}

/** The team with the lowest score. The first one listed wins a tie. */
export function lowest(teams) {
  return teams.reduce((low, next) => (low && low.score <= next.score ? low : next), null);
}

// ---------------------------------------------------------------- the race

// Teams race to buzz on a clue, and on a stakes question once the stakes are in.
// Both hold the same fields: { round, live, buzz, locked, winner, revealed }. The
// buzzers stay locked until `live`, so nobody can press while the host is reading.

/** The question the teams are racing for, if there is one. */
export const raceOf = (game) => game.clue ?? (game.phase === 'stakes' && game.stakes.step === 'question' ? game.stakes : null);

export const withRace = (game, changes) => (game.clue
  ? { ...game, clue: { ...game.clue, ...changes } }
  : { ...game, stakes: { ...game.stakes, ...changes } });

/** What a team plays for: the clue's points, or its own stake. */
export const worthTo = (game, teamId) => (game.clue ? game.clue.points : game.stakes.wagers[teamId]);

// ---------------------------------------------------------------- timers

// A timer is { total, left, endsAt }. It runs while endsAt is set.

export const newTimer = (seconds) => ({ total: seconds * 1000, left: seconds * 1000, endsAt: null });

/** Stops a running timer and remembers what was left. */
export function paused(timer, now) {
  if (!timer?.endsAt) return timer;
  return { ...timer, left: Math.max(0, timer.endsAt - now), endsAt: null };
}

export function running(timer, now) {
  return timer ? { ...timer, endsAt: now + timer.left } : timer;
}

/** The one timer in play, if any: a clue's, or a rapid fire turn's. */
export const timerOf = (game) => game.clue?.timer ?? game.rapid.turn?.timer ?? null;

export function withTimer(game, change) {
  if (game.clue?.timer) return { ...game, clue: { ...game.clue, timer: change(game.clue.timer) } };
  const { turn } = game.rapid;
  if (turn) return { ...game, rapid: { ...game.rapid, turn: { ...turn, timer: change(turn.timer) } } };
  return game;
}
