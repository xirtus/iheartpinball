//! SexOS Lips pinball: table geometry, ball physics and game rules.
//!
//! The table lies in the playfield plane: x runs across (metres, 0 at the centre line),
//! y runs up the table from the flippers to the arch. Gravity pulls down the slope (-y).
//! The core has no dependencies and keeps all state in fixed arrays, so the same code can
//! be compiled for the browser (wasm32, see `ffi`) and later for SexOS natively.
//! Rendering, sound and the dot display live outside; they read `State` and the event
//! list after each step.

pub mod m {
    //! The only float functions the core needs, so a no_std port can swap in libm.
    #[inline] pub fn sqrt(x: f32) -> f32 { x.sqrt() }
    #[inline] pub fn sin(x: f32) -> f32 { x.sin() }
    #[inline] pub fn cos(x: f32) -> f32 { x.cos() }
}

pub const BALL_R: f32 = 0.0135;
pub const MAX_BALLS: usize = 4;
pub const STEP: f32 = 1.0 / 240.0;
const SUBSTEPS: usize = 4;
const TILT_DEG: f32 = 6.5;
/// Real table: like Graveyard Pinball, gravity is the true rolling pull of a 6.5 degree slope.
const FEEL: f32 = 1.0;
const G: f32 = 9.81;
const MAX_SPEED: f32 = 6.0;

// Surface kinds (shared with the renderer).
pub const K_WALL: u8 = 0;
pub const K_RUBBER: u8 = 1;
pub const K_SLING: u8 = 2;
pub const K_GUIDE: u8 = 3;
pub const K_GATE: u8 = 4;
pub const K_TARGET: u8 = 5;
pub const K_LANE: u8 = 6;
pub const K_RAMPWALL: u8 = 7;

// Events (shared with the renderer and sound).
pub mod ev {
    pub const WALL: u8 = 1;
    pub const RUBBER: u8 = 2;
    pub const FLIPPER_HIT: u8 = 3;
    pub const BUMPER: u8 = 4;
    pub const SLING: u8 = 5;
    pub const LANE: u8 = 6;
    pub const TARGET: u8 = 7;
    pub const SPIN: u8 = 8;
    pub const RAMP_IN: u8 = 9;
    pub const RAMP_DONE: u8 = 10;
    pub const RAMP_FAIL: u8 = 11;
    pub const SAUCER_IN: u8 = 12;
    pub const SAUCER_OUT: u8 = 13;
    pub const LOCK: u8 = 14;
    pub const MULTIBALL: u8 = 15;
    pub const JACKPOT: u8 = 16;
    pub const DRAIN: u8 = 17;
    pub const BALL_SAVE: u8 = 18;
    pub const KICKBACK: u8 = 19;
    pub const LANES_DONE: u8 = 20;
    pub const TARGETS_DONE: u8 = 21;
    pub const ORBIT: u8 = 22;
    pub const SKILL: u8 = 23;
    pub const TILT_WARN: u8 = 24;
    pub const TILT: u8 = 25;
    pub const GAME_OVER: u8 = 26;
    pub const NEW_BALL: u8 = 27;
    pub const LAUNCH: u8 = 28;
    pub const FLIP_UP: u8 = 29;
    pub const FLIP_DOWN: u8 = 30;
    pub const BONUS: u8 = 31;
    pub const MULTIBALL_END: u8 = 32;
    pub const GAME_START: u8 = 33;
    pub const TARGETS_RESET: u8 = 34;
    pub const NUDGE: u8 = 35;
    pub const COMBO: u8 = 36;
    pub const LOCK_LIT: u8 = 37;
    pub const KICKBACK_LIT: u8 = 38;
}

// Input bits.
pub const IN_LEFT: u32 = 1;
pub const IN_RIGHT: u32 = 2;
pub const IN_PLUNGE: u32 = 4;
pub const IN_NUDGE_L: u32 = 8;
pub const IN_NUDGE_R: u32 = 16;
pub const IN_NUDGE_UP: u32 = 32;
pub const IN_START: u32 = 64;

#[derive(Clone, Copy, Default)]
pub struct V2 { pub x: f32, pub y: f32 }
impl V2 {
    pub const fn new(x: f32, y: f32) -> Self { V2 { x, y } }
    #[inline] fn add(self, o: V2) -> V2 { V2::new(self.x + o.x, self.y + o.y) }
    #[inline] fn sub(self, o: V2) -> V2 { V2::new(self.x - o.x, self.y - o.y) }
    #[inline] fn mul(self, k: f32) -> V2 { V2::new(self.x * k, self.y * k) }
    #[inline] fn dot(self, o: V2) -> f32 { self.x * o.x + self.y * o.y }
    #[inline] fn len(self) -> f32 { m::sqrt(self.dot(self)) }
    #[inline] fn perp(self) -> V2 { V2::new(-self.y, self.x) }
}

#[derive(Clone, Copy)]
pub struct Seg { pub a: V2, pub b: V2, pub r: f32, pub e: f32, pub kind: u8, pub id: u8, pub one_way: bool, pub active: bool }

#[derive(Clone, Copy)]
pub struct Bumper { pub c: V2, pub r: f32, pub lit: f32 }

#[derive(Clone, Copy)]
pub struct Flipper { pub pivot: V2, pub len: f32, pub r0: f32, pub r1: f32, pub rest: f32, pub up: f32, pub angle: f32, pub omega: f32, pub held: bool }

#[derive(Clone, Copy, PartialEq)]
#[derive(Debug)] pub enum BallState { Off, Play, Ramp, Held, Locked }

#[derive(Clone, Copy)]
pub struct Ball { pub st: BallState, pub p: V2, pub v: V2, pub z: f32, pub s: f32, pub sv: f32, pub timer: f32, pub saved_hint: bool, pub last_hit: [f32; 4] }
impl Ball {
    const fn off() -> Self { Ball { st: BallState::Off, p: V2::new(0.0, 0.0), v: V2::new(0.0, 0.0), z: 0.0, s: 0.0, sv: 0.0, timer: 0.0, saved_hint: false, last_hit: [0.0; 4] } }
}

/// A line the ball can cross (lanes, spinner, orbit, kickback): x0..x1 at height y.
#[derive(Clone, Copy)]
pub struct Line { pub x0: f32, pub x1: f32, pub y: f32, pub kind: u8, pub id: u8 }
const L_LANE: u8 = 1;
const L_SPINNER: u8 = 2;
const L_ORBIT: u8 = 3;
const L_KICKBACK: u8 = 4;
const L_INLANE: u8 = 5;

pub const RAMP_PTS: usize = 64;
pub const MAX_SEGS: usize = 160;
pub const MAX_EVENTS: usize = 64;

pub const SAUCER: V2 = V2::new(-0.10, 0.50);
const SAUCER_R: f32 = 0.014;
const RAMP_MOUTH: V2 = V2::new(0.12, 0.605);
const PLUNGER_X: f32 = 0.2525;
const PLUNGER_REST_Y: f32 = 0.040 + 0.004 + BALL_R;

#[derive(Clone, Copy, Default)]
pub struct Event { pub kind: u8, pub id: u8, pub speed: f32, pub x: f32, pub y: f32 }

pub struct Table {
    pub segs: [Seg; MAX_SEGS],
    pub nsegs: usize,
    pub bumpers: [Bumper; 3],
    pub lines: [Line; 16],
    pub nlines: usize,
    pub ramp: [[f32; 3]; RAMP_PTS],
    pub ramp_s: [f32; RAMP_PTS],
    pub ramp_len: f32,
    pub target_first: usize,
}

