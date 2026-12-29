// The one owner of the game. Every screen sends requests here and gets a view
// back; nobody else holds game state. A game is replaced, never edited, so
// undo is a matter of putting an old one back.

import { randomBytes } from 'node:crypto';
import { Refusal, paused, playerOf, running, teamOf, timerOf, withTimer } from './basics.js';
import { COLOURS, MAX_NAME, apply, createGame, defaultTeams } from './game.js';
import { maxWager } from './stakes.js';
import { fromLetters } from './views.js';

const HISTORY_LIMIT = 80;
const MAX_ANSWER = 60;
// Stakes and answers belong to one question, so these start with none.
const CLEARS_DRAFTS = ['round', 'stakesPick', 'stakesSwap', 'newGame'];
const freshDrafts = () => ({ wagers: {}, orders: {}, answers: {}, ready: {} });

export class Session {
  /** `store` has load() and save(). `clock` is swapped out in tests. */
  constructor({ store, clock = Date.now, onChange = () => {} }) {
    this.store = store;
    this.clock = clock;
    this.onChange = onChange;
    this.content = null;
    this.problems = [];
    this.warnings = [];
    this.notice = null;
    this.timeout = null;

    const saved = store.load();
    this.notice = store.notice ?? null;
    this.hostKey = saved?.hostKey ?? randomBytes(9).toString('base64url');
    this.muted = saved?.muted ?? false;
    this.buzzers = saved?.buzzers ?? true;
    this.address = saved?.address ?? null;
    this.counter = saved?.counter ?? 0;
    this.rev = saved?.rev ?? 0;
    this.cue = saved?.cue ?? null;
    this.game = saved?.game ?? createGame();
    this.history = saved?.history ?? [];
    this.drafts = saved?.drafts ?? freshDrafts();

    // A clue's timer picks up where it was when the laptop stopped. A rapid fire
    // clock waits for the host, because the team cannot play until the screens are back.
    if (saved && timerOf(this.game)?.endsAt) {
      this.game = withTimer(this.game, (timer) => paused(timer, saved.savedAt));
      if (this.game.clue) this.game = withTimer(this.game, (timer) => running(timer, this.clock()));
    }
    this.watchTimer();
    // The host key has to survive a restart, even one before the first move.
    this.save();
  }

  setContent(result) {
    // A broken edit never takes down a game that is already running.
    if (result.ok) this.content = result.content;
    this.problems = result.ok ? [] : result.problems;
    this.warnings = result.warnings;
    this.onChange();
  }

  // -------------------------------------------------------------- host

  host(message) {
    switch (message.type) {
      case 'undo': return this.undo(message.entry);
      case 'mute': this.muted = Boolean(message.on); break;
      case 'buzzers': this.buzzers = Boolean(message.on); break;
      case 'address': this.address = String(message.ip ?? ''); break;
      case 'teamCount': this.setTeamCount(message.count); break;
      case 'team': this.editTeam(message); break;
      // What the host enters for a team is final, so it counts as locked in.
      case 'wager': this.setWager(message.team, message); this.setReady(message.team, true); break;
      case 'order': this.setOrder(message.team, message); this.setReady(message.team, this.finished(message.team)); break;
      case 'answer': this.setAnswer(message.team, message.text); this.setReady(message.team, this.finished(message.team)); break;
      case 'ready': this.setReady(message.team, message.on); break;
      // These say exactly what they change, so they are safe on a slightly old screen.
      case 'score':
      case 'rapidMark': return this.act(message);
      default:
        // Everything else acts on what the host was looking at. If a buzz landed
        // a moment before the tap, the tap was meant for a screen that is gone.
        if (message.rev !== this.rev) throw new Refusal('Something changed just before that tap. Have a look and tap again.');
        return this.act(message);
    }
    return this.changed();
  }

