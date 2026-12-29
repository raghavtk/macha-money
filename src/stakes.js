// The last round. Every team stakes points in secret on a category alone, then
// all of them answer the same question. The question is either five things to
// put in order, or plain text that the host judges.

import { addScore, inPhase, lowest, refuse, teamOf } from './basics.js';

/** The questions the host can choose from: the one planned, then any stand-ins. */
export const stakesQuestions = ({ final }) => [final, ...(final.alternates ?? [])];

/** The most a team may stake: its score, or the file's minimum if that is more. */
export function maxWager(game, content, teamId) {
  const biggestClue = () => Math.max(...content.boards.at(-1).categories.flatMap((c) => c.clues.map((clue) => clue.points)));
  return Math.max(teamOf(game, teamId).score, content.final.minimumMaxStake ?? biggestClue());
}

export function countCorrect(order) {
  // Items are stored by their true position, so item n belongs in place n.
  return order.filter((item, place) => item === place).length;
}

/** How many things there are to show before the results: the stops, or one answer. */
export const thingsToShow = (quiz) => (quiz.format === 'order' ? quiz.itemsOldestFirst.length : 1);

/** Whose result comes next. The lowest score goes first, so the lead can still change at the end. */
export const nextResult = ({ teams, final }) => lowest(teams.filter(({ id }) => !final.results.some((result) => result.team === id)));

export function startStakes(game, env) {
  const [planned, ...others] = stakesQuestions(env.content);
  const final = { step: 'pick', quiz: null, shuffle: [], wagers: {}, orders: {}, answers: {}, shown: 0, results: [] };
  return { ...game, phase: 'final', final: others.length ? final : ask(final, planned, env) };
}

function ask(final, question, env) {
  // The round keeps its own copy, so an edit to the file cannot reorder it halfway through.
  const { alternates, ...quiz } = structuredClone(question);
  const shuffle = quiz.format === 'order' ? shuffled(quiz.itemsOldestFirst.length, quiz.correctNeeded, env.random) : [];
  return { ...final, step: 'wager', quiz, shuffle };
}

const entered = (game, drafts, none) => Object.fromEntries(game.teams.map(({ id }) => [id, drafts[id] ?? none]));

export const stakesActions = {
  finalPick(game, { index }, env) {
    inPhase(game, 'final');
    if (game.final.step !== 'pick') refuse('The category is already on the TV. Undo to change it.');
    const question = stakesQuestions(env.content)[index] ?? refuse('That question is no longer in the file.');
    return {
      game: { ...game, final: ask(game.final, question, env) },
      label: `pick ${question.category ?? question.title}`,
      cue: { kind: 'final' },
    };
  },

  finalNext(game, _, env) {
    inPhase(game, 'final');
    const { final } = game;
    const update = (changes) => ({ ...game, final: { ...final, ...changes } });

    if (final.step === 'pick') refuse('Pick the question first.');
    if (final.step === 'wager') {
      const step = final.quiz.format === 'order' ? 'order' : 'answer';
      return { game: update({ step, wagers: entered(game, env.drafts.wagers, 0) }), label: 'close the stakes', cue: { kind: 'finalOrder' } };
    }
    if (final.step === 'order') {
      return { game: update({ step: 'reveal', orders: entered(game, env.drafts.orders, []) }), label: 'close the orders', cue: { kind: 'finalReveal' } };
    }
    if (final.step === 'answer') {
      return { game: update({ step: 'reveal', answers: entered(game, env.drafts.answers, '') }), label: 'close the answers', cue: { kind: 'finalReveal' } };
    }
    if (final.shown < thingsToShow(final.quiz)) {
      const ordering = final.quiz.format === 'order';
      return {
        game: update({ shown: final.shown + 1 }),
        label: ordering ? `show stop ${final.shown + 1}` : 'show the answer',
        cue: { kind: ordering ? 'stop' : 'reveal' },
      };
    }
    const team = nextResult(game);
    if (team && final.quiz.format !== 'order') refuse(`Mark ${team.name} right or wrong.`);
    if (team) {
      const correct = countCorrect(final.orders[team.id]);
      return settle(game, team, correct >= final.quiz.correctNeeded, { correct });
    }
    return { game: { ...game, phase: 'winner' }, label: 'show the winner', cue: { kind: 'winner' } };
  },

  /** For a question in plain text, the host decides, one team at a time. */
  finalJudge(game, { right }) {
    inPhase(game, 'final');
    const { quiz, shown, answers } = game.final;
    if (quiz?.format === 'order' || shown < 1) refuse('Show the answer first.');
    const team = nextResult(game) ?? refuse('Every team has its result.');
    return settle(game, team, Boolean(right), { said: answers[team.id] });
  },
};

function settle(game, team, won, details) {
  const { final } = game;
  const points = won ? final.wagers[team.id] : -final.wagers[team.id];
  return {
    game: { ...addScore(game, team.id, points), final: { ...final, results: [...final.results, { team: team.id, won, points, ...details }] } },
    label: `result for ${team.name}`,
    cue: { kind: won ? 'finalWon' : 'finalLost', team: team.id, points: Math.abs(points) },
  };
}

/** A shuffle in which the order on screen would never win the stake by itself. */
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
