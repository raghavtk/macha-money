// Reads content/questions.json and checks it. The file belongs to whoever is
// writing the questions, so this module never writes to it. Every problem is
// reported in words that point at a board, a category and a clue.

import { readFileSync } from 'node:fs';

const FORMATS = {
  text: {},
  sort: { clue: checkSort },
  script: { clue: checkScript },
  pair: { clue: checkParts(2) },
  trio: { clue: checkParts(3) },
  letters: { clue: checkLetters },
  punchline: { clue: checkPunchline },
  review: {},
  word: { clue: checkWord },
};

export const GROUPS = ['pokemon', 'pharmacy'];

export function loadContent(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    const reason = error.code === 'ENOENT' ? 'The file does not exist.' : error.message;
    return broken(`Could not read ${path}. ${reason}`);
  }
  return parseContent(raw);
}

export function parseContent(raw) {
  let data;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ''));
  } catch (error) {
    return broken(describeSyntaxError(raw, error));
  }

  const problems = [];
  const warnings = [];
  const say = (where) => (what) => problems.push(`${where}: ${what}`);

  if (!isObject(data)) return broken('The file should hold one object, with "title", "boards" and "final".');
  if (!isText(data.title)) problems.push('"title" is missing. It is the name of the show.');

  const categoryIds = new Set();
  if (!Array.isArray(data.boards) || data.boards.length === 0) {
    problems.push('"boards" needs at least one board.');
  } else {
    data.boards.forEach((board, i) => checkBoard(board, i, { problems, warnings, categoryIds }));
  }
  checkFinal(data.final, say('Final round'));

  if (problems.length) return { ok: false, problems, warnings };
  return { ok: true, content: data, warnings };
}

function broken(problem) {
  return { ok: false, problems: [problem], warnings: [] };
}

function checkBoard(board, index, { problems, warnings, categoryIds }) {
  const name = isText(board?.name) ? board.name : `Board ${index + 1}`;
  if (!isObject(board)) return problems.push(`${name}: this should be an object.`);
  if (!isText(board.name)) problems.push(`${name}: "name" is missing.`);
  if (!Array.isArray(board.categories) || board.categories.length === 0) {
    return problems.push(`${name}: "categories" needs at least one category.`);
  }

  board.categories.forEach((category, i) => {
    const title = isText(category?.title) ? `"${category.title}"` : `category ${i + 1}`;
    const where = `${name}, ${title}`;
    if (!isObject(category)) return problems.push(`${where}: this should be an object.`);

    if (!isText(category.title)) problems.push(`${where}: "title" is missing.`);
    if (!isText(category.id)) {
      problems.push(`${where}: "id" is missing. Each category needs its own id.`);
    } else if (categoryIds.has(category.id)) {
      problems.push(`${where}: the id "${category.id}" is used by another category too.`);
    } else {
      categoryIds.add(category.id);
    }

    const format = FORMATS[category.format];
    if (!format) {
      problems.push(`${where}: "format" is "${category.format}". It should be one of ${Object.keys(FORMATS).join(', ')}.`);
    }
    if (category.timerSeconds !== undefined && !isPositive(category.timerSeconds)) {
      problems.push(`${where}: "timerSeconds" should be a number above 0.`);
    }
    if (category.punchlineBonus !== undefined && !isPositive(category.punchlineBonus)) {
      problems.push(`${where}: "punchlineBonus" should be a number above 0.`);
    }
    if (category.highlight !== undefined && !isText(category.highlight)) {
      problems.push(`${where}: "highlight" should be the letters to light up.`);
    }

    if (!Array.isArray(category.clues) || category.clues.length === 0) {
      return problems.push(`${where}: "clues" needs at least one clue.`);
    }
    if (category.spares !== undefined && !Array.isArray(category.spares)) {
      problems.push(`${where}: "spares" should be a list.`);
    }

    const seen = new Set();
    category.clues.forEach((clue, n) => {
      const label = isPositive(clue?.points) ? `the ${clue.points} clue` : `clue ${n + 1}`;
      const at = `${where}, ${label}`;
      if (isObject(clue)) {
        if (!isPositive(clue.points)) {
          problems.push(`${at}: "points" should be a number above 0.`);
        } else if (seen.has(clue.points)) {
          problems.push(`${at}: another clue in this category is also worth ${clue.points}.`);
        }
        seen.add(clue.points);
      }
      checkClue(clue, category, format, at, problems, warnings);
    });

    const spares = Array.isArray(category.spares) ? category.spares : [];
    spares.forEach((clue, n) => {
      const label = spares.length > 1 ? `spare ${n + 1}` : 'the spare';
      checkClue(clue, category, format, `${where}, ${label}`, problems, warnings);
    });
  });
}

function checkClue(clue, category, format, where, problems, warnings) {
  const say = (what) => problems.push(`${where}: ${what}`);
  if (!isObject(clue)) return say('this should be an object with a "prompt" and an "answer".');
  if (!isText(clue.prompt)) say('"prompt" is missing.');
  if (!isText(clue.answer)) say('"answer" is missing.');
  if (clue.hostNote !== undefined && !isText(clue.hostNote)) say('"hostNote" should be text.');
  format?.clue?.(clue, say);

  // These would only look odd on the TV, so they do not stop the game.
  if (isText(category.highlight) && isText(clue.answer) && !contains(clue.answer, category.highlight)) {
    warnings.push(`${where}: the answer does not contain ${category.highlight}.`);
  }
  if (category.format === 'letters' && isText(clue.letters) && isText(clue.answer) && !contains(clue.answer, clue.letters)) {
    warnings.push(`${where}: the answer does not contain ${clue.letters}.`);
  }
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

function checkParts(count) {
  return (clue, say) => {
    const found = Array.isArray(clue.parts) ? clue.parts.filter(isText).length : 0;
    if (found !== count || clue.parts.length !== count) say(`"parts" needs ${count} pieces of text, but it has ${found}.`);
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

function checkFinal(final, say) {
  if (!isObject(final)) return say('"final" is missing.');
  if (!isText(final.title)) say('"title" is missing.');
  if (final.format !== 'order') say(`"format" is "${final.format}". It should be order.`);
  const items = final.itemsOldestFirst;
  if (!Array.isArray(items) || items.length < 3) return say('"itemsOldestFirst" needs at least 3 items, oldest first.');
  items.forEach((item, i) => {
    if (!isText(item?.name)) say(`item ${i + 1} has no "name".`);
    if (!isText(item?.date)) say(`item ${i + 1} (${item?.name ?? 'no name'}) has no "date".`);
  });
  const needed = final.correctNeeded;
  if (!Number.isInteger(needed) || needed < 1 || needed > items.length) {
    say(`"correctNeeded" should be a whole number from 1 to ${items.length}.`);
  }
}

function describeSyntaxError(raw, error) {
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
  if (!line) return `The file is not valid JSON. ${what}. It may be cut off at the end.`;
  const text = raw.split('\n')[line - 1]?.trim().slice(0, 90) ?? '';
  return `The file is not valid JSON at line ${line}, column ${column}. ${what}. Look for a missing comma or quote mark on this line or the one above it: ${text}`;
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isPositive = (value) => typeof value === 'number' && Number.isFinite(value) && value > 0;
const contains = (text, part) => text.toLowerCase().includes(part.toLowerCase());