pub struct Game {
    pub t: Table,
    pub flippers: [Flipper; 2],
    pub balls: [Ball; MAX_BALLS],
    pub events: [Event; MAX_EVENTS],
    pub nevents: usize,
    pub time: f32,
    acc: f32,
    rng: u32,
    input: u32,
    prev_input: u32,
    // game
    pub mode: u8, // 0 attract, 1 play, 2 over
    pub score: u64,
    pub ball_no: u8,
    pub balls_per_game: u8,
    pub bonus: u64,
    pub bonus_mult: u8,
    pub lanes: [bool; 4],
    pub skill_lane: i8,
    pub skill_until: f32,
    pub targets_down: [bool; 4],
    pub target_reset_at: f32,
    pub lock_lit: bool,
    pub locks: u8,
    pub multiball: bool,
    pub jackpots: u32,
    pub kickback_lit: bool,
    pub ball_save_until: f32,
    pub tilt_meter: f32,
    pub tilted: bool,
    pub plunger: f32,
    pub spinner_angle: f32,
    pub spinner_speed: f32,
    pub lips_open: f32,
    pub combo_until: f32,
    pub combo: u8,
    pub saucer_cool: f32,
    pub serve_pending: f32,
    pub autolaunch_at: f32,
    pub high_score: u64,
}

fn seg(a: (f32, f32), b: (f32, f32), r: f32, e: f32, kind: u8) -> Seg {
    Seg { a: V2::new(a.0, a.1), b: V2::new(b.0, b.1), r, e, kind, id: 0, one_way: false, active: true }
}

impl Table {
    fn push(&mut self, s: Seg) { if self.nsegs < MAX_SEGS { self.segs[self.nsegs] = s; self.nsegs += 1; } }
    fn poly(&mut self, pts: &[(f32, f32)], r: f32, e: f32, kind: u8) {
        for w in pts.windows(2) { self.push(seg(w[0], w[1], r, e, kind)); }
    }
    fn post(&mut self, c: (f32, f32), r: f32) { self.push(seg(c, c, r, 0.6, K_RUBBER)); }
    fn line(&mut self, x0: f32, x1: f32, y: f32, kind: u8, id: u8) {
        self.lines[self.nlines] = Line { x0, x1, y, kind, id }; self.nlines += 1;
    }

    pub fn build() -> Table {
        let blank = seg((0.0, 0.0), (0.0, 0.0), 0.0, 0.0, 0);
        let mut t = Table {
            segs: [blank; MAX_SEGS], nsegs: 0,
            bumpers: [
                Bumper { c: V2::new(-0.068, 0.705), r: 0.026, lit: 0.0 },
                Bumper { c: V2::new(0.068, 0.705), r: 0.026, lit: 0.0 },
                Bumper { c: V2::new(0.0, 0.625), r: 0.026, lit: 0.0 },
            ],
            lines: [Line { x0: 0.0, x1: 0.0, y: 0.0, kind: 0, id: 0 }; 16], nlines: 0,
            ramp: [[0.0; 3]; RAMP_PTS], ramp_s: [0.0; RAMP_PTS], ramp_len: 0.0, target_first: 0,
        };
        let w = 0.004;
        // Outer shell: left wall, the arch over the top, the outer right wall.
        t.push(seg((-0.235, -0.08), (-0.235, 0.82), w, 0.35, K_WALL));
        let (cx, cy, rx, ry) = (0.0175, 0.82, 0.2525, 0.24);
        let n = 30;
        let mut prev = (-0.235, 0.82);
        for i in 1..=n {
            let a = core::f32::consts::PI * (1.0 - i as f32 / n as f32);
            let p = (cx + rx * m::cos(a), cy + ry * m::sin(a));
            t.push(seg(prev, p, w, 0.3, K_WALL));
            prev = p;
        }
        t.push(seg((0.27, 0.82), (0.27, -0.08), w, 0.3, K_WALL));
        // Shooter lane: inner wall, the floor the plunger pushes from, and a one-way gate.
        t.push(seg((0.235, -0.08), (0.235, 0.74), w, 0.3, K_WALL));
        t.push(seg((0.235, 0.040), (0.27, 0.040), w, 0.05, K_WALL));
        let mut gate = seg((0.235, 0.745), (0.27, 0.79), 0.003, 0.2, K_GATE);
        gate.one_way = true;
        t.push(gate);

        // Left orbit lane and the return guide that feeds the left inlane.
        t.push(seg((-0.185, 0.625), (-0.185, 0.80), w, 0.3, K_WALL));
        t.post((-0.185, 0.625), 0.007);
        t.push(seg((-0.235, 0.39), (-0.201, 0.338), w, 0.3, K_GUIDE));

        // Lower playfield, mirrored left and right.
        for &s in &[-1.0f32, 1.0] {
            let p = |x: f32, y: f32| (s * x, y);
            // in/outlane divider and the inlane guide down to the flipper
            t.push(seg(p(0.197, 0.30), p(0.197, 0.205), w, 0.3, K_GUIDE));
            t.push(seg(p(0.197, 0.205), p(0.107, 0.124), w, 0.2, K_GUIDE));
            t.post(p(0.197, 0.30), 0.0055);
            // slingshot: two passive faces, one kicking face toward the middle
            let (a, b, c) = (p(0.153, 0.325), p(0.153, 0.232), p(0.103, 0.203));
            t.push(seg(a, b, 0.006, 0.5, K_RUBBER));
            t.push(seg(b, c, 0.006, 0.5, K_RUBBER));
            let mut k = seg(c, a, 0.006, 0.55, K_SLING);
            k.id = if s < 0.0 { 0 } else { 1 };
            t.push(k);
            t.post(a, 0.007); t.post(b, 0.007); t.post(c, 0.007);
        }
        // Top lanes K I S S: five thin guides with posts on their tips.
        for i in 0..5 {
            let x = -0.12 + 0.06 * i as f32;
            t.push(seg((x, 0.79), (x, 0.855), 0.0045, 0.4, K_LANE));
            t.post((x, 0.79), 0.0055);
        }
        // Ramp mouth: two side walls and a back wall that turns away slow balls.
        t.push(seg((0.082, 0.565), (0.082, 0.645), w, 0.3, K_RAMPWALL));
        t.push(seg((0.158, 0.565), (0.158, 0.645), w, 0.3, K_RAMPWALL));
        t.push(seg((0.082, 0.645), (0.158, 0.645), w, 0.2, K_RAMPWALL));
        t.post((0.082, 0.565), 0.006);
        t.post((0.158, 0.565), 0.006);
        // R O S E drop targets on the right wall, facing the left flipper.
        t.target_first = t.nsegs;
        for i in 0..4 {
            let y0 = 0.405 + 0.031 * (3 - i) as f32; // R at the top, reading down
            let mut tg = seg((0.214, y0), (0.214, y0 + 0.026), 0.005, 0.25, K_TARGET);
            tg.id = i as u8;
            t.push(tg);
        }
        // a backstop close behind the bank so a ball can't nest where a target dropped
        t.push(seg((0.227, 0.395), (0.227, 0.54), w, 0.3, K_WALL));
        t.push(seg((0.214, 0.40), (0.235, 0.385), w, 0.3, K_WALL));
        t.push(seg((0.214, 0.533), (0.235, 0.55), w, 0.3, K_WALL));

        // Lines the ball can cross.
        for i in 0..4 { let x = -0.09 + 0.06 * i as f32; t.line(x - 0.026, x + 0.026, 0.822, L_LANE, i as u8); }
        t.line(-0.235, -0.185, 0.67, L_SPINNER, 0);
        t.line(-0.235, -0.185, 0.77, L_ORBIT, 0);
        t.line(0.197, 0.235, 0.13, L_KICKBACK, 0);
        t.line(-0.197, -0.153, 0.26, L_INLANE, 0);
        t.line(0.153, 0.197, 0.26, L_INLANE, 1);

        // The wire ramp: a Catmull-Rom curve through these points, sampled evenly.
        let ctrl: [[f32; 3]; 13] = [
            [0.12, 0.585, 0.0], [0.12, 0.665, 0.02], [0.125, 0.765, 0.05], [0.11, 0.87, 0.075],
            [0.05, 0.93, 0.085], [-0.03, 0.94, 0.087], [-0.11, 0.91, 0.082], [-0.16, 0.84, 0.072],
            [-0.19, 0.72, 0.058], [-0.205, 0.58, 0.042], [-0.20, 0.46, 0.026], [-0.19, 0.38, 0.012],
            [-0.175, 0.335, 0.0],
        ];
        let nseg = ctrl.len() - 1;
        for i in 0..RAMP_PTS {
            let u = i as f32 / (RAMP_PTS - 1) as f32 * nseg as f32;
            let k = (u as usize).min(nseg - 1);
            let f = u - k as f32;
            let p0 = ctrl[if k == 0 { 0 } else { k - 1 }];
            let p1 = ctrl[k];
            let p2 = ctrl[k + 1];
            let p3 = ctrl[(k + 2).min(nseg)];
            for d in 0..3 {
                let (a, b, c, e) = (p0[d], p1[d], p2[d], p3[d]);
                t.ramp[i][d] = 0.5 * ((2.0 * b) + (-a + c) * f + (2.0 * a - 5.0 * b + 4.0 * c - e) * f * f + (-a + 3.0 * b - 3.0 * c + e) * f * f * f);
            }
        }
        let mut s = 0.0;
        for i in 1..RAMP_PTS {
            let (a, b) = (t.ramp[i - 1], t.ramp[i]);
            s += m::sqrt((b[0] - a[0]).powi(2) + (b[1] - a[1]).powi(2) + (b[2] - a[2]).powi(2));
            t.ramp_s[i] = s;
        }
        t.ramp_len = s;
        t
    }

