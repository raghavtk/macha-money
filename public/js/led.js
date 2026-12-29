// The LED destination board. Text is drawn very small, snapped to on or off,
// and blown up through a mask of round dots, so any script and any answer can
// go on it. A message is a list of lines plus how tall the board should be.

import { calm } from './dom.js';

const AMBER = '#ff8c1f';
const FONTS = "Anek, 'Noto Sans Kannada', sans-serif";

export class Led {
  constructor(canvas, { cols, rows, pitch = 8, sharp = 1 }) {
    Object.assign(this, { canvas, cols, rows, pitch: pitch * sharp });
    canvas.width = cols * this.pitch;
    canvas.height = rows * this.pitch;
    this.ctx = canvas.getContext('2d');
    this.small = grid(cols, rows);
    this.frame = grid(cols, rows);
    this.before = grid(cols, rows);
    this.dots = this.ctx.createPattern(dot(this.pitch, 0.43, '#fff'), 'repeat');
    this.unlit = this.ctx.createPattern(dot(this.pitch, 0.3, '#2b1710', '#0c0706'), 'repeat');
    this.key = '';
    this.run = 0;
    this.paint();
  }

  /**
   * Shows a message: { rows, lines, enter, bar, scroll }.
   * A line is { text, colour, size, lit, cells }. Size 'small' is one short
   * row of dots; anything else grows to fill the space that is left.
   */
  show(message) {
    const key = JSON.stringify(message);
    if (key === this.key) return;
    this.key = key;
    this.run += 1;
    this.program = null;
    const { run } = this;

    this.before.drawImageClean(this.frame.canvas);
    this.frame.clear();
    const width = this.compose(message);

    const enter = calm() || document.hidden ? 'cut' : message.enter ?? 'cut';
    if (message.scroll && width > this.cols && !calm()) return this.scroll(message, width, run);
    if (enter === 'wipe') return this.animate(run, 190, (t) => this.paint(Math.ceil(t * this.cols)));
    if (enter === 'blink') return this.animate(run, 420, (t) => this.paint(Math.floor(t * 4) % 2 === 1 ? 0 : this.cols, true));
    return this.paint();
  }

  /** Hands the board to a function that draws every frame, for the fireworks. */
  play(key, draw) {
    if (this.key === key) return;
    this.key = key;
    this.run += 1;
    const { run } = this;
    const start = performance.now();
    const step = (time) => {
      if (run !== this.run) return;
      this.frame.clear();
      this.frame.ctx.save();
      try {
        // The first frame can carry a time from just before `start`.
        draw(this.frame.ctx, Math.max(0, time - start) / 1000);
      } finally {
        this.frame.ctx.restore();
      }
      this.paint();
      if (!calm()) requestAnimationFrame(step);
    };
    step(start + (calm() ? 1500 : 0));
  }

  animate(run, length, draw) {
    const start = performance.now();
    const step = (time) => {
      if (run !== this.run) return;
      const t = Math.min(1, Math.max(0, (time - start) / length));
      if (t === 1) return this.paint();
      draw(t);
      requestAnimationFrame(step);
    };
    // If the page is in the background no frame may ever come, so end up right regardless.
    setTimeout(() => run === this.run && this.paint(), length + 30);
    requestAnimationFrame(step);
  }

  scroll(message, width, run) {
    const long = grid(Math.ceil(width) + this.cols, this.rows);
    drawLine(long.ctx, message.lines[0].text, 4, middle(message.rows), smallFont(), message.lines[0].colour ?? AMBER, 'left');
    snap(long);
    const start = performance.now();
    const step = (time) => {
      if (run !== this.run) return;
      const x = Math.floor((Math.max(0, time - start) / 1000) * 62) % (Math.ceil(width) + 40);
      this.frame.clear();
      this.frame.ctx.drawImage(long.canvas, -x, 0);
      this.frame.ctx.drawImage(long.canvas, Math.ceil(width) + 40 - x, 0);
      this.paint();
      requestAnimationFrame(step);
    };
    step(start);
  }