  act(action) {
    if (!this.content && action.type !== 'newGame') throw new Refusal('Fix the questions first.');
    const now = this.clock();
    const env = {
      content: this.content,
      drafts: this.drafts,
      now,
      nextId: () => (this.counter += 1),
      random: Math.random,
    };
    const { game, label, cue } = apply(this.game, action, env);

    if (label) {
      this.history.push({
        id: env.nextId(),
        type: action.type,
        label,
        game: withTimer(this.game, (timer) => paused(timer, now)),
        ran: Boolean(timerOf(this.game)?.endsAt),
        drafts: this.drafts,
      });
      if (this.history.length > HISTORY_LIMIT) this.history.shift();
    }
    if (CLEARS_DRAFTS.includes(action.type)) this.drafts = freshDrafts();
    if (action.type === 'stakesNext') this.drafts = { ...this.drafts, ready: {} };
    this.game = game;
    this.rev += 1;
    this.cue = { ...cue, id: env.nextId() };
    this.changed();
  }

  /** Goes back to just before the given entry, along with anything that happened after it. */
  undo(entryId) {
    const at = this.history.findIndex((entry) => entry.id === entryId);
    if (at === -1) throw new Refusal('That has already been undone.');
    const entry = this.history[at];
    const cleared = this.history.slice(at).find(({ type }) => CLEARS_DRAFTS.includes(type));
    this.history = this.history.slice(0, at);

    const now = this.clock();
    const names = new Map(this.game.teams.map((team) => [team.id, team]));
    const teams = entry.game.teams.map((team) => {
      const current = names.get(team.id);
      return current ? { ...team, name: current.name, colour: current.colour } : team;
    });
    // After the bell, going back into a rapid fire turn leaves its clock stopped
    // until the host says go. Mid-turn it runs on, because the team is still playing.
    const runOn = entry.ran && (Boolean(entry.game.clue) || Boolean(timerOf(this.game)?.endsAt));
    this.game = { ...entry.game, teams };
    if (runOn) this.game = withTimer(this.game, (timer) => running(timer, now));
    if (cleared) this.drafts = cleared.drafts;
    if (this.game.phase === 'stakes') this.drafts = { ...this.drafts, ready: {} };

    if (this.game.clue) {
      // A new round number makes phones that still show the old screen harmless.
      this.game = { ...this.game, clue: { ...this.game.clue, round: (this.counter += 1) } };
    }
    this.rev += 1;
    this.cue = { kind: 'undo', id: (this.counter += 1) };
    this.changed();
  }

  setTeamCount(count) {
    if (this.game.phase !== 'lobby') throw new Refusal('The number of teams is fixed once the game starts.');
    if (![3, 4].includes(count)) throw new Refusal('Play with 3 or 4 teams.');
    const { teams } = this.game;
    const extra = defaultTeams(count).slice(teams.length).map((team) => ({
      ...team,
      colour: COLOURS.find((colour) => !teams.some((t) => t.colour === colour)),
    }));
    this.game = createGame([...teams.slice(0, count), ...extra]);
    this.rev += 1;
  }

  editTeam({ team: id, name, colour }) {
    const team = teamOf(this.game, id);
    const next = { ...team };
    if (name !== undefined) next.name = String(name).trim().slice(0, MAX_NAME) || defaultTeams(4)[Number(id) - 1].name;
    let { teams } = this.game;
    if (colour !== undefined && COLOURS.includes(colour)) {
      // Two teams never share a colour. Taking a used one swaps them.
      teams = teams.map((t) => (t.colour === colour ? { ...t, colour: team.colour } : t));
      next.colour = colour;
    }
    this.game = { ...this.game, teams: teams.map((t) => (t.id === id ? next : t)) };
  }

  // -------------------------------------------------------------- phones

  phone(client, message) {
    if (!this.buzzers && message.type !== 'join') throw new Refusal('The buzzers are off.');
    switch (message.type) {
      case 'join':
        client.team = this.game.teams.some((team) => team.id === message.team) ? message.team : null;
        return this.onChange();
      case 'buzz':
        if (!client.team) throw new Refusal('Pick a team first.');
        if (typeof message.round !== 'number') throw new Refusal('The buzzers are closed.');
        return this.act({ type: 'buzz', team: client.team, client: client.id, round: message.round });
      case 'wager': this.setWager(client.team, message); break;
      case 'order': this.setOrder(client.team, message); break;
      case 'answer': this.setAnswer(client.team, message.text); break;
      case 'ready': this.setReady(client.team, message.on); break;
      default: throw new Refusal('Unknown request.');
    }
    return this.changed();
  }