    /// Point on the ramp at arc length s, and the unit direction there.
    pub fn ramp_at(&self, s: f32) -> ([f32; 3], [f32; 3]) {
        let s = s.max(0.0).min(self.ramp_len);
        let mut i = 1;
        while i < RAMP_PTS - 1 && self.ramp_s[i] < s { i += 1; }
        let (a, b) = (self.ramp[i - 1], self.ramp[i]);
        let l = (self.ramp_s[i] - self.ramp_s[i - 1]).max(1e-6);
        let f = (s - self.ramp_s[i - 1]) / l;
        let p = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
        (p, d)
    }
}

fn closest_on_seg(p: V2, a: V2, b: V2) -> (V2, f32) {
    let ab = b.sub(a);
    let l2 = ab.dot(ab);
    let t = if l2 < 1e-12 { 0.0 } else { (p.sub(a).dot(ab) / l2).max(0.0).min(1.0) };
    (a.add(ab.mul(t)), t)
}

const SLOPE_SIN: f32 = 0.11320; // sin(6.5 degrees)
const SLOPE_COS: f32 = 0.99357;
const _: () = { let _ = TILT_DEG; };
const G_ROLL: f32 = G * (5.0 / 7.0) * FEEL;

impl Game {
    pub fn new(seed: u32) -> Game {
        let fl = |side: f32| {
            let (rest, up) = if side < 0.0 { (-0.56f32, 0.47f32) } else { (core::f32::consts::PI + 0.56, core::f32::consts::PI - 0.47) };
            Flipper { pivot: V2::new(side * 0.095, 0.11), len: 0.078, r0: 0.0125, r1: 0.0065, rest, up, angle: rest, omega: 0.0, held: false }
        };
        Game {
            t: Table::build(),
            flippers: [fl(-1.0), fl(1.0)],
            balls: [Ball::off(); MAX_BALLS],
            events: [Event::default(); MAX_EVENTS], nevents: 0,
            time: 0.0, acc: 0.0, rng: seed | 1, input: 0, prev_input: 0,
            mode: 0, score: 0, ball_no: 0, balls_per_game: 3, bonus: 0, bonus_mult: 1,
            lanes: [false; 4], skill_lane: -1, skill_until: 0.0, targets_down: [false; 4], target_reset_at: -1.0,
            lock_lit: false, locks: 0, multiball: false, jackpots: 0, kickback_lit: false, ball_save_until: 0.0,
            tilt_meter: 0.0, tilted: false, plunger: 0.0, spinner_angle: 0.0, spinner_speed: 0.0, lips_open: 0.0,
            combo_until: 0.0, combo: 0, saucer_cool: 0.0, serve_pending: -1.0, autolaunch_at: -1.0, high_score: 0,
        }
    }

    fn rand(&mut self) -> f32 {
        self.rng ^= self.rng << 13; self.rng ^= self.rng >> 17; self.rng ^= self.rng << 5;
        (self.rng >> 8) as f32 / (1u32 << 24) as f32
    }

    fn emit(&mut self, kind: u8, id: u8, speed: f32, p: V2) {
        if self.nevents < MAX_EVENTS { self.events[self.nevents] = Event { kind, id, speed, x: p.x, y: p.y }; self.nevents += 1; }
    }

    fn award(&mut self, pts: u64, bonus: u64) {
        if self.mode == 1 && !self.tilted { self.score += pts; self.bonus += bonus; }
    }

    pub fn in_play(&self) -> usize {
        self.balls.iter().filter(|b| matches!(b.st, BallState::Play | BallState::Ramp | BallState::Held)).count()
    }

    fn serve(&mut self) {
        if let Some(i) = self.balls.iter().position(|b| b.st == BallState::Off) {
            self.balls[i] = Ball::off();
            self.balls[i].st = BallState::Play;
            self.balls[i].p = V2::new(PLUNGER_X, PLUNGER_REST_Y);
        }
    }

    pub fn start_game(&mut self) {
        for b in self.balls.iter_mut() { *b = Ball::off(); }
        self.mode = 1; self.score = 0; self.ball_no = 1; self.locks = 0; self.lock_lit = false; self.multiball = false;
        self.jackpots = 0; self.kickback_lit = true;
        self.targets_down = [false; 4];
        self.emit(ev::GAME_START, 0, 0.0, V2::default());
        self.start_ball();
    }

    fn start_ball(&mut self) {
        self.bonus = 0; self.bonus_mult = 1; self.lanes = [false; 4]; self.tilted = false; self.tilt_meter = 0.0;
        self.skill_lane = (self.rand() * 4.0) as i8 % 4; self.skill_until = f32::MAX;
        self.ball_save_until = f32::MAX; // armed until launch
        self.serve();
        let n = self.ball_no;
        self.emit(ev::NEW_BALL, n, 0.0, V2::default());
    }

    fn end_ball(&mut self) {
        if !self.tilted {
            let b = self.bonus * self.bonus_mult as u64;
            self.score += b;
            self.emit(ev::BONUS, self.bonus_mult, b as f32, V2::default());
        }
        if self.ball_no >= self.balls_per_game {
            self.mode = 2;
            if self.score > self.high_score { self.high_score = self.score; }
            for b in self.balls.iter_mut() { *b = Ball::off(); }
            self.emit(ev::GAME_OVER, 0, 0.0, V2::default());
        } else {
            self.ball_no += 1;
            self.start_ball();
        }
    }

