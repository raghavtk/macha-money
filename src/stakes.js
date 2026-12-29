// A stakes round. Every team stakes points in secret on a category alone, then
// all of them answer the same question. The question is either things to put in
// order, or plain text that the host judges. Afterwards the lowest team can be
// knocked out, if the round says so.

import { addScore, inPhase, lowest, playing, refuse, teamOf } from './basics.js';
import { boardsOf, neighbours, roundNow } from './rounds.js';

/** The questions the host can choose from. The one planned for this round comes first. */
export function stakesChoices(game, content) {
  const questions = content.stakes?.questions ?? [];
  const planned = roundNow(game, content)?.question;
  return [...questions.filter(({ id }) => id === planned), ...questions.filter(({ id }) => id !== planned)]
    .map((question) => ({ question, used: game.stakesUsed.includes(question.id) }));
}

/** The most a team may stake: its score, or the file's minimum if that is more. */
export function maxWager(game, content, teamId) {
  const biggestClue = () => Math.max(...boardsOf(content).flatMap((board) => board.categories.flatMap((c) => c.clues.map((clue) => clue.points))));
  return Math.max(teamOf(game, teamId).score, content.stakes?.minimumMaxStake ?? biggestClue());
}

export function countCorrect(order) {
  // Items are stored by their true position, so item n belongs in place n.
  return order.filter((item, place) => item === place).length;
}

/** How many things there are to show before the results: the stops, or one answer. */
export const thingsToShow = (quiz) => (quiz.format === 'order' ? quiz.itemsOldestFirst.length : 1);

/** Whose result comes next. The lowest score goes first, so the lead can still change at the end. */
export const nextResult = (game) => lowest(playing(game).filter(({ id }) => !game.stakes.results.some((result) => result.team === id)));

export const resultsIn = (game) => game.stakes.step === 'reveal' && game.stakes.results.length > 0 && !nextResult(game);

/** The teams that could go out now: everyone on the lowest score. Empty if nobody has to. */
export function knockOutChoices(game, content) {
  const { next } = neighbours(game, content);
  const left = playing(game);
  if (!roundNow(game, content)?.knockOut || !next || left.length < 3 || game.stakes.decided || !resultsIn(game)) return [];
  const { score } = lowest(left);
  return left.filter((team) => team.score === score);
}

const fresh = () => ({ step: 'pick', quiz: null, shuffle: [], wagers: {}, orders: {}, answers: {}, shown: 0, results: [], decided: false, out: null });

export function startStakes(game, env) {
  const next = { ...game, phase: 'stakes', stakes: fresh() };
  const choices = stakesChoices(next, env.content);
  return choices.length === 1 && !choices[0].used ? ask(next, choices[0].question, env) : next;
}

function ask(game, question, env) {
  // The round keeps its own copy, so an edit to the file cannot reorder it halfway through.
  const quiz = structuredClone(question);
  const shuffle = quiz.format === 'order' ? shuffled(quiz.itemsOldestFirst.length, quiz.correctNeeded, env.random) : [];
  return { ...game, stakesUsed: [...game.stakesUsed, quiz.id], stakes: { ...game.stakes, step: 'wager', quiz, shuffle } };
}

const entered = (game, drafts, none) => Object.fromEntries(playing(game).map(({ id }) => [id, drafts[id] ?? none]));

