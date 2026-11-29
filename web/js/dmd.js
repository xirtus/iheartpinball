// The dot-matrix display: a 128 x 32 buffer of 16 shades, coloured by a palette that
// changes with the scene. The scene system follows Graveyard Pinball's director (attract
// loop, game screen, cards, the spelled word, bonus, the jackpot reels, game over with
// initials, and the mini games), drawn with this table's own art.
import { LIPS_UPPER, LIPS_LOWER } from './art.js';

export const W = 128, H = 32;
const FONT = '"Avenir Next", "Futura", "Helvetica Neue", sans-serif';
const fmt = n => Math.max(0, Math.round(n)).toLocaleString('en-US');
const clamp01 = x => Math.max(0, Math.min(1, x));
const outCubic = x => 1 - Math.pow(1 - clamp01(x), 3);
const outBack = x => { const c = 1.70158, t = clamp01(x) - 1; return 1 + (c + 1) * t * t * t + c * t * t; };

// Four-stop ramps, dark to light (his palette idea, our colours).
const PALETTES = {
  rose: [[24, 4, 8], [120, 30, 50], [255, 120, 140], [255, 220, 225]],
  gold: [[22, 12, 3], [130, 80, 20], [255, 180, 110], [255, 240, 215]],
  cyan: [[2, 10, 16], [12, 70, 110], [60, 190, 255], [200, 240, 255]],
  violet: [[12, 4, 22], [80, 40, 140], [190, 110, 255], [235, 210, 255]],
  green: [[3, 14, 6], [20, 100, 50], [90, 230, 140], [210, 255, 225]],
  red: [[26, 3, 3], [130, 16, 12], [255, 60, 50], [255, 180, 160]],
  blush: [[26, 8, 10], [150, 70, 70], [255, 170, 150], [255, 236, 225]],
};
const STOPS = [0, 4, 9, 15];
function ramp(name) {
  const p = PALETTES[name] || PALETTES.blush, out = [];
  for (let i = 0; i < 16; i++) {
    let k = 0; while (k < 2 && i > STOPS[k + 1]) k++;
    const f = (i - STOPS[k]) / (STOPS[k + 1] - STOPS[k]);
    out.push([0, 1, 2].map(c => p[k][c] + (p[k + 1][c] - p[k][c]) * f));
  }
  return out;
}

// ---- a 3 x 5 font for small text ----
const F3 = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', ' ': '000000000000000', '.': '000000000000010', ',': '000000000010100', ':': '000010000010000',
  '!': '010010010000010', '?': '110001010000010', '-': '000000111000000', '+': '000010111010000', '/': '001001010100100',
  '<': '001010100010001', '>': '100010001010100', '_': '000000000000111', "'": '010010000000000', '*': '000101010101000',
  '=': '000111000111000', '#': '101111101111101', '%': '101001010100101', '&': '010101010101011', '(': '010100100100010',
  ')': '010001001001010',
};
const smallWidth = s => s.length * 4 - 1;

// ---- tiny icons (9 x 9 or so), drawn here ----
const ICONS = {
  heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
  heart2: ['.##.##.', '#..#..#', '#.....#', '.#...#.', '..#.#..', '...#...'],
  lips: ['..##.##..', '.#######.', '#########', '.#.....#.', '..#####..', '...###...'],
  rose: ['..###..', '.#.#.#.', '#.###.#', '.#####.', '..###..', '...#...', '.#.#...', '...#...'],
  crown: ['#..#..#', '##.#.##', '#######', '#######'],
  shield: ['#######', '#######', '#######', '.#####.', '..###..', '...#...'],
  key: ['.###....', '#...####', '#...#.#.', '.###....'],
  lock: ['..###..', '.#...#.', '.#...#.', '#######', '###.###', '#######'],
  ball: ['.###.', '#####', '##.##', '#####', '.###.'],
  dove: ['#.....#', '##...##', '.#####.', '...#.#.'],
  dove2: ['...#.#.', '.#####.', '##...##', '#.....#'],
  cherry: ['....##', '...#..', '..#.#.', '##..##', '##..##'],
  star: ['...#...', '..###..', '#######', '.#####.', '.##.##.', '#.....#'],
  candle: ['...#...', '..###..', '...#...', '.#####.', '.#####.', '.#####.', '.#####.'],
  broken: ['.##.##.', '###.###', '##.####', '.#.###.', '..#.#..', '...#...'],
  arrow: ['......#', '#....#.', '.#..#..', '..##...', '..##...', '.#..#..'],
};

function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
export function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

