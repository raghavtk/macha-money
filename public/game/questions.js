// Checks the questions and turns them into a show that is ready to play. They
// come from the files of the content folder:
//
//   show.json              the name of the show and its rounds, in order
//   categories/<id>.json   one category each, with its questions easiest first
//   stakes.json            the questions for the stakes rounds
//   rapid-fire.json        the survey questions for rapid fire
//
// The files belong to whoever writes the questions, so nothing here writes to
// them. Every problem is reported in words that name the file and the question.

import { sameWords } from './rapid.js';

const FORMATS = {
  text: {},
  sort: { clue: checkSort },
  script: { clue: checkScript },
  pair: { clue: checkParts(2) },
  trio: { clue: checkParts(3, 4) },
  letters: { clue: checkLetters },
  punchline: { clue: checkPunchline },
  review: {},
  word: { clue: checkWord },
};

const GROUPS = ['pokemon', 'pharmacy'];
/** How a question can arrive on the TV. They are in js/transitions.js. */
export const TRANSITIONS = ['rocket', 'capsule', 'gossip', 'tear', 'metro', 'crash', 'doubles', 'book', 'digits', 'star', 'feed', 'doors', 'rum'];
const SHOW = 'show.json';
const STAKES = 'stakes.json';
const RAPID = 'rapid-fire.json';
const categoryFile = (id) => `categories/${id}.json`;

// ---------------------------------------------------------------- putting it together

/** Takes the text of every file by name, and returns the show ready to play. */
export function parseContent(files) {
  const problems = [];
  const warnings = [];
  const say = (where) => (what) => void problems.push(`${where}: ${what}`);
  const read = (file) => {
    if (files[file] === undefined) return undefined;
    try {
      return JSON.parse(files[file].replace(/^\uFEFF/, ''));
    } catch (error) {
      problems.push(describeSyntaxError(file, files[file], error));
      return null;
    }
  };

  if (files[SHOW] === undefined) return { ok: false, problems: [`There is no ${SHOW} in that folder. It lists the rounds of the game.`], warnings };
  const show = read(SHOW);
  if (show === null) return { ok: false, problems, warnings };
  if (!isObject(show)) return { ok: false, problems: [`${SHOW} should hold one object, with "title" and "rounds".`], warnings };
  if (!isText(show.title)) problems.push(`${SHOW}: "title" is missing. It is the name of the show.`);
  if (!Array.isArray(show.rounds) || show.rounds.length === 0) {
    problems.push(`${SHOW}: "rounds" needs at least one round.`);
    return { ok: false, problems, warnings };
  }

  const used = new Set();
  const category = (id, where) => {
    const file = categoryFile(id);
    if (used.has(id)) return void where(`"${id}" is on a board already.`);
    used.add(id);
    const data = read(file);
    if (data === undefined) return void where(`there is no ${file}.`);
    return data && checkCategory(data, file, problems, warnings) ? { ...data, id } : null;
  };

  const kinds = new Set(show.rounds.map((round) => round?.type));
  const stakes = kinds.has('stakes') ? readStakes(read(STAKES), say(STAKES)) : null;
  const rapidFire = kinds.has('rapid') ? readRapidFire(read(RAPID), say(RAPID), warnings) : null;

  const rounds = show.rounds.map((round, i) => {
    const name = round?.name ?? (round?.type === 'rapid' ? rapidFire?.title : undefined);
    const where = say(`${SHOW}, ${isText(name) ? `"${name}"` : `round ${i + 1}`}`);
    if (!isObject(round)) return where('this should be an object.');
    const reader = ROUNDS[round.type];
    if (!reader) return where(`"type" is "${round.type}". It should be ${Object.keys(ROUNDS).join(', ')}.`);
    if (!isText(name)) return where('"name" is missing.');
    const extra = reader(round, where, { category, stakes, warnings });
    return { id: round.id ?? slug(name), kind: round.type, name, ...extra };
  }).filter(Boolean);

  const ids = rounds.map(({ id }) => id);
  for (const id of new Set(ids.filter((each, i) => ids.indexOf(each) !== i))) {
    problems.push(`${SHOW}: two rounds are called "${rounds.find((round) => round.id === id).name}". Give each its own name.`);
  }
  if (rounds.filter(({ kind }) => kind === 'rapid').length > 1) problems.push(`${SHOW}: rapid fire can only be played once.`);
  if (!rounds.some(({ kind }) => kind === 'board') && !problems.length) problems.push(`${SHOW}: "rounds" needs at least one board.`);
  const stakesRounds = rounds.filter(({ kind }) => kind === 'stakes').length;
  if (stakes?.questions.length < stakesRounds) problems.push(`${STAKES}: there are ${stakesRounds} stakes rounds but only ${stakes.questions.length} questions.`);
  if (problems.length) return { ok: false, problems, warnings };

  if (rounds.at(-1).knockOut) warnings.push(`${SHOW}, "${rounds.at(-1).name}": nobody is knocked out of the last round, because the winner comes next.`);
  for (const file of Object.keys(files)) {
    const [, id] = /^categories\/(.+)\.json$/.exec(file) ?? [];
    if (id && !used.has(id)) warnings.push(`${file} is not on any board.`);
  }
  if (files['questions.json'] !== undefined) warnings.push('questions.json is not used any more. Questions are in the categories folder.');
  return { ok: true, content: { title: show.title, event: show.event ?? '', rounds, stakes, rapidFire }, warnings };
}

