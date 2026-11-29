// Loads the Rust core (sim.wasm) and exposes its state as typed arrays.
export const K = { WALL: 0, RUBBER: 1, SLING: 2, GUIDE: 3, GATE: 4, TARGET: 5, LANE: 6, RAMPWALL: 7 };
export const EV = {
  WALL: 1, RUBBER: 2, FLIPPER_HIT: 3, BUMPER: 4, SLING: 5, LANE: 6, TARGET: 7, SPIN: 8, RAMP_IN: 9, RAMP_DONE: 10,
  RAMP_FAIL: 11, SAUCER_IN: 12, SAUCER_OUT: 13, LOCK: 14, MULTIBALL: 15, JACKPOT: 16, DRAIN: 17, BALL_SAVE: 18,
  KICKBACK: 19, LANES_DONE: 20, TARGETS_DONE: 21, ORBIT: 22, SKILL: 23, TILT_WARN: 24, TILT: 25, GAME_OVER: 26,
  NEW_BALL: 27, LAUNCH: 28, FLIP_UP: 29, FLIP_DOWN: 30, BONUS: 31, MULTIBALL_END: 32, GAME_START: 33,
  TARGETS_RESET: 34, NUDGE: 35, COMBO: 36, LOCK_LIT: 37, KICKBACK_LIT: 38,
};
export const IN = { LEFT: 1, RIGHT: 2, PLUNGE: 4, NUDGE_L: 8, NUDGE_R: 16, NUDGE_UP: 32, START: 64 };
export const MAX_BALLS = 4;
export const BALL_R = 0.0135;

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
  const table = {
    segs: recs.filter(r => r[0] === 1).map(r => ({ ax: r[1], ay: r[2], bx: r[3], by: r[4], r: r[5], kind: r[6], id: r[7], oneWay: r[8] > 0 })),
    bumpers: recs.filter(r => r[0] === 2).map(r => ({ x: r[1], y: r[2], r: r[3], id: r[4] })),
    flippers: recs.filter(r => r[0] === 3).map(r => ({ px: r[1], py: r[2], len: r[3], r0: r[4], r1: r[5], rest: r[6], up: r[7], side: r[8] })),
    ramp: recs.filter(r => r[0] === 4).map(r => [r[1], r[2], r[3]]),
    lines: recs.filter(r => r[0] === 5).map(r => ({ x0: r[1], x1: r[2], y: r[3], kind: r[4], id: r[5] })),
    saucer: recs.filter(r => r[0] === 6).map(r => ({ x: r[1], y: r[2], r: r[3] }))[0],
    misc: recs.filter(r => r[0] === 7).map(r => ({ rampX: r[1], rampY: r[2], ballR: r[3], plungerX: r[4], plungerY: r[5] }))[0],
  };
  let state = new Float32Array(mem(), x.pb_state_ptr(), 128);
  let events = new Float32Array(mem(), x.pb_events_ptr(), 64 * 5);
  return {
    table,
    get state() { if (state.buffer !== mem()) state = new Float32Array(mem(), x.pb_state_ptr(), 128); return state; },
    update(dt, input) {
      const n = x.pb_update(dt, input);
      if (events.buffer !== mem()) events = new Float32Array(mem(), x.pb_events_ptr(), 64 * 5);
      const out = [];
      for (let i = 0; i < n; i++) { const o = i * 5; out.push({ kind: events[o], id: events[o + 1], speed: events[o + 2], x: events[o + 3], y: events[o + 4] }); }
      return out;
    },
    score: () => x.pb_score(),
    highScore: () => x.pb_high_score(),
    setHighScore: v => x.pb_set_high_score(v),
    bonus: () => x.pb_bonus(),
    debug: c => x.pb_debug(c),
  };
}