/** The pixel buffer with drawing helpers the scenes use. */
class Buf {
  constructor() {
    this.px = new Uint8Array(W * H);
    this.cv = document.createElement('canvas'); this.cv.width = W; this.cv.height = H;
    this.cx = this.cv.getContext('2d', { willReadFrequently: true });
    this.cache = new Map();
  }
  clear() { this.px.fill(0); }
  set(x, y, v) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x; if (v > this.px[i] || v === 0) this.px[i] = v; }
  put(x, y, v) { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) this.px[y * W + x] = v; }
  rect(x, y, w, h, v) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.put(x + i, y + j, v); }
  frame(x, y, w, h, v) { for (let i = 0; i < w; i++) { this.put(x + i, y, v); this.put(x + i, y + h - 1, v); } for (let j = 0; j < h; j++) { this.put(x, y + j, v); this.put(x + w - 1, y + j, v); } }
  scale(k) { for (let i = 0; i < this.px.length; i++) this.px[i] = Math.round(this.px[i] * clamp01(k)); }
  text(x, y, s, v, outline = false) {
    s = String(s).toUpperCase();
    for (let n = 0; n < s.length; n++) {
      const g = F3[s[n]] || F3[' '];
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') {
        if (outline) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.put(x + n * 4 + i + dx, y + j + dy, 0);
      }
      for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) if (g[j * 3 + i] === '1') this.put(x + n * 4 + i, y + j, v);
    }
  }
  textC(cx, y, s, v, outline) { this.text(Math.round(cx - smallWidth(String(s)) / 2), y, s, v, outline); }
  textR(rx, y, s, v) { this.text(rx - smallWidth(String(s)), y, s, v); }
  /** Large text rasterised from the system font at `size` pixels, centred on (cx, cy). */
  big(size, s, cx, cy, v, opts = {}) {
    const m = this.glyphs(size, s);
    const x0 = opts.align === 'l' ? Math.round(cx) : Math.round(cx - m.w / 2), y0 = Math.round(cy - m.h / 2);
    if (opts.outline) for (const [x, y] of m.pts) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) this.put(x0 + x + dx, y0 + y + dy, 0);
    for (const [x, y, a] of m.pts) this.put(x0 + x, y0 + y, Math.max(1, Math.round(v * a)));
    return m.w;
  }
  bigWidth(size, s) { return this.glyphs(size, s).w; }
  fit(s, maxW, sizes = [12, 14, 18, 22, 26]) { let best = sizes[0]; for (const z of sizes) if (this.bigWidth(z, s) <= maxW) best = z; return best; }
  glyphs(size, s) {
    const key = size + '|' + s;
    let m = this.cache.get(key);
    if (m) return m;
    const c = this.cx; c.clearRect(0, 0, W, H);
    c.font = `600 ${size}px ${FONT}`; c.textBaseline = 'middle'; c.fillStyle = '#fff';
    const tw = Math.ceil(c.measureText(s).width);
    const cv = document.createElement('canvas'); cv.width = Math.max(1, tw + 2); cv.height = size + 4;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.font = c.font; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText(s, 1, cv.height / 2 + 1);
    const d = g.getImageData(0, 0, cv.width, cv.height).data, pts = [];
    let minY = 99, maxY = 0;
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const a = d[(y * cv.width + x) * 4 + 3] / 255;
      if (a > 0.32) { pts.push([x, y, a > 0.7 ? 1 : 0.6]); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    }
    for (const p of pts) p[1] -= minY;
    m = { pts, w: cv.width, h: Math.max(1, maxY - minY + 1) };
    if (this.cache.size > 300) this.cache.clear();
    this.cache.set(key, m);
    return m;
  }
  icon(name, x, y, v) {
    const ic = ICONS[name]; if (!ic) return;
    ic.forEach((row, j) => { for (let i = 0; i < row.length; i++) if (row[i] === '#') this.put(x + i, y + j, v); });
  }
  iconC(name, cx, cy, v) { const ic = ICONS[name]; if (!ic) return; this.icon(name, Math.round(cx - ic[0].length / 2), Math.round(cy - ic.length / 2), v); }
  lips(cx, cy, w, v) {
    const c = this.cx; c.clearRect(0, 0, W, H);
    const s = w / 268; c.save(); c.translate(cx - 134 * s, cy - 80 * s); c.scale(s, s); c.fillStyle = '#fff';
    c.fill(new Path2D(LIPS_UPPER)); c.fill(new Path2D(LIPS_LOWER)); c.restore();
    const d = c.getImageData(0, 0, W, H).data;
    for (let i = 0; i < W * H; i++) { const a = d[i * 4 + 3] / 255; if (a > 0.3) this.put(i % W, (i / W) | 0, Math.round(v * (a > 0.7 ? 1 : 0.6))); }
  }
}

// ---- effects ----
function sparkle(b, st, dt, { rate = 30, life = 0.5, lv = 15, region = [0, 0, W, H], rnd = Math.random } = {}) {
  st.list ||= []; st.acc = (st.acc || 0) + rate * dt;
  while (st.acc >= 1) { st.acc -= 1; st.list.push({ x: region[0] + rnd() * region[2], y: region[1] + rnd() * region[3], t: 0 }); }
  st.list = st.list.filter(p => (p.t += dt) < life);
  for (const p of st.list) {
    const k = 1 - p.t / life, v = Math.round(lv * k);
    b.set(p.x, p.y, v);
    if (k > 0.5) { b.set(p.x - 1, p.y, v >> 1); b.set(p.x + 1, p.y, v >> 1); b.set(p.x, p.y - 1, v >> 1); b.set(p.x, p.y + 1, v >> 1); }
  }
}
function plasma(b, t, lo = 0, hi = 5, sc = 1.2) {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = Math.sin(x * 0.11 * sc + t * 1.3) + Math.sin(y * 0.33 * sc - t * 1.7) + Math.sin((x + y) * 0.07 * sc + t * 0.8) + Math.sin(Math.hypot(x - 64, (y - 16) * 2) * 0.12 * sc - t * 2);
    b.put(x, y, Math.round(lo + (a + 4) / 8 * (hi - lo)));
  }
}
class Heat {
  constructor(seed) { this.h = new Float32Array(W * (H + 2)); this.r = rng(seed); }
  step(k) {
    const h = this.h;
    for (let x = 0; x < W; x++) h[(H + 1) * W + x] = this.r() * k;
    for (let y = 0; y <= H; y++) for (let x = 0; x < W; x++) {
      const s = (h[(y + 1) * W + x] + h[(y + 1) * W + ((x + 1) % W)] + h[(y + 1) * W + ((x + W - 1) % W)] + h[Math.min(H + 1, y + 2) * W + x]) / 4.12;
      h[y * W + x] = s;
    }
  }
  draw(b, lv, k) { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = Math.round(Math.min(1, this.h[y * W + x] * 1.25) * lv * k); if (v > 0) b.set(x, y, v); } }
}
function glitch(b, rnd, p = 0.25, amt = 6) {
  const src = b.px.slice();
  for (let y = 0; y < H; y++) { if (rnd() > p) continue; const o = Math.round((rnd() - 0.5) * 2 * amt); for (let x = 0; x < W; x++) b.px[y * W + x] = src[y * W + (((x - o) % W) + W) % W]; }
}

