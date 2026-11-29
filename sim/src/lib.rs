//! SexOS Kiss pinball: table geometry, ball physics and game rules.
//!
//! The mechanics follow Graveyard Pinball by Anderson Mancini one for one (studied from
//! its shipped code with his encouragement): the centre post and its reborn window, the
//! outlane flank posts, drop-target banks with a guard target, the three-ball lock, the
//! portal, orbit tracking, the slow-motion "mage" zones, the jackpot pot, extra balls and
//! the mini-game offers. Only the theme differs. His numbers are in his table units; they
//! are converted here with K, the ratio of his ball radius to ours.
//!
//! The table lies in the playfield plane: x runs across (metres, 0 at the centre line),
//! y runs up the table from the flippers to the arch. Gravity pulls down the slope (-y).
//! The core has no dependencies and keeps all state in fixed arrays, so the same code can
//! be compiled for the browser (wasm32, see `ffi`) and later for SexOS natively.

pub mod m {
    //! The only float functions the core needs, so a no_std port can swap in libm.
    #[inline] pub fn sqrt(x: f32) -> f32 { x.sqrt() }
    #[inline] pub fn sin(x: f32) -> f32 { x.sin() }
    #[inline] pub fn cos(x: f32) -> f32 { x.cos() }
    #[inline] pub fn atan2(y: f32, x: f32) -> f32 { y.atan2(x) }
}

pub const BALL_R: f32 = 0.0135;
/// His ball radius (0.055 units) over ours: divide his lengths and speeds by K.
pub const K: f32 = 0.055 / BALL_R;
pub const MAX_BALLS: usize = 4;
pub const STEP: f32 = 1.0 / 240.0;
const SUBSTEPS: usize = 4;
const G_ROLL: f32 = 9.81 * (5.0 / 7.0);
const SLOPE_SIN: f32 = 0.11320; // sin(6.5 degrees)
const SLOPE_COS: f32 = 0.99357;
const MAX_SPEED: f32 = 40.0 / K;
const DRAIN_Y: f32 = 0.02;

// Surface kinds (shared with the renderer).
pub const K_WALL: u8 = 0;
pub const K_RUBBER: u8 = 1;
pub const K_SLING: u8 = 2;
pub const K_GUIDE: u8 = 3;
pub const K_GATE: u8 = 4;
pub const K_TARGET: u8 = 5;
pub const K_LANE: u8 = 6;
pub const K_RAMPWALL: u8 = 7;

// Restitution, as Rapier combines his ball (0.4) with each surface (average).
const E_WALL: f32 = 0.325;
const E_BUMPER: f32 = 0.45;
const E_FLIPPER: f32 = 0.25;
const E_TARGET: f32 = 0.375;
const E_RUBBER: f32 = 0.45;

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
    pub const CHERRY: u8 = 12;
    pub const EJECT: u8 = 13;
    pub const LOCK: u8 = 14;
    pub const MULTIBALL: u8 = 15;
    pub const JACKPOT: u8 = 16;
    pub const DRAIN: u8 = 17;
    pub const POST: u8 = 18;
    pub const REBORN: u8 = 19;
    pub const FLANK: u8 = 20;
    pub const FLANK_RESET: u8 = 21;
    pub const GUARD: u8 = 22;
    pub const BANK: u8 = 23;
    pub const TARGET_RESET: u8 = 24;
    pub const PORTAL: u8 = 25;
    pub const PORTAL_EXIT: u8 = 26;
    pub const ORBIT: u8 = 27;
    pub const CUPID: u8 = 28;
    pub const MULTIBALL_END: u8 = 29;
    pub const NUDGE: u8 = 30;
    pub const LAUNCH: u8 = 31;
    pub const FLIP_UP: u8 = 32;
    pub const FLIP_DOWN: u8 = 33;
    pub const SERVE: u8 = 34;
    pub const GAME_START: u8 = 35;
    pub const GAME_OVER: u8 = 36;
    pub const BONUS: u8 = 37;
    pub const EXTRA_BALL: u8 = 38;
    pub const EXTRA_WINDOW: u8 = 39;
    pub const EXTRA_USED: u8 = 40;
    pub const JACKPOT_LIT: u8 = 41;
    pub const MULTIPLIER: u8 = 42;
    pub const SLING_MULT: u8 = 43;
    pub const BOOST: u8 = 44;
    pub const MINI_START: u8 = 45;
    pub const MINI_ABORT: u8 = 46;
    pub const SAFETY: u8 = 47;
    pub const NEW_BALL: u8 = 48;
    pub const HIT: u8 = 49;
    pub const VALENTINE: u8 = 50;
    pub const LOCK_TIMEOUT: u8 = 51;
}

// Input bits.
pub const IN_LEFT: u32 = 1;
pub const IN_RIGHT: u32 = 2;
pub const IN_PLUNGE: u32 = 4;
pub const IN_NUDGE: u32 = 8;
pub const IN_START: u32 = 64;

#[derive(Clone, Copy, Default, Debug)]
pub struct V2 { pub x: f32, pub y: f32 }
impl V2 {
    pub const fn new(x: f32, y: f32) -> Self { V2 { x, y } }
    #[inline] pub fn add(self, o: V2) -> V2 { V2::new(self.x + o.x, self.y + o.y) }
    #[inline] pub fn sub(self, o: V2) -> V2 { V2::new(self.x - o.x, self.y - o.y) }
    #[inline] pub fn mul(self, k: f32) -> V2 { V2::new(self.x * k, self.y * k) }
    #[inline] pub fn dot(self, o: V2) -> f32 { self.x * o.x + self.y * o.y }
    #[inline] pub fn len(self) -> f32 { m::sqrt(self.dot(self)) }
    #[inline] pub fn perp(self) -> V2 { V2::new(-self.y, self.x) }
}

#[derive(Clone, Copy)]
pub struct Seg { pub a: V2, pub b: V2, pub r: f32, pub e: f32, pub kind: u8, pub id: u8, pub one_way: bool, pub active: bool }

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum BallState { Off, Play, Ramp, Portal, Locked }

#[derive(Clone, Copy)]
pub struct Ball {
    pub st: BallState, pub p: V2, pub v: V2, pub z: f32, pub s: f32, pub sv: f32,
    pub still: f32, pub dwell: f32, pub no_lock_until: f32, pub no_portal_until: f32,
    pub orbit_at: f32, pub portal_at: f32, pub portal_from: V2, pub slot: i8, pub locked_at: f32,
    pub pre_speed: f32, pub last_contact: [f32; 8],
}
impl Ball {
    const fn off() -> Self {
        Ball { st: BallState::Off, p: V2::new(0.0, 0.0), v: V2::new(0.0, 0.0), z: 0.0, s: 0.0, sv: 0.0,
            still: 0.0, dwell: 0.0, no_lock_until: 0.0, no_portal_until: 0.0, orbit_at: -1.0, portal_at: 0.0,
            portal_from: V2::new(0.0, 0.0), slot: -1, locked_at: 0.0, pre_speed: 0.0, last_contact: [-9.0; 8] }
    }
}

/// A line the ball can cross (lanes, spinner): x0..x1 at height y.
#[derive(Clone, Copy)]
pub struct Line { pub x0: f32, pub x1: f32, pub y: f32, pub kind: u8, pub id: u8 }
const L_LANE: u8 = 1;
const L_SPINNER: u8 = 2;

#[derive(Clone, Copy)]
pub struct Zone { pub x0: f32, pub x1: f32, pub y0: f32, pub y1: f32 }
impl Zone { fn has(&self, p: V2) -> bool { p.x >= self.x0 && p.x <= self.x1 && p.y >= self.y0 && p.y <= self.y1 } }

pub const RAMP_PTS: usize = 64;
pub const MAX_SEGS: usize = 180;
pub const MAX_EVENTS: usize = 96;

// ---- where things are (metres) ----
pub const BUMPERS: [(f32, f32); 3] = [(-0.068, 0.705), (0.068, 0.705), (0.0, 0.625)];
pub const BUMPER_R: f32 = 0.026;
pub const CHERRIES: [(f32, f32); 4] = [(-0.168, 0.455), (-0.162, 0.49), (0.168, 0.575), (0.17, 0.61)];
pub const CHERRY_R: f32 = 0.0065;
pub const FLANK: [(f32, f32); 2] = [(-0.216, 0.20), (0.216, 0.20)];
pub const POST_R: f32 = 0.032 / K;
pub const CENTRE_POST: V2 = V2::new(0.0, 0.058);
/// The lips: a scoop in the middle of the table that keeps up to three balls.
pub const LOCK: V2 = V2::new(0.025, 0.528);
pub const LOCK_R: f32 = 0.02;
pub const LOCK_SLOTS: [(f32, f32); 3] = [(0.003, 0.536), (0.025, 0.530), (0.047, 0.536)];
const LOCK_EJECT_DIR: V2 = V2::new(0.42, -0.91);
/// The rose portal (his crypt portal) and where it lets the ball out.
pub const PORTAL: V2 = V2::new(-0.098, 0.535);
pub const PORTAL_R: V2 = V2::new(0.034, 0.028);
pub const PORTAL_EXIT: V2 = V2::new(0.0, 0.775);
const PORTAL_EXIT_OFFSETS: [f32; 3] = [0.0, -0.022, 0.022];
const RAMP_MOUTH: V2 = V2::new(0.12, 0.605);
pub const PLUNGER_X: f32 = 0.2525;
pub const PLUNGER_REST_Y: f32 = 0.040 + 0.004 + BALL_R;
const PLUNGER_TRAVEL: f32 = 0.18 / K;
const ORBIT_ENTRY: Zone = Zone { x0: -0.235, x1: -0.185, y0: 0.63, y1: 0.73 };
const ORBIT_EXIT: Zone = Zone { x0: 0.10, x1: 0.235, y0: 0.80, y1: 1.0 };
pub const CUPID_ZONES: [Zone; 2] = [
    Zone { x0: -0.118, x1: -0.088, y0: 0.775, y1: 0.80 },
    Zone { x0: 0.088, x1: 0.118, y0: 0.775, y1: 0.80 },
];

