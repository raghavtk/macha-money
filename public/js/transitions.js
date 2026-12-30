// How a question arrives on the TV. Every category has its own transition: the
// ticket leaves the board, something takes over the screen, and the question is
// there when it clears. They only move, fade and clip, so they stay smooth.
//
// To add one: write a function below, add its name to TRANSITIONS in
// game/questions.js, and add a sound with the same name in sound.js if you like.

import { h, num, paper } from './dom.js';

const [WIDE, TALL] = [1920, 1080];
const [MIDDLE_X, MIDDLE_Y] = [WIDE / 2, TALL / 2];
const OUT = 'cubic-bezier(.2, .8, .2, 1)';
const IN = 'cubic-bezier(.6, 0, .9, .45)';
const BOTH = 'cubic-bezier(.6, 0, .3, 1)';
const BOUNCE = 'cubic-bezier(.2, 1.5, .4, 1)';

const BY_FORMAT = { sort: 'capsule', script: 'gossip', pair: 'tear', trio: 'metro', review: 'star', word: 'doors' };
const BY_TITLE = [
  [/new year/i, 'rocket'], [/start-?up/i, 'crash'], [/double/i, 'doubles'], [/knowledge/i, 'book'],
  [/maths?\b/i, 'digits'], [/\breels?\b/i, 'feed'], [/\b(monk|rum|drinks?)\b/i, 'rum'],
];
const ANY = ['doors', 'doubles', 'metro', 'digits', 'crash'];

/** A category can name its transition. If it does not, its format or its title decides. */
export const pick = ({ transition, format, title, column }) => (Object.hasOwn(PLAYS, transition ?? '') ? transition : null)
  ?? BY_FORMAT[format] ?? BY_TITLE.find(([words]) => words.test(title))?.[1] ?? ANY[Math.max(0, column) % ANY.length];

/**
 * Plays the transition from the old board to the new question.
 * `stop` skips to the end, so the next thing the host does never has to wait.
 */
export function transition(stage, { scene, board, clue }) {
  const name = pick(clue);
  // One layer over everything, and one under the sign and the teams, where the board was.
  const over = h('div', { class: 'transition over' });
  const under = h('div', { class: 'transition' }, board);
  board.classList.remove('deal');
  board.classList.add('ghost');
  scene.after(under);
  stage.append(over);

  const running = [];
  const move = (el, frames, at, length, easing = OUT, fill = 'both') => {
    running.push(el.animate(frames, { delay: at, duration: length, easing, fill }));
    return el;
  };
  const add = (cls, style = {}, ...inside) => {
    const el = h('div', { class: cls, style }, ...inside);
    over.append(el);
    return el;
  };

  const from = whereItWas(stage, board, clue);
  const kit = {
    add, move, from, clue, scene, board, under,
    price: num(clue.points),
    /** The ticket that was clicked, torn off the board. */
    flyer: () => add('flyer paper', { '--paper': paper(clue.row), left: `${from.x - from.w / 2}px`, top: `${from.y - from.h / 2}px`, width: `${from.w}px`, height: `${from.h}px` }, num(clue.points)),
    /** Moves something from the middle of the screen back to where the ticket was. */
    start: (scale, extra = '') => `translate(${from.x - MIDDLE_X}px, ${from.y - MIDDLE_Y}px) scale(${scale}) ${extra}`,
  };
  const { swap, end, land = true } = PLAYS[name](kit);

  // The board stays until the screen is covered, and only then does the question appear.
  move(scene, [{ opacity: 0 }, { opacity: 0 }], 0, swap, 'linear', 'none');
  move(board, [{ opacity: 1 }, { opacity: 1 }], 0, swap, 'linear', 'none');
  const ticket = scene.querySelector('.ticket');
  if (land && ticket) move(ticket, [{ transform: 'scale(1.09)' }, { transform: 'none' }], swap, end - swap, OUT, 'none');

  const stop = () => {
    clearTimeout(timer);
    running.forEach((animation) => animation.cancel());
    over.remove();
    under.remove();
  };
  const timer = setTimeout(stop, end + 40);
  return { name, stop };
}

