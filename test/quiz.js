// A made-up content folder with one category of every format, as { file: data }.
// Everything the players must not see early starts with "hidden", so a leak is
// easy to find.

const pair = (make) => [100, 200].map(make);

const CATEGORIES = () => ({
  plain: {
    title: 'Plain',
    rule: 'Just answer.',
    format: 'text',
    highlight: 'den',
    clues: pair((p) => ({ prompt: `Plain question ${p}`, answer: `hidden answer ${p}`, hostNote: 'hidden note' })),
    spares: [{ prompt: 'Plain spare question', answer: 'hidden spare answer' }],
  },
  sorting: {
    title: 'Sorting',
    format: 'sort',
    clues: pair(() => ({
      prompt: 'Aa, Bb, Cc',
      answer: 'hidden sorting',
      items: [{ name: 'Aa', group: 'pokemon' }, { name: 'Bb', group: 'pharmacy' }, { name: 'Cc', group: 'pokemon' }],
    })),
  },
  gossip: {
    title: 'Gossip',
    format: 'script',
    clues: pair(() => ({ prompt: 'Which film?', answer: 'hidden film', script: ['Line one, out loud', 'Line two, out loud'] })),
  },
  joining: {
    title: 'Joining',
    format: 'pair',
    clues: pair(() => ({ prompt: 'Left + right', parts: ['Left', 'Right'], answer: 'hidden joined' })),
  },
  linking: {
    title: 'Linking',
    format: 'trio',
    clues: pair(() => ({ prompt: 'x, y, z', parts: ['x', 'y', 'z'], answer: 'hidden link' })),
  },
  doubles: {
    title: 'Doubles',
    format: 'letters',
    clues: pair(() => ({ letters: 'DD', prompt: 'Double letter question', answer: 'hidden: hidden' })),
  },
  'hidden-id-gives-it-away': {
    title: 'Ordinary',
    secretTitle: 'hidden title',
    rule: 'Nothing to see here.',
    hostRule: 'hidden rule for the host',
    format: 'punchline',
    punchlineBonus: 100,
    clues: pair(() => ({ prompt: 'Ordinary question', answer: 'hidden setup', punchline: 'hidden punchline' })),
  },
  timed: {
    title: 'Timed',
    format: 'text',
    timerSeconds: 30,
    clues: pair((p) => ({ prompt: `Timed question ${p}`, answer: 'hidden number' })),
  },
  reviews: {
    title: 'Reviews',
    format: 'review',
    clues: pair(() => ({ prompt: 'It was bad.', answer: 'hidden place' })),
  },
  words: {
    title: 'Words',
    format: 'word',
    clues: pair(() => ({ prompt: 'Salve', meaning: 'hidden meaning', hint: 'hidden hint', answer: 'hidden language' })),
  },
});

export function quiz() {
  return {
    'show.json': {
      title: 'Test Quiz',
      rounds: [
        { type: 'board', id: 'one', name: 'Board 1', points: [100, 200], categories: ['plain', 'sorting', 'gossip', 'joining', 'linking'] },
        { type: 'rapid', id: 'rapid', name: 'Quick ones' },
        { type: 'board', id: 'two', name: 'Board 2', points: [100, 200], categories: ['doubles', 'hidden-id-gives-it-away', 'timed', 'reviews', 'words'] },
        { type: 'stakes', id: 'last', name: 'Last one' },
      ],
    },
    ...Object.fromEntries(Object.entries(CATEGORIES()).map(([id, category]) => [`categories/${id}.json`, category])),
    'rapid-fire.json': {
      title: 'Quick ones',
      rule: 'Name what the survey said.',
      hostRule: 'hidden rule for the host',
      secondsPerTeam: 60,
      questions: [1, 2, 3].map((n) => ({
        prompt: `Quick ${n}`,
        hostNote: 'hidden note',
        answers: [{ answer: `hidden Top ${n}`, points: 40 }, { answer: `hidden Middle ${n}`, points: 25 }, { answer: `hidden Last ${n}`, points: 5 }],
      })),
    },
    'stakes.json': {
      questions: [{
        id: 'zoo',
        category: 'Animals',
        title: 'Line them up',
        rule: 'Put them in order.',
        format: 'order',
        correctNeeded: 3,
        itemsOldestFirst: ['Ant', 'Bee', 'Cat', 'Dog', 'Eel'].map((name, i) => ({ name, date: `hidden date ${i + 1}` })),
      }],
    },
  };
}

/** The same quiz in the order of a full night: a stakes round after each board, and rapid fire last. */
export function knockOutQuiz() {
  const files = quiz();
  const { rounds } = files['show.json'];
  const [one, rapid, two, last] = rounds;
  files['show.json'].rounds = [
    one,
    { type: 'stakes', id: 'cut', name: 'First cut', knockOut: true, question: 'capitals' },
    two,
    { ...last, knockOut: true, question: 'zoo' },
    rapid,
  ];
  files['stakes.json'].minimumMaxStake = 1000;
  files['stakes.json'].questions.push(
    { id: 'capitals', category: 'Capitals', format: 'text', prompt: 'Capital of Peru?', answer: 'hidden Lima', hostNote: 'hidden note' },
    { id: 'rivers', category: 'Rivers', format: 'text', prompt: 'Longest river?', answer: 'hidden Nile' },
  );
  return files;
}