    /// Advance by `dt` seconds of wall time with the given input bits.
    pub fn update(&mut self, dt: f32, input: u32) {
        self.nevents = 0;
        self.input = input;
        self.acc += dt.max(0.0).min(0.1);
        let mut n = 0;
        while self.acc >= STEP && n < 24 {
            self.step();
            self.acc -= STEP;
            n += 1;
        }
        if n == 24 { self.acc = 0.0; }
    }

    fn pressed(&self, bit: u32) -> bool { self.input & bit != 0 && self.prev_input & bit == 0 }
    fn released(&self, bit: u32) -> bool { self.input & bit == 0 && self.prev_input & bit != 0 }

    fn step(&mut self) {
        let dt = STEP;
        self.time += dt;
        if self.pressed(IN_START) && self.mode != 1 { self.start_game(); }

        // Flippers follow the buttons unless the table is tilted or not in play.
        let live = self.mode == 1 && !self.tilted;
        for (i, bit) in [(0usize, IN_LEFT), (1usize, IN_RIGHT)] {
            let held = live && self.input & bit != 0;
            if held != self.flippers[i].held {
                let p = self.flippers[i].pivot;
                self.emit(if held { ev::FLIP_UP } else { ev::FLIP_DOWN }, i as u8, 0.0, p);
                if held { self.lane_change(i == 1); }
            }
            self.flippers[i].held = held;
        }

        // Plunger: hold to pull, release to fire the ball sitting on it.
        if self.input & IN_PLUNGE != 0 && self.mode == 1 { self.plunger = (self.plunger + dt / 0.85).min(1.0); }
        if self.released(IN_PLUNGE) { let p = self.plunger; self.fire_plunger(p); }
        if self.input & IN_PLUNGE == 0 && !self.released(IN_PLUNGE) { self.plunger = (self.plunger - dt * 12.0).max(0.0); }
        if self.autolaunch_at > 0.0 && self.time >= self.autolaunch_at { self.autolaunch_at = -1.0; self.fire_plunger(0.82); }

        // Nudges
        for (bit, dir) in [(IN_NUDGE_L, V2::new(0.32, 0.12)), (IN_NUDGE_R, V2::new(-0.32, 0.12)), (IN_NUDGE_UP, V2::new(0.0, 0.38))] {
            if self.pressed(bit) && self.mode == 1 && !self.tilted { self.nudge(dir); }
        }
        self.tilt_meter = (self.tilt_meter - dt * 0.5).max(0.0);

        // Physics
        let h = dt / SUBSTEPS as f32;
        for _ in 0..SUBSTEPS {
            for i in 0..2 {
                // The coil accelerates the flipper over its first few milliseconds, which
                // spreads shot angles along the bat instead of every tip shot leaving alike.
                let f = &mut self.flippers[i];
                let target = if f.held { f.up } else { f.rest };
                let dir = if target > f.angle { 1.0 } else { -1.0 };
                let top = if f.held { 38.0 } else { 18.0 };
                let accel = if f.held { 38.0 / 0.022 } else { 18.0 / 0.01 };
                let mut w = f.omega * dir;
                if w < 0.0 { w = 0.0; }
                w = (w + accel * h).min(top);
                let d = (target - f.angle).abs();
                let mv = (w * h).min(d);
                f.angle += mv * dir;
                f.omega = if mv < w * h { 0.0 } else { w * dir };
            }
            for bi in 0..MAX_BALLS {
                match self.balls[bi].st {
                    BallState::Play => self.sub_play(bi, h),
                    BallState::Ramp => self.sub_ramp(bi, h),
                    _ => {}
                }
            }
            self.ball_vs_ball();
        }
        for bi in 0..MAX_BALLS {
            match self.balls[bi].st {
                BallState::Held => self.tick_held(bi, dt),
                BallState::Play => { self.check_drain(bi); self.check_stuck(bi, dt); }
                _ => {}
            }
        }

        // Timed things
        self.spinner_angle += self.spinner_speed * dt;
        self.spinner_speed *= 1.0 - 1.6 * dt;
        if self.spinner_speed.abs() < 0.5 { self.spinner_speed = 0.0; }
        for b in self.t.bumpers.iter_mut() { b.lit = (b.lit - dt * 4.0).max(0.0); }
        let want_open = if self.lock_lit || self.multiball { 1.0 } else { 0.0 };
        self.lips_open += (want_open - self.lips_open) * (dt * 4.0).min(1.0);
        if self.target_reset_at > 0.0 && self.time >= self.target_reset_at {
            self.target_reset_at = -1.0;
            self.targets_down = [false; 4];
            for i in 0..4 { let k = self.t.target_first + i; self.t.segs[k].active = true; }
            self.emit(ev::TARGETS_RESET, 0, 0.0, V2::default());
        }
        if self.time > self.skill_until { self.skill_lane = -1; }
        if self.serve_pending > 0.0 && self.time >= self.serve_pending {
            self.serve_pending = -1.0;
            self.serve();
        }
        if self.multiball && self.in_play() <= 1 && self.balls.iter().all(|b| b.st != BallState::Held) {
            self.multiball = false;
            self.emit(ev::MULTIBALL_END, 0, 0.0, V2::default());
        }
        self.prev_input = self.input;
    }

    fn lane_change(&mut self, right: bool) {
        if self.mode != 1 { return; }
        let l = self.lanes;
        self.lanes = if right { [l[3], l[0], l[1], l[2]] } else { [l[1], l[2], l[3], l[0]] };
        if self.skill_lane >= 0 && self.ball_save_until == f32::MAX {
            self.skill_lane = if right { (self.skill_lane + 1) % 4 } else { (self.skill_lane + 3) % 4 };
        }
    }

    fn fire_plunger(&mut self, power: f32) {
        self.plunger = 0.0;
        if power < 0.04 { return; }
        for i in 0..MAX_BALLS {
            let b = &mut self.balls[i];
            if b.st == BallState::Play && b.p.x > 0.236 && b.p.y < 0.09 && b.v.len() < 0.3 {
                b.v = V2::new(0.0, 0.37 + power * 2.33);
                let p = b.p;
                self.emit(ev::LAUNCH, (power * 100.0) as u8, power, p);
                if self.ball_save_until == f32::MAX { self.ball_save_until = self.time + 12.0; self.skill_until = self.time + 7.0; }
                break;
            }
        }
    }

    fn nudge(&mut self, dir: V2) {
        for b in self.balls.iter_mut() {
            if b.st == BallState::Play && b.p.x < 0.236 { b.v = b.v.add(dir); }
        }
        self.tilt_meter += 1.0;
        self.emit(ev::NUDGE, 0, dir.x, V2::default());
        if self.tilt_meter >= 4.5 {
            self.tilted = true;
            self.emit(ev::TILT, 0, 0.0, V2::default());
        } else if self.tilt_meter >= 2.5 {
            self.emit(ev::TILT_WARN, 0, 0.0, V2::default());
        }
    }

