// Reads the content folder on this laptop. Nothing here writes to it.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseContent } from '../public/game/questions.js';

function filesIn(folder) {
  const list = (name) => {
    try {
      return readdirSync(join(folder, name)).filter((file) => file.endsWith('.json'));
    } catch {
      return [];
    }
  };
  return [...list('.'), ...list('categories').map((file) => `categories/${file}`)];
}

/** Changes whenever a file in the folder is added, removed or saved. */
export function stampOf(folder) {
  return filesIn(folder).map((file) => {
    try {
      const { mtimeMs, size } = statSync(join(folder, file));
      return `${file}:${mtimeMs}:${size}`;
    } catch {
      return file;
    }
  }).join('|');
}

export function loadContent(folder) {
  const files = {};
  const unreadable = [];
  for (const file of filesIn(folder)) {
    try {
      files[file] = readFileSync(join(folder, file), 'utf8');
    } catch (error) {
      unreadable.push(`Could not read ${file}. ${error.message}`);
    }
  }
  if (unreadable.length) return { ok: false, problems: unreadable, warnings: [] };
  return parseContent(files);
}
