// Loads the Rust core (sim.wasm) and exposes its state as typed arrays.
export const K = { WALL: 0, RUBBER: 1, SLING: 2, GUIDE: 3, GATE: 4, TARGET: 5, LANE: 6, RAMPWALL: 7 };
export const EV = {
  WALL: 1, RUBBER: 2, FLIPPER_HIT: 3, BUMPER: 4, SLING: 5, LANE: 6, TARGET: 7, SPIN: 8, RAMP_IN: 9, RAMP_DONE: 10,
  RAMP_FAIL: 11, CHERRY: 12, EJECT: 13, LOCK: 14, MULTIBALL: 15, JACKPOT: 16, DRAIN: 17, POST: 18, REBORN: 19,
  FLANK: 20, FLANK_RESET: 21, GUARD: 22, BANK: 23, TARGET_RESET: 24, PORTAL: 25, PORTAL_EXIT: 26, ORBIT: 27,
  CUPID: 28, MULTIBALL_END: 29, NUDGE: 30, LAUNCH: 31, FLIP_UP: 32, FLIP_DOWN: 33, SERVE: 34, GAME_START: 35,
  GAME_OVER: 36, BONUS: 37, EXTRA_BALL: 38, EXTRA_WINDOW: 39, EXTRA_USED: 40, JACKPOT_LIT: 41, MULTIPLIER: 42,
  SLING_MULT: 43, BOOST: 44, MINI_START: 45, MINI_ABORT: 46, SAFETY: 47, NEW_BALL: 48, HIT: 49, VALENTINE: 50,
  LOCK_TIMEOUT: 51,
};
export const IN = { LEFT: 1, RIGHT: 2, PLUNGE: 4, NUDGE: 8, START: 64 };
export const MAX_BALLS = 4;
export const BALL_R = 0.0135;
// state slots
export const S = {
  MODE: 0, BALL: 1, PLAYING: 2, MULT: 3, SLING_MULT: 4, LOCKS: 5, MULTIBALL: 6, PLUNGER: 7, FLIP_L: 8, FLIP_R: 9,
  FLIP_T: 10, POST_RISE: 11, POST_UP: 12, POST_WARN: 13, FLANK_L: 14, FLANK_R: 15, TARGETS: 16, JACKPOT_LIT: 22,
  BOOST: 23, EXTRA: 24, EXTRA_WINDOW: 25, MINI: 26, SAFETY: 27, PORTAL: 28, PORTAL_T: 29, BALLS: 30, TIME: 31,
  ORBITS: 32, JACKPOTS: 33, LOCKED: 34, VALENTINE: 35, BUMPER_LIT: 36, WAITING: 39, POST_ARMED: 40, BALL0: 64,
};

export async function loadSim(url = './sim.wasm', tableUrl = './assets/gy/table.bin') {
  const [bytes, tbl] = await Promise.all([fetch(url).then(r => r.arrayBuffer()), fetch(tableUrl).then(r => { if (!r.ok) throw new Error('table data missing: run tools/convert-table.mjs'); return r.arrayBuffer(); })]);
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports;
  const mem = () => x.memory.buffer;
  const tf = new Float32Array(tbl);
  const ptr = x.pb_table_buf(tf.length);
  new Float32Array(mem(), ptr, tf.length).set(tf);
  x.pb_init((Math.random() * 0xffffffff) >>> 0 | 1);
  const g = new Float32Array(mem(), x.pb_geom_ptr(), x.pb_geom_len()).slice();
  const recs = [];
  for (let i = 0; i < g.length;) { const n = g[i]; recs.push(Array.from(g.subarray(i + 1, i + n))); i += n; }
  const of = t => recs.filter(r => r[0] === t);
  const poly = (r, at, n) => Array.from({ length: n }, (_, k) => [r[at + k * 2], r[at + k * 2 + 1]]);
  const m5 = of(5)[0], lk = of(8)[0], pt = of(9)[0], po = of(10)[0];
  const table = {
    walls: of(1).map(r => ({ id: r[1], closed: r[2] > 0.5, kind: r[3], pts: poly(r, 5, r[4]) })),
    bumpers: of(2).map(r => ({ id: r[1], x: r[2], y: r[3], r: r[4], pts: poly(r, 6, r[5]) })),
    targets: of(3).map(r => ({ id: r[1], bank: r[2], guard: r[3] > 0.5, pts: poly(r, 5, r[4]) })),
    flippers: of(4).map(r => ({ id: r[1], side: r[2], px: r[3], py: r[4], len: r[5], r0: r[6], r1: r[7], rest: r[8], up: r[9] })),
    serve: { x: m5[1], y: m5[2] }, lane: { x0: m5[3], x1: m5[4] }, travel: m5[5], drainY: m5[6],
    lock: { x0: lk[1], x1: lk[2], y0: lk[3], y1: lk[4], x: (lk[1] + lk[2]) / 2, y: (lk[3] + lk[4]) / 2, slots: poly(lk, 5, 3), from: [lk[11], lk[12]] },
    portal: { x: pt[1], y: pt[2], rx: pt[3], ry: pt[4], exitX: pt[5], exitY: pt[6] },
    post: { x: po[1], y: po[2], r: po[3] },
    flanks: of(11).map(r => ({ id: r[1], x: r[2], y: r[3], r: r[4] })),
    cupids: of(14).map(r => ({ id: r[1], x0: r[2], x1: r[3], y0: r[4], y1: r[5] })),
    lanterns: of(15).map(r => ({ id: r[1], x: r[2], y: r[3], r: r[4] })),
    orbitEntry: of(12).map(r => ({ x0: r[1], x1: r[2], y0: r[3], y1: r[4] }))[0],
  };
  table.saucer = { x: table.lock.x, y: table.lock.y };
  const all = table.walls.flatMap(w => w.pts);
  table.bounds = { x0: Math.min(...all.map(p => p[0])), x1: Math.max(...all.map(p => p[0])), y0: Math.min(...all.map(p => p[1])), y1: Math.max(...all.map(p => p[1])) };
  let state = new Float32Array(mem(), x.pb_state_ptr(), 128);
  let events = new Float32Array(mem(), x.pb_events_ptr(), 96 * 5);
  return {
    table,
    get state() { if (state.buffer !== mem()) state = new Float32Array(mem(), x.pb_state_ptr(), 128); return state; },
    update(dt, input) {
      const n = x.pb_update(dt, input);
      if (events.buffer !== mem()) events = new Float32Array(mem(), x.pb_events_ptr(), 96 * 5);
      const out = [];
      for (let i = 0; i < n; i++) { const o = i * 5; out.push({ kind: events[o], id: events[o + 1], speed: events[o + 2], x: events[o + 3], y: events[o + 4] }); }
      return out;
    },
    score: () => x.pb_score(),
    pot: () => x.pb_pot(),
    bonus: () => x.pb_bonus(),
    highScore: () => x.pb_high_score(),
    setHighScore: v => x.pb_set_high_score(v),
    miniEnd: (points, won) => x.pb_mini_end(points, won ? 1 : 0),
    debug: c => x.pb_debug(c),
  };
}
