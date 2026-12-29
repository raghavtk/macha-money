// Keeps the game on disk so that a restart loses nothing.

import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class FileStore {
  constructor(folder) {
    this.file = join(folder, 'game.json');
    this.notice = null;
    this.failing = false;
    mkdirSync(folder, { recursive: true });
  }

  load() {
    let raw;
    try {
      raw = readFileSync(this.file, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
    try {
      const saved = JSON.parse(raw);
      if (saved.version !== 5 || !saved.game) throw new Error('unknown version');
      return saved;
    } catch {
      const aside = this.file.replace('.json', `.unreadable-${Date.now()}.json`);
      renameSync(this.file, aside);
      this.notice = `The saved game could not be read, so this is a new one. The old file is ${aside}.`;
      return null;
    }
  }

  save(state) {
    const text = JSON.stringify(state);
    const draft = `${this.file}.tmp`;
    // OneDrive and virus scanners can hold the file for a moment, so try again.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        writeFileSync(draft, text);
        renameSync(draft, this.file);
        this.failing = false;
        return;
      } catch {
        // Try again.
      }
    }
    try {
      writeFileSync(this.file, text);
      rmSync(draft, { force: true });
      this.failing = false;
    } catch (error) {
      if (!this.failing) console.error(`Could not save the game: ${error.message}. The game carries on, but a restart would lose it.`);
      this.failing = true;
    }
  }
}