/** The middle and the size of the clicked ticket. It leaves a stub behind. */
function whereItWas(stage, board, clue) {
  const slot = board.querySelectorAll('.column')[clue.column]?.children[clue.row];
  if (!slot) return { x: MIDDLE_X, y: MIDDLE_Y, w: 250, h: 100 };
  const [all, one] = [stage.getBoundingClientRect(), slot.getBoundingClientRect()];
  const scale = all.width / WIDE;
  slot.classList.add('gone');
  slot.replaceChildren(h('div', { class: 'stub' }));
  return { x: (one.left + one.width / 2 - all.left) / scale, y: (one.top + one.height / 2 - all.top) / scale, w: one.width / scale, h: one.height / scale };
}

const each = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const svg = (viewBox, ...inside) => h('svg', { viewBox }, ...inside);
const shape = (tag, props) => h(tag, { svg: true, ...props });
const gone = [{ opacity: 1 }, { opacity: 0 }];
const come = [{ opacity: 0 }, { opacity: 1 }];
/** Scattered but the same every time, so nothing lands badly on the night. */
const scatter = (i, spread) => (((i * 0.618034 + 0.31) % 1) - 0.5) * spread;

const starPoints = (radius, x, y) => each(10, (i) => {
  const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
  const r = i % 2 ? radius * 0.46 : radius;
  return [Math.round(x + Math.cos(angle) * r), Math.round(y + Math.sin(angle) * r)];
});
const HEART = 'M50 88C20 64 6 48 6 30 6 15 17 6 29 6c9 0 17 5 21 13C54 11 62 6 71 6c12 0 23 9 23 24 0 18-14 34-44 58z';