const ROUNDS = {
  board(round, where, { category, warnings }) {
    const { points } = round;
    const fine = Array.isArray(points) && points.length > 0 && points.every(isPositive) && new Set(points).size === points.length;
    if (!fine) where('"points" should list what each row is worth, such as [100, 200, 300, 400, 500].');
    if (!Array.isArray(round.categories) || round.categories.length === 0) return where('"categories" needs at least one category.');
    const categories = round.categories.map((id) => category(id, where)).filter(Boolean);
    if (!fine) return undefined;
    return {
      categories: categories.map((data) => {
        if (data.clues.length < points.length) warnings.push(`${categoryFile(data.id)} has ${data.clues.length} questions for ${points.length} rows.`);
        return {
          ...data,
          clues: data.clues.slice(0, points.length).map((clue, i) => ({ ...clue, points: points[i] })),
          // Anything past the last row is one more backup.
          spares: [...(data.spares ?? []), ...data.clues.slice(points.length)],
        };
      }),
    };
  },

  stakes(round, where, { stakes }) {
    if (round.knockOut !== undefined && typeof round.knockOut !== 'boolean') where('"knockOut" should be true or false.');
    if (round.question !== undefined && stakes && !stakes.questions.some(({ id }) => id === round.question)) {
      where(`there is no question "${round.question}" in ${STAKES}.`);
    }
    return { knockOut: Boolean(round.knockOut), question: round.question ?? null };
  },

  rapid(round, where) {
    if (round.fromZero !== undefined && typeof round.fromZero !== 'boolean') where('"fromZero" should be true or false.');
    return { fromZero: Boolean(round.fromZero) };
  },
};

// ---------------------------------------------------------------- checks

function checkCategory(category, file, problems, warnings) {
  const say = (what) => problems.push(`${file}: ${what}`);
  if (!isObject(category)) return void say('this should be an object with "title", "format" and "clues".');
  if (!isText(category.title)) say('"title" is missing.');
  const format = FORMATS[category.format];
  if (!format) say(`"format" is "${category.format}". It should be one of ${Object.keys(FORMATS).join(', ')}.`);
  for (const key of ['timerSeconds', 'punchlineBonus']) {
    if (category[key] !== undefined && !isPositive(category[key])) say(`"${key}" should be a number above 0.`);
  }
  if (category.transition !== undefined && !TRANSITIONS.includes(category.transition)) say(`"transition" is "${category.transition}". It should be one of ${TRANSITIONS.join(', ')}.`);
  if (category.highlight !== undefined && !isText(category.highlight)) say('"highlight" should be the letters to light up.');
  if (category.spares !== undefined && !Array.isArray(category.spares)) return void say('"spares" should be a list.');
  if (!Array.isArray(category.clues) || category.clues.length === 0) return void say('"clues" needs at least one question.');

  const { clues, spares = [] } = category;
  clues.forEach((clue, i) => checkClue(clue, category, format, `${file}, question ${i + 1}`, problems, warnings));
  spares.forEach((clue, i) => checkClue(clue, category, format, `${file}, spare ${i + 1}`, problems, warnings));
  return true;
}