// ---- cards ----
export const CARDS = {
  extra_ball: { title: 'EXTRA BALL', subtitle: 'SHOOT AGAIN', icon: 'ball', palette: 'green', effect: 'sparkle' },
  ball_save: { title: 'BALL SAVED', subtitle: 'SHOOT AGAIN', icon: 'shield', palette: 'cyan' },
  reborn: { title: 'REBORN', subtitle: 'KISS OF LIFE', icon: 'heart', palette: 'green', effect: 'sparkle', duration: 1.8 },
  multiball: { title: 'MULTIBALL', subtitle: 'FORK BOMB', icon: 'lips', palette: 'violet', effect: 'plasma', duration: 3 },
  bank: { title: 'ROSES PICKED', subtitle: 'BONUS ADVANCED', icon: 'rose', palette: 'gold', effect: 'sparkle' },
  slings: { title: 'HEARTBEAT', subtitle: '', icon: 'heart', palette: 'gold', effect: 'sparkle', duration: 1.2 },
  outlane_save: { title: 'OUTLANE SAVE', subtitle: 'BACK IN PLAY', icon: 'shield', palette: 'cyan', effect: 'sparkle', duration: 1.4 },
  guard: { title: 'GUARDIAN', subtitle: 'DRAIN BLOCKED', icon: 'shield', palette: 'cyan', effect: 'sparkle', duration: 1.8 },
  cupid: { title: 'CUPID', subtitle: 'ARROW IN FLIGHT', icon: 'arrow', palette: 'violet', effect: 'plasma', duration: 2.8 },
  drain: { title: 'SEGFAULT', subtitle: 'CORE DUMPED', icon: 'broken', palette: 'red', duration: 1.5 },
  bonus_end: { title: 'BONUS', subtitle: '', icon: 'rose', palette: 'gold', effect: 'sparkle', duration: 1.9 },
  jackpot_lit: { title: 'JACKPOT LIT', subtitle: 'SHOOT ROOT SHELL', icon: 'crown', palette: 'gold', effect: 'sparkle', duration: 2.6 },
  lock: { title: 'BALL LOCKED', subtitle: '', icon: 'lock', palette: 'violet', effect: 'sparkle', duration: 1.8 },
  portal: { title: 'ROOT SHELL', subtitle: 'ACCESS GRANTED', icon: 'rose', palette: 'green', effect: 'plasma', duration: 2.4 },
  portal_boost: { title: 'ROSES 2X', subtitle: '10 SECONDS', icon: 'rose', palette: 'cyan', effect: 'sparkle', duration: 2.2 },
  valentine: { title: 'VALENTINE', subtitle: 'BE MINE TONIGHT', icon: 'heart', palette: 'violet', effect: 'sparkle', duration: 3 },
  launch: { title: 'LAUNCH', subtitle: 'CANDLES LIT', icon: 'candle', palette: 'gold', duration: 1.6 },
  extra_window: { title: 'FORK AGAIN', subtitle: 'ONE MORE LOOP', icon: 'dove', palette: 'violet', effect: 'plasma', duration: 2.2 },
  extra_used: { title: 'SHOOT AGAIN', subtitle: 'EXTRA BALL USED', icon: 'ball', palette: 'green', duration: 1.8 },
};

const ATTRACT = [{ id: 'title', dur: 4.4, pal: 'blush' }, { id: 'press', dur: 2.4, pal: 'blush' }, { id: 'jackpot', dur: 3.2, pal: 'gold' }, { id: 'scores', dur: 6.6, pal: 'gold' }, { id: 'stats', dur: 3.2, pal: 'cyan' }];
const ATTRACT_LEN = ATTRACT.reduce((a, s) => a + s.dur, 0);
const WORD = 'SEXOSKISS';
export const JR = { reelStops: [1, 1.6, 2.4], win: 2.4, count: 3.6, lockStart: 4.4, lockEnd: 8, total: 10.2 };
const REEL_ICONS = ['heart', 'rose', 'lips', 'crown', 'cherry', 'dove', 'star'];

/** High scores and simple stats, kept in the browser. */
export class Storage {
  constructor(key = 'kiss-pinball') { this.key = key; try { this.d = JSON.parse(localStorage.getItem(key) || '{}'); } catch { this.d = {}; } this.d.scores ||= []; this.d.games ||= 0; this.d.balls ||= 0; }
  save() { try { localStorage.setItem(this.key, JSON.stringify(this.d)); } catch {} }
  highScores() { return this.d.scores; }
  qualifies(s) { return s > 0 && (this.d.scores.length < 6 || s > this.d.scores[this.d.scores.length - 1].score); }
  addHighScore(name, score) { const l = this.d.scores; l.push({ name, score }); l.sort((a, b) => b.score - a.score); l.length = Math.min(l.length, 6); this.save(); return l.findIndex(e => e.name === name && e.score === score); }
  best() { return this.d.scores[0]?.score ?? 0; }
}

function highScoreList(b, list, t, hi = -1) {
  const per = 2, pages = Math.max(1, Math.ceil(Math.min(6, list.length) / per));
  const page = ((hi >= 0 ? Math.floor(hi / per) : 0) + Math.floor(t / 2.2)) % pages;
  list.slice(page * per, page * per + per).forEach((e, i) => {
    const k = page * per + i, y = 13 + i * 10, v = hi === k ? (Math.floor(t * 4) % 2 ? 15 : 7) : 15;
    b.text(4, y, `${k + 1}`, 9); b.text(16, y, e.name, v); b.textR(124, y, fmt(e.score), v);
  });
  if (!list.length) b.textC(64, 18, 'BE THE FIRST', 9);
}

export class Dmd {
  constructor(scale = 8, storage = new Storage()) {
    this.buf = new Buf();
    this.canvas = document.createElement('canvas'); this.canvas.width = W * scale; this.canvas.height = H * scale;
    this.g = this.canvas.getContext('2d'); this.scale = scale;
    this.storage = storage;
    this.mode = 'attract'; this.t = 0; this.modeT = 0;
    this.overlays = []; this.R = {};
    this.state = { score: 0, displayScore: 0, ball: 1, multiplier: 1, modes: [], ballSave: false, extraBalls: 0, pot: 500000 };
    this.pal = ramp('blush'); this.palFrom = this.pal; this.palTo = this.pal; this.palT = 1; this.palName = 'blush';
    this.rnd = rng(1234);
    this.touch = false;
    this.dot = this.makeDot();
    this.listeners = { scene: () => {} };
  }
  makeDot() {
    const s = this.scale, c = document.createElement('canvas'); c.width = c.height = s;
    const g = c.getContext('2d'); const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s * 0.46);
    r.addColorStop(0, '#fff'); r.addColorStop(0.65, 'rgba(255,255,255,0.9)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s); return c;
  }
  setState(p) { Object.assign(this.state, p); }
  setMode(m) { this.mode = m; this.modeT = 0; this.R = {}; if (m === 'attract') this.overlays = []; }
  /** Push an overlay scene: card, spell, bonus, jackpot, minigame. */
  push(kind, params = {}, key = null) {
    if (key) this.overlays = this.overlays.filter(o => o.key !== key);
    const pri = { card: 5, bonus: 5, spell: 6, jackpot: 9, minigame: 11 }[kind] ?? 5;
    const o = { kind, p: params, key, t: 0, R: {}, pri };
    // only the strongest few wait their turn
    this.overlays.push(o);
    this.overlays.sort((a, b) => b.pri - a.pri);
    if (this.overlays.length > 5) this.overlays.length = 5;
    this.listeners.scene({ kind, params });
    return o;
  }
  card(id, extra = {}) { const c = { ...(CARDS[id] || { title: id.toUpperCase() }), ...extra }; return this.push('card', c, 'card'); }
  clearOverlays() { this.overlays = []; }
  input(key) {
    if (this.mode === 'gameover') this.gameoverInput(key);
  }

