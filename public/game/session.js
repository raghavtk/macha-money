// The one owner of the game. Every screen sends requests here and gets a view
// back; nobody else holds game state. A game is replaced, never edited, so
// undo is a matter of putting an old one back.

import { Refusal, paused, playerOf, raceOf, running, teamOf, timerOf, withRace, withTimer } from './basics.js';
import { COLOURS, MAX_NAME, apply, createGame, defaultTeams } from './game.js';
import { upToDate } from './rapid.js';
import { maxWager } from './stakes.js';
import { fromLetters } from './views.js';

const HISTORY_LIMIT = 80;
// Stakes and orders belong to one question, so these start with none.
const CLEARS_DRAFTS = ['round', 'stakesPick', 'stakesSwap', 'newGame'];
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(36).padStart(2, '0')).join('');
// `entries` holds what each phone on a team has locked in, by phone. Two that
// agree lock the team in; two that do not are a `mismatch`, and everyone enters again.
const freshDrafts = () => ({ wagers: {}, orders: {}, ready: {}, entries: {}, mismatch: {} });
const withDefaults = (drafts) => ({ ...freshDrafts(), ...drafts });
// Undo and a new question both start the locking in again.
const unlocked = (drafts) => ({ ...drafts, ready: {}, entries: {}, mismatch: {} });
const STAKES_TO_MATCH = 2;

export class Session {
  /** `store` has load() and save(). `hasPhones` is false on the hosted site, where nothing can carry a buzz. */
  constructor({ store, clock = Date.now, hasPhones = true, onChange = () => {} }) {
    this.store = store;
    this.hasPhones = hasPhones;
    this.clock = clock;
    this.onChange = onChange;
    this.content = null;
    this.problems = [];
    this.warnings = [];
    this.notice = null;
    this.timeout = null;

    const saved = store.load();
    this.notice = store.notice ?? null;
    this.hostKey = saved?.hostKey ?? newKey();
    this.muted = saved?.muted ?? false;
    this.buzzers = hasPhones && (saved?.buzzers ?? true);
    this.address = saved?.address ?? null;
    this.counter = saved?.counter ?? 0;
    this.rev = saved?.rev ?? 0;
    this.cue = saved?.cue ?? null;
    const current = (game) => ({ ...game, rapid: upToDate(game.rapid), stakes: game.stakes && { verdicts: {}, settled: false, ...game.stakes } });
    this.game = saved?.game ? current(saved.game) : createGame();
    this.history = (saved?.history ?? []).map((entry) => ({ ...entry, game: current(entry.game) }));
    this.drafts = withDefaults(saved?.drafts);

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

  /** What the views are made from, together with what only the server or the host's tab knows. */
  describe(extra) {
    const { content, problems, warnings, notice, game, history, drafts, muted, buzzers, hasPhones, cue, rev } = this;
    return { content, problems, warnings, notice, game, history, drafts, muted, buzzers, hasPhones, cue, rev, now: this.clock(), ...extra };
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
      case 'buzzers': this.buzzers = this.hasPhones && Boolean(message.on); break;
      case 'address': this.address = String(message.ip ?? ''); break;
      case 'teamCount': this.setTeamCount(message.count); break;
      case 'team': this.editTeam(message); break;
      // What the host enters for a team is final, so it counts as locked in.
      case 'wager': this.setWager(message.team, message); this.lockIn(message.team, this.drafts.wagers[message.team]); break;
      case 'order': this.setOrder(message.team, message); break;
      case 'ready': this.setReady(message.team, message.on); break;
      // These say exactly what they change, so they are safe on a slightly old screen.
      case 'score':
      case 'stakesMark':
      case 'rapidAnswer':
      case 'rapidMove': return this.act(message);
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
    if (action.type === 'stakesNext') this.drafts = unlocked(this.drafts);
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
    if (cleared) this.drafts = withDefaults(cleared.drafts);
    if (this.game.phase === 'stakes') this.drafts = unlocked(this.drafts);

    // A new round number makes phones that still show the old screen harmless.
    if (raceOf(this.game)) this.game = withRace(this.game, { round: (this.counter += 1) });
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
        // A phone that moves to another team takes its stake with it.
        if (this.dropEntry(client.id)) return this.changed();
        return this.onChange();
      case 'buzz':
        if (!client.team) throw new Refusal('Pick a team first.');
        if (typeof message.round !== 'number') throw new Refusal('The buzzers are closed.');
        return this.act({ type: 'buzz', team: client.team, client: client.id, round: message.round });
      case 'stake': this.enterStake(client, message.amount); break;
      // A phone only ever unlocks. Locking in takes a stake, and a teammate who agrees.
      case 'ready':
        if (message.on) throw new Refusal('Enter a stake to lock it in.');
        this.changeStake(client);
        break;
      default: throw new Refusal('Unknown request.');
    }
    return this.changed();
  }

  // -------------------------------------------------------------- the stakes round

  // Several fingers can be on one team's entry at once, and a tap can be faster
  // than the screen it was made on. So a tap says only what it changes (`by`, or
  // one `letter`), and never sends back a whole entry that may be out of date.