  // -------------------------------------------------------------- the stakes round

  // Several fingers can be on one team's entry at once, and a tap can be faster
  // than the screen it was made on. So a tap says only what it changes (`by`, or
  // one `letter`), and never sends back a whole entry that may be out of date.

  setWager(team, { amount, by }) {
    this.inStep('wager', team);
    if (by !== undefined) amount = (this.drafts.wagers[team] ?? 0) + by;
    if (!Number.isFinite(amount)) throw new Refusal('A stake should be a number.');
    const wager = Math.min(Math.max(0, Math.round(amount)), maxWager(this.game, this.content, team));
    this.drafts = { ...this.drafts, wagers: { ...this.drafts.wagers, [team]: wager }, ready: { ...this.drafts.ready, [team]: false } };
  }

  setOrder(team, { letters, letter, on }) {
    this.inStep('order', team);
    let order = Array.isArray(letters) ? fromLetters(this.game.stakes, letters) : [];
    if (letter !== undefined) {
      const [item] = fromLetters(this.game.stakes, [letter]);
      const before = this.drafts.orders[team] ?? [];
      if (before.includes(item) === Boolean(on)) return;
      order = on ? [...before, item] : before.filter((other) => other !== item);
    }
    const valid = order.every((item) => item !== undefined) && new Set(order).size === order.length;
    if (!valid) throw new Refusal('That order does not make sense.');
    this.drafts = { ...this.drafts, orders: { ...this.drafts.orders, [team]: order }, ready: { ...this.drafts.ready, [team]: false } };
  }

  setAnswer(team, text) {
    this.inStep('answer', team);
    const answer = String(text ?? '').replace(/\s+/g, ' ').trimStart().slice(0, MAX_ANSWER);
    this.drafts = { ...this.drafts, answers: { ...this.drafts.answers, [team]: answer }, ready: { ...this.drafts.ready, [team]: false } };
  }

  setReady(team, on) {
    playerOf(this.game, team);
    if (!['wager', 'order', 'answer'].includes(this.game.stakes?.step)) throw new Refusal('There is nothing to lock in.');
    this.drafts = { ...this.drafts, ready: { ...this.drafts.ready, [team]: Boolean(on) } };
  }

  finished(team) {
    const { step, shuffle } = this.game.stakes;
    if (step === 'order') return this.drafts.orders[team]?.length === shuffle.length;
    return Boolean(this.drafts.answers[team]?.trim());
  }

  inStep(step, team) {
    playerOf(this.game, team);
    if (this.game.phase !== 'stakes' || this.game.stakes.step !== step) throw new Refusal('Too late to change that.');
  }

  // -------------------------------------------------------------- upkeep

  changed() {
    this.watchTimer();
    this.onChange();
    this.save();
  }

  save() {
    const { hostKey, muted, buzzers, address, counter, rev, cue, game, history, drafts } = this;
    this.store.save({ version: 4, savedAt: this.clock(), hostKey, muted, buzzers, address, counter, rev, cue, game, history, drafts });
  }

  /** Ends a running timer on time, and saves each second so a crash loses at most one. */
  watchTimer() {
    clearTimeout(this.timeout);
    const endsAt = timerOf(this.game)?.endsAt;
    if (!endsAt) return;
    const left = endsAt - this.clock();
    this.timeout = setTimeout(() => {
      if (this.clock() >= endsAt) {
        if (this.content) return this.act({ type: 'timeUp' });
      }
      this.save();
      this.watchTimer();
    }, Math.max(5, Math.min(1000, left)));
    this.timeout.unref?.();
  }

  stop() {
    clearTimeout(this.timeout);
    this.save();
  }
}