  update(dt) {
    this.t += dt; this.modeT += dt;
    const s = this.state;
    s.displayScore += (s.score - s.displayScore) * Math.min(1, dt * 10);
    if (Math.abs(s.score - s.displayScore) < 1) s.displayScore = s.score;
    const b = this.buf; b.clear();
    let pal = 'blush';
    const top = this.overlays[0];
    if (top) {
      top.t += dt;
      pal = this.drawOverlay(top, dt);
      const dur = this.duration(top);
      if (top.t >= dur) this.overlays.shift();
    } else {
      pal = this.drawBase(dt);
    }
    if (pal !== this.palName) { this.palName = pal; this.palFrom = this.pal.map(c => c.slice()); this.palTo = ramp(pal); this.palT = 0; }
    if (this.palT < 1) { this.palT = Math.min(1, this.palT + dt / 0.35); this.pal = this.palFrom.map((c, i) => c.map((v, k) => v + (this.palTo[i][k] - v) * this.palT)); }
    this.render();
  }

  duration(o) {
    const p = o.p;
    if (o.kind === 'minigame') return p.run.done ? 0 : Infinity;
    if (o.kind === 'jackpot') return p.duration ?? JR.total;
    if (o.kind === 'spell') return p.duration ?? 2.4;
    if (o.kind === 'bonus') return p.duration ?? 2;
    return p.duration ?? 2.2;
  }

