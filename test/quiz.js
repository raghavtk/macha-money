// A made-up questions file with one category of every format. Everything the
// players must not see early starts with "hidden", so a leak is easy to find.

export function quiz() {
  const pair = (make) => [100, 200].map((points) => ({ points, ...make(points) }));
  return {
    title: 'Test Quiz',
    boards: [
      {
        id: 'one',
        name: 'Board 1',
        categories: [
          {
            id: 'plain',
            title: 'Plain',
            rule: 'Just answer.',
            format: 'text',
            highlight: 'den',
            clues: pair((p) => ({ prompt: `Plain question ${p}`, answer: `hidden answer ${p}`, hostNote: 'hidden note' })),
            spares: [{ prompt: 'Plain spare question', answer: 'hidden spare answer' }],
          },
          {
            id: 'sorting',
            title: 'Sorting',
            format: 'sort',
            clues: pair(() => ({
              prompt: 'Aa, Bb, Cc',
              answer: 'hidden sorting',
              items: [{ name: 'Aa', group: 'pokemon' }, { name: 'Bb', group: 'pharmacy' }, { name: 'Cc', group: 'pokemon' }],
            })),
          },
          {
            id: 'gossip',
            title: 'Gossip',
            format: 'script',
            clues: pair(() => ({ prompt: 'Which film?', answer: 'hidden film', script: ['hidden line one', 'hidden line two'] })),
          },
          {
            id: 'joining',
            title: 'Joining',
            format: 'pair',
            clues: pair(() => ({ prompt: 'Left + right', parts: ['Left', 'Right'], answer: 'hidden joined' })),
          },
          {
            id: 'linking',
            title: 'Linking',
            format: 'trio',
            clues: pair(() => ({ prompt: 'x, y, z', parts: ['x', 'y', 'z'], answer: 'hidden link' })),
          },
        ],
      },
      {
        id: 'two',
        name: 'Board 2',
        categories: [
          {
            id: 'doubles',
            title: 'Doubles',
            format: 'letters',
            clues: pair(() => ({ letters: 'DD', prompt: 'Double letter question', answer: 'hidden: hidden' })),
          },
          {
            id: 'hidden-id-gives-it-away',
            title: 'Ordinary',
            secretTitle: 'hidden title',
            rule: 'Nothing to see here.',
            hostRule: 'hidden rule for the host',
            format: 'punchline',
            punchlineBonus: 100,
            clues: pair(() => ({ prompt: 'Ordinary question', answer: 'hidden setup', punchline: 'hidden punchline' })),
          },
          {
            id: 'timed',
            title: 'Timed',
            format: 'text',
            timerSeconds: 30,
            clues: [
              { points: 100, prompt: 'Timed question', answer: 'hidden number' },
              { points: 200, prompt: 'Other timed question', answer: 'hidden number' },
            ],
          },
          {
            id: 'reviews',
            title: 'Reviews',
            format: 'review',
            clues: pair(() => ({ prompt: 'It was bad.', answer: 'hidden place' })),
          },
          {
            id: 'words',
            title: 'Words',
            format: 'word',
            clues: pair(() => ({ prompt: 'Salve', meaning: 'hidden meaning', hint: 'hidden hint', answer: 'hidden language' })),
          },
        ],
      },
    ],
    roundOrder: ['one', 'rapid', 'two', 'last'],
    rapidFire: {
      id: 'rapid',
      title: 'Quick ones',
      rule: 'Answer as many as you can.',
      hostRule: 'hidden rule for the host',
      secondsPerTeam: 60,
      pointsPerAnswer: 100,
      sets: ['x', 'y', 'z', 'w'].map((id) => ({
        id,
        title: `Envelope ${id}`,
        questions: [1, 2, 3].map((n) => ({ prompt: `Quick ${id}${n}`, answer: `hidden quick answer ${id}${n}` })),
      })),
    },
    final: {
      id: 'last',
      title: 'Last one',
      rule: 'Put them in order.',
      format: 'order',
      correctNeeded: 3,
      itemsOldestFirst: ['Ant', 'Bee', 'Cat', 'Dog', 'Eel'].map((name, i) => ({ name, date: `hidden date ${i + 1}` })),
    },
  };
}
