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
  SPINNER: 10, POST_RISE: 11, POST_UP: 12, POST_WARN: 13, FLANK_L: 14, FLANK_R: 15, TARGETS: 16, JACKPOT_LIT: 22,
  BOOST: 23, EXTRA: 24, EXTRA_WINDOW: 25, MINI: 26, SAFETY: 27, PORTAL: 28, PORTAL_T: 29, BALLS: 30, TIME: 31,
  ORBITS: 32, JACKPOTS: 33, LOCKED: 34, VALENTINE: 35, BUMPER_LIT: 36, WAITING: 39, POST_ARMED: 40, BALL0: 64,
};

export async function loadSim(url = './sim.wasm') {
  const bytes = await fetch(url).then(r => r.arrayBuffer());
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const x = instance.exports;
  x.pb_init((Math.random() * 0xffffffff) >>> 0 | 1);
  const mem = () => x.memory.buffer;
  const geomN = x.pb_geom_count();
  const geom = new Float32Array(mem(), x.pb_geom_ptr(), geomN * 9).slice();
  const recs = [];
  for (let i = 0; i < geomN; i++) recs.push(Array.from(geom.subarray(i * 9, i * 9 + 9)));
  const of = t => recs.filter(r => r[0] === t);
  const lockRecs = of(6);
  const table = {
    segs: of(1).map(r => ({ ax: r[1], ay: r[2], bx: r[3], by: r[4], r: r[5], kind: r[6], id: r[7], oneWay: r[8] > 0 })),
    bumpers: of(2).map(r => ({ x: r[1], y: r[2], r: r[3], id: r[4] })),
    flippers: of(3).map(r => ({ px: r[1], py: r[2], len: r[3], r0: r[4], r1: r[5], rest: r[6], up: r[7], side: r[8] })),
    ramp: of(4).map(r => [r[1], r[2], r[3]]),
    lines: of(5).map(r => ({ x0: r[1], x1: r[2], y: r[3], kind: r[4], id: r[5] })),
    saucer: { x: lockRecs[0][1], y: lockRecs[0][2], r: lockRecs[0][3] },
    lockSlots: lockRecs.slice(1).map(r => ({ x: r[1], y: r[2] })),
    misc: of(7).map(r => ({ rampX: r[1], rampY: r[2], ballR: r[3], plungerX: r[4], plungerY: r[5], plungerTravel: r[6] }))[0],
    portal: of(8).map(r => ({ x: r[1], y: r[2], rx: r[3], ry: r[4], exitX: r[5], exitY: r[6] }))[0],
    cherries: of(9).map(r => ({ x: r[1], y: r[2], r: r[3], id: r[4] })),
    flanks: of(10).map(r => ({ x: r[1], y: r[2], r: r[3], id: r[4] })),
    post: of(11).map(r => ({ x: r[1], y: r[2], r: r[3] }))[0],
    cupids: of(12).map(r => ({ x0: r[1], x1: r[2], y0: r[3], y1: r[4], id: r[5] })),
  };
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
