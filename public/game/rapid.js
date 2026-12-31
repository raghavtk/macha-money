// Rapid fire, played like a survey show. Every team in the finale answers the
// same questions out loud, one team at a time, against the clock. The host types
// in what each team said, and an answer that is on the survey scores what the
// survey gave it. Then the TV reveals it all, question by question: a team's
// answer, then its points, then the next team's.

import { addScore, inPhase, lowest, newTimer, paused, playerOf, playing, refuse, running, teamOf } from './basics.js';

export const freshRapid = () => ({ next: null, turn: null, done: [], questions: null, answers: {}, shown: null, carried: null });

/** A game saved before rapid fire had a survey has nothing in it worth keeping. */
export const upToDate = (rapid) => (rapid && 'answers' in rapid ? rapid : freshRapid());

export const waitingForRapid = (game) => playing(game).filter(({ id }) => !game.rapid.done.includes(id));

/** Who plays next: the team the host chose, or else the lowest score still waiting. After a fresh start, the score before it counts. */
export function nextInRapid(game) {
  const waiting = waitingForRapid(game);
  const { carried } = game.rapid;
  const before = waiting.map((team) => ({ ...team, score: carried?.[team.id] ?? team.score }));
  return waiting.find(({ id }) => id === game.rapid.next) ?? waiting.find(({ id }) => id === lowest(before)?.id);
}

/** The finale can start every team still playing from zero. Their scores before it are kept, to pick who goes first. */
export function startRapid(game, round) {
  if (!round.fromZero || game.rapid.carried) return game;
  const carried = Object.fromEntries(playing(game).map(({ id, score }) => [id, score]));
  return {
    ...game,
    teams: game.teams.map((team) => (team.out ? team : { ...team, score: 0 })),
    rapid: { ...game.rapid, carried },
  };
}

/** The questions. The first turn keeps its own copy, so an edit to the file cannot change them halfway. */
export const questionsOf = (game, content) => game.rapid.questions ?? content?.rapidFire?.questions ?? [];

const MAX_ANSWER = 60;

/** Upper and lower case, spaces and punctuation make no difference to a match. */
export const sameWords = (text) => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

/** "Doctor/Dentist" can be said as either, or as written. */
const waysToSay = (answer) => [answer, ...answer.split('/')].map(sameWords).filter(Boolean);

/** The survey answer that a team's words match, or null. */
export function matchOf(question, text) {
  const words = sameWords(text ?? '');
  if (!words) return null;
  return question.answers.find(({ answer }) => waysToSay(answer).includes(words)) ?? null;
}

// For words that are close but not the same, the host decides. These only put the likely ones first.
const stem = (word) => word.replace(/ies$/, 'y').replace(/(?<=[^aeiou])es$|(?<=[^s])s$/, '');
const wordsOf = (text) => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean).map(stem);
const sameRoot = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    for (let j = 1; j <= b.length; j += 1) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How alike two answers are, from 0 to 1: shared words, or near enough the same spelling. */
function likeness(said, answer) {
  const [ours, theirs] = [wordsOf(said), wordsOf(answer)];
  if (!ours.length || !theirs.length) return 0;
  const shared = ours.filter((word) => theirs.some((other) => sameRoot(word, other))).length;
  const [a, b] = [ours.join(''), theirs.join('')];
  return Math.max(shared / Math.max(ours.length, theirs.length), 1 - editDistance(a, b) / Math.max(a.length, b.length));
}

/** Every survey answer, the likeliest first, for words that are not on the survey as they stand. */
export function closest(question, text) {
  return question.answers
    .map(({ answer, points }) => {
      const score = Math.max(...[answer, ...answer.split('/')].map((way) => likeness(text, way)));
      return { answer, points, likely: score >= 0.5, score };
    })
    .sort((a, b) => b.score - a.score || b.points - a.points)
    .map(({ score, ...rest }) => rest);
}

/** The teams whose answers can be typed in: those that have played, and the one playing now. */
export function answering(game) {
  const { done, turn } = game.rapid;
  return turn && turn.step !== 'ready' ? [...done, turn.team] : done;
}

/** Everything the reveal shows, in order. */
export function revealSteps(game) {
  const { done, questions } = game.rapid;
  return (questions ?? []).flatMap((_, question) => done.flatMap((team) => ['answer', 'points'].map((part) => ({ question, team, part }))));
}

/** Whether the room has seen a team's answer to a question, or its points. */
export function isShown(game, team, question, part = 'answer') {
  const { done, shown } = game.rapid;
  const at = done.indexOf(team);
  if (shown === null || at === -1) return false;
  return shown > (question * done.length + at) * 2 + (part === 'points' ? 1 : 0);
}

export const pointsFor = (game, team, question) => matchOf(game.rapid.questions[question], game.rapid.answers[team]?.[question])?.points ?? 0;

const withRapid = (game, changes) => ({ ...game, rapid: { ...game.rapid, ...changes } });
const withTurn = (game, changes) => withRapid(game, { turn: { ...game.rapid.turn, ...changes } });

function turnOf(game) {
  inPhase(game, 'rapid');
  return game.rapid.turn ?? refuse('Start a turn first.');
}

function betweenTurns(game) {
  inPhase(game, 'rapid');
  if (game.rapid.turn) refuse('Finish this turn first.');
}