    fn sub_play(&mut self, bi: usize, h: f32) {
        let mut b = self.balls[bi];
        let prev = b.p;
        b.v.y -= G_ROLL * SLOPE_SIN * h;
        b.v = b.v.mul(1.0 - 0.06 * h);
        let sp = b.v.len();
        if sp > MAX_SPEED { b.v = b.v.mul(MAX_SPEED / sp); }
        b.p = b.p.add(b.v.mul(h));

        // static segments
        for k in 0..self.t.nsegs {
            let s = self.t.segs[k];
            if !s.active { continue; }
            let (q, _) = closest_on_seg(b.p, s.a, s.b);
            let d = b.p.sub(q);
            let rr = BALL_R + s.r;
            let d2 = d.dot(d);
            if d2 >= rr * rr { continue; }
            let dist = m::sqrt(d2).max(1e-7);
            let mut nrm = d.mul(1.0 / dist);
            if s.one_way {
                let side = s.b.sub(s.a).perp();
                if b.p.sub(s.a).dot(side) < 0.0 { continue; }
                if dist < 1e-6 { nrm = side.mul(1.0 / side.len()); }
            }
            let vn = b.v.dot(nrm);
            b.p = b.p.add(nrm.mul(rr - dist));
            if vn < 0.0 {
                let impact = -vn;
                let e = if impact < 0.06 { 0.0 } else { s.e };
                b.v = b.v.sub(nrm.mul((1.0 + e) * vn));
                // a touch of friction along the surface
                let vt = b.v.sub(nrm.mul(b.v.dot(nrm)));
                b.v = b.v.sub(vt.mul(0.02 * (impact * 4.0).min(1.0)));
                let qp = q;
                match s.kind {
                    K_SLING if impact > 0.25 => {
                        let out = b.v.dot(nrm);
                        let kick = 0.7;
                        if out < kick { b.v = b.v.add(nrm.mul(kick - out)); }
                        self.emit(ev::SLING, s.id, impact, qp);
                        self.award(110, 10);
                    }
                    K_TARGET if impact > 0.3 && nrm.x < -0.6 => {
                        self.t.segs[k].active = false;
                        let id = s.id as usize;
                        self.targets_down[id] = true;
                        self.emit(ev::TARGET, s.id, impact, qp);
                        self.award(2_500, 1_500);
                        if self.targets_down.iter().all(|&d| d) { self.targets_complete(); }
                    }
                    K_RUBBER | K_SLING => { if impact > 0.15 { self.emit(ev::RUBBER, s.kind, impact, qp); self.award(10, 0); } }
                    _ => { if impact > 0.12 { self.emit(ev::WALL, s.kind, impact, qp); } }
                }
            }
        }
        // pop bumpers
        for k in 0..3 {
            let bm = self.t.bumpers[k];
            let d = b.p.sub(bm.c);
            let rr = BALL_R + bm.r;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = bm.c.add(nrm.mul(rr));
            let vn = b.v.dot(nrm);
            let vt = b.v.sub(nrm.mul(vn));
            let out = (-vn * 0.45).max(0.95);
            b.v = vt.mul(0.9).add(nrm.mul(out));
            if self.time - b.last_hit[0] > 0.05 {
                b.last_hit[0] = self.time;
                self.t.bumpers[k].lit = 1.0;
                self.emit(ev::BUMPER, k as u8, -vn, bm.c);
                let pts = 1_000 * self.bonus_mult as u64;
                self.award(pts, 100);
            }
        }
        // flippers
        for i in 0..2 {
            let f = self.flippers[i];
            let u = V2::new(m::cos(f.angle), m::sin(f.angle));
            let rel = b.p.sub(f.pivot);
            let t = (rel.dot(u) / f.len).max(0.0).min(1.0);
            let q = f.pivot.add(u.mul(t * f.len));
            let rad = f.r0 + (f.r1 - f.r0) * t;
            let d = b.p.sub(q);
            let rr = BALL_R + rad;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = b.p.add(nrm.mul(rr - dist));
            let c = q.add(nrm.mul(rad));
            let vs = c.sub(f.pivot).perp().mul(f.omega);
            let vrel = b.v.sub(vs);
            let vn = vrel.dot(nrm);
            if vn < 0.0 {
                let e = if -vn < 0.1 { 0.0 } else { 0.25 };
                let mut vr = vrel.sub(nrm.mul((1.0 + e) * vn));
                let vt = vr.sub(nrm.mul(vr.dot(nrm)));
                vr = vr.sub(vt.mul(0.04));
                b.v = vr.add(vs);
                if -vn > 0.2 { self.emit(ev::FLIPPER_HIT, i as u8, -vn, c); }
            }
        }
        // crossing lines
        for k in 0..self.t.nlines {
            let ln = self.t.lines[k];
            let crossed = (prev.y - ln.y) * (b.p.y - ln.y) <= 0.0 && prev.y != b.p.y;
            if !crossed || b.p.x < ln.x0 || b.p.x > ln.x1 { continue; }
            let up = b.p.y > prev.y;
            self.cross_line(&mut b, ln, up);
        }
        // the lips saucer
        if self.saucer_cool < self.time {
            let d = b.p.sub(SAUCER);
            // a slow ball drops in anywhere in the hole; a fast one only dead centre
            let (dl, sp) = (d.len(), b.v.len());
            if dl < SAUCER_R && (sp < 1.4 || (dl < 0.008 && sp < 3.6)) {
                b.st = BallState::Held;
                b.timer = 0.0;
                b.v = V2::default();
                self.balls[bi] = b;
                self.saucer_enter(bi);
                return;
            }
        }
        // the ramp mouth
        let d = b.p.sub(RAMP_MOUTH);
        if d.x.abs() < 0.036 && d.y.abs() < 0.02 && b.v.y > 0.35 {
            let (_, dir) = self.t.ramp_at(0.0);
            let dir2 = V2::new(dir[0], dir[1]);
            let sv = b.v.dot(dir2).max(0.0) / (dir[0] * dir[0] + dir[1] * dir[1]).max(0.5).sqrt();
            b.st = BallState::Ramp;
            b.s = 0.0;
            b.sv = sv;
            self.emit(ev::RAMP_IN, 0, sv, b.p);
        }
        self.balls[bi] = b;
    }

    fn cross_line(&mut self, b: &mut Ball, ln: Line, up: bool) {
        match ln.kind {
            L_LANE => {
                let i = ln.id as usize;
                let p = b.p;
                if self.skill_lane == i as i8 && self.time < self.skill_until {
                    self.skill_lane = -1; self.skill_until = 0.0;
                    self.award(25_000, 0);
                    self.emit(ev::SKILL, ln.id, 0.0, p);
                } else if self.skill_lane >= 0 {
                    self.skill_lane = -1; self.skill_until = 0.0;
                }
                if !self.lanes[i] { self.lanes[i] = true; self.award(750, 500); } else { self.award(250, 100); }
                self.emit(ev::LANE, ln.id, b.v.len(), p);
                if self.lanes.iter().all(|&l| l) {
                    self.lanes = [false; 4];
                    if self.bonus_mult < 6 { self.bonus_mult += 1; }
                    self.award(10_000, 2_000);
                    if !self.kickback_lit { self.kickback_lit = true; self.emit(ev::KICKBACK_LIT, 0, 0.0, p); }
                    self.emit(ev::LANES_DONE, self.bonus_mult, 0.0, p);
                }
            }
            L_SPINNER => {
                let s = b.v.y.abs();
                self.spinner_speed = s * 160.0 * if up { 1.0 } else { -1.0 };
                let spins = (s * 6.0) as u64 + 1;
                self.award(200 * spins, 50 * spins);
                self.emit(ev::SPIN, spins as u8, s, b.p);
            }
            L_ORBIT if up && b.v.y > 0.5 => {
                self.award(7_500, 1_000);
                self.combo_shot(b.p);
                self.emit(ev::ORBIT, 0, b.v.y, b.p);
            }
            L_KICKBACK if !up && self.kickback_lit && !self.tilted => {
                self.kickback_lit = false;
                b.v = V2::new(-0.05, 2.35);
                self.emit(ev::KICKBACK, 0, 0.0, b.p);
            }
            L_INLANE if !up => {
                self.award(1_000, 250);
                self.emit(ev::LANE, 10 + ln.id, b.v.len(), b.p);
            }
            _ => {}
        }
    }