  // ---------------------------------------------------------------- base screens
  drawBase(dt) {
    if (this.mode === 'game') return this.drawGame();
    if (this.mode === 'gameover') return this.drawGameover(dt);
    return this.drawAttract();
  }
  drawAttract() {
    const b = this.buf, s = this.state;
    let e = this.t % ATTRACT_LEN, sc = ATTRACT[0];
    for (const a of ATTRACT) { if (e < a.dur) { sc = a; break; } e -= a.dur; }
    const r = e;
    if (sc.id === 'title') {
      b.big(b.fit('K I S S', 118, [18, 22, 26]), 'K I S S', 64, 11, 15);
      b.textC(64, 24, 'SEXOS PINBALL', 11);
      const wipe = Math.round(outCubic(r) * (W + 6));
      for (let y = 0; y < H; y++) for (let x = Math.max(0, wipe); x < W; x++) b.put(x, y, 0);
      if (wipe < W) for (let y = 2; y < 22; y++) b.put(wipe - 1, y, 15);
      const x = W - ((r * 34) % (W + 30));
      b.icon(Math.floor(r * 7) % 2 ? 'dove' : 'dove2', Math.round(x), 2 + Math.round(Math.sin(r * 3) * 2), 9);
    } else if (sc.id === 'press') {
      const z = b.fit('PRESS START', 76, [12, 14, 18]), half = Math.ceil(b.bigWidth(z, 'PRESS START') / 2);
      b.iconC('heart', 64 - half - 12, 13, 8); b.iconC('heart', 64 + half + 12, 13, 8);
      if (Math.floor(r * 2.4) % 5 !== 4) b.big(z, 'PRESS START', 64, 13, 15);
      b.textC(64, 25, this.touch ? 'TAP' : 'ENTER', 7);
      for (let x = 14; x < 114; x += 2) b.put(x, 1, Math.floor(r * 12 + x / 2) % 4 === 0 ? 12 : 3);
    } else if (sc.id === 'jackpot') {
      const v = 12 + Math.round(Math.sin(r * 7) * 3);
      b.big(14, 'JACKPOT', 64, 7, 15);
      b.icon('crown', 4, 3, v); b.icon('crown', 117, 3, v);
      b.big(b.fit(fmt(s.pot), 120, [12, 14, 18]), fmt(s.pot), 64, 22, 14);
    } else if (sc.id === 'scores') {
      b.textC(64, 2, 'HIGH SCORES', 9);
      for (let x = 20; x < 108; x += 2) b.put(x, 9, 4);
      highScoreList(b, this.storage.highScores(), r);
    } else {
      b.textC(64, 2, 'GAMES PLAYED', 9);
      b.big(18, String(this.storage.d.games), 64, 17, 15);
      b.rect(16, 27, 96, 2, 2);
      b.rect(16, 27, Math.round(96 * Math.min(1, this.storage.best() / 1e6)), 2, 14);
    }
    return sc.pal;
  }
  drawGame() {
    const b = this.buf, s = this.state, t = this.t;
    const sc = fmt(s.displayScore), extra = s.extraBalls > 0 ? `+${s.extraBalls}` : '';
    const modes = s.modes.slice(0, 2), save = s.ballSave && Math.floor(t * 4) % 2 === 0;
    if (b.bigWidth(18, sc) <= 62) {
      b.big(b.fit(sc, 62, [12, 14, 18, 22, 26]), sc, 64, 15, 15);
      b.text(3, 2, 'BALL', 9); b.text(3, 10, `${s.ball}${extra}`, 15);
      b.textR(125, 2, 'BONUS', 9); b.textR(125, 10, `${s.multiplier}X`, 15);
      modes.forEach((m, i) => b.icon(m, 3 + i * 11, 22, 7));
      if (save) b.icon('shield', 117, 22, 12);
    } else {
      const z = b.fit(sc, 124, [14, 18, 22]);
      b.big(z, sc, 64, 2 + z / 2, 15);
      b.text(3, 26, `BALL ${s.ball}${extra}`, 9);
      b.textR(125, 26, `BONUS ${s.multiplier}X`, 9);
      const icons = save ? [...modes.slice(0, 1), 'shield'] : modes;
      icons.forEach((m, i) => b.icon(m, 54 + i * 11, 25, 7));
    }
    return 'blush';
  }
  drawGameover(dt) {
    const b = this.buf, s = this.state, R = this.R;
    if (!R.phase) Object.assign(R, { phase: 'over', pt: 0, name: [0, 0, 0], pos: 0, rank: -1, final: s.score });
    R.pt += dt;
    const go = p => { R.phase = p; R.pt = 0; };
    if (R.phase === 'over') {
      b.big(b.fit('KERNEL PANIC', 122, [14, 18, 22]), 'KERNEL PANIC', 64, 11, 15);
      b.textC(64, 24, 'GAME OVER', 7);
      if (R.pt > 2.2) go('score');
      return 'red';
    }
    if (R.phase === 'score') {
      b.textC(64, 2, 'FINAL SCORE', 9);
      const v = fmt(R.final * outCubic(R.pt / 1.8));
      b.big(b.fit(fmt(R.final), 122, [14, 18, 22]), v, 64, 19, 15);
      if (R.pt > 2.8) go(this.storage.qualifies(R.final) ? 'entry' : 'board');
      return 'blush';
    }
    if (R.phase === 'entry') {
      b.textC(64, 1, 'NEW HIGH SCORE', 12);
      R.name.map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ_'[c]).forEach((c, i) => {
        const x = 48 + i * 16;
        if (!(i === R.pos && Math.floor(R.pt * 3) % 2)) b.big(18, c, x, 17, 15);
        if (i === R.pos) for (let k = x - 5; k <= x + 5; k++) b.put(k, 29, 12);
      });
      if (this.touch) { b.text(3, 26, 'L:NEXT', 8); b.textR(125, 26, 'R:OK', 8); }
      else { b.text(30, 15, '<', 8); b.text(93, 15, '>', 8); }
      return 'gold';
    }
    b.textC(64, 2, R.rank >= 0 ? 'YOU MADE IT' : 'HIGH SCORES', R.rank >= 0 ? 12 : 9);
    for (let x = 20; x < 108; x += 2) b.put(x, 9, 4);
    highScoreList(b, this.storage.highScores(), R.pt, R.rank);
    if (R.pt > 6.6) this.setMode('attract');
    return 'gold';
  }
  gameoverInput(key) {
    const R = this.R;
    if (R.phase === 'score' && (key === 'Enter' || key === 'Space')) { R.phase = this.storage.qualifies(R.final) ? 'entry' : 'board'; R.pt = 0; return; }
    if (R.phase === 'board' && (key === 'Enter' || key === 'Space')) return this.setMode('attract');
    if (R.phase !== 'entry') return;
    const n = 27;
    if (key === 'ArrowUp') R.name[R.pos] = (R.name[R.pos] + 1) % n;
    else if (key === 'ArrowDown') R.name[R.pos] = (R.name[R.pos] + n - 1) % n;
    else if (key === 'ArrowLeft' || key === 'Backspace') R.pos = Math.max(0, R.pos - 1);
    else if (key === 'ArrowRight' || key === 'Enter') {
      if (R.pos < 2) R.pos++;
      else {
        const name = R.name.map(c => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ_'[c]).join('').replace(/_/g, ' ').trim() || 'AAA';
        R.rank = this.storage.addHighScore(name, R.final); R.phase = 'board'; R.pt = 0;
      }
    }
  }

  // ---------------------------------------------------------------- overlays
  drawOverlay(o, dt) {
    const b = this.buf, p = o.p, t = o.t, R = o.R;
    if (o.kind === 'minigame') { p.run.step(dt); p.run.draw(b); return p.run.palette(); }
    if (o.kind === 'card') {
      const dur = p.duration ?? 2.2;
      if (p.effect === 'plasma') plasma(b, t);
      if (p.effect === 'fire') { R.fire ||= new Heat(9); R.fire.step(0.8); R.fire.draw(b, 14, 0.8); }
      const cx = p.icon ? 78 : 64, maxW = p.icon ? 94 : 120, sub = !!p.subtitle;
      const z = b.fit(p.title, maxW, sub ? [12, 14, 18] : [12, 14, 18, 22]);
      b.big(z, p.title, cx, sub ? 11 : 16, 15, { outline: !!p.effect });
      if (sub) { const w = smallWidth(p.subtitle); b.textC(Math.min(Math.max(cx, 2 + w / 2), 126 - w / 2), 23, p.subtitle, 11, !!p.effect); }
      if (p.icon) { const f = Math.round(Math.sin(t * 6)); b.iconC(p.icon, 14, 16 + f, 15); if (p.effect) b.frame(4, 5, 21, 22, 4); }
      if (p.effect === 'sparkle') { R.sp ||= {}; sparkle(b, R.sp, dt, { rate: 38, life: 0.55, rnd: this.rnd }); }
      if (t > dur - 0.25) b.scale((dur - t) / 0.25);
      return p.palette || 'blush';
    }
    if (o.kind === 'spell') {
      const lit = p.lit ?? 0, sum = z => [...WORD].reduce((w, c) => w + b.bigWidth(z, c), 0);
      let z = 12; for (const k of [12, 14, 18, 22]) if (sum(k) <= 124) z = k;
      let x = Math.round(64 - sum(z) / 2);
      for (let i = 0; i < WORD.length; i++) {
        const on = i < lit, v = i === p.flash ? (Math.floor(t * 12) % 2 ? 15 : 7) : on ? 15 : 3;
        x += b.big(z, WORD[i], x, 12, v, { align: 'l' });
      }
      b.textC(64, 24, lit >= WORD.length ? 'WORD COMPLETE' : `${lit} OF ${WORD.length}`, lit >= WORD.length ? 15 : 9);
      const dur = p.duration ?? 2.4; if (t > dur - 0.25) b.scale((dur - t) / 0.25);
      return 'cyan';
    }
    if (o.kind === 'bonus') {
      b.big(18, `${p.x}X BONUS`, 64, 15, 15);
      const f = Math.round(Math.sin(t * 8) * 1.5);
      b.iconC('rose', 10, 15 + f, 12); b.iconC('rose', 118, 15 - f, 12);
      R.sp ||= {}; sparkle(b, R.sp, dt, { rate: 22, rnd: this.rnd });
      return 'gold';
    }
    if (o.kind === 'jackpot') return this.drawJackpot(o, dt);
    return 'blush';
  }

  drawJackpot(o, dt) {
    const b = this.buf, p = o.p, t = o.t, R = o.R, value = Math.max(0, Math.round(p.value ?? 1e6));
    const dur = p.duration ?? JR.total;
    if (t < JR.count) {
      const xs = [10, 47, 84], wR = 34, rows = 7;
      const reels = [{ n: 10, f: x => 1 - (1 - x) ** 2 }, { n: 16, f: x => 1 - (1 - x) ** 2 }, { n: 21, f: x => 1 - (1 - x) ** 3 }];
      reels.forEach((rl, k) => {
        const T = JR.reelStops[k], u = clamp01(t / T), pos = REEL_ICONS.indexOf('crown') + rows * 8 - rl.n * (1 - rl.f(u));
        const flashOn = t >= JR.win && Math.floor(t * 8) % 2 === 0;
        const fv = t >= JR.win ? (flashOn ? 15 : 8) : t >= T ? 12 : 6;
        b.frame(xs[k] - 1, 0, wR + 2, H, fv);
        const base = Math.floor(pos) - 1;
        for (let i = base; i <= base + 3; i++) {
          const name = REEL_ICONS[((i % rows) + rows) % rows], y = 16 + (i - pos) * 14;
          if (y > -6 && y < H + 6) {
            const ic = ICONS[name];
            ic.forEach((row, j) => { for (let q = 0; q < row.length; q++) if (row[q] === '#') b.rect(xs[k] + wR / 2 - row.length + q * 2, Math.round(y - ic.length + j * 2), 2, 2, u < 1 ? 9 : 15); });
          }
        }
      });
      if (t >= JR.win && t < JR.win + 0.24) for (let y = 0; y < H; y++) if ((y + Math.floor(t * 30)) % 2 === 0) b.rect(0, y, W, 1, 12);
      if (t >= JR.win) { R.sp ||= {}; sparkle(b, R.sp, dt, { rate: 50, rnd: this.rnd }); }
      return t < 0.5 ? (Math.floor(t * 14) % 2 ? 'blush' : 'gold') : t >= JR.win && Math.floor(t * 8) % 2 ? 'blush' : 'gold';
    }
    const f = t - JR.count;
    if (f < 0.24) { for (let y = 0; y < H; y++) if ((y + Math.floor(f * 30)) % 2 === 0) b.rect(0, y, W, 1, 13); return 'gold'; }
    R.fire ||= new Heat(11); R.fire.step(0.9); R.fire.draw(b, 15, 0.55);
    const v = 12 + Math.round(Math.sin(t * 9) * 3);
    b.big(14, 'JACKPOT', 64, 7, 15, { outline: true });
    b.icon('crown', 4, 3, v); b.icon('crown', 117, 3, v);
    const str = fmt(value), digits = [...str].filter(c => c >= '0' && c <= '9').length;
    const locks = Array.from({ length: digits }, (_, i) => JR.lockStart + (JR.lockEnd - JR.lockStart) * i / Math.max(1, digits - 1));
    let k = -1;
    const shown = [...str].map(c => { if (c < '0' || c > '9') return c; k++; return t >= locks[k] ? c : String(Math.floor(this.rnd() * 10)); }).join('');
    b.big(b.fit(str, 120, [12, 14, 18]), shown, 64, 22, 15, { outline: true });
    R.sp ||= {}; sparkle(b, R.sp, dt, { rate: t > JR.lockEnd ? 30 : 8, life: 0.45, rnd: this.rnd, region: [10, 12, 108, 20] });
    if (t > dur - 0.3) b.scale((dur - t) / 0.3);
    return 'gold';
  }

  render() {
    const g = this.g, s = this.scale, px = this.buf.px, pal = this.pal;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = '#080204'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const off = pal[1];
    g.globalAlpha = 0.16; g.fillStyle = `rgb(${off[0] | 0},${off[1] | 0},${off[2] | 0})`;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!px[y * W + x]) g.fillRect(x * s + s * 0.3, y * s + s * 0.3, s * 0.4, s * 0.4);
    g.globalAlpha = 1;
    for (let v = 1; v < 16; v++) {
      const c = pal[v];
      g.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
      for (let i = 0; i < px.length; i++) if (px[i] === v) { const x = i % W, y = (i / W) | 0; g.beginPath(); g.arc(x * s + s / 2, y * s + s / 2, s * 0.42, 0, Math.PI * 2); g.fill(); }
    }
  }
}