  setWager(team, { amount, by }) {
    this.canStake(team);
    if (by !== undefined) amount = (this.drafts.wagers[team] ?? 0) + by;
    this.drafts = { ...this.drafts, wagers: { ...this.drafts.wagers, [team]: this.clampStake(team, amount) }, ready: { ...this.drafts.ready, [team]: false } };
  }

  clampStake(team, amount) {
    if (!Number.isFinite(amount)) throw new Refusal('A stake should be a number.');
    return Math.min(Math.max(0, Math.round(amount)), maxWager(this.game, this.content, team));
  }

  /**
   * One phone locks in its own stake. Once two phones on the team have, they
   * must agree: then the team is locked in, and if not, both enter it again.
   */
  enterStake(client, amount) {
    const { team } = client;
    if (!team) throw new Refusal('Pick a team first.');
    this.canStake(team);
    if (this.drafts.ready[team]) throw new Refusal('Your team is locked in. Press Change it first.');
    const entries = { ...this.drafts.entries[team], [client.id]: this.clampStake(team, amount) };
    const amounts = Object.values(entries);
    if (amounts.length < STAKES_TO_MATCH) {
      this.drafts = { ...this.drafts, entries: { ...this.drafts.entries, [team]: entries } };
    } else if (amounts.every((each) => each === amounts[0])) {
      this.lockIn(team, amounts[0], entries);
    } else {
      const mismatch = { amounts: [...new Set(amounts)], id: (this.counter += 1) };
      this.drafts = { ...this.drafts, entries: { ...this.drafts.entries, [team]: {} }, mismatch: { ...this.drafts.mismatch, [team]: mismatch } };
    }
  }

  /** A phone takes its stake back. If the team was locked in, every phone on it enters again. */
  changeStake(client) {
    const { team } = client;
    this.canStake(team);
    if (this.drafts.ready[team]) return this.reopen(team);
    const { [client.id]: _, ...rest } = this.drafts.entries[team] ?? {};
    this.drafts = { ...this.drafts, entries: { ...this.drafts.entries, [team]: rest } };
    return undefined;
  }

  lockIn(team, wager, entries = {}) {
    const { [team]: _, ...mismatch } = this.drafts.mismatch;
    this.drafts = {
      ...this.drafts,
      wagers: { ...this.drafts.wagers, [team]: wager },
      ready: { ...this.drafts.ready, [team]: true },
      entries: { ...this.drafts.entries, [team]: entries },
      mismatch,
    };
  }

  reopen(team) {
    const { [team]: _, ...wagers } = this.drafts.wagers;
    this.drafts = { ...this.drafts, wagers, ready: { ...this.drafts.ready, [team]: false }, entries: { ...this.drafts.entries, [team]: {} } };
  }

  /** Forgets a phone's stake, wherever it was. Says whether there was one. */
  dropEntry(phone) {
    const teams = Object.keys(this.drafts.entries).filter((team) => !this.drafts.ready[team] && phone in this.drafts.entries[team]);
    for (const team of teams) {
      const { [phone]: _, ...rest } = this.drafts.entries[team];
      this.drafts = { ...this.drafts, entries: { ...this.drafts.entries, [team]: rest } };
    }
    return teams.length > 0;
  }

  /** The order a team says out loud, tapped in by the host. */
  setOrder(team, { letters, letter, on }) {
    const { phase, stakes } = this.game;
    if (phase !== 'stakes' || stakes.step !== 'question' || !stakes.shuffle.length) throw new Refusal('There is no order to tap in now.');
    playerOf(this.game, team);
    let order = Array.isArray(letters) ? fromLetters(this.game.stakes, letters) : [];
    if (letter !== undefined) {
      const [item] = fromLetters(this.game.stakes, [letter]);
      const before = this.drafts.orders[team] ?? [];
      if (before.includes(item) === Boolean(on)) return;
      order = on ? [...before, item] : before.filter((other) => other !== item);
    }
    const valid = order.every((item) => item !== undefined) && new Set(order).size === order.length;
    if (!valid) throw new Refusal('That order does not make sense.');
    this.drafts = { ...this.drafts, orders: { ...this.drafts.orders, [team]: order } };
  }

  setReady(team, on) {
    this.canStake(team);
    if (on) this.lockIn(team, this.drafts.wagers[team] ?? 0);
    else this.reopen(team);
  }

  canStake(team) {
    playerOf(this.game, team);
    if (this.game.phase !== 'stakes' || this.game.stakes.step !== 'wager') throw new Refusal('Too late to change that.');
  }

  // -------------------------------------------------------------- upkeep

  changed() {
    this.watchTimer();
    this.onChange();
    this.save();
  }

  save() {
    const { hostKey, muted, buzzers, address, counter, rev, cue, game, history, drafts } = this;
    this.store.save({ version: 5, savedAt: this.clock(), hostKey, muted, buzzers, address, counter, rev, cue, game, history, drafts });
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