function checkClue(clue, category, format, where, problems, warnings) {
  const say = (what) => problems.push(`${where}: ${what}`);
  if (!isObject(clue)) return say('this should be an object with a "prompt" and an "answer".');
  if (!isText(clue.prompt)) say('"prompt" is missing.');
  if (!isText(clue.answer)) say('"answer" is missing.');
  if (clue.hostNote !== undefined && !isText(clue.hostNote)) say('"hostNote" should be text.');
  format?.clue?.(clue, say);

  // This would only look odd on the TV, so it does not stop the game.
  for (const letters of [category.highlight, category.format === 'letters' && clue.letters]) {
    if (isText(letters) && isText(clue.answer) && !contains(clue.answer, letters)) warnings.push(`${where}: the answer does not contain ${letters}.`);
  }
  return undefined;
}

function checkSort(clue, say) {
  if (!Array.isArray(clue.items) || clue.items.length < 2) return say('"items" needs the names to sort.');
  clue.items.forEach((item, i) => {
    if (!isText(item?.name)) say(`item ${i + 1} has no "name".`);
    if (!GROUPS.includes(item?.group)) {
      say(`item ${i + 1} (${item?.name ?? 'no name'}) has the group "${item?.group}". It should be ${GROUPS.join(' or ')}.`);
    }
  });
}

function checkScript(clue, say) {
  if (!Array.isArray(clue.script) || clue.script.length === 0 || !clue.script.every(isText)) {
    say('"script" should be a list of lines for the host to read.');
  }
}

function checkParts(fewest, most = fewest) {
  return (clue, say) => {
    const found = Array.isArray(clue.parts) ? clue.parts.filter(isText).length : 0;
    const fine = found === clue.parts?.length && found >= fewest && found <= most;
    if (!fine) say(`"parts" needs ${fewest === most ? fewest : `${fewest} or ${most}`} pieces of text, but it has ${found}.`);
  };
}

function checkLetters(clue, say) {
  if (!isText(clue.letters)) say('"letters" is missing.');
}

function checkPunchline(clue, say) {
  if (!isText(clue.punchline)) say('"punchline" is missing.');
}

function checkWord(clue, say) {
  for (const key of ['meaning', 'hint']) {
    if (clue[key] !== undefined && !isText(clue[key])) say(`"${key}" should be text.`);
  }
}

function readRapidFire(rapid, say, warnings) {
  if (rapid === null) return null;
  if (!isObject(rapid)) return void say('this file is missing, or it is not an object.');
  if (!isText(rapid.title)) say('"title" is missing.');
  if (!isPositive(rapid.secondsPerTeam)) say('"secondsPerTeam" should be a number above 0.');
  if (rapid.pointsPerAnswer !== undefined) warnings.push(`${RAPID}: "pointsPerAnswer" is not used any more. Each survey answer has its own "points".`);
  if (rapid.sets !== undefined && rapid.questions === undefined) {
    return void say('the envelopes in "sets" are gone. Every team now answers the same "questions", and each question lists its survey "answers" with their "points". The README has an example.');
  }
  if (!Array.isArray(rapid.questions) || rapid.questions.length === 0) return void say('"questions" needs at least one question.');

  rapid.questions.forEach((question, n) => {
    const where = (what) => say(`question ${n + 1}: ${what}`);
    if (!isObject(question)) return where('this should be an object with a "prompt" and its "answers".');
    if (!isText(question.prompt)) where('"prompt" is missing.');
    if (question.hostNote !== undefined && !isText(question.hostNote)) where('"hostNote" should be text.');
    if (!Array.isArray(question.answers) || question.answers.length === 0) return where('"answers" needs at least one survey answer, such as { "answer": "Silk Board", "points": 40 }.');
    const seen = new Set();
    return question.answers.forEach((entry, i) => {
      const name = isText(entry?.answer) ? `"${entry.answer}"` : `answer ${i + 1}`;
      if (!isText(entry?.answer)) where(`${name} has no "answer".`);
      if (!(isPositive(entry?.points) && Number.isInteger(entry.points))) where(`${name} should have "points", a whole number above 0.`);
      const words = isText(entry?.answer) ? sameWords(entry.answer) : '';
      if (words && seen.has(words)) where(`${name} is on the list twice.`);
      seen.add(words);
    });
  });
  return rapid;
}