// ---- his tuning, converted ----
mod cfg {
    use super::K;
    pub const FLIP_UP: f32 = 38.0;
    pub const FLIP_DOWN: f32 = 18.0;
    pub const PLUNGE_PULL_SECS: f32 = 0.4;
    pub const PLUNGE_MIN: f32 = 1.5 / K;
    pub const PLUNGE_MAX: f32 = 11.0 / K;
    pub const LOCK_MAX_SPEED: f32 = 0.4 / K;
    pub const LOCK_DWELL: f32 = 0.35;
    pub const LOCK_CAPACITY: usize = 3;
    pub const LOCK_HOLD: f32 = 10.0;
    pub const LOCK_EJECT_SPEED: f32 = 6.0 / K;
    pub const LOCK_SPREAD: f32 = 0.12;
    pub const LOCK_NO_LOCK: f32 = 1.5;
    pub const MB_DELAY: f32 = 1.2;
    pub const MB_STAGGER: f32 = 0.4;
    pub const PORTAL_MIN_RISE: f32 = 0.15 / K;
    pub const PORTAL_SUCK: f32 = 0.4;
    pub const PORTAL_HOLD: f32 = 2.4;
    pub const PORTAL_EXIT_SPEED: f32 = 1.5 / K;
    pub const PORTAL_COOLDOWN: f32 = 4.0;
    pub const ORBIT_MIN_RISE: f32 = 0.3 / K;
    pub const ORBIT_SECS: f32 = 6.0;
    pub const CUPID_COOLDOWN: f32 = 4.0;
    pub const CUPID_MIN_RISE: f32 = 0.3 / K;
    pub const POST_HOLD: f32 = 10.0;
    pub const POST_REBORN_WINDOW: f32 = 8.0;
    pub const POST_REBORN_POWER: f32 = 0.9;
    pub const POST_RISE: f32 = 0.3;
    pub const POST_E: f32 = 0.375;
    pub const POST_WARN: f32 = 1.6;
    pub const FLANK_E: f32 = 0.4;
    pub const FLANK_RISE: f32 = 0.3;
    pub const FLANK_BOUNCE: f32 = 0.06;
    pub const FLANK_KICK: f32 = 1.7 / K;
    pub const FLANK_LEAN: f32 = 0.35;
    pub const SLING_KICK: f32 = 1.6 / K;
    pub const SLING_MIN: f32 = 0.7 / K;
    pub const SLING_COOLDOWN: f32 = 0.12;
    pub const TARGET_MIN: f32 = 1.2 / K;
    pub const GUARD_SECS: f32 = 14.0;
    pub const TARGET_REST: f32 = 0.7;
    pub const TARGET_REST_SPEED: f32 = 0.4 / K;
    pub const NUDGE_SPEED: [f32; 2] = [1.5 / K, 2.0 / K];
    pub const NUDGE_SPREAD: f32 = 1.75;
    pub const NUDGE_COOLDOWN: f32 = 0.4;
    pub const STUCK_SPEED: f32 = 0.15 / K;
    pub const STUCK_SECS: f32 = 3.0;
    pub const CONTACT_MIN: f32 = 0.35 / K;
    pub const CONTACT_COOLDOWN: f32 = 0.07;
    pub const BUMPER_COOLDOWN: f32 = 0.06;
}

/// His session rules (vGt), unchanged.
mod rules {
    pub const BALLS: u8 = 3;
    pub const POINTS_PER_BONUS: u64 = 10;
    pub const MIN_HIT_SPEED: f32 = 1.2 / super::K;
    pub const MULT_EVERY: u32 = 12;
    pub const MULT_MAX: u32 = 5;
    pub const LOCK_POINTS: u64 = 5_000;
    pub const MB_FACTOR: u64 = 3;
    pub const PORTAL_POINTS: u64 = 2_500;
    pub const BOOST_SECS: f32 = 10.0;
    pub const BOOST_FACTOR: u64 = 2;
    pub const JACKPOT_BASE: f64 = 500_000.0;
    pub const JACKPOT_SHARE: f64 = 0.2;
    pub const JACKPOT_BANKS: usize = 2;
    pub const BANK_POINTS: u64 = 5_000;
    pub const SLING_POINTS: u64 = 150;
    pub const SLING_MULT_MAX: u32 = 5;
    pub const THORN_ORBITS: u32 = 6;
    pub const DOVE_ORBITS: u32 = 4;
    pub const MINI_DELAY: f32 = 2.4;
    pub const MINI_COOLDOWN: f32 = 45.0;
    pub const EXTRA_WINDOW: f32 = 14.0;
    pub const EXTRA_MAX_PER_GAME: u32 = 3;
    pub const EXTRA_MAX_BANKED: u32 = 2;
    pub const EXTRA_MILESTONES: [u64; 2] = [300_000, 900_000];
    pub const VALENTINE_JACKPOTS: u32 = 3;
    pub const VALENTINE_SECS: f32 = 10.0;
    // what each thing is worth (his manifest): lanterns 50, cauldrons 100, tombs 75, pots 40
    pub const LANE_SCORE: u64 = 50;
    pub const BUMPER_SCORE: u64 = 100;
    pub const TARGET_SCORE: u64 = 75;
    pub const CHERRY_SCORE: u64 = 40;
}
pub const MINI_DOVE: u8 = 0;
pub const MINI_THORN: u8 = 1;
pub const MINI_KISS: u8 = 2;

#[derive(Clone, Copy, Default)]
pub struct Event { pub kind: u8, pub id: u8, pub speed: f32, pub x: f32, pub y: f32 }

pub struct Table {
    pub segs: [Seg; MAX_SEGS],
    pub nsegs: usize,
    pub lines: [Line; 8],
    pub nlines: usize,
    pub ramp: [[f32; 3]; RAMP_PTS],
    pub ramp_s: [f32; RAMP_PTS],
    pub ramp_len: f32,
    pub target_first: usize,
}

#[derive(Clone, Copy)]
pub struct Flipper { pub pivot: V2, pub len: f32, pub r0: f32, pub r1: f32, pub rest: f32, pub up: f32, pub angle: f32, pub omega: f32, pub held: bool }

#[derive(Clone, Copy, Default)]
pub struct Post { pub up: bool, pub until: f32, pub rise: f32, pub armed: bool, pub lowered_at: f32, pub reborn_used: bool }
#[derive(Clone, Copy, Default)]
pub struct Flank { pub up: bool, pub solid: bool, pub rise: f32, pub hit_at: f32 }
#[derive(Clone, Copy, Default)]
pub struct Target { pub down: bool, pub rest: f32 }
#[derive(Clone, Copy, Default)]
struct Multiball { start_at: f32, queue: [i8; 3], n: usize, next: usize }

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
    hold_balls: bool,
    // table objects
    pub post: Post,
    pub flank: [Flank; 2],
    pub targets: [Target; 6],
    pub plunger: f32,
    plunger_speed: f32,
    pub spinner_angle: f32,
    pub spinner_speed: f32,
    pub bumper_lit: [f32; 3],
    last_bumper: [f32; 3],
    sling_kick_at: [f32; 2],
    mb: Multiball,
    pub multiball_active: bool,
    pub portal_ball: i8,
    portal_uses: u32,
    pub portal_exited_at: f32,
    cupid_until: [f32; 2],
    pub safe_until: f32,
    last_nudge: f32,
    // session (his wGt)
    pub mode: u8, // 0 attract, 1 game, 2 game over
    pub score: u64,
    pub ball_no: u8,
    pub multiplier: u32,
    pub bonus: u64,
    ball_hits: u32,
    pub locks: u8,
    pub boost: f32,
    pub sling_mult: u32,
    sling_sides: u8,
    pub orbits: u32,
    pub mini: i8,
    mini_pending: i8,
    mini_wait: f32,
    mini_used: bool,
    since_mini: f32,
    pub playing: u8,
    jackpot_set: u8,
    pub pot: f64,
    pub jackpot_lit: bool,
    banks: u8,
    jackpot_total: u64,
    pub jackpots: u32,
    jackpots_since_valentine: u32,
    pub valentine: f32,
    // extra balls (his bGt)
    pub extra_banked: u32,
    extra_awarded: u32,
    pub extra_window: f32,
    extra_bat_awarded: bool,
    extra_milestones: usize,
    pub high_score: u64,
}

fn seg(a: (f32, f32), b: (f32, f32), r: f32, e: f32, kind: u8) -> Seg {
    Seg { a: V2::new(a.0, a.1), b: V2::new(b.0, b.1), r, e, kind, id: 0, one_way: false, active: true }
}

impl Table {
    fn push(&mut self, s: Seg) -> usize { let i = self.nsegs; if i < MAX_SEGS { self.segs[i] = s; self.nsegs += 1; } i }
    fn post(&mut self, c: (f32, f32), r: f32) { self.push(seg(c, c, r, E_RUBBER, K_RUBBER)); }
    fn line(&mut self, x0: f32, x1: f32, y: f32, kind: u8, id: u8) { self.lines[self.nlines] = Line { x0, x1, y, kind, id }; self.nlines += 1; }