  /** Lays the lines out in the visible rows and returns how wide the widest one is. */
  compose({ rows, lines, bar }) {
    const { ctx } = this.frame;
    const { cols } = this;
    const smalls = lines.filter((line) => line.size === 'small');
    const bigs = lines.filter((line) => line.size !== 'small');
    const room = rows - (bar === undefined ? 0 : 3);
    const smallHeight = 17;
    const pad = lines.length > 1 ? 2 : 0;
    const bigRoom = (room - smalls.length * smallHeight - pad * 2) / Math.max(1, bigs.length);
    let widest = 0;
    let y = pad;

    for (const line of lines) {
      const colour = line.colour ?? AMBER;
      if (line.size === 'small') {
        const height = bigs.length ? smallHeight : room / smalls.length;
        const base = middle(height, y);
        if (line.cells) {
          // Left, centre and right on one row, like a route number and its stop.
          const [left, centre, right] = line.cells.map((cell) => (cell ? measure(ctx, cell.text, smallFont()) : 0));
          const needed = centre ? centre + 2 * Math.max(left, right) + 24 : left + right + 20;
          const tight = needed > cols;
          line.cells.forEach((cell, i) => {
            const align = ['left', 'center', 'right'][i];
            const font = tight ? `800 condensed 17px ${FONTS}` : smallFont();
            if (cell) drawLine(ctx, cell.text, [4, cols / 2, cols - 4][i], base, font, cell.colour ?? colour, align);
          });
        } else {
          const width = measure(ctx, line.text, smallFont());
          widest = Math.max(widest, width + 8);
          const font = width > cols - 6 ? fitOneLine(ctx, line.text, cols - 6) : smallFont();
          drawLine(ctx, line.text, cols / 2, base, font, colour, 'center');
        }
        y += height;
      } else {
        const { font, size, wrapped } = fitText(ctx, line.text, cols - 8, bigRoom);
        const step = size * 0.86;
        const top = y + (bigRoom - step * (wrapped.length - 1)) / 2;
        let from = 0;
        wrapped.forEach((text, i) => {
          const at = line.text.indexOf(text, from);
          from = at + text.length;
          const base = Math.round(top + step * i + size * (/[gjpqy,]/.test(text) ? 0.28 : 0.34));
          drawLit(ctx, text, at, line.lit, cols / 2, base, font, colour, line.litColour ?? '#ffffff');
        });
        y += bigRoom;
      }
    }
    if (bar !== undefined) {
      ctx.fillStyle = bar < 0.18 ? '#ff4a3d' : AMBER;
      ctx.fillRect(0, rows - 2, Math.round(cols * bar), 2);
    }
    snap(this.frame);
    return widest;
  }

  paint(upTo = this.cols, blank = false) {
    const { ctx, small, cols, rows, pitch } = this;
    small.clear();
    if (upTo < cols && !blank) small.ctx.drawImage(this.before.canvas, 0, 0);
    if (upTo < cols) small.ctx.clearRect(0, 0, upTo, rows);
    if (upTo > 0) small.ctx.drawImage(this.frame.canvas, 0, 0, upTo, rows, 0, 0, upTo, rows);

    const [width, height] = [cols * pitch, rows * pitch];
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small.canvas, 0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = this.dots;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = this.unlit;
    ctx.fillRect(0, 0, width, height);
    // A soft bloom, so lit dots look like light rather than paint.
    ctx.globalCompositeOperation = 'lighter';
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.16;
    ctx.drawImage(small.canvas, 0, 0, width, height);
    ctx.globalAlpha = 1;
  }
}

export const ledFonts = () => Promise.all([
  document.fonts.load('800 25px Dots25', 'A'),
  document.fonts.load('800 20px Dots20', 'A'),
  document.fonts.load('800 40px Anek', 'A₹'),
  document.fonts.load('800 40px Anek', 'ಮ'),
]);

const smallFont = () => `800 20px Dots20, ${FONTS}`;
const middle = (height, top = 0) => Math.round(top + height / 2 + 6.5);