// ---------------------------------------------------------------- mini games
// Logic and numbers follow his three mini games; sprites and words are ours.
const DOVE = { pillars: 5, lives: 3, introSecs: 1, endSecs: 1.5, speed: [46, 60], spacing: 44, gap: [20, 16], gravity: 230, flap: 62, x: 22, invulnerable: 1.1, pillarPoints: 5000, winPoints: 15000 };
export class DoveFlight {
  constructor(seed = 11) {
    const c = this.cfg = DOVE, r = rng(seed);
    Object.assign(this, { t: 0, phase: 'intro', result: null, done: false, lives: c.lives, passed: 0, y: 14, vy: 0, safe: 0, wing: 0, endT: 0, pillars: [] });
    let mid = 16, x = W + 10;
    for (let i = 0; i < c.pillars; i++) {
      const f = i / Math.max(1, c.pillars - 1), gap = Math.round(c.gap[0] + (c.gap[1] - c.gap[0]) * f);
      mid = Math.min(H - 4 - gap / 2, Math.max(3 + gap / 2, mid + (r() * 2 - 1) * 9));
      this.pillars.push({ x, gap, centre: Math.round(mid), passed: false }); x += c.spacing;
    }
  }
  get points() { return this.passed * this.cfg.pillarPoints + (this.result === 'win' ? this.cfg.winPoints : 0); }
  get speed() { const [a, b] = this.cfg.speed; return a + (b - a) * this.passed / Math.max(1, this.cfg.pillars - 1); }
  palette() { return this.phase === 'end' && this.result === 'lose' ? 'red' : 'violet'; }
  press() { if (this.phase !== 'end') { this.vy = -this.cfg.flap; this.wing = 0.18; } }
  abort() { if (!this.done) { this.result = 'abort'; this.done = true; } }
  finish(r) { this.result = r; this.phase = 'end'; this.endT = 0; }
  step(dt) {
    if (this.done) return;
    const c = this.cfg;
    this.t += dt; this.safe = Math.max(0, this.safe - dt); this.wing = Math.max(0, this.wing - dt);
    if (this.phase === 'end') { this.endT += dt; if (this.endT >= c.endSecs) this.done = true; return; }
    if (this.phase === 'intro') { this.y = 14 + Math.sin(this.t * 5) * 2; if (this.t >= c.introSecs) { this.phase = 'run'; this.vy = 0; } return; }
    this.vy += c.gravity * dt; this.y += this.vy * dt;
    if (this.y < 0) { this.y = 0; this.vy = Math.max(0, this.vy); }
    let hit = this.y + 4 > H - 1;
    const mv = this.speed * dt;
    for (const p of this.pillars) {
      p.x -= mv; if (p.passed) continue;
      if (p.x < c.x + 6 && p.x + 9 > c.x + 1) { const lo = p.centre - p.gap / 2, hi = p.centre + p.gap / 2; if (this.y < lo || this.y + 4 > hi) hit = true; }
      else if (p.x + 9 <= c.x + 1) { p.passed = true; this.passed++; if (this.passed >= c.pillars) return this.finish('win'); }
    }
    if (hit && this.safe <= 0) {
      this.lives--; if (this.lives <= 0) return this.finish('lose');
      this.safe = c.invulnerable; const n = this.pillars.find(p => !p.passed); this.y = (n ? n.centre : 16) - 2; this.vy = 0;
    } else if (hit) this.y = Math.min(this.y, H - 5);
  }
  draw(b) {
    const c = this.cfg;
    for (let x = -(Math.floor(this.t * 20) % 16); x < W; x += 16) { b.put(x, 0, 4); b.put(x + 8, H - 1, 4); }
    for (const p of this.pillars) if (p.x > -9 && p.x < W) {
      const x = Math.round(p.x), lo = Math.round(p.centre - p.gap / 2), hi = Math.round(p.centre + p.gap / 2);
      for (let y = 0; y < lo; y++) b.rect(x + (y > lo - 4 ? 1 : 2), y, y > lo - 4 ? 7 : 5, 1, y === lo - 1 ? 15 : (x + y) % 3 ? 10 : 7);
      for (let y = hi; y < H; y++) b.rect(x + (y < hi + 3 ? 1 : 2), y, y < hi + 3 ? 7 : 5, 1, y === hi ? 15 : (x + y) % 3 ? 10 : 7);
      b.put(x, lo - 1, 13); b.put(x + 8, hi, 13); // thorns
    }
    for (let i = 0; i < c.lives; i++) b.icon('heart', 3 + i * 8, 1, i < this.lives ? 15 : 3);
    b.textR(125, 1, `${this.passed}/${c.pillars}`, 9);
    if (!(this.safe > 0 && Math.floor(this.t * 18) % 2 === 0)) b.icon(this.wing > 0 || Math.floor(this.t * 6) % 2 ? 'dove' : 'dove2', c.x, Math.round(this.y), 15);
    if (this.phase === 'intro') { b.textC(70, 6, 'DOVE FLIGHT', 15, true); b.textC(70, 22, 'ANY FLIPPER FLAPS', 10, true); }
    else if (this.phase === 'end') { const w = this.result === 'win'; b.textC(70, 8, w ? 'LOVE IS IN THE AIR' : 'GROUNDED', 15, true); b.textC(70, 18, this.points > 0 ? `+${fmt(this.points)}` : 'NO POINTS', 11, true); }
  }
}