export const stakesActions = {
  stakesPick(game, { question: id }, env) {
    inPhase(game, 'stakes');
    if (game.stakes.step !== 'pick') refuse('The category is already on the TV. Undo to change it.');
    const { question, used } = stakesChoices(game, env.content).find((choice) => choice.question.id === id) ?? refuse('That question is no longer in the file.');
    if (used) refuse('That question has been used.');
    return { game: ask(game, question, env), label: `pick ${question.category}`, cue: { kind: 'stakes' } };
  },

  /** For a question that went wrong, such as an answer said out loud. Everyone stakes again on another. */
  stakesSwap(game, _, env) {
    inPhase(game, 'stakes');
    if (!['wager', 'order', 'answer'].includes(game.stakes.step)) refuse('It is too late to swap the question.');
    if (!stakesChoices(game, env.content).some(({ used }) => !used)) refuse('There is no other question left.');
    return { game: { ...game, stakes: fresh() }, label: 'swap the question', cue: { kind: 'stakes' } };
  },

  stakesNext(game, _, env) {
    inPhase(game, 'stakes');
    const { stakes } = game;
    const update = (changes) => ({ ...game, stakes: { ...stakes, ...changes } });

    if (stakes.step === 'pick') refuse('Pick the question first.');
    if (stakes.step === 'wager') {
      const step = stakes.quiz.format === 'order' ? 'order' : 'answer';
      return { game: update({ step, wagers: entered(game, env.drafts.wagers, 0) }), label: 'close the stakes', cue: { kind: 'stakesOrder' } };
    }
    if (stakes.step === 'order') {
      return { game: update({ step: 'reveal', orders: entered(game, env.drafts.orders, []) }), label: 'close the orders', cue: { kind: 'stakesReveal' } };
    }
    if (stakes.step === 'answer') {
      return { game: update({ step: 'reveal', answers: entered(game, env.drafts.answers, '') }), label: 'close the answers', cue: { kind: 'stakesReveal' } };
    }
    if (stakes.shown < thingsToShow(stakes.quiz)) {
      const ordering = stakes.quiz.format === 'order';
      return {
        game: update({ shown: stakes.shown + 1 }),
        label: ordering ? `show stop ${stakes.shown + 1}` : 'show the answer',
        cue: { kind: ordering ? 'stop' : 'reveal' },
      };
    }
    const team = nextResult(game) ?? refuse('Every team has its result.');
    if (stakes.quiz.format !== 'order') refuse(`Mark ${team.name} right or wrong.`);
    const correct = countCorrect(stakes.orders[team.id]);
    return settle(game, team, correct >= stakes.quiz.correctNeeded, { correct });
  },

  /** For a question in plain text, the host decides, one team at a time. */
  stakesJudge(game, { right }) {
    inPhase(game, 'stakes');
    const { quiz, shown, answers } = game.stakes;
    if (quiz?.format === 'order' || shown < 1) refuse('Show the answer first.');
    const team = nextResult(game) ?? refuse('Every team has its result.');
    return settle(game, team, Boolean(right), { said: answers[team.id] });
  },

  /** Puts the lowest team out of the game, or with no team, keeps everyone in. */
  knockOut(game, { team: id = null }, env) {
    inPhase(game, 'stakes');
    const choices = knockOutChoices(game, env.content);
    if (!choices.length) refuse('Nobody goes out now.');
    if (id === null) return { game: { ...game, stakes: { ...game.stakes, decided: true } }, label: 'keep everyone in', cue: { kind: 'show' } };
    const team = choices.find((choice) => choice.id === id) ?? refuse('Only the team in last place can go out.');
    const place = 1 + game.teams.filter(({ out }) => out).length;
    return {
      game: {
        ...game,
        teams: game.teams.map((t) => (t.id === id ? { ...t, out: place } : t)),
        stakes: { ...game.stakes, decided: true, out: id },
      },
      label: `knock out ${team.name}`,
      cue: { kind: 'knockOut', team: id },
    };
  },
};

function settle(game, team, won, details) {
  const { stakes } = game;
  const points = won ? stakes.wagers[team.id] : -stakes.wagers[team.id];
  return {
    game: { ...addScore(game, team.id, points), stakes: { ...stakes, results: [...stakes.results, { team: team.id, won, points, ...details }] } },
    label: `result for ${team.name}`,
    cue: { kind: won ? 'stakesWon' : 'stakesLost', team: team.id, points: Math.abs(points) },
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
