// Every sound is made here, so there is nothing to download. They are short on
// purpose: somebody is playing a DJ set.

let audio;
let out;
let muted = false;

export const sound = {
  get ready() { return audio?.state === 'running'; },
  set muted(value) { muted = value; },

  /** Browsers stay silent until somebody clicks the page once. */
  async unlock() {
    if (!audio) {
      audio = new AudioContext({ latencyHint: 'interactive' });
      const limit = audio.createDynamicsCompressor();
      out = audio.createGain();
      out.gain.value = 0.7;
      out.connect(limit).connect(audio.destination);
    }
    if (audio.state !== 'running') await audio.resume().catch(() => {});
    return this.ready;
  },

  play(name, ...options) {
    if (muted || !this.ready || !EFFECTS[name]) return;
    EFFECTS[name](audio.currentTime + 0.005, ...options);
  },
};

function tone(at, frequency, length, { type = 'sine', gain = 0.3, to, attack = 0.004 } = {}) {
  const osc = audio.createOscillator();
  const amp = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, at);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(gain, at + attack);
  amp.gain.exponentialRampToValueAtTime(0.0008, at + length);
  osc.connect(amp).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

function noise(at, length, { from = 2000, to = from, gain = 0.3, q = 1, type = 'bandpass' } = {}) {
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const amp = audio.createGain();
  source.buffer = buffer;
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  amp.gain.setValueAtTime(gain, at);
  amp.gain.exponentialRampToValueAtTime(0.0008, at + length);
  source.connect(filter).connect(amp).connect(out);
  source.start(at);
}

const bell = (at, pitch = 1, gain = 0.26) => {
  for (const [ratio, level, length] of [[1, 1, 0.5], [2.76, 0.5, 0.32], [5.4, 0.26, 0.16]]) {
    tone(at, 1180 * pitch * ratio, length, { gain: gain * level });
  }
};

// The conductor's pea whistle.
const whistle = (at, length) => {
  const osc = audio.createOscillator();
  const wobble = audio.createOscillator();
  const depth = audio.createGain();
  const amp = audio.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 2650;
  wobble.frequency.value = 38;
  depth.gain.value = 190;
  wobble.connect(depth).connect(osc.frequency);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(0.2, at + 0.012);
  amp.gain.setValueAtTime(0.2, at + length - 0.03);
  amp.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(amp).connect(out);
  for (const part of [osc, wobble]) {
    part.start(at);
    part.stop(at + length + 0.02);
  }
};

const horn = (at, length, pitch = 1, gain = 0.13) => {
  for (const frequency of [311, 392, 466]) tone(at, frequency * pitch, length, { type: 'sawtooth', gain, attack: 0.015 });
};

const EFFECTS = {
  open(at) {
    noise(at, 0.13, { from: 1400, to: 6500, gain: 0.35 });
    tone(at + 0.12, 150, 0.12, { to: 60, gain: 0.45 });
  },
  // Each team's bell has its own pitch, so you can hear who got in.
  buzz(at, team) {
    const pitch = [1, 1.19, 0.84, 1.41][team - 1] ?? 1;
    bell(at, pitch);
    bell(at + 0.13, pitch);
  },
  right(at) {
    whistle(at, 0.13);
    whistle(at + 0.19, 0.2);
    [784, 988, 1319].forEach((f, i) => tone(at + 0.12 + i * 0.07, f, 0.35, { type: 'triangle', gain: 0.18 }));
  },
  steal(at) {
    noise(at, 0.25, { from: 500, to: 7000, gain: 0.4, q: 3 });
    whistle(at + 0.2, 0.1);
    whistle(at + 0.34, 0.24);
    [523, 784, 1047, 1568].forEach((f, i) => tone(at + 0.2 + i * 0.06, f, 0.4, { type: 'triangle', gain: 0.2 }));
  },
  wrong(at) {
    horn(at, 0.2, 0.8);
    horn(at + 0.23, 0.42, 0.67);
  },
  reveal(at) {
    for (let i = 0; i < 6; i += 1) noise(at + i * 0.028, 0.02, { from: 3800, gain: 0.3, q: 4 });
    tone(at + 0.17, 660, 0.3, { type: 'triangle', gain: 0.2 });
  },
  punchline(at) {
    tone(at, 210, 0.09, { to: 120, gain: 0.5 });
    tone(at + 0.12, 165, 0.1, { to: 90, gain: 0.5 });
    noise(at + 0.27, 0.5, { from: 7500, gain: 0.3, q: 0.6, type: 'highpass' });
  },
  bonus(at) {
    bell(at, 1.5, 0.2);
    bell(at + 0.09, 2, 0.2);
  },
  show(at) { noise(at, 0.09, { from: 2500, to: 5000, gain: 0.25 }); },
  tick(at) { noise(at, 0.03, { from: 2300, gain: 0.35, q: 6 }); },
  timeUp(at) { horn(at, 0.5, 0.6); },
  board(at) { for (let i = 0; i < 7; i += 1) noise(at + i * 0.045, 0.035, { from: 1800 + i * 260, gain: 0.22, q: 2 }); },
  rapidGo(at) {
    whistle(at, 0.1);
    whistle(at + 0.15, 0.32);
  },
  // Up to ten of these in a minute, so they stay small.
  rapidRight(at) { bell(at, 1.5, 0.22); },
  rapidWrong(at) { tone(at, 190, 0.12, { to: 120, type: 'triangle', gain: 0.35 }); },
  rapidMove(at) { noise(at, 0.13, { from: 900, to: 2600, gain: 0.2 }); },
  stakes(at) {
    horn(at, 0.16);
    horn(at + 0.22, 0.5);
  },
  stop(at) {
    tone(at, 880, 0.3, { type: 'triangle', gain: 0.28 });
    tone(at + 0.2, 660, 0.5, { type: 'triangle', gain: 0.28 });
  },
  winner(at) {
    [[523, 0], [659, 0.13], [784, 0.26], [1047, 0.42]].forEach(([f, after]) => {
      tone(at + after, f, after > 0.4 ? 1.1 : 0.2, { type: 'sawtooth', gain: 0.12 });
      tone(at + after, f / 2, after > 0.4 ? 1.1 : 0.2, { type: 'triangle', gain: 0.22 });
    });
    for (let i = 0; i < 4; i += 1) {
      noise(at + 0.7 + i * 0.33, 0.5, { from: 900, to: 120, gain: 0.4, type: 'lowpass' });
    }
    whistle(at + 0.45, 0.4);
  },
};
EFFECTS.live = EFFECTS.rapidGo;
EFFECTS.rapid = EFFECTS.stakes;
EFFECTS.rapidTurn = EFFECTS.open;
EFFECTS.rapidEnd = EFFECTS.stop;
EFFECTS.rapidBoard = EFFECTS.board;
EFFECTS.rapidAnswer = EFFECTS.reveal;
EFFECTS.knockOut = EFFECTS.timeUp;
EFFECTS.settle = EFFECTS.right;
EFFECTS.answered = EFFECTS.show;