    fn combo_shot(&mut self, p: V2) {
        if self.time < self.combo_until { self.combo += 1; } else { self.combo = 0; }
        self.combo_until = self.time + 3.5;
        if self.combo > 0 {
            let c = self.combo;
            self.award(15_000 * c as u64, 0);
            self.emit(ev::COMBO, c, 0.0, p);
        }
    }

    fn targets_complete(&mut self) {
        self.award(25_000, 5_000);
        self.target_reset_at = self.time + 1.5;
        if !self.multiball && !self.lock_lit {
            self.lock_lit = true;
            self.emit(ev::LOCK_LIT, self.locks, 0.0, SAUCER);
        }
        self.emit(ev::TARGETS_DONE, 0, 0.0, V2::default());
    }

    fn saucer_enter(&mut self, bi: usize) {
        self.emit(ev::SAUCER_IN, 0, 0.0, SAUCER);
        self.award(5_000, 1_000);
        if self.lock_lit && !self.multiball && self.mode == 1 && !self.tilted {
            self.locks += 1;
            let n = self.locks;
            self.award(15_000, 0);
            if n >= 3 {
                // Lips multiball: every locked ball comes back out, one after another.
                self.lock_lit = false;
                self.multiball = true;
                self.locks = 0;
                self.jackpots = 0;
                let mut k = 0.0;
                for b in self.balls.iter_mut() {
                    if b.st == BallState::Locked || b.st == BallState::Held { b.st = BallState::Held; b.timer = -0.6 - k; k += 0.7; }
                }
                self.ball_save_until = self.time + 15.0;
                self.award(50_000, 0);
                self.emit(ev::MULTIBALL, 0, 0.0, SAUCER);
                // top up to three balls if fewer were locked
                let have = self.balls.iter().filter(|b| b.st != BallState::Off).count();
                for _ in have..3 { self.serve(); self.autolaunch_at = self.time + 1.2; }
            } else {
                self.balls[bi].st = BallState::Locked;
                self.lock_lit = false;
                self.emit(ev::LOCK, n, 0.0, SAUCER);
                if self.in_play() == 0 { self.serve_pending = self.time + 1.2; self.autolaunch_at = self.time + 1.9; }
            }
        } else if self.multiball {
            self.award(0, 0);
        }
    }

    fn tick_held(&mut self, bi: usize, dt: f32) {
        let b = &mut self.balls[bi];
        b.timer += dt;
        b.p = b.p.add(SAUCER.sub(b.p).mul((dt * 12.0).min(1.0)));
        b.z = -0.008 * (b.timer.max(0.0) * 6.0).min(1.0);
        if b.timer >= 0.9 {
            let dir = V2::new(0.34, -0.94);
            b.st = BallState::Play;
            b.p = SAUCER.add(dir.mul(0.02));
            b.v = dir.mul(1.25);
            b.z = 0.0;
            self.saucer_cool = self.time + 0.35;
            self.emit(ev::SAUCER_OUT, 0, 0.0, SAUCER);
        }
    }

    fn sub_ramp(&mut self, bi: usize, h: f32) {
        let mut b = self.balls[bi];
        let (_, d) = self.t.ramp_at(b.s);
        // height above the floor the table stands on changes with both slope and climb
        let dh = d[2] * SLOPE_COS + d[1] * SLOPE_SIN;
        b.sv -= G_ROLL * dh * h;
        b.sv -= b.sv * 0.25 * h;
        b.s += b.sv * h;
        let (p, d2) = self.t.ramp_at(b.s);
        b.p = V2::new(p[0], p[1]);
        b.z = p[2];
        b.v = V2::new(d2[0] * b.sv, d2[1] * b.sv);
        if b.s <= 0.0 {
            b.st = BallState::Play;
            b.z = 0.0;
            b.p = V2::new(RAMP_MOUTH.x, RAMP_MOUTH.y - 0.03);
            b.v = V2::new(0.0, -b.sv.abs().max(0.2));
            self.emit(ev::RAMP_FAIL, 0, 0.0, b.p);
        } else if b.s >= self.t.ramp_len {
            b.st = BallState::Play;
            b.z = 0.0;
            b.v = V2::new(d2[0], d2[1]).mul(b.sv.max(0.4) / (d2[0] * d2[0] + d2[1] * d2[1]).max(1e-4).sqrt());
            let p = b.p;
            self.balls[bi] = b;
            self.ramp_made(p);
            return;
        }
        self.balls[bi] = b;
    }

    fn ramp_made(&mut self, p: V2) {
        self.award(10_000, 3_000);
        self.combo_shot(p);
        if self.multiball {
            self.jackpots += 1;
            let j = self.jackpots;
            self.award(250_000 * j as u64, 0);
            self.emit(ev::JACKPOT, j as u8, 0.0, p);
        }
        self.emit(ev::RAMP_DONE, 0, 0.0, p);
    }

    fn check_drain(&mut self, bi: usize) {
        if self.balls[bi].p.y > -0.04 { return; }
        let p = self.balls[bi].p;
        self.balls[bi].st = BallState::Off;
        if self.mode != 1 { return; }
        if self.time < self.ball_save_until && !self.tilted {
            self.emit(ev::BALL_SAVE, 0, 0.0, p);
            self.serve();
            self.autolaunch_at = self.time + 0.7;
            return;
        }
        self.emit(ev::DRAIN, 0, 0.0, p);
        let left = self.in_play() + if self.serve_pending > 0.0 { 1 } else { 0 };
        if left == 0 { self.end_ball(); }
    }

    /// A ball that sits still away from the plunger for three seconds gets a small shove.
    fn check_stuck(&mut self, bi: usize, dt: f32) {
        let b = &mut self.balls[bi];
        if b.st != BallState::Play || b.p.x > 0.236 { b.timer = 0.0; return; }
        if b.v.len() < 0.03 { b.timer += dt; } else { b.timer = 0.0; }
        if b.timer > 3.0 {
            b.timer = 0.0;
            let x = (self.rng % 200) as f32 / 1000.0 - 0.1;
            b.v = V2::new(x, 0.45);
            self.emit(ev::NUDGE, 1, 0.0, V2::default());
        }
    }

    fn ball_vs_ball(&mut self) {
        for i in 0..MAX_BALLS {
            if self.balls[i].st != BallState::Play { continue; }
            for j in i + 1..MAX_BALLS {
                if self.balls[j].st != BallState::Play { continue; }
                let d = self.balls[j].p.sub(self.balls[i].p);
                let dist = d.len();
                if dist >= 2.0 * BALL_R || dist < 1e-7 { continue; }
                let n = d.mul(1.0 / dist);
                let pen = 2.0 * BALL_R - dist;
                self.balls[i].p = self.balls[i].p.sub(n.mul(pen * 0.5));
                self.balls[j].p = self.balls[j].p.add(n.mul(pen * 0.5));
                let rv = self.balls[j].v.sub(self.balls[i].v).dot(n);
                if rv < 0.0 {
                    let jn = -(1.0 + 0.9) * rv * 0.5;
                    self.balls[i].v = self.balls[i].v.sub(n.mul(jn));
                    self.balls[j].v = self.balls[j].v.add(n.mul(jn));
                    let p = self.balls[i].p;
                    self.emit(ev::WALL, 99, -rv, p);
                }
            }
        }
    }
}