function grid(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  // Any letter spacing at all turns off joined letters like "fi", which turn to mush in dots.
  ctx.letterSpacing = '0.01px';
  const clear = () => ctx.clearRect(0, 0, width, height);
  return { canvas, ctx, clear, drawImageClean(image) { clear(); ctx.drawImage(image, 0, 0); } };
}

function dot(pitch, radius, colour, ground) {
  const canvas = document.createElement('canvas');
  canvas.width = pitch;
  canvas.height = pitch;
  const ctx = canvas.getContext('2d');
  if (ground) {
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, pitch, pitch);
  }
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.arc(pitch / 2, pitch / 2, pitch * radius, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

/** A dot is lit or it is not. Half-lit edges would look like a blurry photo. */
function snap({ canvas, ctx }) {
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let i = 3; i < data.length; i += 4) data[i] = data[i] > 110 ? 255 : 0;
  ctx.putImageData(image, 0, 0);
}

function measure(ctx, text, font) {
  ctx.font = font;
  return ctx.measureText(text).width;
}

function drawLine(ctx, text, x, y, font, colour, align) {
  ctx.font = font;
  ctx.fillStyle = colour;
  ctx.textAlign = 'left';
  const width = ctx.measureText(text).width;
  const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
  ctx.fillText(text, Math.round(left), y);
}

/** Draws a line with some of its letters lit in another colour, such as a double letter. */
function drawLit(ctx, text, offset, lit = [], x, y, font, colour, litColour) {
  drawLine(ctx, text, x, y, font, colour, 'center');
  const width = measure(ctx, text, font);
  for (const [from, to] of lit) {
    const start = Math.max(0, from - offset);
    const end = Math.min(text.length, to - offset);
    if (start >= end) continue;
    const left = Math.round(x - width / 2);
    const before = measure(ctx, text.slice(0, start), font);
    const part = measure(ctx, text.slice(0, end), font) - before;
    ctx.save();
    ctx.beginPath();
    ctx.rect(Math.round(left + before), 0, Math.round(part), ctx.canvas.height);
    ctx.clip();
    ctx.clearRect(Math.round(left + before), y - 60, Math.round(part), 80);
    ctx.fillStyle = litColour;
    ctx.fillText(text, left, y);
    ctx.restore();
  }
}

function fitOneLine(ctx, text, width) {
  for (let size = 19; size > 9; size -= 1) {
    const font = `800 condensed ${size}px ${FONTS}`;
    if (measure(ctx, text, font) <= width) return font;
  }
  return `800 condensed 9px ${FONTS}`;
}

/** The biggest type that fits, on as many lines as it takes. */
function fitText(ctx, text, width, height) {
  for (let size = Math.floor(height * 1.3); size >= 26; size -= 1) {
    for (const stretch of ['', 'semi-condensed ', 'condensed ']) {
      const font = `800 ${stretch}${size}px ${FONTS}`;
      const wrapped = wrap(ctx, text, font, width);
      if (wrapped && (wrapped.length - 1) * size * 0.86 + size * 0.8 <= height) return { font, size, wrapped };
    }
  }
  for (const size of [25, 20]) {
    const font = `800 ${size}px Dots${size}, ${FONTS}`;
    const wrapped = wrap(ctx, text, font, width);
    if (wrapped && (wrapped.length - 1) * size * 0.86 + size * 0.8 <= height) return { font, size, wrapped };
  }
  for (let size = 19; size > 8; size -= 1) {
    const font = `800 condensed ${size}px ${FONTS}`;
    const wrapped = wrap(ctx, text, font, width);
    if (wrapped && wrapped.length * size * 0.86 <= height) return { font, size, wrapped };
  }
  return { font: `800 condensed 9px ${FONTS}`, size: 9, wrapped: [text] };
}

function wrap(ctx, text, font, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (measure(ctx, word, font) > width) return null;
    const longer = line ? `${line} ${word}` : word;
    if (line && measure(ctx, longer, font) > width) {
      lines.push(line);
      line = word;
    } else {
      line = longer;
    }
  }
  return [...lines, line];
}
