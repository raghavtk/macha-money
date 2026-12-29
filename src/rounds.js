// The rounds of the night, in the order the questions file gives them.

/**
 * Every round as { id, kind, name }, where kind is board, rapid or final.
 * Without a "roundOrder" the boards come first, then rapid fire, then the final.
 */
export function roundsOf(content) {
  const known = knownRounds(content);
  if (!content.roundOrder) return known;
  return content.roundOrder.map((id) => known.find((round) => round.id === id)).filter(Boolean);
}

export function knownRounds({ boards, rapidFire, final }) {
  return [
    ...boards.map((board, i) => ({ id: board.id ?? `board-${i + 1}`, kind: 'board', name: board.name, board })),
    rapidFire && { id: rapidFire.id ?? 'rapid-fire', kind: 'rapid', name: rapidFire.title },
    { id: final.id ?? 'final', kind: 'final', name: final.roundName ?? final.title },
  ].filter(Boolean);
}

/** The board on the TV. If an edit removed it, the first board stands in. */
export function boardOf(game, content) {
  return knownRounds(content).find((round) => round.board && round.id === game.round)?.board ?? content.boards[0];
}

export function neighbours(game, content) {
  const rounds = roundsOf(content);
  const at = rounds.findIndex((round) => round.id === game.round);
  const pick = (round) => (round ? { id: round.id, name: round.name, kind: round.kind } : null);
  return { previous: pick(at > 0 && rounds[at - 1]), next: pick(rounds[at + 1]) };
}