const THORN = { thorns: 6, forgiven: 2, introSecs: 1, endSecs: 1.4, speed: [54, 70], gap: [50, 72], jumpSecs: 0.62, jumpHeight: 14, groundY: 27, x: 20, buffer: 0.14, winPoints: 50000 };
export class ThornRun {
  constructor(seed = 11) {
    const c = this.cfg = THORN, r = rng(seed);
    Object.assign(this, { t: 0, phase: 'intro', result: null, done: false, h: 0, vy: 0, buffered: 0, stumble: 0, passed: 0, cleared: 0, endT: 0, scroll: 0, thorns: [] });
    let x = W + 8;
    for (let i = 0; i < c.thorns; i++) { const wide = i >= 5 && r() < 0.4; this.thorns.push({ x, w: wide ? 12 : 8, kind: wide ? 'wide' : r() < 0.5 ? 'rose' : 'bush', hit: false, passed: false }); x += c.gap[0] + r() * (c.gap[1] - c.gap[0]); }
    this.g = 8 * c.jumpHeight / (c.jumpSecs * c.jumpSecs); this.v0 = 4 * c.jumpHeight / c.jumpSecs;
  }
  get speed() { const [a, b] = this.cfg.speed; return a + (b - a) * this.passed / Math.max(1, this.cfg.thorns - 1); }
  get points() { return this.result === 'win' ? this.cfg.winPoints : 0; }
  palette() { return this.phase === 'end' && this.result === 'lose' ? 'red' : 'green'; }
  press() { if (this.phase === 'end') return; if (this.h <= 0) this.launch(); else this.buffered = this.cfg.buffer; }
  launch() { this.vy = this.v0; this.h = 0.001; this.buffered = 0; }
  abort() { if (!this.done) { this.result = 'abort'; this.done = true; } }
  finish(r) { this.result = r; this.phase = 'end'; this.endT = 0; }
  step(dt) {
    if (this.done) return;
    const c = this.cfg;
    this.t += dt; this.stumble = Math.max(0, this.stumble - dt); this.buffered = Math.max(0, this.buffered - dt);
    if (this.h > 0) { this.h += this.vy * dt; this.vy -= this.g * dt; if (this.h <= 0) { this.h = 0; this.vy = 0; if (this.buffered > 0) this.launch(); } }
    if (this.phase === 'intro') { if (this.t >= c.introSecs) this.phase = 'run'; return; }
    if (this.phase === 'end') { this.endT += dt; if (this.endT >= c.endSecs) this.done = true; return; }
    const mv = this.speed * dt; this.scroll += mv;
    for (const [i, o] of this.thorns.entries()) {
      o.x -= mv; if (o.passed) continue;
      if (o.x + 1 < c.x + 5 && o.x + o.w - 1 > c.x && this.h < 7.5 && !o.hit) { o.hit = true; if (i < c.forgiven) this.stumble = 0.6; else return this.finish('lose'); }
      if (o.x + o.w < c.x) { o.passed = true; this.passed++; if (!o.hit) this.cleared++; if (this.passed >= c.thorns) return this.finish('win'); }
    }
  }
  draw(b) {
    const c = this.cfg, gy = c.groundY;
    b.rect(0, gy + 1, W, 1, 6);
    for (let x = -(Math.floor(this.scroll) % 12); x < W; x += 12) b.put(x, gy + 3, 3);
    for (let i = 0; i < c.thorns; i++) b.rect(5 + i * 5, 1, 3, 2, this.thorns[i].passed ? (this.thorns[i].hit ? 4 : 15) : 5);
    b.textR(125, 1, `${Math.min(this.passed, c.thorns)}/${c.thorns}`, 9);
    for (const o of this.thorns) if (o.x > -14 && o.x < W) {
      const x = Math.round(o.x), top = gy - 7, v = o.hit ? 7 : 13;
      for (let k = 0; k < o.w; k += 2) { b.rect(x + k, top + 3, 1, 5, v); b.put(x + k + 1, top + 2 + (k % 4 ? 0 : 1), v); }
      if (o.kind === 'rose') { b.rect(x + 2, top - 1, 3, 3, 15); b.put(x + 3, top, 9); }
    }
    const blink = this.stumble > 0 && Math.floor(this.t * 20) % 2 === 0;
    if (!blink) {
      const lose = this.phase === 'end' && this.result === 'lose', y = gy + 1 - Math.round(this.h);
      if (lose) b.icon('broken', c.x - 1, y - 6, 15); else { b.icon('heart', c.x - 1, y - 9, 15); const step = Math.floor(this.t * 9) % 2; b.rect(c.x + (step ? 0 : 3), y - 2, 1, 2, 15); b.rect(c.x + (step ? 4 : 1), y - 2, 1, 2, 15); }
    }
    if (this.phase === 'intro') { b.textC(64, 8, 'THORN RUN', 15, true); b.textC(64, 17, 'JUMP WITH THE FLIPPERS', 10, true); }
    else if (this.phase === 'run' && this.passed === 0 && this.t < c.introSecs + 1.6) b.textC(70, 10, 'FIRST TWO ARE FREE', 8, true);
    else if (this.phase === 'end') { const w = this.result === 'win'; b.textC(70, 8, w ? 'NOT A SCRATCH' : 'PRICKED', 15, true); b.textC(70, 17, w ? `+${fmt(c.winPoints)}` : `${this.cleared} OF ${c.thorns}`, 11, true); }
  }
}