export const rapidActions = {
  rapidTeam(game, { team }) {
    betweenTurns(game);
    const { name } = playerOf(game, team);
    if (!waitingForRapid(game).some(({ id }) => id === team)) refuse(`${name} has had its turn.`);
    return { game: withRapid(game, { next: team }), label: `${name} goes next`, cue: { kind: 'show' } };
  },

  rapidOpen(game, _, env) {
    betweenTurns(game);
    const { rapidFire } = env.content;
    if (!rapidFire) refuse('Rapid fire is no longer in the questions.');
    const team = nextInRapid(game) ?? refuse('Every team has had its turn.');
    const turn = { id: env.nextId(), team: team.id, step: 'ready', at: 0, timer: newTimer(rapidFire.secondsPerTeam) };
    return {
      game: withRapid(game, { questions: game.rapid.questions ?? structuredClone(rapidFire.questions), turn }),
      label: `start ${team.name}'s turn`,
      cue: { kind: 'rapidTurn', team: team.id },
    };
  },

  /** Starts the clock, or lets it run on after a stop. */
  rapidGo(game, _, env) {
    const turn = turnOf(game);
    if (turn.step === 'over' || turn.timer.endsAt) refuse('The clock is not waiting to start.');
    const first = turn.step === 'ready';
    return {
      game: withTurn(game, { step: 'running', timer: running(turn.timer, env.now) }),
      label: first ? 'start the clock' : null,
      cue: { kind: first ? 'rapidGo' : 'show' },
    };
  },

  rapidStop(game, _, env) {
    const turn = turnOf(game);
    if (!turn.timer.endsAt) refuse('The clock is not running.');
    return { game: withTurn(game, { timer: paused(turn.timer, env.now) }), label: null, cue: { kind: 'show' } };
  },

  /** Puts any question on the TV. A team that passed comes back to it this way. */
  rapidMove(game, { turn: turnId, to }) {
    const turn = turnOf(game);
    if (turnId !== turn.id) refuse('That turn is over.');
    if (turn.step !== 'running') refuse(turn.step === 'ready' ? 'Start the clock first.' : 'This turn is over.');
    if (!Number.isInteger(to) || to < 0 || to >= game.rapid.questions.length) refuse('There is no such question.');
    if (to === turn.at) refuse('That question is on the TV already.');
    return { game: withTurn(game, { at: to }), label: null, cue: { kind: 'rapidMove' } };
  },

  /** The team got through every question before the bell. */
  rapidEnd(game, _, env) {
    const turn = turnOf(game);
    if (turn.step !== 'running') refuse('The clock has not started.');
    const { name } = teamOf(game, turn.team);
    return { game: withTurn(game, { step: 'over', timer: paused(turn.timer, env.now) }), label: `end ${name}'s turn`, cue: { kind: 'rapidEnd' } };
  },

  rapidClose(game) {
    const turn = turnOf(game);
    if (turn.step !== 'over') refuse('This team is still playing.');
    const { name } = teamOf(game, turn.team);
    return {
      game: withRapid(game, { next: null, turn: null, done: [...game.rapid.done, turn.team] }),
      label: `close ${name}'s turn`,
      cue: { kind: 'close' },
    };
  },

  /** What a team said, as the host types it in. Nothing at all means no answer. */
  rapidAnswer(game, { team, question, text }) {
    inPhase(game, 'rapid');
    const { name } = teamOf(game, team);
    if (!answering(game).includes(team)) refuse(`${name} has not played yet.`);
    const { questions, answers } = game.rapid;
    if (!Number.isInteger(question) || question < 0 || question >= questions.length) refuse('There is no such question.');
    if (typeof text !== 'string') refuse('An answer should be text.');
    if (isShown(game, team, question)) refuse('That answer is on the TV already. Undo the reveal to change it.');
    const said = text.trim().replace(/\s+/g, ' ').slice(0, MAX_ANSWER);
    // A match is kept in the survey's own words, so the host can see it was found.
    const kept = matchOf(questions[question], said)?.answer ?? said;
    const list = questions.map((_, i) => answers[team]?.[i] ?? '');
    if (list[question] === kept) refuse('That is the answer already.');
    list[question] = kept;
    return {
      game: withRapid(game, { answers: { ...answers, [team]: list } }),
      label: `${name}'s answer to question ${question + 1}`,
      cue: { kind: 'note' },
    };
  },

  /** Puts the next thing on the TV: a team's answer, or the points it scored. */
  rapidReveal(game) {
    betweenTurns(game);
    const { shown, done } = game.rapid;
    if (shown === null) {
      const waiting = nextInRapid(game);
      if (waiting) refuse(`${waiting.name} has not played yet.`);
      if (!done.length) refuse('Nobody has played yet.');
      return { game: withRapid(game, { shown: 0 }), label: 'start the reveal', cue: { kind: 'rapidBoard' } };
    }
    const step = revealSteps(game)[shown] ?? refuse('Everything is on the TV.');
    const { name } = teamOf(game, step.team);
    const next = withRapid(game, { shown: shown + 1 });
    const number = step.question + 1;
    if (step.part === 'answer') {
      return { game: next, label: `show ${name}'s answer to question ${number}`, cue: { kind: 'rapidAnswer', team: step.team } };
    }
    const points = pointsFor(game, step.team, step.question);
    return {
      game: addScore(next, step.team, points),
      label: `show ${name}'s points for question ${number}`,
      cue: { kind: points ? 'rapidRight' : 'rapidWrong', team: step.team, points },
    };
  },
};

/** The bell. The host can still type in what the team said. */
export function rapidTimeUp(game) {
  return withTurn(game, { step: 'over', timer: { ...game.rapid.turn.timer, left: 0, endsAt: null } });
}