    pub fn build() -> Table {
        let blank = seg((0.0, 0.0), (0.0, 0.0), 0.0, 0.0, 0);
        let mut t = Table {
            segs: [blank; MAX_SEGS], nsegs: 0, lines: [Line { x0: 0.0, x1: 0.0, y: 0.0, kind: 0, id: 0 }; 8], nlines: 0,
            ramp: [[0.0; 3]; RAMP_PTS], ramp_s: [0.0; RAMP_PTS], ramp_len: 0.0, target_first: 0,
        };
        let w = 0.004;
        // Outer shell: left wall, the arch over the top, the outer right wall.
        t.push(seg((-0.235, -0.08), (-0.235, 0.82), w, E_WALL, K_WALL));
        let (cx, cy, rx, ry) = (0.0175, 0.82, 0.2525, 0.24);
        let n = 30;
        let mut prev = (-0.235, 0.82);
        for i in 1..=n {
            let a = core::f32::consts::PI * (1.0 - i as f32 / n as f32);
            let p = (cx + rx * m::cos(a), cy + ry * m::sin(a));
            t.push(seg(prev, p, w, E_WALL, K_WALL));
            prev = p;
        }
        t.push(seg((0.27, 0.82), (0.27, -0.08), w, E_WALL, K_WALL));
        // Shooter lane: inner wall and a one-way gate at the top.
        t.push(seg((0.235, -0.08), (0.235, 0.74), w, E_WALL, K_WALL));
        t.push(seg((0.235, 0.040), (0.27, 0.040), w, 0.05, K_WALL));
        let mut gate = seg((0.235, 0.745), (0.27, 0.79), 0.003, 0.2, K_GATE);
        gate.one_way = true;
        t.push(gate);
        // Left orbit lane (FORK).
        t.push(seg((-0.185, 0.625), (-0.185, 0.80), w, E_WALL, K_WALL));
        t.post((-0.185, 0.625), 0.007);
        // A one-way gate at the top of the orbit: orbit shots pass up through it, while a
        // plunge coming round the arch the other way is turned into the top lanes.
        let mut og = seg((-0.233, 0.812), (-0.187, 0.802), 0.003, 0.25, K_GATE);
        og.one_way = true;
        t.push(og);
        // the return from the orbit splits over the divider post: inlane or outlane
        t.push(seg((-0.235, 0.39), (-0.206, 0.348), w, E_WALL, K_GUIDE));

        // Lower playfield, mirrored left and right.
        for &s in &[-1.0f32, 1.0] {
            let p = |x: f32, y: f32| (s * x, y);
            t.push(seg(p(0.197, 0.30), p(0.197, 0.205), w, E_WALL, K_GUIDE));
            t.push(seg(p(0.197, 0.205), p(0.107, 0.124), w, 0.2, K_GUIDE));
            t.post(p(0.197, 0.30), 0.0055);
            let (a, b, c) = (p(0.153, 0.325), p(0.153, 0.232), p(0.103, 0.203));
            t.push(seg(a, b, 0.006, E_RUBBER, K_RUBBER));
            t.push(seg(b, c, 0.006, E_RUBBER, K_RUBBER));
            let mut k = seg(c, a, 0.006, E_RUBBER, K_SLING);
            k.id = if s < 0.0 { 0 } else { 1 };
            t.push(k);
            t.post(a, 0.007); t.post(b, 0.007); t.post(c, 0.007);
        }
        // Top lanes (his lanterns): four guides make three lanes.
        for i in 0..4 {
            let x = -0.09 + 0.06 * i as f32;
            t.push(seg((x, 0.79), (x, 0.855), 0.0045, 0.4, K_LANE));
            t.post((x, 0.79), 0.0055);
        }
        // The lips scoop: a soft back wall that takes the pace off a ball shot into it.
        let mut prev = None;
        for i in 0..=6 {
            let a = 0.35 + (core::f32::consts::PI - 0.7) * i as f32 / 6.0;
            let p = (LOCK.x + 0.028 * m::cos(a), LOCK.y + 0.024 * m::sin(a));
            if let Some(q) = prev { t.push(seg(q, p, 0.004, 0.08, K_RUBBER)); }
            prev = Some(p);
        }
        // Ramp mouth: two side walls and a back wall that turns away slow balls.
        t.push(seg((0.082, 0.565), (0.082, 0.645), w, E_WALL, K_RAMPWALL));
        t.push(seg((0.158, 0.565), (0.158, 0.645), w, E_WALL, K_RAMPWALL));
        t.push(seg((0.082, 0.645), (0.12, 0.668), w, 0.2, K_RAMPWALL));
        t.push(seg((0.12, 0.668), (0.158, 0.645), w, 0.2, K_RAMPWALL));
        t.post((0.082, 0.565), 0.006);
        t.post((0.158, 0.565), 0.006);
        // Drop targets: the lower bank on the right wall (the middle one guards the drain)
        // and the upper bank on a diagonal below the left top lane.
        t.target_first = t.nsegs;
        for i in 0..3 {
            let y0 = 0.414 + 0.034 * (2 - i) as f32;
            let mut tg = seg((0.214, y0), (0.214, y0 + 0.028), 0.005, E_TARGET, K_TARGET);
            tg.id = i as u8;
            t.push(tg);
        }
        for i in 0..3 {
            let f = i as f32;
            let a = (-0.172 + 0.024 * f, 0.742 - 0.012 * f);
            let b = (a.0 + 0.020, a.1 - 0.010);
            let mut tg = seg(a, b, 0.005, E_TARGET, K_TARGET);
            tg.id = 3 + i as u8;
            t.push(tg);
        }
        t.push(seg((0.227, 0.405), (0.227, 0.52), w, E_WALL, K_WALL));
        t.push(seg((0.214, 0.41), (0.235, 0.395), w, E_WALL, K_WALL));
        t.push(seg((0.214, 0.516), (0.235, 0.535), w, E_WALL, K_WALL));
        t.push(seg((-0.176, 0.748), (-0.183, 0.765), w, E_WALL, K_WALL));

        // Lines the ball can cross.
        for i in 0..3 { let x = -0.06 + 0.06 * i as f32; t.line(x - 0.026, x + 0.026, 0.822, L_LANE, i as u8); }
        t.line(-0.235, -0.185, 0.67, L_SPINNER, 0);

        // The wire ramp: a Catmull-Rom curve through these points, sampled evenly.
        let ctrl: [[f32; 3]; 13] = [
            [0.12, 0.585, 0.0], [0.12, 0.665, 0.02], [0.125, 0.765, 0.05], [0.11, 0.87, 0.075],
            [0.06, 0.95, 0.09], [-0.03, 0.97, 0.095], [-0.11, 0.93, 0.09], [-0.16, 0.86, 0.078],
            [-0.19, 0.72, 0.06], [-0.205, 0.58, 0.042], [-0.20, 0.46, 0.026], [-0.19, 0.38, 0.012],
            [-0.175, 0.335, 0.0],
        ];
        let nseg = ctrl.len() - 1;
        for i in 0..RAMP_PTS {
            let u = i as f32 / (RAMP_PTS - 1) as f32 * nseg as f32;
            let k = (u as usize).min(nseg - 1);
            let f = u - k as f32;
            let p0 = ctrl[if k == 0 { 0 } else { k - 1 }];
            let (p1, p2) = (ctrl[k], ctrl[k + 1]);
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

    pub fn ramp_at(&self, s: f32) -> ([f32; 3], [f32; 3]) {
        let s = s.max(0.0).min(self.ramp_len);
        let mut i = 1;
        while i < RAMP_PTS - 1 && self.ramp_s[i] < s { i += 1; }
        let (a, b) = (self.ramp[i - 1], self.ramp[i]);
        let l = (self.ramp_s[i] - self.ramp_s[i - 1]).max(1e-6);
        let f = (s - self.ramp_s[i - 1]) / l;
        ([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f],
         [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l])
    }
}

fn closest_on_seg(p: V2, a: V2, b: V2) -> V2 {
    let ab = b.sub(a);
    let l2 = ab.dot(ab);
    let t = if l2 < 1e-12 { 0.0 } else { (p.sub(a).dot(ab) / l2).max(0.0).min(1.0) };
    a.add(ab.mul(t))
}

/// Bounce `v` off a surface with normal `n` moving at `vs`; returns the impact speed.
fn bounce(v: &mut V2, n: V2, vs: V2, e: f32, friction: f32) -> f32 {
    let vrel = v.sub(vs);
    let vn = vrel.dot(n);
    if vn >= 0.0 { return 0.0; }
    let e = if -vn < 0.06 { 0.0 } else { e };
    let mut out = vrel.sub(n.mul((1.0 + e) * vn));
    // a little drag along the surface on real impacts; none while simply rolling along it
    let vt = out.sub(n.mul(out.dot(n)));
    out = out.sub(vt.mul(friction * (-vn * 4.0).min(1.0)));
    *v = out.add(vs);
    -vn
}

impl Game {
    pub fn new(seed: u32) -> Game {
        let fl = |side: f32| {
            let (rest, up) = if side < 0.0 { (-0.56f32, 0.47f32) } else { (core::f32::consts::PI + 0.56, core::f32::consts::PI - 0.47) };
            Flipper { pivot: V2::new(side * 0.095, 0.11), len: 0.078, r0: 0.0125, r1: 0.0065, rest, up, angle: rest, omega: 0.0, held: false }
        };
        let mut g = Game {
            t: Table::build(),
            flippers: [fl(-1.0), fl(1.0)],
            balls: [Ball::off(); MAX_BALLS],
            events: [Event::default(); MAX_EVENTS], nevents: 0,
            time: 0.0, acc: 0.0, rng: seed | 1, input: 0, prev_input: 0, hold_balls: true,
            post: Post::default(), flank: [Flank { up: true, solid: true, rise: 1.0, hit_at: -9.0 }; 2], targets: [Target::default(); 6],
            plunger: 0.0, plunger_speed: 0.0, spinner_angle: 0.0, spinner_speed: 0.0, bumper_lit: [0.0; 3], last_bumper: [-9.0; 3],
            sling_kick_at: [-9.0; 2], mb: Multiball::default(), multiball_active: false, portal_ball: -1, portal_uses: 0,
            portal_exited_at: -9.0, cupid_until: [0.0; 2], safe_until: 0.0, last_nudge: -9.0,
            mode: 0, score: 0, ball_no: 1, multiplier: 1, bonus: 0, ball_hits: 0, locks: 0, boost: 0.0, sling_mult: 1, sling_sides: 0,
            orbits: 0, mini: -1, mini_pending: -1, mini_wait: 0.0, mini_used: false, since_mini: 1e9, playing: 1, jackpot_set: 0,
            pot: rules::JACKPOT_BASE, jackpot_lit: false, banks: 0, jackpot_total: 0, jackpots: 0, jackpots_since_valentine: 0, valentine: 0.0,
            extra_banked: 0, extra_awarded: 0, extra_window: 0.0, extra_bat_awarded: false, extra_milestones: 0, high_score: 0,
        };
        g.serve(0);
        g
    }

    fn rand(&mut self) -> f32 {
        self.rng ^= self.rng << 13; self.rng ^= self.rng >> 17; self.rng ^= self.rng << 5;
        (self.rng >> 8) as f32 / (1u32 << 24) as f32
    }
    fn emit(&mut self, kind: u8, id: u8, speed: f32, p: V2) {
        if self.nevents < MAX_EVENTS { self.events[self.nevents] = Event { kind, id, speed, x: p.x, y: p.y }; self.nevents += 1; }
    }
    fn live(&self) -> bool { self.mode == 1 }

    // ---------------------------------------------------------------- balls
    pub fn playing_count(&self) -> usize { self.balls.iter().filter(|b| matches!(b.st, BallState::Play | BallState::Ramp | BallState::Portal)).count() }
    pub fn locked_count(&self) -> usize { self.balls.iter().filter(|b| b.st == BallState::Locked).count() }

    fn place_ball(&mut self, i: usize, p: V2, v: V2) {
        if self.portal_ball == i as i8 { self.portal_ball = -1; }
        let b = &mut self.balls[i];
        *b = Ball::off();
        b.st = BallState::Play; b.p = p; b.v = v;
    }
    fn serve(&mut self, i: usize) {
        self.place_ball(i, V2::new(PLUNGER_X, PLUNGER_REST_Y), V2::default());
        self.emit(ev::SERVE, i as u8, 0.0, V2::new(PLUNGER_X, PLUNGER_REST_Y));
    }
    fn serve_new(&mut self) {
        if let Some(i) = self.balls.iter().position(|b| b.st == BallState::Off) { self.serve(i); }
    }

    // ---------------------------------------------------------------- session
    pub fn start_game(&mut self) {
        if self.live() { return; }
        self.mode = 1;
        self.hold_balls = false;
        self.score = 0; self.ball_no = 1; self.multiplier = 1; self.bonus = 0; self.ball_hits = 0; self.locks = 0;
        self.boost = 0.0; self.sling_mult = 1; self.sling_sides = 0; self.orbits = 0; self.mini = -1; self.mini_pending = -1;
        self.mini_used = false; self.since_mini = 1e9; self.playing = 1; self.jackpot_set = 0; self.pot = rules::JACKPOT_BASE;
        self.jackpot_lit = false; self.banks = 0; self.jackpot_total = 0; self.jackpots = 0; self.jackpots_since_valentine = 0;
        self.valentine = 0.0;
        self.extra_banked = 0; self.extra_awarded = 0; self.extra_window = 0.0; self.extra_bat_awarded = false; self.extra_milestones = 0;
        self.reset_balls();
        self.emit(ev::GAME_START, 0, 0.0, V2::default());
        self.emit(ev::NEW_BALL, 1, 0.0, V2::default());
    }

    fn reset_balls(&mut self) {
        self.safe_until = 0.0; self.portal_ball = -1; self.cupid_until = [0.0; 2];
        self.mb = Multiball::default(); self.multiball_active = false;
        self.reset_post(); self.reset_targets(); self.reset_flanks();
        for b in self.balls.iter_mut() { *b = Ball::off(); }
        self.serve(0);
    }

    fn add(&mut self, pts: u64, share: bool) {
        self.score += pts;
        if share && self.live() { self.pot += pts as f64 * rules::JACKPOT_SHARE; }
        if self.live() {
            let s = self.score - self.jackpot_total;
            while self.extra_milestones < 2 && s >= rules::EXTRA_MILESTONES[self.extra_milestones] {
                self.extra_milestones += 1;
                self.extra_award(1);
            }
        }
    }

    /// A scoring hit on something with a value (his session.hit).
    fn hit(&mut self, value: u64, is_bumper: bool, speed: f32) {
        if !self.live() || speed < rules::MIN_HIT_SPEED { return; }
        let mut pts = value * rules::POINTS_PER_BONUS;
        if self.multiball_active { pts *= rules::MB_FACTOR; }
        if self.boost > 0.0 && is_bumper { pts *= rules::BOOST_FACTOR; }
        self.bonus += value;
        self.add(pts, true);
        self.emit(ev::HIT, if is_bumper { 1 } else { 0 }, pts as f32, V2::default());
        self.ball_hits += 1;
        if self.ball_hits % rules::MULT_EVERY == 0 && self.multiplier < rules::MULT_MAX {
            self.multiplier += 1;
            self.emit(ev::MULTIPLIER, self.multiplier as u8, 0.0, V2::default());
        }
    }

    fn extra_award(&mut self, source: u8) -> bool {
        if self.extra_awarded >= rules::EXTRA_MAX_PER_GAME || self.extra_banked >= rules::EXTRA_MAX_BANKED { return false; }
        self.extra_awarded += 1; self.extra_banked += 1;
        if source == 0 { self.extra_bat_awarded = true; }
        self.emit(ev::EXTRA_BALL, source, 0.0, V2::default());
        true
    }
    fn extra_close(&mut self) { if self.extra_window > 0.0 { self.extra_window = 0.0; self.emit(ev::EXTRA_WINDOW, 0, 0.0, V2::default()); } }
    /// An orbit opens the window; another orbit inside it earns the extra ball.
    fn extra_orbit(&mut self) -> bool {
        if self.extra_window > 0.0 { self.extra_close(); return self.extra_award(0); }
        if self.extra_bat_awarded || self.extra_awarded >= rules::EXTRA_MAX_PER_GAME || self.extra_banked >= rules::EXTRA_MAX_BANKED { return false; }
        self.extra_window = rules::EXTRA_WINDOW;
        self.emit(ev::EXTRA_WINDOW, 1, 0.0, V2::default());
        false
    }

    fn orbit(&mut self, p: V2) {
        self.emit(ev::ORBIT, 0, 0.0, p);
        if !self.live() { return; }
        self.orbits += 1;
        let awarded = self.extra_orbit();
        if self.orbits >= rules::DOVE_ORBITS { self.offer_mini(MINI_DOVE, if awarded { rules::MINI_DELAY } else { 0.0 }); }
        if self.orbits >= rules::THORN_ORBITS { self.offer_mini(MINI_THORN, 0.0); }
    }

    fn offer_mini(&mut self, id: u8, delay: f32) {
        if self.mini_used || self.mini >= 0 || self.mini_pending >= 0 || self.multiball_active || self.since_mini < rules::MINI_COOLDOWN { return; }
        self.mini_used = true;
        if delay > 0.0 { self.mini_pending = id as i8; self.mini_wait = delay; } else { self.start_mini(id); }
    }
    fn start_mini(&mut self, id: u8) { self.mini = id as i8; self.emit(ev::MINI_START, id, 0.0, V2::default()); }
    /// The display reports the end of a mini game.
    pub fn end_mini(&mut self, points: u64, won: bool) {
        if self.mini < 0 { return; }
        self.mini = -1; self.since_mini = 0.0;
        if points > 0 { self.add(points, true); }
        if won { self.extra_award(2); }
    }
    fn abort_mini(&mut self) {
        self.mini_pending = -1;
        if self.mini >= 0 { self.mini = -1; self.since_mini = 0.0; self.emit(ev::MINI_ABORT, 0, 0.0, V2::default()); }
    }

    fn sling(&mut self, side: u8) {
        if !self.live() { return; }
        let pts = rules::SLING_POINTS * self.sling_mult as u64 * if self.multiball_active { rules::MB_FACTOR } else { 1 };
        self.add(pts, true);
        self.sling_sides |= 1 << side;
        if self.sling_sides == 3 && self.sling_mult < rules::SLING_MULT_MAX {
            self.sling_sides = 0;
            self.sling_mult += 1;
            self.emit(ev::SLING_MULT, self.sling_mult as u8, 0.0, V2::default());
        }
    }

    fn bank_done(&mut self, bank: u8) {
        if !self.live() { return; }
        self.add(rules::BANK_POINTS * if self.multiball_active { rules::MB_FACTOR } else { 1 }, true);
        if self.multiplier < rules::MULT_MAX { self.multiplier += 1; self.emit(ev::MULTIPLIER, self.multiplier as u8, 0.0, V2::default()); }
        self.offer_mini(MINI_KISS, rules::MINI_DELAY);
        self.emit(ev::BANK, bank, self.multiplier as f32, V2::default());
        self.banks |= 1 << bank;
        if self.banks.count_ones() as usize >= rules::JACKPOT_BANKS && !self.jackpot_lit && !self.multiball_active {
            self.jackpot_lit = true;
            self.emit(ev::JACKPOT_LIT, 1, 0.0, PORTAL);
        }
    }
    fn jackpot_out(&mut self) {
        self.banks = 0;
        if self.jackpot_lit { self.jackpot_lit = false; self.emit(ev::JACKPOT_LIT, 0, 0.0, V2::default()); }
    }
    fn jackpot(&mut self, p: V2) {
        self.jackpot_set = 0;
        let value = self.pot.round() as u64;
        self.jackpot_total += value;
        self.add(value, false);
        self.pot = rules::JACKPOT_BASE;
        self.jackpots += 1;
        self.jackpots_since_valentine += 1;
        self.emit(ev::JACKPOT, 0, value as f32, p);
    }

    fn drain_session(&mut self) {
        if !self.live() { return; }
        self.abort_mini();
        self.playing = 1;
        let bonus = self.bonus * self.multiplier as u64;
        if bonus > 0 { self.add(bonus, true); self.emit(ev::BONUS, self.multiplier as u8, bonus as f32, V2::default()); }
        let used = if self.extra_banked > 0 { self.extra_banked -= 1; true } else { false };
        self.extra_close(); self.extra_bat_awarded = false;
        if !used && self.ball_no >= rules::BALLS {
            self.pot = rules::JACKPOT_BASE;
            self.mode = 2;
            if self.score > self.high_score { self.high_score = self.score; }
            self.hold_balls = true;
            self.emit(ev::GAME_OVER, 0, 0.0, V2::default());
            return;
        }
        if used { self.emit(ev::EXTRA_USED, 0, 0.0, V2::default()); } else { self.ball_no += 1; }
        self.multiplier = 1; self.bonus = 0; self.ball_hits = 0; self.sling_mult = 1; self.sling_sides = 0; self.orbits = 0;
        self.jackpot_set = 0; self.jackpot_out(); self.mini_used = false; self.mini_pending = -1;
        if self.boost > 0.0 { self.boost = 0.0; self.emit(ev::BOOST, 0, 0.0, V2::default()); }
        self.emit(ev::NEW_BALL, self.ball_no, 0.0, V2::default());
    }

    // ---------------------------------------------------------------- update
    pub fn update(&mut self, dt: f32, input: u32) {
        self.nevents = 0;
        self.input = input;
        self.acc += dt.max(0.0).min(0.1);
        let mut n = 0;
        while self.acc >= STEP && n < 24 { self.step(); self.acc -= STEP; n += 1; }
        if n == 24 { self.acc = 0.0; }
    }
    fn pressed(&self, bit: u32) -> bool { self.input & bit != 0 && self.prev_input & bit == 0 }
    fn released(&self, bit: u32) -> bool { self.input & bit == 0 && self.prev_input & bit != 0 }

    fn step(&mut self) {
        let dt = STEP;
        self.time += dt;
        if self.pressed(IN_START) && !self.live() { self.start_game(); }

        for b in self.balls.iter_mut() { if b.st == BallState::Play { b.pre_speed = b.v.len(); } }
        for (i, bit) in [(0usize, IN_LEFT), (1usize, IN_RIGHT)] {
            let held = self.input & bit != 0;
            if held != self.flippers[i].held {
                let p = self.flippers[i].pivot;
                self.emit(if held { ev::FLIP_UP } else { ev::FLIP_DOWN }, i as u8, 0.0, p);
            }
            self.flippers[i].held = held;
        }
        // plunger: hold to pull (0.4 s to full), release to fire whatever sits on it
        let waiting = self.ball_waits_on_plunger();
        if self.plunger_speed > 0.0 {
            self.plunger = (self.plunger - self.plunger_speed * dt / PLUNGER_TRAVEL).max(0.0);
            if self.plunger <= 0.0 { self.plunger_speed = 0.0; }
        } else if self.input & IN_PLUNGE != 0 && waiting && self.live() {
            self.plunger = (self.plunger + dt / cfg::PLUNGE_PULL_SECS).min(1.0);
        } else if !self.released(IN_PLUNGE) {
            self.plunger = (self.plunger - dt * 6.0).max(0.0);
        }
        if self.released(IN_PLUNGE) { let p = self.plunger; self.release_plunger(p); }
        if self.pressed(IN_NUDGE) { let a = (self.rand() * 2.0 - 1.0) * cfg::NUDGE_SPREAD; self.nudge(a, false); }

        let h = dt / SUBSTEPS as f32;
        for _ in 0..SUBSTEPS {
            for i in 0..2 {
                // the coil accelerates the bat over its first milliseconds, which spreads
                // shot angles along it (Rapier gets the same from the flipper's friction)
                let f = &mut self.flippers[i];
                let target = if f.held { f.up } else { f.rest };
                let dir = if target > f.angle { 1.0 } else { -1.0 };
                let top = if f.held { cfg::FLIP_UP } else { cfg::FLIP_DOWN };
                let accel = if f.held { cfg::FLIP_UP / 0.022 } else { cfg::FLIP_DOWN / 0.01 };
                let mut w = (f.omega * dir).max(0.0);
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
        self.update_safety();
        self.update_post(dt);
        self.update_flanks(dt);
        self.update_target_rest(dt);
        for bi in 0..MAX_BALLS {
            if self.balls[bi].st != BallState::Play { continue; }
            let (p, v) = (self.balls[bi].p, self.balls[bi].v);
            let speed = v.len();
            if !p.x.is_finite() || !p.y.is_finite() { self.lost(bi, 99); continue; }
            if self.in_portal_mouth(bi) { self.enter_portal(bi); continue; }
            self.track_orbit(bi);
            self.track_cupid(bi);
            if !self.multiball_active && self.mb.n == 0 && self.time >= self.balls[bi].no_lock_until
                && self.locked_count() < cfg::LOCK_CAPACITY && speed < cfg::LOCK_MAX_SPEED && p.sub(LOCK).len() < LOCK_R {
                self.balls[bi].dwell += dt;
                if self.balls[bi].dwell >= cfg::LOCK_DWELL { self.lock_ball(bi); continue; }
            } else { self.balls[bi].dwell = 0.0; }
            self.track_still(bi, speed);
            let in_lane = p.x > 0.236;
            if p.y < DRAIN_Y && !in_lane { self.lost(bi, 0); }
            else if p.x < -0.3 || p.x > 0.33 || p.y < -0.2 || p.y > 1.15 { self.lost(bi, 1); }
        }
        self.update_lock();
        self.update_portal();
        self.update_stuck();

        self.spinner_angle += self.spinner_speed * dt;
        self.spinner_speed *= 1.0 - 1.6 * dt;
        if self.spinner_speed.abs() < 0.5 { self.spinner_speed = 0.0; }
        for l in self.bumper_lit.iter_mut() { *l = (*l - dt * 4.0).max(0.0); }
        if self.live() {
            self.since_mini += dt;
            if self.mini_pending >= 0 { self.mini_wait -= dt; if self.mini_wait <= 0.0 { let id = self.mini_pending as u8; self.mini_pending = -1; self.start_mini(id); } }
            if self.extra_window > 0.0 { self.extra_window -= dt; if self.extra_window <= 0.0 { self.extra_window = 0.0; self.emit(ev::EXTRA_WINDOW, 0, 0.0, V2::default()); } }
            if self.boost > 0.0 { self.boost = (self.boost - dt).max(0.0); if self.boost == 0.0 { self.emit(ev::BOOST, 0, 0.0, V2::default()); } }
            // Valentine night (his Halloween night): after three jackpots, when nothing else is on
            if self.valentine > 0.0 { self.valentine = (self.valentine - dt).max(0.0); }
            else if self.jackpots_since_valentine >= rules::VALENTINE_JACKPOTS && self.mini < 0 && self.portal_ball < 0 {
                self.jackpots_since_valentine = 0;
                self.valentine = rules::VALENTINE_SECS;
                self.hold_safety(rules::VALENTINE_SECS);
                self.emit(ev::VALENTINE, 0, rules::VALENTINE_SECS, V2::default());
            }
        } else {
            self.valentine = 0.0;
        }
        self.prev_input = self.input;
    }

    pub fn ball_waits_on_plunger(&self) -> bool {
        self.balls.iter().any(|b| b.st == BallState::Play && b.p.x > 0.236 && b.p.y < PLUNGER_REST_Y + 0.3 / K && b.v.len() < 0.5 / K)
    }

    fn release_plunger(&mut self, power: f32) -> f32 {
        if self.plunger_speed > 0.0 { return 0.0; }
        if power < 0.04 { self.plunger = 0.0; return 0.0; }
        let speed = cfg::PLUNGE_MIN + power * (cfg::PLUNGE_MAX - cfg::PLUNGE_MIN);
        self.plunger_speed = speed;
        for i in 0..MAX_BALLS {
            let b = &mut self.balls[i];
            if b.st == BallState::Play && b.p.x > 0.236 && b.p.y < PLUNGER_REST_Y + 0.02 && b.v.len() < 0.3 {
                b.v = V2::new(0.0, speed);
            }
        }
        self.emit(ev::LAUNCH, (power * 100.0) as u8, power, V2::new(PLUNGER_X, PLUNGER_REST_Y));
        self.set_post(true, 1, cfg::POST_HOLD);
        power
    }

    fn nudge(&mut self, angle: f32, auto: bool) -> bool {
        if self.hold_balls || self.time - self.last_nudge < cfg::NUDGE_COOLDOWN { return false; }
        let r = self.rand();
        let a = cfg::NUDGE_SPEED[0] + r * (cfg::NUDGE_SPEED[1] - cfg::NUDGE_SPEED[0]);
        let mut n = 0;
        for b in self.balls.iter_mut() {
            if b.st != BallState::Play || b.p.x > 0.236 { continue; }
            if auto && b.still < cfg::STUCK_SECS { continue; }
            b.still = 0.0;
            b.v = b.v.add(V2::new(m::sin(angle) * a, m::cos(angle) * a));
            n += 1;
        }
        if n == 0 { return false; }
        self.last_nudge = self.time;
        self.emit(ev::NUDGE, if auto { 1 } else { 0 }, a / cfg::NUDGE_SPEED[1], V2::default());
        true
    }

    fn track_still(&mut self, bi: usize, speed: f32) {
        let p = self.balls[bi].p;
        let exempt = self.hold_balls || p.x > 0.236 || p.sub(LOCK).len() < LOCK_R || self.cradled(p);
        let b = &mut self.balls[bi];
        b.still = if !exempt && speed < cfg::STUCK_SPEED { b.still + STEP } else { 0.0 };
    }
    fn cradled(&self, p: V2) -> bool {
        self.flippers.iter().any(|f| f.held && p.sub(f.pivot).len() <= f.len + f.r1 + BALL_R + 0.05 / K)
    }
    fn update_stuck(&mut self) {
        if self.balls.iter().any(|b| b.st == BallState::Play && b.still >= cfg::STUCK_SECS) {
            let a = (self.rand() * 2.0 - 1.0) * cfg::NUDGE_SPREAD;
            self.nudge(a, true);
        }
    }

    // ---------------------------------------------------------------- posts
    fn set_post(&mut self, up: bool, state: u8, hold: f32) {
        self.post.up = up;
        if up { self.post.until = self.post.until.max(self.time + hold); self.post.armed = false; }
        else if state == 2 { self.post.armed = true; self.post.lowered_at = self.time; }
        self.emit(ev::POST, state, 0.0, CENTRE_POST);
    }
    fn update_post(&mut self, dt: f32) {
        if self.post.up && self.time >= self.post.until { self.set_post(false, 2, 0.0); }
        else if self.post.armed && self.time - self.post.lowered_at > cfg::POST_REBORN_WINDOW {
            self.post.armed = false;
            self.emit(ev::POST, 0, 0.0, CENTRE_POST);
        }
        let k = dt / cfg::POST_RISE;
        let want = if self.post.up { 1.0 } else { 0.0 };
        self.post.rise += (want - self.post.rise).max(-k).min(k);
    }
    fn reset_post(&mut self) {
        let was = self.post.up || self.post.armed;
        self.post.reborn_used = false; self.post.armed = false; self.post.up = false;
        if was { self.emit(ev::POST, 0, 0.0, CENTRE_POST); }
    }
    pub fn hold_safety(&mut self, secs: f32) {
        self.safe_until = self.time + secs;
        self.emit(ev::SAFETY, 1, secs, V2::default());
    }
    fn update_safety(&mut self) {
        if self.safe_until <= 0.0 { return; }
        if self.time >= self.safe_until { self.safe_until = 0.0; self.emit(ev::SAFETY, 0, 0.0, V2::default()); return; }
        if self.post.up { self.post.until = self.post.until.max(self.safe_until); } else { let s = self.safe_until - self.time; self.set_post(true, 1, s); }
        for f in self.flank.iter_mut() {
            if !f.up && self.time - f.hit_at >= cfg::FLANK_BOUNCE { f.up = true; f.solid = true; }
        }
    }
    fn can_reborn(&self) -> bool { self.post.armed && !self.post.reborn_used && self.time - self.post.lowered_at <= cfg::POST_REBORN_WINDOW }

    fn update_flanks(&mut self, dt: f32) {
        let k = dt / cfg::FLANK_RISE;
        for f in self.flank.iter_mut() {
            let want = if f.up { 1.0 } else { 0.0 };
            f.rise += (want - f.rise).max(-k).min(k);
            if !f.up && f.solid && self.time - f.hit_at >= cfg::FLANK_BOUNCE { f.solid = false; }
        }
    }
    fn reset_flanks(&mut self) {
        let mut any = false;
        for f in self.flank.iter_mut() { if !f.up { any = true; f.up = true; f.solid = true; } }
        if any { self.emit(ev::FLANK_RESET, 0, 0.0, V2::default()); }
    }

    // ---------------------------------------------------------------- targets
    fn hit_target(&mut self, i: usize, speed: f32) {
        self.targets[i].down = true;
        self.t.segs[self.t.target_first + i].active = false;
        let bank = if i < 3 { 0 } else { 1 };
        let remaining = (bank * 3..bank * 3 + 3).filter(|&k| !self.targets[k].down).count();
        let s = self.t.segs[self.t.target_first + i];
        let mid = s.a.add(s.b).mul(0.5);
        self.emit(ev::TARGET, i as u8, speed, mid);
        self.hit(rules::TARGET_SCORE, false, speed.max(rules::MIN_HIT_SPEED));
        if i == 1 {
            self.set_post(true, 1, cfg::GUARD_SECS);
            self.emit(ev::GUARD, i as u8, cfg::GUARD_SECS, CENTRE_POST);
        }
        if remaining == 0 { self.bank_done(bank as u8); }
    }
    fn update_target_rest(&mut self, dt: f32) {
        for i in 0..6 {
            if self.targets[i].down { continue; }
            let s = self.t.segs[self.t.target_first + i];
            let touching = self.balls.iter().any(|b| b.st == BallState::Play && b.pre_speed <= cfg::TARGET_REST_SPEED
                && b.p.sub(closest_on_seg(b.p, s.a, s.b)).len() <= BALL_R + s.r + 0.01 / K);
            self.targets[i].rest = if touching { self.targets[i].rest + dt } else { 0.0 };
            if self.targets[i].rest >= cfg::TARGET_REST { self.targets[i].rest = 0.0; self.hit_target(i, cfg::TARGET_MIN + 0.3 / K); }
        }
    }
    fn reset_targets(&mut self) {
        let mut any = false;
        for i in 0..6 { if self.targets[i].down { any = true; self.targets[i].down = false; self.t.segs[self.t.target_first + i].active = true; } }
        if any { self.emit(ev::TARGET_RESET, 0, 0.0, V2::default()); }
    }

    // ---------------------------------------------------------------- lock and multiball
    fn lock_ball(&mut self, bi: usize) {
        let mut used = [false; 3];
        for b in self.balls.iter() { if b.st == BallState::Locked && b.slot >= 0 { used[b.slot as usize] = true; } }
        let slot = used.iter().position(|u| !u).unwrap_or(0);
        let b = &mut self.balls[bi];
        b.st = BallState::Locked; b.slot = slot as i8; b.locked_at = self.time; b.v = V2::default();
        b.p = V2::new(LOCK_SLOTS[slot].0, LOCK_SLOTS[slot].1);
        let count = self.locked_count();
        let full = count >= cfg::LOCK_CAPACITY;
        self.emit(ev::LOCK, count as u8, if full { 1.0 } else { 0.0 }, LOCK);
        if self.live() { self.locks = count as u8; self.add(rules::LOCK_POINTS, true); }
        if full {
            let mut q = [-1i8; 3];
            let mut n = 0;
            for s in 0..3 { if let Some(i) = self.balls.iter().position(|b| b.st == BallState::Locked && b.slot == s as i8) { q[n] = i as i8; n += 1; } }
            self.mb = Multiball { start_at: self.time + cfg::MB_DELAY, queue: q, n, next: 0 };
        } else {
            self.serve_new();
        }
    }
    fn eject(&mut self, bi: usize, reason: u8, k: usize) {
        let a = m::atan2(LOCK_EJECT_DIR.y, LOCK_EJECT_DIR.x) + (k as f32 - 1.0) * cfg::LOCK_SPREAD;
        let d = V2::new(m::cos(a), m::sin(a));
        let b = &mut self.balls[bi];
        b.st = BallState::Play; b.slot = -1; b.dwell = 0.0; b.no_lock_until = self.time + cfg::LOCK_NO_LOCK;
        b.p = LOCK.add(d.mul(LOCK_R + 0.004));
        b.v = d.mul(cfg::LOCK_EJECT_SPEED);
        self.emit(ev::EJECT, reason, 0.0, LOCK);
        if reason == 1 && self.live() { self.locks = self.locks.saturating_sub(1); self.emit(ev::LOCK_TIMEOUT, self.locks, 0.0, LOCK); }
    }
    fn update_lock(&mut self) {
        if self.mb.n > 0 {
            if self.time < self.mb.start_at + self.mb.next as f32 * cfg::MB_STAGGER { return; }
            if self.mb.next == 0 {
                self.multiball_active = true;
                let n = self.mb.n;
                if self.live() { self.locks = 0; self.playing = n as u8; self.jackpot_set = 0; }
                self.emit(ev::MULTIBALL, n as u8, 0.0, LOCK);
            }
            let (i, k) = (self.mb.queue[self.mb.next] as usize, self.mb.next);
            self.eject(i, 2, k);
            self.mb.next += 1;
            if self.mb.next >= self.mb.n { self.mb = Multiball::default(); }
            return;
        }
        for i in 0..MAX_BALLS {
            let b = self.balls[i];
            if b.st == BallState::Locked && self.time - b.locked_at >= cfg::LOCK_HOLD { self.eject(i, 1, b.slot.max(0) as usize); }
        }
    }

    // ---------------------------------------------------------------- portal, orbit, cupid
    fn in_portal_mouth(&self, bi: usize) -> bool {
        if self.portal_ball >= 0 || self.hold_balls || self.time < self.balls[bi].no_portal_until { return false; }
        let b = self.balls[bi];
        let dx = (b.p.x - PORTAL.x) / PORTAL_R.x;
        let dy = (b.p.y - PORTAL.y) / PORTAL_R.y;
        dx * dx + dy * dy <= 1.0 && b.v.y > cfg::PORTAL_MIN_RISE
    }
    fn enter_portal(&mut self, bi: usize) {
        let b = &mut self.balls[bi];
        b.st = BallState::Portal; b.dwell = 0.0; b.portal_at = self.time; b.portal_from = b.p; b.v = V2::default();
        self.portal_ball = bi as i8;
        self.emit(ev::PORTAL, bi as u8, 0.0, PORTAL);
        if self.live() {
            self.add(rules::PORTAL_POINTS * if self.multiball_active { rules::MB_FACTOR } else { 1 }, true);
            if self.jackpot_lit { self.jackpot_out(); self.jackpot(PORTAL); }
        }
    }
    fn portal_exit(&self) -> (V2, V2) {
        let off = PORTAL_EXIT_OFFSETS[self.portal_uses as usize % PORTAL_EXIT_OFFSETS.len()];
        (V2::new(PORTAL_EXIT.x + off, PORTAL_EXIT.y), V2::new(0.0, -cfg::PORTAL_EXIT_SPEED))
    }
    fn update_portal(&mut self) {
        if self.portal_ball < 0 { return; }
        let bi = self.portal_ball as usize;
        let t = self.time - self.balls[bi].portal_at;
        let s = (t / cfg::PORTAL_SUCK).min(1.0);
        let e = s * s * (3.0 - 2.0 * s);
        let from = self.balls[bi].portal_from;
        self.balls[bi].p = from.add(PORTAL.sub(from).mul(e));
        if t < cfg::PORTAL_HOLD { return; }
        let (at, v) = self.portal_exit();
        self.portal_uses += 1;
        self.portal_ball = -1;
        self.portal_exited_at = self.time;
        let b = &mut self.balls[bi];
        b.st = BallState::Play; b.p = at; b.v = v; b.no_portal_until = self.time + cfg::PORTAL_COOLDOWN;
        self.emit(ev::PORTAL_EXIT, bi as u8, 0.0, at);
        if self.live() { self.boost = rules::BOOST_SECS; self.emit(ev::BOOST, 1, rules::BOOST_SECS, at); }
    }
    fn track_orbit(&mut self, bi: usize) {
        let b = self.balls[bi];
        if ORBIT_ENTRY.has(b.p) && b.v.y > cfg::ORBIT_MIN_RISE { self.balls[bi].orbit_at = self.time; }
        else if b.orbit_at >= 0.0 && ORBIT_EXIT.has(b.p) {
            if self.time - b.orbit_at <= cfg::ORBIT_SECS { self.orbit(b.p); }
            self.balls[bi].orbit_at = -1.0;
        } else if b.orbit_at >= 0.0 && self.time - b.orbit_at > cfg::ORBIT_SECS { self.balls[bi].orbit_at = -1.0; }
    }
    fn track_cupid(&mut self, bi: usize) {
        let b = self.balls[bi];
        if b.v.y < cfg::CUPID_MIN_RISE { return; }
        for z in 0..2 {
            if CUPID_ZONES[z].has(b.p) && self.time >= self.cupid_until[z] {
                self.cupid_until[z] = self.time + cfg::CUPID_COOLDOWN;
                self.emit(ev::CUPID, z as u8, bi as f32, b.p);
            }
        }
    }

    // ---------------------------------------------------------------- losing a ball
    fn lost(&mut self, bi: usize, reason: u8) {
        let others = (0..MAX_BALLS).filter(|&i| i != bi && matches!(self.balls[i].st, BallState::Play | BallState::Ramp | BallState::Portal)).count();
        if others == 0 && reason != 99 && self.can_reborn() {
            self.post.reborn_used = true; self.post.armed = false;
            self.emit(ev::REBORN, bi as u8, 0.0, CENTRE_POST);
            self.serve(bi);
            self.plunger = cfg::POST_REBORN_POWER;
            self.release_plunger(cfg::POST_REBORN_POWER);
            return;
        }
        if others == 0 { self.reset_post(); self.reset_targets(); self.reset_flanks(); }
        let p = self.balls[bi].p;
        self.emit(ev::DRAIN, if others == 0 { 1 } else { 0 }, others as f32, p);
        if self.multiball_active && others <= 1 {
            self.multiball_active = false;
            if self.live() { self.playing = 1; }
            self.emit(ev::MULTIBALL_END, 0, 0.0, V2::default());
        }
        if others > 0 {
            self.balls[bi].st = BallState::Off;
            if self.live() { self.playing = others as u8; }
        } else {
            self.serve(bi);
            self.drain_session();
        }
    }

    // ---------------------------------------------------------------- physics
    fn contact(&mut self, bi: usize, kind: u8, id: u8, speed: f32, p: V2) {
        if speed < cfg::CONTACT_MIN { return; }
        let slot = (kind as usize) % 8;
        if self.time - self.balls[bi].last_contact[slot] < cfg::CONTACT_COOLDOWN { return; }
        self.balls[bi].last_contact[slot] = self.time;
        let e = match kind { K_RUBBER | K_SLING => ev::RUBBER, _ => ev::WALL };
        self.emit(e, id, speed, p);
    }

    fn sub_play(&mut self, bi: usize, h: f32) {
        let mut b = self.balls[bi];
        let prev = b.p;
        if self.hold_balls { b.v = V2::default(); } else { b.v.y -= G_ROLL * SLOPE_SIN * h; }
        b.v = b.v.mul(1.0 - 0.05 * h);
        // the lips saucer is a shallow dish: a gentle pull to its centre
        let dl = b.p.sub(LOCK);
        let dll = dl.len();
        if dll < LOCK_R && dll > 1e-5 && self.mb.n == 0 && !self.multiball_active && self.time >= b.no_lock_until {
            let pull = 5.0 * (1.0 - dll / LOCK_R);
            b.v = b.v.sub(dl.mul(pull * h / dll));
            b.v = b.v.mul(1.0 - 9.0 * h);
        }
        let sp = b.v.len();
        if sp > MAX_SPEED { b.v = b.v.mul(MAX_SPEED / sp); }
        b.p = b.p.add(b.v.mul(h));

        for k in 0..self.t.nsegs {
            let s = self.t.segs[k];
            if !s.active { continue; }
            let q = closest_on_seg(b.p, s.a, s.b);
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
            b.p = b.p.add(nrm.mul(rr - dist));
            let impact = bounce(&mut b.v, nrm, V2::default(), s.e, 0.015);
            if impact <= 0.0 { continue; }
            match s.kind {
                K_TARGET => {
                    let pre = b.pre_speed.max(impact);
                    if pre >= cfg::TARGET_MIN && !self.targets[s.id as usize].down {
                        self.balls[bi] = b;
                        self.hit_target(s.id as usize, pre);
                        b = self.balls[bi];
                    } else { self.contact(bi, s.kind, s.id, impact, q); }
                }
                K_SLING => {
                    // his slingshot: top up the speed along the kicking face
                    let side = s.id as usize;
                    let mut face = s.b.sub(s.a).perp();
                    face = face.mul(1.0 / face.len());
                    if face.x * (if side == 0 { 1.0 } else { -1.0 }) < 0.0 { face = face.mul(-1.0); }
                    let pre = b.pre_speed.max(impact);
                    if pre >= cfg::SLING_MIN && self.time - self.sling_kick_at[side] >= cfg::SLING_COOLDOWN {
                        let out = b.v.dot(face);
                        b.v = b.v.add(face.mul((cfg::SLING_KICK - out).max(0.0)));
                        self.sling_kick_at[side] = self.time;
                        self.emit(ev::SLING, s.id, pre, q);
                        self.balls[bi] = b;
                        self.sling(s.id);
                        b = self.balls[bi];
                    } else { self.contact(bi, s.kind, s.id, impact, q); }
                }
                _ => self.contact(bi, s.kind, s.id, impact, q),
            }
        }
        for k in 0..3 {
            let c = V2::new(BUMPERS[k].0, BUMPERS[k].1);
            let d = b.p.sub(c);
            let rr = BALL_R + BUMPER_R;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = c.add(nrm.mul(rr));
            let impact = bounce(&mut b.v, nrm, V2::default(), E_BUMPER, 0.015);
            // nothing balances on a real bumper cap
            if b.v.len() < 0.05 { let j = (self.rand() - 0.5) * 0.12; b.v.x += j; }
            if impact > 0.0 && self.time - self.last_bumper[k] >= cfg::BUMPER_COOLDOWN {
                self.last_bumper[k] = self.time;
                self.bumper_lit[k] = 1.0;
                let speed = b.v.len();
                self.emit(ev::BUMPER, k as u8, speed, c);
                self.balls[bi] = b;
                self.hit(rules::BUMPER_SCORE, true, speed);
                if self.multiball_active && self.live() {
                    self.jackpot_set |= 1 << k;
                    if self.jackpot_set == 7 { self.jackpot(c); }
                }
                b = self.balls[bi];
            }
        }
        for k in 0..4 {
            let c = V2::new(CHERRIES[k].0, CHERRIES[k].1);
            let d = b.p.sub(c);
            let rr = BALL_R + CHERRY_R;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = c.add(nrm.mul(rr));
            let impact = bounce(&mut b.v, nrm, V2::default(), E_TARGET, 0.03);
            if impact > 0.0 {
                let pre = b.pre_speed.max(impact);
                self.emit(ev::CHERRY, k as u8, pre, c);
                self.balls[bi] = b;
                self.hit(rules::CHERRY_SCORE, false, pre);
                b = self.balls[bi];
            }
        }
        for k in 0..2 {
            if !self.flank[k].solid { continue; }
            let c = V2::new(FLANK[k].0, FLANK[k].1);
            let d = b.p.sub(c);
            let rr = BALL_R + POST_R;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = c.add(nrm.mul(rr));
            let impact = bounce(&mut b.v, nrm, V2::default(), cfg::FLANK_E, 0.03);
            if impact > 0.0 && self.flank[k].up {
                // his flank post kick: mostly up the table, leaning toward the middle
                self.flank[k].up = false;
                self.flank[k].hit_at = self.time;
                let lean = if c.x < 0.0 { cfg::FLANK_LEAN } else { -cfg::FLANK_LEAN };
                let mut dx = nrm.x * 0.5 + lean;
                let mut dy = nrm.y.max(0.7);
                let l = m::sqrt(dx * dx + dy * dy);
                dx /= l; dy /= l;
                let sp = cfg::FLANK_KICK.max(b.v.len());
                b.v = V2::new(dx * sp, dy * sp);
                self.emit(ev::FLANK, k as u8, impact, c);
            }
        }
        if self.post.up {
            let d = b.p.sub(CENTRE_POST);
            let rr = BALL_R + POST_R;
            let dist = d.len();
            if dist < rr && dist > 1e-7 {
                let nrm = d.mul(1.0 / dist);
                b.p = CENTRE_POST.add(nrm.mul(rr));
                let impact = bounce(&mut b.v, nrm, V2::default(), cfg::POST_E, 0.03);
                if impact > 0.0 { self.contact(bi, K_RUBBER, 9, impact, CENTRE_POST); }
            }
        }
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
            let impact = bounce(&mut b.v, nrm, vs, E_FLIPPER, 0.04);
            if impact > 0.2 { self.emit(ev::FLIPPER_HIT, i as u8, impact, c); }
        }
        for k in 0..self.t.nlines {
            let ln = self.t.lines[k];
            let crossed = (prev.y - ln.y) * (b.p.y - ln.y) <= 0.0 && prev.y != b.p.y;
            if !crossed || b.p.x < ln.x0 || b.p.x > ln.x1 { continue; }
            match ln.kind {
                L_LANE => {
                    let sp = b.v.len();
                    self.emit(ev::LANE, ln.id, sp, b.p);
                    self.balls[bi] = b;
                    self.hit(rules::LANE_SCORE, false, sp.max(rules::MIN_HIT_SPEED));
                    b = self.balls[bi];
                }
                L_SPINNER => {
                    let s = b.v.y.abs();
                    self.spinner_speed = s * 160.0 * if b.p.y > prev.y { 1.0 } else { -1.0 };
                    self.emit(ev::SPIN, ((s * 6.0) as u8).saturating_add(1), s, b.p);
                }
                _ => {}
            }
        }
        let d = b.p.sub(RAMP_MOUTH);
        if d.x.abs() < 0.036 && d.y.abs() < 0.02 && b.v.y > 0.35 {
            let (_, dir) = self.t.ramp_at(0.0);
            let dir2 = V2::new(dir[0], dir[1]);
            let sv = b.v.dot(dir2).max(0.0) / m::sqrt(dir[0] * dir[0] + dir[1] * dir[1]).max(0.7);
            b.st = BallState::Ramp; b.s = 0.0; b.sv = sv;
            self.emit(ev::RAMP_IN, 0, sv, b.p);
        }
        self.balls[bi] = b;
    }

    fn sub_ramp(&mut self, bi: usize, h: f32) {
        let mut b = self.balls[bi];
        let (_, d) = self.t.ramp_at(b.s);
        let dh = d[2] * SLOPE_COS + d[1] * SLOPE_SIN;
        b.sv -= G_ROLL * dh * h;
        b.sv -= b.sv * 0.25 * h;
        b.s += b.sv * h;
        let (p, d2) = self.t.ramp_at(b.s);
        b.p = V2::new(p[0], p[1]); b.z = p[2];
        b.v = V2::new(d2[0] * b.sv, d2[1] * b.sv);
        if b.s <= 0.0 {
            b.st = BallState::Play; b.z = 0.0;
            b.p = V2::new(RAMP_MOUTH.x, RAMP_MOUTH.y - 0.03);
            b.v = V2::new(0.0, -b.sv.abs().max(0.2));
            self.emit(ev::RAMP_FAIL, 0, 0.0, b.p);
        } else if b.s >= self.t.ramp_len {
            b.st = BallState::Play; b.z = 0.0;
            b.v = V2::new(d2[0], d2[1]).mul(b.sv.max(0.4) / m::sqrt(d2[0] * d2[0] + d2[1] * d2[1]).max(1e-2));
            let p = b.p;
            self.balls[bi] = b;
            self.emit(ev::RAMP_DONE, 0, 0.0, p);
            self.orbit(p);
            return;
        }
        self.balls[bi] = b;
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
    const GEOM_MAX: usize = MAX_SEGS + 32 + RAMP_PTS + 32;
    static mut GEOM: [f32; GEOM_MAX * GEOM_REC] = [0.0; GEOM_MAX * GEOM_REC];
    static mut GEOM_N: usize = 0;

    #[allow(static_mut_refs)]
    fn g() -> &'static mut Game { unsafe { GAME.as_mut().unwrap() } }

    #[no_mangle] pub extern "C" fn pb_init(seed: u32) { unsafe { GAME = Some(Game::new(seed)); } build_geom(); }

    #[allow(static_mut_refs)]
    fn build_geom() {
        let gm = g();
        let mut recs: Vec<[f32; GEOM_REC]> = Vec::new();
        for k in 0..gm.t.nsegs {
            let s = gm.t.segs[k];
            recs.push([1.0, s.a.x, s.a.y, s.b.x, s.b.y, s.r, s.kind as f32, s.id as f32, if s.one_way { 1.0 } else { 0.0 }]);
        }
        for (i, b) in BUMPERS.iter().enumerate() { recs.push([2.0, b.0, b.1, BUMPER_R, i as f32, 0.0, 0.0, 0.0, 0.0]); }
        for (i, f) in gm.flippers.iter().enumerate() { recs.push([3.0, f.pivot.x, f.pivot.y, f.len, f.r0, f.r1, f.rest, f.up, i as f32]); }
        for i in 0..RAMP_PTS { let p = gm.t.ramp[i]; recs.push([4.0, p[0], p[1], p[2], i as f32, 0.0, 0.0, 0.0, 0.0]); }
        for k in 0..gm.t.nlines { let l = gm.t.lines[k]; recs.push([5.0, l.x0, l.x1, l.y, l.kind as f32, l.id as f32, 0.0, 0.0, 0.0]); }
        recs.push([6.0, LOCK.x, LOCK.y, LOCK_R, 0.0, 0.0, 0.0, 0.0, 0.0]);
        for (i, s) in LOCK_SLOTS.iter().enumerate() { recs.push([6.0, s.0, s.1, BALL_R, i as f32 + 1.0, 0.0, 0.0, 0.0, 0.0]); }
        recs.push([7.0, RAMP_MOUTH.x, RAMP_MOUTH.y, BALL_R, PLUNGER_X, PLUNGER_REST_Y, PLUNGER_TRAVEL, 0.0, 0.0]);
        recs.push([8.0, PORTAL.x, PORTAL.y, PORTAL_R.x, PORTAL_R.y, PORTAL_EXIT.x, PORTAL_EXIT.y, 0.0, 0.0]);
        for (i, c) in CHERRIES.iter().enumerate() { recs.push([9.0, c.0, c.1, CHERRY_R, i as f32, 0.0, 0.0, 0.0, 0.0]); }
        for (i, c) in FLANK.iter().enumerate() { recs.push([10.0, c.0, c.1, POST_R, i as f32, 0.0, 0.0, 0.0, 0.0]); }
        recs.push([11.0, CENTRE_POST.x, CENTRE_POST.y, POST_R, 0.0, 0.0, 0.0, 0.0, 0.0]);
        for (i, z) in CUPID_ZONES.iter().enumerate() { recs.push([12.0, z.x0, z.x1, z.y0, z.y1, i as f32, 0.0, 0.0, 0.0]); }
        unsafe {
            for (i, r) in recs.iter().enumerate().take(GEOM_MAX) { for j in 0..GEOM_REC { GEOM[i * GEOM_REC + j] = r[j]; } }
            GEOM_N = recs.len().min(GEOM_MAX);
        }
    }

    #[no_mangle] pub extern "C" fn pb_geom_ptr() -> *const f32 { core::ptr::addr_of!(GEOM) as *const f32 }
    #[no_mangle] pub extern "C" fn pb_geom_count() -> usize { unsafe { GEOM_N } }
    #[no_mangle] pub extern "C" fn pb_state_ptr() -> *const f32 { core::ptr::addr_of!(STATE) as *const f32 }
    #[no_mangle] pub extern "C" fn pb_events_ptr() -> *const f32 { core::ptr::addr_of!(EVENTS) as *const f32 }
    #[no_mangle] pub extern "C" fn pb_score() -> f64 { g().score as f64 }
    #[no_mangle] pub extern "C" fn pb_pot() -> f64 { g().pot.round() }
    #[no_mangle] pub extern "C" fn pb_bonus() -> f64 { g().bonus as f64 }
    #[no_mangle] pub extern "C" fn pb_high_score() -> f64 { g().high_score as f64 }
    #[no_mangle] pub extern "C" fn pb_set_high_score(v: f64) { g().high_score = v as u64; }
    #[no_mangle] pub extern "C" fn pb_mini_end(points: f64, won: u32) { g().end_mini(points as u64, won != 0); }
    /// Test hooks: 1 lights the jackpot, 2 puts two balls in the lock, 3 opens the extra-ball window, 4 arms Valentine night.
    #[no_mangle] pub extern "C" fn pb_debug(cmd: u32) {
        let gm = g();
        match cmd {
            1 => { gm.jackpot_lit = true; gm.emit(ev::JACKPOT_LIT, 1, 0.0, PORTAL); }
            2 => { for _ in 0..2 { if let Some(i) = gm.balls.iter().position(|b| b.st == BallState::Off) { gm.balls[i].st = BallState::Play; gm.balls[i].p = LOCK; gm.lock_ball(i); } } }
            3 => { gm.extra_orbit(); }
            4 => { gm.jackpots_since_valentine = 3; }
            _ => {}
        }
    }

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
            s[2] = gm.playing_count() as f32;
            s[3] = gm.multiplier as f32;
            s[4] = gm.sling_mult as f32;
            s[5] = gm.locks as f32;
            s[6] = if gm.multiball_active { 1.0 } else { 0.0 };
            s[7] = gm.plunger;
            s[8] = gm.flippers[0].angle;
            s[9] = gm.flippers[1].angle;
            s[10] = gm.spinner_angle;
            s[11] = gm.post.rise;
            s[12] = if gm.post.up { 1.0 } else { 0.0 };
            s[13] = if gm.post.up && gm.post.until - gm.time < cfg::POST_WARN { 1.0 } else { 0.0 };
            s[14] = gm.flank[0].rise;
            s[15] = gm.flank[1].rise;
            for i in 0..6 { s[16 + i] = if gm.targets[i].down { 1.0 } else { 0.0 }; }
            s[22] = if gm.jackpot_lit { 1.0 } else { 0.0 };
            s[23] = gm.boost;
            s[24] = gm.extra_banked as f32;
            s[25] = gm.extra_window;
            s[26] = gm.mini as f32;
            s[27] = if gm.safe_until > 0.0 { 1.0 } else { 0.0 };
            s[28] = if gm.portal_ball >= 0 { 1.0 } else { 0.0 };
            s[29] = if gm.portal_ball >= 0 { gm.time - gm.balls[gm.portal_ball as usize].portal_at } else { gm.time - gm.portal_exited_at };
            s[30] = rules::BALLS as f32;
            s[31] = gm.time;
            s[32] = gm.orbits as f32;
            s[33] = gm.jackpots as f32;
            s[34] = gm.locked_count() as f32;
            s[35] = gm.valentine;
            for i in 0..3 { s[36 + i] = gm.bumper_lit[i]; }
            s[39] = if gm.ball_waits_on_plunger() { 1.0 } else { 0.0 };
            s[40] = if gm.post.armed { 1.0 } else { 0.0 };
            for i in 0..MAX_BALLS {
                let b = gm.balls[i];
                let o = 64 + i * 8;
                s[o] = match b.st { BallState::Off => 0.0, BallState::Play => 1.0, BallState::Ramp => 2.0, BallState::Portal => 3.0, BallState::Locked => 4.0 };
                s[o + 1] = b.p.x; s[o + 2] = b.p.y; s[o + 3] = b.z; s[o + 4] = b.v.x; s[o + 5] = b.v.y;
                s[o + 6] = if b.st == BallState::Portal { let t = gm.time - b.portal_at; if t < cfg::PORTAL_SUCK { 1.0 - t / cfg::PORTAL_SUCK } else { 0.0 } } else { 1.0 };
                s[o + 7] = b.slot as f32;
            }
        }
        n
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn start(g: &mut Game) { g.update(STEP, IN_START); g.update(STEP, 0); }
    fn launch(g: &mut Game, steps: usize) { for _ in 0..steps { g.update(STEP, IN_PLUNGE); } g.update(STEP, 0); }

    #[test]
    fn a_full_plunge_goes_round_the_arch_into_play() {
        let mut g = Game::new(7);
        start(&mut g);
        launch(&mut g, 120);
        let mut max_y: f32 = 0.0;
        let mut entered = false;
        for _ in 0..240 * 4 {
            g.update(STEP, 0);
            let b = g.balls.iter().find(|b| b.st != BallState::Off).unwrap();
            max_y = max_y.max(b.p.y);
            if b.p.x < 0.2 { entered = true; }
        }
        assert!(max_y > 0.9, "max y {max_y}");
        assert!(entered);
    }

    #[test]
    fn the_centre_post_rises_on_launch_and_saves_the_ball() {
        let mut g = Game::new(9);
        start(&mut g);
        launch(&mut g, 120);
        for _ in 0..60 { g.update(STEP, 0); }
        assert!(g.post.up, "post should be up after launch");
        g.balls[0].p = V2::new(0.0, 0.2); g.balls[0].v = V2::new(0.0, -0.5); g.balls[0].st = BallState::Play;
        let mut drained = false;
        for _ in 0..240 { g.update(STEP, 0); if g.events[..g.nevents].iter().any(|e| e.kind == ev::DRAIN) { drained = true; } }
        assert!(!drained, "the post should block the drain");
    }

    #[test]
    fn three_locks_start_multiball() {
        let mut g = Game::new(5);
        start(&mut g);
        let mut saw_mb = false;
        for _ in 0..3 {
            let i = g.balls.iter().position(|b| b.st == BallState::Play).unwrap();
            g.balls[i].p = LOCK; g.balls[i].v = V2::default();
            for _ in 0..240 {
                g.update(STEP, 0);
                if g.events[..g.nevents].iter().any(|e| e.kind == ev::MULTIBALL) { saw_mb = true; }
                if g.balls[i].st == BallState::Locked { break; }
            }
        }
        for _ in 0..240 * 3 { g.update(STEP, 0); if g.events[..g.nevents].iter().any(|e| e.kind == ev::MULTIBALL) { saw_mb = true; } }
        assert!(saw_mb, "multiball should start after three locks");
        assert!(g.playing_count() >= 2);
    }

    #[test]
    fn an_untouched_game_ends() {
        let mut g = Game::new(3);
        start(&mut g);
        let mut t = 0;
        while g.mode == 1 && t < 240 * 900 {
            if g.ball_waits_on_plunger() { launch(&mut g, 60); }
            g.update(STEP, 0); t += 1;
        }
        assert_eq!(g.mode, 2, "game should end");
    }
}

#[cfg(test)]
mod shots {
    use super::*;

    /// Cradle a ball at `pos` along a flipper and flip; record what the shot reaches.
    fn shoot(side: usize, pos: usize) -> Vec<u8> {
        let mut g = Game::new(11);
        g.update(STEP, IN_START); g.update(STEP, 0);
        let f = g.flippers[side];
        let u = V2::new(m::cos(f.angle), m::sin(f.angle));
        let at = f.pivot.add(u.mul(0.012 + pos as f32 * 0.0018)).add(u.perp().mul(if side == 0 { 1.0 } else { -1.0 } * (f.r0 + BALL_R + 0.0005)));
        g.balls[0] = Ball::off();
        g.balls[0].st = BallState::Play;
        g.balls[0].p = at;
        let bit = if side == 0 { IN_LEFT } else { IN_RIGHT };
        let mut seen = vec![];
        for k in 0..240 * 3 {
            g.update(STEP, if (2..62).contains(&k) { bit } else { 0 });
            for e in &g.events[..g.nevents] { if !seen.contains(&e.kind) { seen.push(e.kind); } }
        }
        seen
    }

    #[test]
    fn every_main_shot_can_be_made_from_a_flipper() {
        let names = [(ev::RAMP_DONE, "ramp"), (ev::ORBIT, "orbit"), (ev::PORTAL, "portal"), (ev::TARGET, "targets"), (ev::BUMPER, "bumpers"), (ev::LANE, "lanes"), (ev::CHERRY, "cherries")];
        let mut report = String::new();
        for side in 0..2 {
            for pos in 0..40 {
                let seen = shoot(side, pos);
                let hits: Vec<&str> = names.iter().filter(|(k, _)| seen.contains(k)).map(|(_, n)| *n).collect();
                report += &format!("side {side} pos {pos:2}: {}\n", hits.join(" "));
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
    #[test]
    fn many_games_with_a_simple_player() {
        let mut tally = [0u32; 64];
        let mut total_time = 0.0;
        let mut scores = vec![];
        for seed in 1..=24u32 {
            let mut g = Game::new(seed * 7919);
            g.update(STEP, IN_START); g.update(STEP, 0);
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
                }
                if g.ball_waits_on_plunger() && plunge == 0 { plunge = 40 + (rnd() * 60.0) as i32; }
                if hold[0] > 0 { inp |= IN_LEFT; hold[0] -= 1; }
                if hold[1] > 0 { inp |= IN_RIGHT; hold[1] -= 1; }
                if plunge > 1 { inp |= IN_PLUNGE; plunge -= 1; } else if plunge == 1 { plunge = 0; }
                g.update(STEP, inp);
                let n = g.nevents;
                for k in 0..n {
                    let e = g.events[k];
                    tally[e.kind as usize] += 1;
                    if e.kind == ev::MINI_START { g.end_mini(10_000, e.id == 0); }
                }
                for b in g.balls.iter() {
                    if matches!(b.st, BallState::Play | BallState::Ramp) {
                        assert!(b.p.x.is_finite() && b.p.y.is_finite(), "NaN ball, seed {seed}");
                        assert!(b.p.x > -0.25 && b.p.x < 0.29 && b.p.y > -0.1 && b.p.y < 1.08, "ball escaped at ({}, {}) seed {seed}", b.p.x, b.p.y);
                    }
                }
                steps += 1;
            }
            total_time += steps as f32 * STEP;
            scores.push(g.score);
        }
        let name = |k: u8| match k {
            4 => "bumper", 5 => "sling", 6 => "lane", 7 => "target", 12 => "cherry", 10 => "ramp", 14 => "lock", 15 => "multiball",
            16 => "jackpot", 17 => "drain", 19 => "reborn", 20 => "flank", 22 => "guard", 23 => "bank", 25 => "portal", 27 => "orbit",
            28 => "cupid", 30 => "nudge", 36 => "game-over", 38 => "extra", 41 => "jp-lit", 45 => "mini", 50 => "valentine", 51 => "lock-timeout",
            _ => "" };
        let mut out = format!("{:.0} s of play, scores {:?}\n", total_time, scores);
        for k in 0..64u8 { if !name(k).is_empty() { out += &format!("{}={} ", name(k), tally[k as usize]); } }
        println!("{out}");
        assert!(tally[ev::GAME_OVER as usize] >= 20, "games should end");
    }
}
