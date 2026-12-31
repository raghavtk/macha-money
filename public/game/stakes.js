// A stakes round. Every team stakes points in secret, without knowing anything
// about the question. Then the question goes up and every team answers, out
// loud and one after another. The host marks each team right or wrong. Then the
// answer comes out, stop by stop for things to put in order, and only then does
// every team win or lose its own stake. Afterwards the lowest team can be
// knocked out, if the round says so.

import { addScore, inPhase, lowest, playerOf, playing, refuse, teamOf } from './basics.js';
import { boardsOf, neighbours, roundNow } from './rounds.js';

/** How the host tells the questions apart. The teams never see it. */
export const labelOf = (question) => question.category ?? question.title ?? question.prompt;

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

/** How many things there are to show once every team has answered: the stops, or one answer. */
export const thingsToShow = (quiz) => (quiz.format === 'order' ? quiz.itemsOldestFirst.length : 1);

export const allShown = ({ stakes }) => stakes.step === 'reveal' && stakes.shown === thingsToShow(stakes.quiz);

/** Every stake has been won or lost. */
export const allSettled = ({ stakes }) => stakes.step === 'reveal' && stakes.settled;

/** The teams the host has not marked yet. */
export const unmarked = (game) => playing(game).filter(({ id }) => !game.stakes.verdicts[id]);

/** Whether last place goes out after this round. Two teams always get to play the next one. */
export const cutsLast = (game, content) => Boolean(roundNow(game, content)?.knockOut && neighbours(game, content).next && playing(game).length > 2);

/** The teams that could go out now: everyone on the lowest score. Empty if nobody has to. */
export function knockOutChoices(game, content) {
  if (!cutsLast(game, content) || game.stakes.decided || !allSettled(game)) return [];
  const left = playing(game);
  const { score } = lowest(left);
  return left.filter((team) => team.score === score);
}

const fresh = () => ({
  step: 'pick', quiz: null, shuffle: [], wagers: {}, verdicts: {}, orders: {}, shown: 0, settled: false, decided: false, out: null,
});

export function startStakes(game, env) {
  const next = { ...game, phase: 'stakes', stakes: fresh() };
  const choices = stakesChoices(next, env.content);
  return choices.length === 1 && !choices[0].used ? ask(next, choices[0].question, env) : next;
}

function ask(game, question, env) {
  // The round keeps its own copy, so an edit to the file cannot reorder it halfway through.
  const quiz = structuredClone(question);
  const shuffle = quiz.format === 'order' ? orderToShow(quiz, env.random) : [];
  return { ...game, stakesUsed: [...game.stakesUsed, quiz.id], stakes: { ...game.stakes, step: 'wager', quiz, shuffle } };
}

/** The order the items go up in: the one the file asks for, or else a shuffle. */
function orderToShow(quiz, random) {
  const names = quiz.itemsOldestFirst.map(({ name }) => name);
  if (quiz.itemsAsShown) return quiz.itemsAsShown.map((name) => names.indexOf(name));
  return shuffled(names.length, quiz.correctNeeded, random);
}

const VERDICTS = ['right', 'wrong'];

export const stakesActions = {
  stakesPick(game, { question: id }, env) {
    inPhase(game, 'stakes');
    if (game.stakes.step !== 'pick') refuse('The question is already picked. Undo to change it.');
    const { question, used } = stakesChoices(game, env.content).find((choice) => choice.question.id === id) ?? refuse('That question is no longer in the file.');
    if (used) refuse('That question has been used.');
    return { game: ask(game, question, env), label: `pick ${labelOf(question)}`, cue: { kind: 'stakes' } };
  },

  /** For a question that went wrong, such as an answer said out loud. Everyone stakes again on another. */
  stakesSwap(game, _, env) {
    inPhase(game, 'stakes');
    const { step, verdicts } = game.stakes;
    if (!['wager', 'question'].includes(step) || Object.keys(verdicts).length) refuse('It is too late to swap the question.');
    if (!stakesChoices(game, env.content).some(({ used }) => !used)) refuse('There is no other question left.');
    return { game: { ...game, stakes: fresh() }, label: 'swap the question', cue: { kind: 'stakes' } };
  },

  /** What the host made of a team's answer. It can be changed until the answer comes out. */
  stakesMark(game, { team, verdict }) {
    inPhase(game, 'stakes');
    if (game.stakes.step !== 'question') refuse('The answers are closed.');
    if (!VERDICTS.includes(verdict)) refuse('Mark it right or wrong.');
    const { name } = playerOf(game, team);
    if (game.stakes.verdicts[team] === verdict) refuse(`${name} is marked ${verdict} already.`);
    return {
      game: { ...game, stakes: { ...game.stakes, verdicts: { ...game.stakes.verdicts, [team]: verdict } } },
      label: `mark ${name} ${verdict}`,
      cue: { kind: 'answered', team },
    };
  },

  /** Puts the question up once the stakes are in, then the answer stop by stop, then who won. */
  stakesNext(game, _, env) {
    inPhase(game, 'stakes');
    const { stakes } = game;
    const update = (changes, next = game) => ({ ...next, stakes: { ...stakes, ...changes } });
    if (stakes.step === 'pick') refuse('Pick the question first.');
    if (stakes.step === 'wager') {
      const wagers = Object.fromEntries(playing(game).map(({ id }) => [id, env.drafts.wagers[id] ?? 0]));
      return { game: update({ step: 'question', wagers }), label: 'show the question', cue: { kind: 'open' } };
    }
    if (stakes.step === 'question') {
      const left = unmarked(game);
      if (left.length) refuse(`Mark every team first. Still to go: ${left.map(({ name }) => name).join(', ')}.`);
      // The order each team gave is settled here, so the stops can show who had each one.
      const orders = Object.fromEntries(playing(game).map(({ id }) => [id, env.drafts.orders[id] ?? []]));
      return { game: update({ step: 'reveal', orders }), label: 'close the answers', cue: { kind: 'show' } };
    }
    if (stakes.settled) refuse('Everything is on the TV.');
    if (!allShown(game)) {
      const label = stakes.quiz.format === 'order' ? `show stop ${stakes.shown + 1}` : 'reveal the answer';
      return { game: update({ shown: stakes.shown + 1 }), label, cue: { kind: stakes.quiz.format === 'order' ? 'stop' : 'reveal' } };
    }
    const paid = playing(game).reduce((next, { id }) => addScore(next, id, (stakes.verdicts[id] === 'right' ? 1 : -1) * stakes.wagers[id]), game);
    return { game: update({ settled: true }, paid), label: 'show who won their stakes', cue: { kind: 'settle' } };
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
