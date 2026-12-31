// A stakes round. Every team stakes points in secret, without knowing anything
// about the question. Then the question goes up, and the teams race for it
// exactly as they do for a clue, except that each team plays for its own stake.
// The question is either plain text or things to put in order. Afterwards the
// lowest team can be knocked out, if the round says so.

import { inPhase, lowest, playing, refuse, teamOf } from './basics.js';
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

/** How many things there are to show once the race is over: the stops, or one answer. */
export const thingsToShow = (quiz) => (quiz.format === 'order' ? quiz.itemsOldestFirst.length : 1);

export const allShown = ({ stakes }) => stakes.step === 'reveal' && stakes.shown === thingsToShow(stakes.quiz);

/** Whether last place goes out after this round. Two teams always get to play the next one. */
export const cutsLast = (game, content) => Boolean(roundNow(game, content)?.knockOut && neighbours(game, content).next && playing(game).length > 2);

/** The teams that could go out now: everyone on the lowest score. Empty if nobody has to. */
export function knockOutChoices(game, content) {
  if (!cutsLast(game, content) || game.stakes.decided || !allShown(game)) return [];
  const left = playing(game);
  const { score } = lowest(left);
  return left.filter((team) => team.score === score);
}

const fresh = () => ({
  step: 'pick', quiz: null, shuffle: [], wagers: {}, round: null, live: false, buzz: null, locked: [], winner: null, revealed: false, orders: {}, shown: 0, decided: false, out: null,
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

/** Keeps the order a team gave, so the stops can show which ones it had right. */
export const heardOrder = ({ quiz, orders }, team, drafts) => (quiz.format === 'order' ? { orders: { ...orders, [team]: drafts.orders[team] ?? [] } } : {});

/** The race is over. One answer comes out at once, but stops are shown one at a time. */
export const raceOver = ({ quiz }) => ({ step: 'reveal', shown: quiz.format === 'order' ? 0 : 1 });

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
    const { step, buzz, locked } = game.stakes;
    if (!['wager', 'question'].includes(step) || buzz || locked.length) refuse('It is too late to swap the question.');
    if (!stakesChoices(game, env.content).some(({ used }) => !used)) refuse('There is no other question left.');
    return { game: { ...game, stakes: fresh() }, label: 'swap the question', cue: { kind: 'stakes' } };
  },

  /** Puts the question up once the stakes are in, and later shows the stops one by one. */
  stakesNext(game, _, env) {
    inPhase(game, 'stakes');
    const { stakes } = game;
    const update = (changes) => ({ ...game, stakes: { ...stakes, ...changes } });
    if (stakes.step === 'wager') {
      const wagers = Object.fromEntries(playing(game).map(({ id }) => [id, env.drafts.wagers[id] ?? 0]));
      return { game: update({ step: 'question', wagers, round: env.nextId() }), label: 'show the question', cue: { kind: 'open' } };
    }
    if (stakes.step === 'pick') refuse('Pick the question first.');
    if (stakes.step === 'question') refuse('The teams are still playing for it.');
    if (allShown(game)) refuse('Everything is on the TV.');
    return { game: update({ shown: stakes.shown + 1 }), label: `show stop ${stakes.shown + 1}`, cue: { kind: 'stop' } };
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