const PLAYS = {
  /** Happy New Year: the ticket goes up like a rocket and bursts. */
  rocket({ add, move, flyer, from }) {
    const sky = add('cover night');
    move(sky, come, 60, 300, 'linear');
    move(flyer(), [
      { transform: 'none' },
      { transform: 'translateY(26px) scale(1.08, .86)', offset: 0.24 },
      { transform: `translate(${MIDDLE_X - from.x}px, ${430 - from.y}px) scale(.16) rotate(540deg)`, offset: 0.98 },
      { transform: `translate(${MIDDLE_X - from.x}px, ${430 - from.y}px) scale(0)` },
    ], 0, 460, 'cubic-bezier(.5, 0, .4, 1)');

    const flash = add('ball', { left: `${MIDDLE_X - 1250}px`, top: `${430 - 1250}px`, width: '2500px', height: '2500px', background: '#ffe9a8' });
    move(flash, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], 450, 210, IN);
    const burst = (x, y, size, colours, at) => {
      const rays = each(22, (i) => {
        const angle = (i / 22) * Math.PI * 2;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const reach = i % 2 ? 96 : 74;
        return shape('path', { d: `M${c * 24} ${s * 24}L${c * reach} ${s * reach}`, stroke: colours[i % colours.length], 'stroke-width': 4.5, 'stroke-linecap': 'round' });
      });
      const el = add('spot', { left: `${x - size / 2}px`, top: `${y - size / 2}px`, width: `${size}px`, height: `${size}px` }, svg('-100 -100 200 200', rays));
      move(el, [{ transform: 'scale(0)', opacity: 1 }, { transform: 'scale(1) rotate(8deg)', opacity: 1, offset: 0.6 }, { transform: 'scale(1.08) translateY(4%) rotate(10deg)', opacity: 0 }], at, 640);
    };
    burst(MIDDLE_X, 430, 1500, ['#ff6fb1', '#ff4a3d', '#ffffff'], 450);
    burst(350, 330, 760, ['#4aaeff', '#1f6fd0'], 540);
    burst(1590, 380, 820, ['#3ccb6c', '#0a9a4a'], 600);
    burst(560, 820, 560, ['#b694ff', '#7a4ee0'], 660);
    move(sky, gone, 660, 10, 'linear', 'forwards');
    move(flash, gone, 680, 320, 'linear', 'forwards');
    return { swap: 665, end: 1300 };
  },

  /** Pokémon or Paracetamol: a capsule rolls in, snaps open and spills. The points are the dose. */
  capsule({ add, move, start, price }) {
    const beads = add('cover');
    const left = h('div', { class: 'shell one' }, h('b', {}, price));
    const right = h('div', { class: 'shell two' }, h('b', {}, 'MG'));
    const pill = add('pill', {}, left, right);
    move(pill, [{ transform: start(0.07, 'rotate(-400deg)') }, { transform: 'none' }], 0, 500, 'cubic-bezier(.45, 0, .25, 1)');
    move(left, [{ transform: 'none' }, { transform: 'translateX(36px)', offset: 0.16 }, { transform: 'translateX(-2100px) rotate(-16deg)' }], 610, 440, IN);
    move(right, [{ transform: 'none' }, { transform: 'translateX(-36px)', offset: 0.16 }, { transform: 'translateX(2100px) rotate(16deg)' }], 610, 440, IN);
    const colours = ['#ff6fb1', '#ffc21a', '#3ccb6c', '#4aaeff', '#ffffff', '#ff4a3d'];
    each(30, (i) => {
      const size = 34 + ((i * 17) % 34);
      const bead = h('div', { class: 'ball bead', style: { left: `${MIDDLE_X - size / 2}px`, top: `${MIDDLE_Y - size / 2}px`, width: `${size}px`, height: `${size}px`, background: colours[i % colours.length] } });
      beads.append(bead);
      const x = scatter(i, 1900);
      move(bead, [
        { transform: `translate(${x * 0.06}px, ${scatter(i + 5, 700)}px) scale(0)`, easing: 'cubic-bezier(.1, .7, .4, 1)' },
        { transform: `translate(${x * 0.55}px, ${-160 - ((i * 53) % 330)}px) scale(1)`, offset: 0.42, easing: 'cubic-bezier(.6, 0, .9, .6)' },
        { transform: `translate(${x}px, 640px) scale(1)` },
      ], 800 + (i % 6) * 12, 560, 'linear');
    });
    toFront(beads);
    return { swap: 600, end: 1400 };
  },

  /** Movie Plot as Gossip: one whisper, and then the whole bus is talking. */
  gossip({ add, move, start }) {
    const night = add('cover hush-night');
    move(night, come, 300, 240, 'linear');
    const said = ['Psst!', 'Guess who', 'No way!', 'Shhh!', 'And then?', 'I swear', 'Who told you?', 'Wait, what?', 'Don’t tell', 'Really?', 'Listen', 'Arre!', 'OMG', 'Same girl?', 'Finally!'];
    // Ordered from the middle outwards, the way gossip travels.
    const seats = [[2, 1], [1, 1], [3, 1], [2, 0], [2, 2], [1, 0], [3, 2], [3, 0], [1, 2], [0, 1], [4, 1], [0, 0], [4, 2], [4, 0], [0, 2]];
    seats.forEach(([x, y], i) => {
      const [left, top] = [192 + x * 384 + scatter(i, 70), 180 + y * 360 + scatter(i + 3, 60)];
      const bubble = add('chat', { left: `${left - 202}px`, top: `${top - 145}px`, '--paper': paper(i) }, said[i]);
      const small = i ? `translate(${(MIDDLE_X - left) * 0.3}px, ${(MIDDLE_Y - top) * 0.3}px) scale(0)` : start(0.2);
      move(bubble, [{ transform: small }, { transform: `rotate(${scatter(i, 14)}deg)` }], i ? 150 + i * 27 : 0, i ? 210 : 230, BOUNCE);
      move(bubble, [{ transform: `rotate(${scatter(i, 14)}deg)`, opacity: 1 }, { transform: `translate(${(left - MIDDLE_X) * 0.5}px, ${(top - MIDDLE_Y) * 0.5}px) scale(1.3)`, opacity: 0 }], 830 + i * 16, 220, IN, 'forwards');
    });
    move(night, gone, 820, 260, 'linear', 'forwards');
    return { swap: 780, end: 1300 };
  },

  /** Before and After: the board rips down the middle, and two new halves slam together. */
  tear({ add, move, board, scene, under }) {
    const rip = each(19, (i) => [MIDDLE_X + (i % 2 ? 26 : -26) + scatter(i, 34), i * 60]);
    const line = rip.map(([x, y]) => `${Math.round(x)}px ${y}px`);
    const half = (edge, cls) => {
      const el = h('div', { class: `half ${cls}`, style: { 'clip-path': `polygon(${edge}, ${[...line].reverse().join(', ')})` } }, board.cloneNode(true));
      el.firstElementChild.classList.remove('ghost');
      under.append(el);
      return el;
    };
    const left = half('0 0, 0 1080px', 'left');
    const right = half('1920px 0, 1920px 1080px', 'right');
    const crack = add('cover', {}, svg(`0 0 ${WIDE} ${TALL}`, shape('path', { d: `M${rip.map((p) => p.map(Math.round).join(' ')).join('L')}`, pathLength: 1, class: 'crack' })));
    move(crack.querySelector('path'), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 0, 210, 'cubic-bezier(.5, 0, .8, .6)');
    move(crack, gone, 215, 90, 'linear', 'forwards');
    move(left, [{ transform: 'none' }, { transform: 'translateX(-10px) rotate(-.4deg)', offset: 0.12 }, { transform: 'translate(-1150px, 130px) rotate(-11deg)' }], 200, 430, IN);
    move(right, [{ transform: 'none' }, { transform: 'translateX(10px) rotate(.4deg)', offset: 0.12 }, { transform: 'translate(1150px, 130px) rotate(11deg)' }], 200, 430, IN);

    const papers = [...scene.querySelectorAll('.halves .paper')];
    const slam = (el, side) => move(el, [
      { transform: `translateX(${side * 1500}px) rotate(${side * 14}deg)`, easing: IN },
      { transform: `translateX(${-side * 26}px) rotate(0deg)`, offset: 0.62, easing: OUT },
      { transform: `translateX(${side * 24}px) rotate(${side * 2.4}deg)`, offset: 0.8, easing: 'ease-in-out' },
      { transform: `rotate(${side * 1.3}deg)` },
    ], 370, 560, 'linear', 'backwards');
    if (papers.length === 2) papers.forEach((el, i) => slam(el, i ? 1 : -1));
    else move(scene.querySelector('.ticket'), [{ transform: 'translateY(-900px) rotate(-5deg)' }, { transform: 'none' }], 370, 420, BOUNCE, 'backwards');
    move(scene, [{ transform: 'none' }, { transform: 'translate(0, 14px)', offset: 0.25 }, { transform: 'translate(0, -8px)', offset: 0.6 }, { transform: 'none' }], 715, 200, 'ease-out', 'none');
    return { swap: 1, end: 960, land: false };
  },

  /** Common Bonds: three metro lines meet at one station, and a train rushes through. */
  metro({ add, move, start, price }) {
    const map = add('cover', {}, svg(`0 0 ${WIDE} ${TALL}`,
      [['M-80 150H480L900 540H960', '#c4161c'], ['M2000 540H960', '#1f6fd0'], ['M-80 930H480L900 540H960', '#0a7443']].map(([d, colour]) => [
        shape('path', { d, pathLength: 1, class: 'track', stroke: '#ffeccb', 'stroke-width': 74 }), shape('path', { d, pathLength: 1, class: 'track', stroke: colour, 'stroke-width': 50 })])));
    map.querySelectorAll('path').forEach((path, i) => move(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], (i >> 1) * 45, 360, BOTH));
    const hub = add('hub-sign', {}, price);
    move(hub, [{ transform: start(0.3) }, { transform: 'scale(1.18)', offset: 0.8 }, { transform: 'none' }], 120, 360, BOTH);
    const train = add('train', {}, each(6, (i) => h('div', { class: 'window', style: { left: `${70 + i * 590}px` } },
      each(3, (n) => h('i', { style: { left: `${40 + n * 145 + scatter(i * 3 + n, 44)}px`, '--up': `${scatter(i + n * 2, 60)}px` } })))));
    move(train, [{ transform: 'translateX(-3600px)' }, { transform: 'translateX(1980px)' }], 500, 640, 'linear');
    move(map, gone, 815, 10, 'linear', 'forwards');
    move(hub, gone, 815, 10, 'linear', 'forwards');
    return { swap: 820, end: 1240 };
  },

  /** Startups: up and to the right, and then the funding runs out. */
  crash({ add, move, flyer, from }) {
    const heights = [0.09, 0.12, 0.11, 0.16, 0.22, 0.3, 0.41, 0.56, 0.74, 0.92];
    const bars = heights.map((height, i) => {
      const bar = add('bar', { left: `${i * 192}px` }, h('i'));
      const at = `translateY(${(1 - height) * TALL}px)`;
      move(bar, [{ transform: 'translateY(1090px)', easing: OUT }, { transform: at, offset: 0.6, easing: 'linear' }, { transform: at, offset: 0.76, easing: IN }, { transform: 'none' }], i * 22, 640 - i * 22, 'linear');
      return bar;
    });
    const line = heights.map((height, i) => `${i * 192 + 96} ${Math.round((1 - height) * TALL - 60)}`);
    const graph = add('cover', {}, svg(`0 0 ${WIDE} ${TALL}`, shape('path', { d: `M${line.join('L')}`, pathLength: 1, class: 'graph' })));
    move(graph.querySelector('path'), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 60, 380, BOTH);
    move(graph, gone, 520, 90, 'linear', 'forwards');
    const top = `translate(${1690 - from.x}px, ${130 - from.y}px)`;
    move(flyer(), [
      { transform: 'none', easing: BOTH },
      { transform: `${top} rotate(8deg) scale(1.1)`, offset: 0.42, easing: 'linear' },
      { transform: `${top} rotate(8deg) scale(1.1)`, offset: 0.6, easing: IN },
      { transform: `translate(${1540 - from.x}px, ${1240 - from.y}px) rotate(-160deg)` },
    ], 0, 1100, 'linear');
    bars.forEach((bar, i) => {
      move(bar.firstElementChild, come, 640, 50, 'linear');
      const late = (9 - i) * 26;
      move(bar, [{ transform: 'none' }, { transform: `translateY(1240px) rotate(${scatter(i, 22)}deg)` }], 720 + late, 380, IN, 'forwards');
    });
    return { swap: 690, end: 1360 };
  },

  /** Double Letter Digraph: one ticket becomes two, then four, until there is no room left. */
  doubles({ add, move, from, clue, price }) {
    const [cols, rows] = [Math.min(7, Math.floor(from.x / 240)), Math.min(7, Math.floor(from.y / 135))];
    // Each step copies the whole block into the space beside it, or above or below it.
    const steps = [[1, 0], [0, 1], [2, 0], [0, 2], [4, 0], [0, 4]];
    each(64, (i) => {
      const used = steps.filter((_, bit) => i & (1 << bit));
      const last = 31 - Math.clz32(i);
      const [x, y] = used.reduce(([a, b], [dx, dy]) => [a ^ dx, b ^ dy], [cols, rows]);
      const tile = add('tile paper', { left: `${x * 240}px`, top: `${y * 135}px`, '--paper': paper(clue.row + (used.length % 2)) }, price);
      if (i) {
        const [dx, dy] = steps[last];
        tile.style.zIndex = 9 - last;
        move(tile, [{ transform: `translate(${((x ^ dx) - x) * 240}px, ${((y ^ dy) - y) * 135}px)`, opacity: 0 }, { transform: `translate(${((x ^ dx) - x) * 240}px, ${((y ^ dy) - y) * 135}px)`, opacity: 1, offset: 0.01 }, { transform: 'none', opacity: 1 }], 60 + last * 88, 120, OUT);
      }
      const far = Math.hypot(x - 3.5, (y - 3.5) * 0.7);
      move(tile, [{ transform: 'none' }, { transform: `rotate(${scatter(i, 90)}deg) scale(0)` }], 650 + far * 58, 230, IN, 'forwards');
    });
    return { swap: 630, end: 1190 };
  },

  /** General Knowledge: a very serious book is opened. It gives nothing away. */
  book({ add, move, start, clue, price }) {
    const cover = h('div', { class: 'cover-board' }, h('div', { class: 'spine' }), h('div', { class: 'gilt' }, h('h2', {}, clue.title), h('hr'), h('p', {}, `Volume ${price}`)));
    const book = add('book', {}, cover);
    move(book, [{ transform: start(0.1, 'rotate(24deg)') }, { transform: 'scale(1.12) rotate(-2deg)', offset: 0.72 }, { transform: 'none' }], 0, 400, 'cubic-bezier(.5, 0, .8, .5)');
    move(book, [{ transform: 'none' }, { transform: 'translateY(16px)', offset: 0.2 }, { transform: 'translateY(-7px)', offset: 0.55 }, { transform: 'none' }], 400, 170, 'ease-out', 'forwards');
    move(cover, [{ transform: 'none' }, { transform: 'rotateY(-97deg)' }], 860, 480, 'cubic-bezier(.6, 0, .5, 1)');
    return { swap: 480, end: 1360, land: false };
  },

  /** Quick Maths: the numbers roll like a fare meter that has lost its mind. */
  digits({ add, move }) {
    const signs = '7+3×9−4÷81=6×25+0−3÷7×4=9+18−26×5';
    each(8, (i) => {
      const strip = add(`reel ${i % 2 ? 'dark' : ''}`, { left: `${i * 240}px` }, each(12, (n) => h('span', {}, signs[(i * 7 + n * 3) % signs.length])));
      const path = [{ transform: 'translateY(1085px)' }, { transform: 'translateY(-3245px)' }];
      move(strip, i % 2 ? path.reverse() : path, ((i * 5) % 8) * 7, 1030, 'cubic-bezier(.3, .1, .7, .9)');
    });
    return { swap: 540, end: 1100 };
  },

  /** One Star: five stars line up. Four of them do not make it. */
  star({ add, move, start }) {
    const night = add('cover night');
    move(night, come, 0, 200, 'linear');
    const outline = () => svg('0 0 300 300', shape('polygon', { points: starPoints(140, 150, 158).join(' '), class: 'empty-star' }));
    const stars = each(5, (i) => {
      const star = add('spot', { left: `${130 + i * 340}px`, top: '390px', width: '300px', height: '300px' }, outline());
      move(star, [{ transform: 'scale(0) rotate(-90deg)' }, { transform: 'none' }], 90 + i * 45, 230, BOUNCE);
      return star;
    });
    const gold = add('spot', { left: '810px', top: '390px', width: '300px', height: '300px' }, svg('0 0 300 300', shape('polygon', { points: starPoints(140, 150, 158).join(' '), class: 'gold-star' })));
    const first = 'translateX(-680px)';
    move(gold, [
      { transform: `${start(1)} scale(0)`, easing: OUT }, { transform: `${first} translateY(-90px) scale(1.9) rotate(-30deg)`, offset: 0.4, easing: IN }, { transform: `${first} scale(.94)`, offset: 0.52, easing: OUT },
      { transform: first, offset: 0.72, easing: BOTH }, { transform: 'rotate(360deg)' },
    ], 160, 640, 'linear');
    stars.slice(1).forEach((star, i) => move(star, [
      { transform: 'none' }, { transform: `rotate(${i % 2 ? 16 : -16}deg) translateY(-14px)`, offset: 0.25 }, { transform: `translateY(900px) rotate(${i % 2 ? 140 : -140}deg)` },
    ], 440 + i * 45, 400, 'cubic-bezier(.45, 0, .8, .6)', 'forwards'));
    const flood = add('cover flood');
    const star = (radius) => `polygon(${starPoints(radius, MIDDLE_X, 548).map((p) => `${p[0]}px ${p[1]}px`).join(', ')})`;
    move(flood, [{ clipPath: star(0) }, { clipPath: star(0), offset: 0.02 }, { clipPath: star(130), offset: 0.03 }, { clipPath: star(3000) }], 780, 200, IN);
    move(night, gone, 985, 10, 'linear', 'forwards');
    [gold, stars[0]].forEach((el) => move(el, gone, 975, 10, 'linear', 'forwards'));
    // The last star falls off as well.
    move(flood, [{ transform: 'none' }, { transform: 'translateY(-24px)', offset: 0.18 }, { transform: 'translateY(1130px) rotate(5deg)' }], 995, 320, 'cubic-bezier(.5, 0, .8, .6)', 'forwards');
    return { swap: 990, end: 1330 };
  },

  /** Reel Lingo: just one more reel, then one more, and then it is the question. */
  feed({ add, move, board, scene }) {
    const icon = (d) => svg('0 0 100 100', shape('path', { d }));
    const side = () => h('div', { class: 'side' }, icon(HEART), icon('M8 12h84v56H46L24 90V68H8z'), icon('M6 46L94 8 62 92 46 58z'));
    const looks = [['#ff6fb1', '#7a2bd0'], ['#ffc21a', '#e0451c'], ['#38d0c4', '#1f4fd0']];
    const screens = looks.map(([a, b], i) => h('div', { class: 'post', style: { background: `linear-gradient(160deg, ${a}, ${b})`, top: `${i * TALL}px` } },
      h('div', { class: 'big' }, icon(i === 1 ? HEART : 'M24 10L90 50 24 90z')), side(), h('div', { class: 'caption-bars' }, h('i'), h('i'))));
    const strip = add('strip', {}, screens);
    const [at, gap, length] = [40, 235, 235];
    const up = (y) => ({ transform: `translateY(${y * TALL}px)` });
    each(4, (i) => move(strip, [up(1 - i), up(-i)], at + i * gap, length, i === 3 ? BOTH : OUT, i ? 'forwards' : 'both'));
    move(board, [up(0), up(-1)], at, length);
    move(screens[1].firstElementChild, [{ transform: 'scale(.2) rotate(-20deg)' }, { transform: 'scale(1.25) rotate(8deg)', offset: 0.6 }, { transform: 'none' }], at + gap + 20, 250, OUT);
    move(scene, [{ transform: 'translateY(1080px)', easing: BOTH }, { transform: 'none', offset: 0.6, easing: 'ease-out' }, { transform: 'translateY(-26px)', offset: 0.76, easing: 'ease-in-out' }, { transform: 'none' }], at + 3 * gap, length / 0.6, 'linear', 'backwards');
    return { swap: at + 3 * gap, end: at + 3 * gap + 400, land: false };
  },

  /** Multilingual Hello Bye: the bus doors close on you, somebody waves, and they open again. */
  doors({ add, move, price }) {
    const hand = () => svg('0 0 200 260', shape('path', { class: 'hand', d: 'M58 250V178L22 132c-8-12 8-26 20-16l24 24V44c0-18 26-18 26 0v66h6V26c0-18 26-18 26 0v84h6V38c0-18 26-18 26 0v78h6V66c0-17 24-17 24 0v104c0 34-14 54-28 66v14z' }));
    const side = (cls) => {
      const el = add(`door ${cls}`, {}, each(2, (i) => h('div', { class: 'leaf' }, h('div', { class: 'glass' }, i === (cls === 'left' ? 1 : 0) && hand()), h('b', {}, price))));
      const away = cls === 'left' ? -1 : 1;
      move(el, [{ transform: `translateX(${away * 970}px)` }, { transform: 'none', offset: 0.7 }, { transform: `translateX(${away * 22}px)`, offset: 0.84 }, { transform: 'none' }], 0, 400, 'cubic-bezier(.5, 0, .7, .7)');
      const wave = [-16, 20, -16, 20, -8].map((turn) => ({ transform: `rotate(${turn * -away}deg)` }));
      move(el.querySelector('.hand').parentElement, wave, 280, 560, 'ease-in-out');
      move(el, [{ transform: 'none' }, { transform: `translateX(${away * 970}px)` }], 850, 400, BOTH, 'forwards');
    };
    side('left');
    side('right');
    return { swap: 450, end: 1270 };
  },

  /** Old Monk: a large one. It fills the screen, and somebody finishes it. */
  rum({ add, move, from }) {
    const stream = add('stream', { left: `${from.x - 45}px` });
    move(stream, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 0, 170, IN);
    const wave = (cls, high) => add(`liquid ${cls}`, {}, svg('0 0 2800 1500', shape('path', { d: `M0 70${each(7, (i) => `q100 ${i % 2 ? high : -high} 200 0t200 0`).join('')}V1500H0z` })));
    const slosh = (el, side, early) => move(el, [
      { transform: `translate(${side * 260}px, 1090px)`, easing: 'cubic-bezier(.4, 0, .6, 1)' },
      { transform: `translate(${-side * 120}px, -190px)`, offset: 0.46, easing: 'ease-in-out' },
      { transform: `translate(${-side * 170}px, -190px)`, offset: 0.56, easing: 'cubic-bezier(.5, 0, .8, .6)' },
      { transform: `translate(${side * 200}px, 1110px)` },
    ], 90 + early, 1130, 'linear');
    slosh(wave('back', 54), -1, 0);
    const front = slosh(wave('front', 40), 1, 40);
    each(4, (i) => {
      const cube = h('div', { class: 'ice', style: { left: `${620 + i * 430}px`, top: `${20 + (i % 2) * 90}px` } });
      front.append(cube);
      move(cube, [-14, 12, -8, 16].map((turn) => ({ transform: `rotate(${turn * (i % 2 ? -1 : 1)}deg)` })), 90, 1130, 'ease-in-out');
    });
    each(14, (i) => {
      const size = 16 + ((i * 13) % 30);
      const bubble = h('div', { class: 'ball fizz', style: { left: `${440 + i * 140}px`, top: `${700 + scatter(i, 700)}px`, width: `${size}px`, height: `${size}px` } });
      front.append(bubble);
      move(bubble, [{ transform: 'translateY(300px)' }, { transform: 'translateY(-420px)' }], 200, 900, 'linear');
    });
    move(stream, [{ transform: 'none' }, { transform: 'translateY(1090px)' }], 420, 190, IN, 'forwards');
    return { swap: 670, end: 1290 };
  },
};

/** Puts something in front of everything added before it. */
const toFront = (el) => el.parentElement.append(el);