const KISSC = { kisses: 3, lives: 2, introSecs: 1.2, endSecs: 1.5, life: [1.35, 0.85], rest: [0.25, 0.4], rise: 0.14, both: 0.14, middleShare: 0.3, hitPoints: 5000, perfectPoints: 15000 };
const COLS = [24, 64, 104], FLOOR = 27;
export class KissCatch {
  constructor(seed = 11) {
    const c = this.cfg = KISSC, r = rng(seed);
    Object.assign(this, { t: 0, phase: 'intro', result: null, done: false, lives: c.lives, hits: 0, next: 0, kiss: null, wait: 0.3, endT: 0, lastL: -9, lastR: -9, flash: 0, cols: [] });
    let prev = -1, run = 0;
    for (let i = 0; i < c.kisses; i++) {
      let col = r() < c.middleShare ? 1 : r() < 0.5 ? 0 : 2;
      if (col === prev && run >= 2) col = (col + 1 + Math.floor(r() * 2)) % 3;
      run = col === prev ? run + 1 : 1; prev = col; this.cols.push(col);
    }
  }
  get points() { return this.hits * this.cfg.hitPoints + (this.hits === this.cfg.kisses ? this.cfg.perfectPoints : 0); }
  palette() { return this.phase === 'end' && this.result === 'lose' ? 'red' : 'rose'; }
  press(side) {
    if (this.phase !== 'run') return;
    if (side === 'left') this.lastL = this.t; else this.lastR = this.t;
    const k = this.kiss; if (!k || k.state !== 'up') return;
    const both = Math.abs(this.lastL - this.lastR) <= this.cfg.both && this.lastL > k.spawnedAt && this.lastR > k.spawnedAt;
    const ok = k.col === 1 ? both : k.col === 0 ? side === 'left' && this.t - this.lastR > this.cfg.both : side === 'right' && this.t - this.lastL > this.cfg.both;
    if (ok) { k.state = 'hit'; k.since = this.t; this.hits++; }
  }
  abort() { if (!this.done) { this.result = 'abort'; this.done = true; } }
  finish(r) { this.result = r; this.phase = 'end'; this.endT = 0; this.kiss = null; }
  step(dt) {
    if (this.done) return;
    const c = this.cfg;
    this.t += dt; this.flash = Math.max(0, this.flash - dt);
    if (this.phase === 'intro') { if (this.t >= c.introSecs) this.phase = 'run'; return; }
    if (this.phase === 'end') { this.endT += dt; if (this.endT >= c.endSecs) this.done = true; return; }
    const k = this.kiss;
    if (k) {
      k.age += dt;
      if (k.state === 'up' && k.age >= k.life) { k.state = 'miss'; k.since = this.t; this.lives--; this.flash = 0.5; if (this.lives <= 0) return this.finish('lose'); }
      if (k.state !== 'up' && this.t - k.since > (k.state === 'hit' ? 0.4 : 0.5)) { this.kiss = null; this.wait = c.rest[0] + (c.rest[1] - c.rest[0]) * ((this.next * 7) % 10) / 10; }
      return;
    }
    if (this.next >= c.kisses) return this.finish('win');
    this.wait -= dt;
    if (this.wait <= 0) { const f = this.next / Math.max(1, c.kisses - 1); this.kiss = { col: this.cols[this.next], age: 0, life: c.life[0] + (c.life[1] - c.life[0]) * f, state: 'up', since: 0, spawnedAt: this.t }; this.next++; }
  }
  draw(b) {
    const c = this.cfg;
    for (const x of COLS) { b.rect(x - 8, FLOOR + 1, 17, 4, 5); b.rect(x - 5, FLOOR, 11, 1, 5); }
    for (let i = 0; i < c.lives; i++) { const on = i < this.lives, bl = this.flash > 0 && i === this.lives && Math.floor(this.t * 16) % 2 === 0; b.icon('heart', 3 + i * 8, 1, bl ? 15 : on ? 15 : 3); }
    b.textR(125, 1, `${this.hits}/${c.kisses}`, 9);
    const k = this.kiss;
    if (k) {
      const x = COLS[k.col], rise = Math.min(1, k.age / c.rise);
      let h = 1 - (1 - rise) * (1 - rise), v = k.col === 1 ? 15 : 13, drop = 0;
      if (k.state === 'miss') { drop = (this.t - k.since) * 40; v = Math.floor(this.t * 20) % 2 ? 15 : 8; }
      else if (k.state === 'hit') {
        const u = this.t - k.since;
        if (u >= 0.12) {
          const rr = 3 + u * 40;
          for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2 + 0.3; b.set(x + Math.cos(a) * rr * 1.4, 18 + Math.sin(a) * rr * 0.7, Math.max(0, 15 - Math.floor(u * 30))); }
          b.textC(x, 15, 'MWAH', Math.max(4, 15 - Math.floor(u * 25)), true);
          h = -1;
        }
      } else if (k.age > k.life - 0.25) v = Math.floor(k.age * 24) % 2 ? v : 6;
      if (h >= 0) {
        const y = FLOOR + 1 - Math.round(14 * h) - Math.round(drop);
        for (let j = 0; j < 14; j++) { const yy = y + j; if (yy <= FLOOR) { /* clip under the floor */ } }
        b.lips(x, y + 6, 26, v);
        for (let yy = FLOOR + 1; yy < H; yy++) for (let xx = x - 14; xx < x + 14; xx++) if (b.px[yy * W + xx] && b.px[yy * W + xx] !== 5) b.put(xx, yy, 5);
      }
    }
    if (this.phase === 'intro') { b.textC(64, 4, 'KISS CATCH', 15, true); b.textC(24, 12, 'LEFT', 11, true); b.textC(64, 12, 'BOTH', 11, true); b.textC(104, 12, 'RIGHT', 11, true); }
    else if (this.phase === 'end') { const w = this.result === 'win'; b.textC(64, 6, w ? 'SEALED WITH A KISS' : 'MISSED', 15, true); b.textC(64, 15, this.points > 0 ? `+${fmt(this.points)}` : 'NO POINTS', 11, true); }
  }
}
export const MINIS = [DoveFlight, ThornRun, KissCatch];