/// Plain exports for the browser build. State goes out through fixed float arrays.
pub mod ffi {
    use super::*;

    static mut GAME: Option<Game> = None;
    pub const STATE_LEN: usize = 128;
    static mut STATE: [f32; STATE_LEN] = [0.0; STATE_LEN];
    static mut EVENTS: [f32; MAX_EVENTS * 5] = [0.0; MAX_EVENTS * 5];
    pub const GEOM_REC: usize = 9;
    static mut GEOM: [f32; (MAX_SEGS + 16 + RAMP_PTS + 16) * GEOM_REC] = [0.0; (MAX_SEGS + 16 + RAMP_PTS + 16) * GEOM_REC];
    static mut GEOM_N: usize = 0;

    #[allow(static_mut_refs)]
    fn g() -> &'static mut Game { unsafe { GAME.as_mut().unwrap() } }

    #[no_mangle] pub extern "C" fn pb_init(seed: u32) {
        unsafe { GAME = Some(Game::new(seed)); }
        build_geom();
    }

    #[allow(static_mut_refs)]
    fn build_geom() {
        let gm = g();
        let mut recs: [[f32; GEOM_REC]; 300] = [[0.0; GEOM_REC]; 300];
        let mut n = 0;
        for k in 0..gm.t.nsegs {
            let s = gm.t.segs[k];
            recs[n] = [1.0, s.a.x, s.a.y, s.b.x, s.b.y, s.r, s.kind as f32, s.id as f32, if s.one_way { 1.0 } else { 0.0 }]; n += 1;
        }
        for (i, b) in gm.t.bumpers.iter().enumerate() { recs[n] = [2.0, b.c.x, b.c.y, b.r, i as f32, 0.0, 0.0, 0.0, 0.0]; n += 1; }
        for (i, f) in gm.flippers.iter().enumerate() {
            recs[n] = [3.0, f.pivot.x, f.pivot.y, f.len, f.r0, f.r1, f.rest, f.up, i as f32]; n += 1;
        }
        for i in 0..RAMP_PTS { let p = gm.t.ramp[i]; recs[n] = [4.0, p[0], p[1], p[2], i as f32, 0.0, 0.0, 0.0, 0.0]; n += 1; }
        for k in 0..gm.t.nlines { let l = gm.t.lines[k]; recs[n] = [5.0, l.x0, l.x1, l.y, l.kind as f32, l.id as f32, 0.0, 0.0, 0.0]; n += 1; }
        recs[n] = [6.0, SAUCER.x, SAUCER.y, SAUCER_R, 0.0, 0.0, 0.0, 0.0, 0.0]; n += 1;
        recs[n] = [7.0, RAMP_MOUTH.x, RAMP_MOUTH.y, BALL_R, PLUNGER_X, PLUNGER_REST_Y, 0.0, 0.0, 0.0]; n += 1;
        unsafe {
            for i in 0..n { for j in 0..GEOM_REC { GEOM[i * GEOM_REC + j] = recs[i][j]; } }
            GEOM_N = n;
        }
    }

    #[no_mangle] pub extern "C" fn pb_geom_ptr() -> *const f32 { unsafe { core::ptr::addr_of!(GEOM) as *const f32 } }
    #[no_mangle] pub extern "C" fn pb_geom_count() -> usize { unsafe { GEOM_N } }
    #[no_mangle] pub extern "C" fn pb_state_ptr() -> *const f32 { unsafe { core::ptr::addr_of!(STATE) as *const f32 } }
    #[no_mangle] pub extern "C" fn pb_events_ptr() -> *const f32 { unsafe { core::ptr::addr_of!(EVENTS) as *const f32 } }
    #[no_mangle] pub extern "C" fn pb_score() -> f64 { g().score as f64 }
    #[no_mangle] pub extern "C" fn pb_high_score() -> f64 { g().high_score as f64 }
    #[no_mangle] pub extern "C" fn pb_set_high_score(v: f64) { g().high_score = v as u64; }
    #[no_mangle] pub extern "C" fn pb_bonus() -> f64 { g().bonus as f64 }
    /// Test hooks: 1 lights the lock, 2 puts two balls in the lock, 3 completes K I S S.
    #[no_mangle] pub extern "C" fn pb_debug(cmd: u32) {
        let gm = g();
        match cmd {
            1 => { gm.lock_lit = true; }
            2 => { gm.lock_lit = true; gm.locks = 2; }
            3 => { gm.lanes = [true; 4]; }
            _ => {}
        }
    }

    /// Step the game; returns how many events were written.
    #[allow(static_mut_refs)]
    #[no_mangle] pub extern "C" fn pb_update(dt: f32, input: u32) -> usize {
        let gm = g();
        gm.update(dt, input);
        let n = gm.nevents;
        unsafe {
            for i in 0..n {
                let e = gm.events[i];
                let o = i * 5;
                EVENTS[o] = e.kind as f32; EVENTS[o + 1] = e.id as f32; EVENTS[o + 2] = e.speed; EVENTS[o + 3] = e.x; EVENTS[o + 4] = e.y;
            }
            let s = &mut STATE;
            s[0] = gm.mode as f32;
            s[1] = gm.ball_no as f32;
            s[2] = gm.in_play() as f32;
            s[3] = gm.bonus_mult as f32;
            s[4] = gm.tilt_meter;
            s[5] = if gm.tilted { 1.0 } else { 0.0 };
            s[6] = if gm.ball_save_until == f32::MAX { 1.0 } else { (gm.ball_save_until - gm.time).max(0.0) };
            s[7] = gm.plunger;
            s[8] = gm.flippers[0].angle;
            s[9] = gm.flippers[1].angle;
            s[10] = gm.spinner_angle;
            s[11] = gm.lips_open;
            s[12] = gm.locks as f32;
            s[13] = if gm.multiball { 1.0 } else { 0.0 };
            s[14] = if gm.kickback_lit { 1.0 } else { 0.0 };
            s[15] = gm.time;
            for i in 0..4 { s[16 + i] = if gm.lanes[i] { 1.0 } else if gm.skill_lane == i as i8 { 2.0 } else { 0.0 }; }
            for i in 0..4 { s[20 + i] = if gm.targets_down[i] { 1.0 } else { 0.0 }; }
            s[24] = if gm.lock_lit { 1.0 } else { 0.0 };
            for i in 0..3 { s[25 + i] = gm.t.bumpers[i].lit; }
            s[28] = gm.jackpots as f32;
            s[29] = gm.combo as f32;
            s[30] = if gm.time < gm.combo_until { 1.0 } else { 0.0 };
            s[31] = gm.balls_per_game as f32;
            for i in 0..MAX_BALLS {
                let b = gm.balls[i];
                let o = 64 + i * 8;
                s[o] = match b.st { BallState::Off => 0.0, BallState::Play => 1.0, BallState::Ramp => 2.0, BallState::Held => 3.0, BallState::Locked => 4.0 };
                s[o + 1] = b.p.x; s[o + 2] = b.p.y; s[o + 3] = b.z; s[o + 4] = b.v.x; s[o + 5] = b.v.y;
            }
        }
        n
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_launched_ball_reaches_the_top_and_comes_back_into_play() {
        let mut g = Game::new(7);
        g.start_game();
        // pull fully then release
        for _ in 0..240 { g.update(STEP, IN_PLUNGE); }
        g.update(STEP, 0);
        let mut max_y: f32 = 0.0;
        let mut entered_field = false;
        for _ in 0..240 * 4 {
            g.update(STEP, 0);
            let b = g.balls.iter().find(|b| b.st != BallState::Off).unwrap();
            max_y = max_y.max(b.p.y);
            if b.p.x < 0.2 { entered_field = true; }
        }
        assert!(max_y > 0.9, "ball should go around the arch, max y {max_y}");
        assert!(entered_field, "ball should leave the shooter lane");
    }

    #[test]
    fn an_untouched_game_ends_after_three_balls() {
        let mut g = Game::new(3);
        g.start_game();
        let mut t = 0.0;
        while g.mode == 1 && t < 600.0 {
            // launch whatever sits in the lane, never flip
            for _ in 0..200 { g.update(STEP, IN_PLUNGE); }
            g.update(STEP, 0);
            for _ in 0..240 * 20 { g.update(STEP, 0); if g.mode != 1 { break; } }
            t += 21.0;
        }
        assert_eq!(g.mode, 2, "game should end");
    }

    #[test]
    fn the_flipper_sends_a_cradled_ball_up_the_table() {
        let mut g = Game::new(5);
        g.start_game();
        // place a ball resting on the left flipper near its tip
        let f = g.flippers[0];
        let u = V2::new(m::cos(f.angle), m::sin(f.angle));
        let at = f.pivot.add(u.mul(0.05)).add(u.perp().mul(f.r0 + BALL_R + 0.001));
        g.balls[0] = Ball::off();
        g.balls[0].st = BallState::Play;
        g.balls[0].p = at;
        for _ in 0..30 { g.update(STEP, 0); }
        for _ in 0..24 { g.update(STEP, IN_LEFT); }
        let v = g.balls[0].v;
        assert!(v.y > 2.0, "flip should send the ball up fast, got {} {}", v.x, v.y);
    }
}


