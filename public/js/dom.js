// Small helpers for building the page. Text always goes in as text, never as HTML.

export function h(tag, props = {}, ...children) {
  const svg = tag === 'svg' || props.svg;
  const el = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false || key === 'svg') continue;
    if (key === 'class') el.setAttribute('class', value);
    else if (key === 'style') for (const [name, v] of Object.entries(value)) el.style.setProperty(name, v);
    else if (key === 'data') for (const [name, v] of Object.entries(value)) el.dataset[name] = v;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && !svg && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false));
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

/** Points with commas and a real minus sign: 1,000. For a sentence, `inPoints` adds the word. */
export const num = (points) => `${points < 0 ? '−' : ''}${Math.abs(points).toLocaleString('en-IN')}`;
export const inPoints = (points) => `${num(points)} points`;
export const signed = (points) => (points > 0 ? `+${num(points)}` : num(points));

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const colourOf = (team) => `var(--${team.colour})`;
export const hexOf = (team) => getComputedStyle(document.documentElement).getPropertyValue(`--${team.colour}`).trim();

/** The year the party is counting down to. */
export const nextYear = (now) => new Date(now + 200 * 86_400_000).getFullYear();

/** Paper colour for a fare, by its row on the board. */
export const paper = (row) => `var(--paper-${(Math.max(0, row) % 5) + 1})`;

/** Shrinks the text in an element until it fits its box. */
export function fit(el, max, min = 28) {
  let low = min;
  let high = max;
  el.style.fontSize = `${high}px`;
  if (!overflows(el)) return;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    el.style.fontSize = `${middle}px`;
    if (overflows(el)) high = middle;
    else low = middle;
  }
  el.style.fontSize = `${low}px`;
}
const overflows = (el) => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;

/** Makes text smaller until its longest word, or its one line, fits the width it has. */
export function shrink(el, min = 11) {
  el.style.fontSize = '';
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (size > min && el.scrollWidth > el.clientWidth) {
    size -= 1;
    el.style.fontSize = `${size}px`;
  }
}

export function qrSvg({ size, path }, quiet = 2) {
  return h('svg', { viewBox: `${-quiet} ${-quiet} ${size + quiet * 2} ${size + quiet * 2}`, 'shape-rendering': 'crispEdges', role: 'img', 'aria-label': 'QR code' },
    h('path', { svg: true, d: path, fill: '#160c26' }));
}

/** Keeps something in the browser if it can. Private windows may refuse. */
export const keep = {
  get(store, key) {
    try { return window[store].getItem(key); } catch { return null; }
  },
  set(store, key, value) {
    try { window[store].setItem(key, value); } catch { /* It will be asked for again. */ }
  },
};