function readStakes(stakes, say) {
  if (stakes === null) return null;
  if (!isObject(stakes)) return void say('this file is missing, or it is not an object.');
  if (stakes.minimumMaxStake !== undefined && !isPositive(stakes.minimumMaxStake)) say('"minimumMaxStake" should be a number above 0.');
  if (!Array.isArray(stakes.questions) || stakes.questions.length === 0) return void say('"questions" needs at least one question.');
  const ids = new Set();
  stakes.questions.forEach((question, i) => {
    const where = (what) => say(`${isText(question?.id) ? `"${question.id}"` : `question ${i + 1}`}: ${what}`);
    if (!isObject(question)) return where('this should be an object.');
    if (!isText(question.id)) where('"id" is missing. Each question needs its own.');
    else if (ids.has(question.id)) where('another question has the same id.');
    ids.add(question.id);
    if (question.category !== undefined && !isText(question.category)) where('"category" should be text. Only the host sees it, to tell the questions apart.');
    return checkStakesQuestion(question, where);
  });
  return stakes;
}

function checkStakesQuestion(question, say) {
  if (question.hostNote !== undefined && !isText(question.hostNote)) say('"hostNote" should be text.');
  if (question.format === 'text') {
    if (!isText(question.prompt)) say('"prompt" is missing.');
    if (!isText(question.answer)) say('"answer" is missing.');
    return undefined;
  }
  if (question.format !== 'order') return say(`"format" is "${question.format}". It should be order or text.`);
  if (!isText(question.title)) say('"title" is missing.');
  const items = question.itemsOldestFirst;
  if (!Array.isArray(items) || items.length < 3) return say('"itemsOldestFirst" needs at least 3 items, oldest first.');
  items.forEach((item, i) => {
    if (!isText(item?.name)) say(`item ${i + 1} has no "name".`);
    if (!isText(item?.date)) say(`item ${i + 1} (${item?.name ?? 'no name'}) has no "date".`);
  });
  const needed = question.correctNeeded;
  if (!Number.isInteger(needed) || needed < 1 || needed > items.length) {
    say(`"correctNeeded" should be a whole number from 1 to ${items.length}.`);
  }
  const shown = question.itemsAsShown;
  if (shown !== undefined) {
    const names = items.map((item) => item?.name);
    const fine = Array.isArray(shown) && shown.length === names.length && names.every((name) => shown.includes(name));
    if (!fine) say('"itemsAsShown" should list every name in "itemsOldestFirst" once, in the order to show them.');
  }
  return undefined;
}

function describeSyntaxError(file, raw, error) {
  const byLine = /line (\d+) column (\d+)/.exec(error.message);
  const byPosition = /position (\d+)/.exec(error.message);
  let line;
  let column;
  if (byLine) {
    [line, column] = [Number(byLine[1]), Number(byLine[2])];
  } else if (byPosition) {
    const before = raw.slice(0, Number(byPosition[1])).split('\n');
    [line, column] = [before.length, before.at(-1).length + 1];
  }
  const what = error.message.replace(/ in JSON at position.*$/s, '').replace(/ \(line.*$/s, '');
  if (!line) return `${file} is not valid JSON. ${what}. It may be cut off at the end.`;
  const text = raw.split('\n')[line - 1]?.trim().slice(0, 90) ?? '';
  return `${file} is not valid JSON at line ${line}, column ${column}. ${what}. Look for a missing comma or quote mark on this line or the one above it: ${text}`;
}

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || name;
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
/** "CC OO" asks for both pairs, in any place. */
const contains = (text, letters) => letters.toLowerCase().split(/\s+/).filter(Boolean).every((part) => text.toLowerCase().includes(part));