#[cfg(test)]
mod shots {
    use super::*;

    /// Cradle a ball on a flipper, let it roll down for `wait` steps, flip, and record what it hits.
    fn shoot(side: usize, wait: usize) -> Vec<u8> {
        let mut g = Game::new(11);
        g.start_game();
        g.ball_save_until = 0.0;
        let f = g.flippers[side];
        let u = V2::new(m::cos(f.angle), m::sin(f.angle));
        let at = f.pivot.add(u.mul(0.012 + wait as f32 * 0.0018)).add(u.perp().mul(if side == 0 { 1.0 } else { -1.0 } * (f.r0 + BALL_R + 0.0005)));
        g.balls[0] = Ball::off();
        g.balls[0].st = BallState::Play;
        g.balls[0].p = at;
        let bit = if side == 0 { IN_LEFT } else { IN_RIGHT };
        let mut seen = vec![];
        let mut crossed = false;
        for k in 0..(wait + 240 * 3) {
            let inp = if k >= 2 && k < 62 { bit } else { 0 };
            g.update(STEP, inp);
            if g.balls[0].p.y > 0.58 && !crossed && g.balls[0].v.y > 0.0 && k < 200 { crossed = true; println!("cross side {side} pos {wait}: x={:.3} speed {:.2}", g.balls[0].p.x, g.balls[0].v.len()); }
            if k == 26 { let b = g.balls[0]; println!("side {side} wait {wait}: v=({:.2},{:.2}) |v|={:.2} angle={:.0}deg at ({:.3},{:.3})", b.v.x, b.v.y, b.v.len(), b.v.y.atan2(b.v.x).to_degrees(), b.p.x, b.p.y); }
            for e in &g.events[..g.nevents] { if !seen.contains(&e.kind) && e.kind > 3 { seen.push(e.kind); } }
        }
        seen
    }

    #[test]
    fn every_main_shot_can_be_made_from_a_flipper() {
        let names = [(ev::RAMP_DONE, "ramp"), (ev::ORBIT, "orbit"), (ev::SAUCER_IN, "lips"), (ev::TARGET, "targets"), (ev::BUMPER, "bumpers"), (ev::LANE, "lanes"), (ev::SPIN, "spinner")];
        let mut report = String::new();
        for side in 0..2 {
            for wait in 0..40 {
                let seen = shoot(side, wait);
                let hits: Vec<&str> = names.iter().filter(|(k, _)| seen.contains(k)).map(|(_, n)| *n).collect();
                report += &format!("side {side} wait {wait:2}: {}\n", hits.join(" "));
            }
        }
        println!("{report}");
        for (_, n) in names { assert!(report.contains(n), "no flipper shot reached {n}\n{report}"); }
    }
}

#[cfg(test)]
mod soak {
    use super::*;

    /// A crude player: flip when a ball comes near a flipper, launch at random power.
    /// Checks that balls never leave the cabinet or go NaN, and tallies what happens.
    #[test]
    fn many_games_with_a_simple_player() {
        let mut tally = [0u32; 40];
        let mut total_time = 0.0;
        for seed in 1..=24u32 {
            let mut g = Game::new(seed * 7919);
            g.start_game();
            let mut r = seed.wrapping_mul(2654435761) | 1;
            let mut rnd = move || { r ^= r << 13; r ^= r >> 17; r ^= r << 5; (r >> 8) as f32 / (1u32 << 24) as f32 };
            let mut hold = [0i32; 2];
            let mut plunge = 0i32;
            let mut steps = 0;
            while g.mode == 1 && steps < 240 * 900 {
                let mut inp = 0;
                for b in g.balls.iter() {
                    if b.st != BallState::Play { continue; }
                    if b.p.y < 0.2 && b.p.y > 0.08 && b.v.y < 0.0 {
                        let side = if b.p.x < 0.0 { 0 } else { 1 };
                        if b.p.x.abs() < 0.17 && hold[side] <= 0 && rnd() < 0.08 { hold[side] = 40; }
                    }
                    if b.p.x > 0.236 && b.p.y < 0.07 && b.v.len() < 0.05 && plunge == 0 { plunge = 60 + (rnd() * 140.0) as i32; }
                }
                if hold[0] > 0 { inp |= IN_LEFT; hold[0] -= 1; }
                if hold[1] > 0 { inp |= IN_RIGHT; hold[1] -= 1; }
                if plunge > 1 { inp |= IN_PLUNGE; plunge -= 1; } else if plunge == 1 { plunge = 0; }
                g.update(STEP, inp);
                for e in &g.events[..g.nevents] { tally[e.kind as usize] += 1; }
                for b in g.balls.iter() {
                    if matches!(b.st, BallState::Play | BallState::Ramp) {
                        assert!(b.p.x.is_finite() && b.p.y.is_finite(), "NaN ball, seed {seed}");
                        assert!(b.p.x > -0.25 && b.p.x < 0.29 && b.p.y > -0.1 && b.p.y < 1.08, "ball escaped at ({}, {}) seed {seed}", b.p.x, b.p.y);
                    }
                }
                steps += 1;
            }
            total_time += steps as f32 * STEP;
        }
        let name = |k: u8| match k { 4 => "bumper", 5 => "sling", 6 => "lane", 7 => "target", 8 => "spin", 10 => "ramp", 11 => "ramp-fail", 12 => "saucer", 14 => "lock", 15 => "multiball", 16 => "jackpot", 17 => "drain", 18 => "save", 19 => "kickback", 20 => "kiss-done", 21 => "rose-done", 22 => "orbit", 23 => "skill", 35 => "nudge(stuck)", 26 => "game-over", _ => "" };
        let mut out = format!("{:.0} s of play\n", total_time);
        for k in 0..40u8 { if !name(k).is_empty() { out += &format!("{}={} ", name(k), tally[k as usize]); } }
        println!("{out}");
        assert!(tally[26] >= 20, "games should end");
    }
}
