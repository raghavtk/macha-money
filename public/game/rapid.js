// Rapid fire. One team at a time opens an envelope and answers as many of its
// questions as it can before the clock runs out. Nobody buzzes, nothing is
// deducted.

import { addScore, inPhase, lowest, newTimer, paused, playerOf, playing, refuse, running, teamOf } from './basics.js';

export const freshRapid = () => ({ next: null, turn: null, done: [] });

export const waitingForRapid = (game) => playing(game).filter(({ id }) => !game.rapid.done.some((result) => result.team === id));

/** Who picks next: the team the host chose, or else the lowest score still waiting. */
export function nextInRapid(game) {
  const waiting = waitingForRapid(game);
  return waiting.find(({ id }) => id === game.rapid.next) ?? lowest(waiting);
}

/** How many questions the team has heard, counting the one it is on. */
export const asked = ({ step, marks, questions, heard }) => {
  if (step === 'ready') return 0;
  return step === 'over' ? heard : Math.min(marks.length + 1, questions.length);
};

/** What the host can say about a question. Only a right answer moves points. */
const MARKS = { right: 'right', wrong: 'wrong', pass: 'passed' };
const CUES = { right: 'rapidRight', wrong: 'rapidWrong', pass: 'rapidPass' };

export const rightCount = (turn) => turn.marks.filter((mark) => mark === 'right').length;

const withTurn = (game, changes) => ({ ...game, rapid: { ...game.rapid, turn: { ...game.rapid.turn, ...changes } } });

function turnOf(game) {
  inPhase(game, 'rapid');
  return game.rapid.turn ?? refuse('Pick an envelope first.');
}

export const rapidActions = {
  rapidTeam(game, { team }) {
    inPhase(game, 'rapid');
    if (game.rapid.turn) refuse('Finish this envelope first.');
    const { name } = playerOf(game, team);
    if (!waitingForRapid(game).some(({ id }) => id === team)) refuse(`${name} has had its turn.`);
    return { game: { ...game, rapid: { ...game.rapid, next: team } }, label: `${name} goes next`, cue: { kind: 'show' } };
  },

  rapidOpen(game, { set: id }, env) {
    inPhase(game, 'rapid');
    if (game.rapid.turn) refuse('Finish this envelope first.');
    const { rapidFire } = env.content;
    const set = rapidFire?.sets.find((s) => s.id === id) ?? refuse('That envelope is no longer in the questions.');
    if (game.rapid.done.some((result) => result.set === id)) refuse(`${set.title} has been used.`);
    const team = nextInRapid(game) ?? refuse('Every team has had its turn.');
    const turn = {
      id: env.nextId(),
      team: team.id,
      set: id,
      title: set.title,
      // The turn keeps its own copy, so an edit to the file cannot change a question halfway through.
      questions: structuredClone(set.questions),
      points: rapidFire.pointsPerAnswer,
      step: 'ready',
      marks: [],
      heard: 0,
      timer: newTimer(rapidFire.secondsPerTeam),
    };
    return {
      game: { ...game, rapid: { ...game.rapid, turn } },
      label: `open ${set.title} for ${team.name}`,
      cue: { kind: 'envelope', team: team.id },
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

  /**
   * Marks one question. The one being asked moves the team on to the next.
   * An earlier one, or any after the bell, is a correction and only moves points.
   */
  rapidMark(game, { turn: turnId, question, mark }, env) {
    const turn = turnOf(game);
    if (!Object.hasOwn(MARKS, mark)) refuse('Mark it right, wrong or pass.');
    if (turnId !== turn.id) refuse('That envelope is closed.');
    if (!Number.isInteger(question) || question < 0 || question >= asked(turn)) refuse('That question has not been asked.');
    const isNew = question === turn.marks.length;
    if (!isNew && question > turn.marks.length) refuse('Mark the questions in order.');
    if (turn.marks[question] === mark) refuse('That is how it is marked already.');

    const marks = [...turn.marks];
    marks[question] = mark;
    const change = (rightCount({ marks }) - rightCount(turn)) * turn.points;
    const finished = turn.step === 'running' && marks.length === turn.questions.length;
    const { name } = teamOf(game, turn.team);
    const live = isNew && turn.step === 'running';
    return {
      game: addScore(
        withTurn(game, { marks, ...(finished && { step: 'over', heard: marks.length, timer: paused(turn.timer, env.now) }) }),
        turn.team,
        change,
      ),
      label: `${name}, question ${question + 1} ${MARKS[mark]}`,
      cue: live ? { kind: CUES[mark], team: turn.team } : { kind: 'score', team: turn.team },
    };
  },

  rapidClose(game) {
    const turn = turnOf(game);
    if (turn.step !== 'over') refuse('This team is still playing.');
    const right = rightCount(turn);
    const result = { team: turn.team, set: turn.set, right, points: right * turn.points };
    return {
      game: { ...game, rapid: { next: null, turn: null, done: [...game.rapid.done, result] } },
      label: `close ${turn.title}`,
      cue: { kind: 'close' },
    };
  },
};

/** The bell. The question in the air still counts as asked, so the host can mark it. */
export function rapidTimeUp(game) {
  const { turn } = game.rapid;
  return withTurn(game, { step: 'over', heard: asked(turn), timer: { ...turn.timer, left: 0, endsAt: null } });
}
