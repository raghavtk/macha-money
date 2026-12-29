// The rounds of the night, in the order show.json lists them. A round is
// { id, kind, name } plus whatever its kind needs, where kind is board, stakes
// or rapid.

export const roundsOf = (content) => content.rounds;

export const boardsOf = (content) => content.rounds.filter(({ kind }) => kind === 'board');

export const roundNow = (game, content) => content.rounds.find(({ id }) => id === game.round);

/** The board on the TV. If an edit removed it, the first board stands in. */
export function boardOf(game, content) {
  const round = roundNow(game, content);
  return round?.kind === 'board' ? round : boardsOf(content)[0];
}

export function neighbours(game, content) {
  const { rounds } = content;
  const at = rounds.findIndex(({ id }) => id === game.round);
  const pick = (round) => (round ? { id: round.id, name: round.name, kind: round.kind } : null);
  const before = rounds[at - 1];
  // Going back into a stakes round would start it again. Undo is the way back there.
  return { previous: pick(before?.kind === 'stakes' ? null : before), next: pick(rounds[at + 1]) };
}
