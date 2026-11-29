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

pub const K_BUMPER: u8 = 8;
pub const MAX_WALLS: usize = 16;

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
    pub const SLING_MIN_FACE: f32 = 0.5;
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

/// One of his walls as drawn: a polyline, closed or open, for the renderer.
#[derive(Clone)]
pub struct Wall { pub id: u8, pub closed: bool, pub kind: u8, pub pts: Vec<V2> }
#[derive(Clone, Copy, Default)]
pub struct Sling { pub side: u8, pub centre: V2, pub face: V2, pub wall: u8 }

/// Graveyard Pinball's table, loaded from data (see tools/convert-table.mjs).
pub struct Table {
    pub segs: Vec<Seg>,
    pub walls: Vec<Wall>,
    pub bumpers: Vec<(V2, f32)>,
    pub targets: Vec<(usize, usize, u8, bool)>, // seg range, bank, guard
    pub target_polys: Vec<Vec<V2>>,
    pub bumper_polys: Vec<Vec<V2>>,
    pub flippers: Vec<Flipper>,
    pub flipper_top: Vec<bool>,
    pub serve: V2,
    pub lane_x0: f32,
    pub lane_x1: f32,
    pub travel: f32,
    pub drain_y: f32,
    pub lock_zone: Zone,
    pub lock: V2,
    pub lock_slots: [V2; 3],
    pub lock_from: V2,
    pub lock_dir: V2,
    pub portal: V2,
    pub portal_r: V2,
    pub portal_exit: V2,
    pub portal_vel: V2,
    pub portal_offsets: [f32; 3],
    pub post: V2,
    pub post_r: f32,
    pub flank: [V2; 2],
    pub orbit_entry: Zone,
    pub orbit_exit: Zone,
    pub cupids: [Zone; 2],
    pub lanterns: Vec<(V2, f32)>,
    pub slings: Vec<Sling>,
    pub sling_middle: V2,
}

impl Table {
    /// Records: [len, type, ...]; see tools/convert-table.mjs for the layout.
    pub fn from_data(d: &[f32]) -> Table {
        let z = Zone { x0: 0.0, x1: 0.0, y0: 0.0, y1: 0.0 };
        let mut t = Table {
            segs: Vec::new(), walls: Vec::new(), bumpers: Vec::new(), targets: Vec::new(), target_polys: Vec::new(), bumper_polys: Vec::new(),
            flippers: Vec::new(), flipper_top: Vec::new(), serve: V2::default(), lane_x0: 0.0, lane_x1: 0.0, travel: 0.04, drain_y: 0.0,
            lock_zone: z, lock: V2::default(), lock_slots: [V2::default(); 3], lock_from: V2::default(), lock_dir: V2::new(0.0, -1.0),
            portal: V2::default(), portal_r: V2::new(0.03, 0.03), portal_exit: V2::default(), portal_vel: V2::default(), portal_offsets: [0.0; 3],
            post: V2::default(), post_r: 0.008, flank: [V2::default(); 2], orbit_entry: z, orbit_exit: z, cupids: [z, z], lanterns: Vec::new(),
            slings: Vec::new(), sling_middle: V2::default(),
        };
        let w = 0.003;
        let mut i = 0;
        let pts = |a: &[f32], n: usize| -> Vec<V2> { (0..n).map(|k| V2::new(a[k * 2], a[k * 2 + 1])).collect() };
        while i < d.len() {
            let len = d[i] as usize;
            let r = &d[i + 1..i + len];
            i += len;
            match r[0] as u32 {
                1 => {
                    let (id, closed, kind, n) = (r[1] as u8, r[2] > 0.5, r[3] as u8, r[4] as usize);
                    let p = pts(&r[5..], n);
                    let e = if kind == K_SLING { E_RUBBER } else { E_WALL };
                    let m = if closed { n } else { n - 1 };
                    for k in 0..m { let mut sg = seg((p[k].x, p[k].y), (p[(k + 1) % n].x, p[(k + 1) % n].y), w, e, kind); sg.id = id; t.segs.push(sg); }
                    t.walls.push(Wall { id, closed, kind, pts: p });
                }
                2 => {
                    let (id, n) = (r[1] as u8, r[2] as usize);
                    let p = pts(&r[3..], n);
                    let c = p.iter().fold(V2::default(), |a, q| a.add(*q)).mul(1.0 / n as f32);
                    let rad = p.iter().map(|q| q.sub(c).len()).sum::<f32>() / n as f32;
                    for k in 0..n { let mut sg = seg((p[k].x, p[k].y), (p[(k + 1) % n].x, p[(k + 1) % n].y), 0.002, E_BUMPER, K_BUMPER); sg.id = id; t.segs.push(sg); }
                    t.bumpers.push((c, rad)); t.bumper_polys.push(p);
                }
                3 => {
                    let (id, bank, guard, n) = (r[1] as u8, r[2] as u8, r[3] > 0.5, r[4] as usize);
                    let p = pts(&r[5..], n);
                    let start = t.segs.len();
                    for k in 0..n { let mut sg = seg((p[k].x, p[k].y), (p[(k + 1) % n].x, p[(k + 1) % n].y), 0.002, E_TARGET, K_TARGET); sg.id = id; t.segs.push(sg); }
                    t.targets.push((start, t.segs.len(), bank, guard)); t.target_polys.push(p);
                }
                4 => {
                    let top = r[2] > 0.5;
                    t.flippers.push(Flipper { pivot: V2::new(r[3], r[4]), len: r[5], r0: r[6], r1: r[7], rest: r[8], up: r[9], angle: r[8], omega: 0.0, held: false, side: r[1] as u8 });
                    t.flipper_top.push(top);
                }
                5 => { t.serve = V2::new(r[1], r[2]); }
                6 => {
                    t.lane_x0 = r[1]; t.lane_x1 = r[2]; t.travel = r[4];
                    // the plunger head the ball rests on
                    t.segs.push(seg((r[1], r[3] - 0.001), (r[2], r[3] - 0.001), 0.001, 0.1, K_WALL));
                }
                7 => { t.drain_y = r[1]; }
                8 => {
                    t.lock_zone = Zone { x0: r[1], x1: r[2], y0: r[3], y1: r[4] };
                    t.lock = V2::new((r[1] + r[2]) / 2.0, (r[3] + r[4]) / 2.0);
                    for k in 0..3 { t.lock_slots[k] = V2::new(r[5 + k * 2], r[6 + k * 2]); }
                    t.lock_from = V2::new(r[11], r[12]);
                    t.lock_dir = V2::new(r[13], r[14]);
                }
                9 => {
                    t.portal = V2::new(r[1], r[2]); t.portal_r = V2::new(r[3], r[4]);
                    t.portal_exit = V2::new(r[5], r[6]); t.portal_vel = V2::new(r[7], r[8]);
                    for k in 0..3 { t.portal_offsets[k] = r[9 + k]; }
                }
                10 => { t.post = V2::new(r[1], r[2]); t.post_r = r[3]; }
                11 => { let k = (r[1] as usize).min(1); t.flank[k] = V2::new(r[2], r[3]); }
                12 => { t.orbit_entry = Zone { x0: r[2], x1: r[3], y0: r[4], y1: r[5] }; }
                13 => { t.orbit_exit = Zone { x0: r[2], x1: r[3], y0: r[4], y1: r[5] }; }
                14 => { let k = (r[1] as usize).min(1); t.cupids[k] = Zone { x0: r[2], x1: r[3], y0: r[4], y1: r[5] }; }
                15 => { t.lanterns.push((V2::new(r[2], r[3]), r[4])); }
                16 => { t.sling_middle = V2::new(r[1], r[2]); }
                _ => {}
            }
        }
        // his slingshots: the face of each sling wall that looks most toward the middle kicks
        let mid = t.sling_middle;
        for wl in t.walls.iter().filter(|w| w.kind == K_SLING) {
            let n = wl.pts.len();
            let c = wl.pts.iter().fold(V2::default(), |a, q| a.add(*q)).mul(1.0 / n as f32);
            let mut area = 0.0;
            for k in 0..n - 1 { area += wl.pts[k].x * wl.pts[k + 1].y - wl.pts[k + 1].x * wl.pts[k].y; }
            let o = if area > 0.0 { 1.0 } else { -1.0 };
            let to = mid.sub(c); let tl = to.len().max(1e-6);
            let mut best = (-9.0f32, V2::default());
            for k in 0..n - 1 {
                let e = wl.pts[k + 1].sub(wl.pts[k]); let el = e.len();
                if el < 0.1 / K { continue; }
                let nrm = V2::new(e.y / el * o, -e.x / el * o);
                let dd = nrm.dot(to) / tl;
                if dd > best.0 { best = (dd, nrm); }
            }
            t.slings.push(Sling { side: if c.x < mid.x { 0 } else { 1 }, centre: c, face: best.1, wall: wl.id });
        }
        t
    }
}

#[derive(Clone, Copy)]
pub struct Flipper { pub pivot: V2, pub len: f32, pub r0: f32, pub r1: f32, pub rest: f32, pub up: f32, pub angle: f32, pub omega: f32, pub held: bool, pub side: u8 }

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
    pub flippers: Vec<Flipper>,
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
    lantern_at: [f32; 4],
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
    pub fn new(seed: u32, table: &[f32]) -> Game {
        let t = Table::from_data(table);
        let flippers = t.flippers.clone();
        let mut g = Game {
            t,
            flippers,
            balls: [Ball::off(); MAX_BALLS],
            events: [Event::default(); MAX_EVENTS], nevents: 0,
            time: 0.0, acc: 0.0, rng: seed | 1, input: 0, prev_input: 0, hold_balls: true,
            post: Post::default(), flank: [Flank { up: true, solid: true, rise: 1.0, hit_at: -9.0 }; 2], targets: [Target::default(); 6],
            plunger: 0.0, plunger_speed: 0.0, lantern_at: [-9.0; 4], bumper_lit: [0.0; 3], last_bumper: [-9.0; 3],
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
        self.place_ball(i, V2::new(self.t.serve.x, self.t.serve.y), V2::default());
        self.emit(ev::SERVE, i as u8, 0.0, V2::new(self.t.serve.x, self.t.serve.y));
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
            self.emit(ev::JACKPOT_LIT, 1, 0.0, self.t.portal);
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
        for i in 0..self.flippers.len() {
            let bit = if self.flippers[i].side == 0 { IN_LEFT } else { IN_RIGHT };
            let held = self.input & bit != 0;
            if held != self.flippers[i].held && i < 2 {
                let p = self.flippers[i].pivot;
                self.emit(if held { ev::FLIP_UP } else { ev::FLIP_DOWN }, i as u8, 0.0, p);
            }
            self.flippers[i].held = held;
        }
        // plunger: hold to pull (0.4 s to full), release to fire whatever sits on it
        let waiting = self.ball_waits_on_plunger();
        if self.plunger_speed > 0.0 {
            self.plunger = (self.plunger - self.plunger_speed * dt / self.t.travel).max(0.0);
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
            for i in 0..self.flippers.len() {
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
                && self.locked_count() < cfg::LOCK_CAPACITY && speed < cfg::LOCK_MAX_SPEED && self.t.lock_zone.has(p) {
                self.balls[bi].dwell += dt;
                if self.balls[bi].dwell >= cfg::LOCK_DWELL { self.lock_ball(bi); continue; }
            } else { self.balls[bi].dwell = 0.0; }
            self.track_still(bi, speed);
            let in_lane = p.x > self.t.lane_x0;
            if p.y < self.t.drain_y && !in_lane { self.lost(bi, 0); }
            else if p.x < -0.3 || p.x > 0.33 || p.y < -0.2 || p.y > 1.15 { self.lost(bi, 1); }
        }
        self.update_lock();
        self.update_portal();
        self.update_stuck();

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
        self.balls.iter().any(|b| b.st == BallState::Play && b.p.x > self.t.lane_x0 && b.p.y < self.t.serve.y + 0.3 / K && b.v.len() < 0.5 / K)
    }

    fn release_plunger(&mut self, power: f32) -> f32 {
        if self.plunger_speed > 0.0 { return 0.0; }
        if power < 0.04 { self.plunger = 0.0; return 0.0; }
        let speed = cfg::PLUNGE_MIN + power * (cfg::PLUNGE_MAX - cfg::PLUNGE_MIN);
        self.plunger_speed = speed;
        for i in 0..MAX_BALLS {
            let b = &mut self.balls[i];
            if b.st == BallState::Play && b.p.x > self.t.lane_x0 && b.p.y < self.t.serve.y + 0.02 && b.v.len() < 0.3 {
                b.v = V2::new(0.0, speed);
            }
        }
        self.emit(ev::LAUNCH, (power * 100.0) as u8, power, V2::new(self.t.serve.x, self.t.serve.y));
        self.set_post(true, 1, cfg::POST_HOLD);
        power
    }

    fn nudge(&mut self, angle: f32, auto: bool) -> bool {
        if self.hold_balls || self.time - self.last_nudge < cfg::NUDGE_COOLDOWN { return false; }
        let r = self.rand();
        let a = cfg::NUDGE_SPEED[0] + r * (cfg::NUDGE_SPEED[1] - cfg::NUDGE_SPEED[0]);
        let mut n = 0;
        for b in self.balls.iter_mut() {
            if b.st != BallState::Play || b.p.x > self.t.lane_x0 { continue; }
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
        let exempt = self.hold_balls || p.x > self.t.lane_x0 || self.t.lock_zone.has(p) || self.cradled(p);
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
        self.emit(ev::POST, state, 0.0, self.t.post);
    }
    fn update_post(&mut self, dt: f32) {
        if self.post.up && self.time >= self.post.until { self.set_post(false, 2, 0.0); }
        else if self.post.armed && self.time - self.post.lowered_at > cfg::POST_REBORN_WINDOW {
            self.post.armed = false;
            self.emit(ev::POST, 0, 0.0, self.t.post);
        }
        let k = dt / cfg::POST_RISE;
        let want = if self.post.up { 1.0 } else { 0.0 };
        self.post.rise += (want - self.post.rise).max(-k).min(k);
    }
    fn reset_post(&mut self) {
        let was = self.post.up || self.post.armed;
        self.post.reborn_used = false; self.post.armed = false; self.post.up = false;
        if was { self.emit(ev::POST, 0, 0.0, self.t.post); }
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
    fn set_target_active(&mut self, i: usize, on: bool) {
        let (a, b, _, _) = self.t.targets[i];
        for k in a..b { self.t.segs[k].active = on; }
    }
    fn hit_target(&mut self, i: usize, speed: f32) {
        self.targets[i].down = true;
        self.set_target_active(i, false);
        let (_, _, bank, guard) = self.t.targets[i];
        let remaining = (0..self.t.targets.len()).filter(|&k| self.t.targets[k].2 == bank && !self.targets[k].down).count();
        let poly = &self.t.target_polys[i];
        let mid = poly.iter().fold(V2::default(), |a, q| a.add(*q)).mul(1.0 / poly.len() as f32);
        self.emit(ev::TARGET, i as u8, speed, mid);
        self.hit(rules::TARGET_SCORE, false, speed.max(rules::MIN_HIT_SPEED));
        if guard {
            self.set_post(true, 1, cfg::GUARD_SECS);
            let pc = self.t.post;
            self.emit(ev::GUARD, i as u8, cfg::GUARD_SECS, pc);
        }
        if remaining == 0 { self.bank_done(bank); }
    }
    fn update_target_rest(&mut self, dt: f32) {
        for i in 0..self.t.targets.len() {
            if self.targets[i].down { continue; }
            let (a, b, _, _) = self.t.targets[i];
            let touching = self.balls.iter().any(|bl| bl.st == BallState::Play && bl.pre_speed <= cfg::TARGET_REST_SPEED
                && (a..b).any(|k| { let s = self.t.segs[k]; bl.p.sub(closest_on_seg(bl.p, s.a, s.b)).len() <= BALL_R + s.r + 0.01 / K }));
            self.targets[i].rest = if touching { self.targets[i].rest + dt } else { 0.0 };
            if self.targets[i].rest >= cfg::TARGET_REST { self.targets[i].rest = 0.0; self.hit_target(i, cfg::TARGET_MIN + 0.3 / K); }
        }
    }
    fn reset_targets(&mut self) {
        let mut any = false;
        for i in 0..self.t.targets.len() { if self.targets[i].down { any = true; self.targets[i].down = false; self.set_target_active(i, true); } }
        if any { self.emit(ev::TARGET_RESET, 0, 0.0, V2::default()); }
    }

    // ---------------------------------------------------------------- lock and multiball
    fn lock_ball(&mut self, bi: usize) {
        let mut used = [false; 3];
        for b in self.balls.iter() { if b.st == BallState::Locked && b.slot >= 0 { used[b.slot as usize] = true; } }
        let slot = used.iter().position(|u| !u).unwrap_or(0);
        let b = &mut self.balls[bi];
        b.st = BallState::Locked; b.slot = slot as i8; b.locked_at = self.time; b.v = V2::default();
        b.p = V2::new(self.t.lock_slots[slot].x, self.t.lock_slots[slot].y);
        let count = self.locked_count();
        let full = count >= cfg::LOCK_CAPACITY;
        self.emit(ev::LOCK, count as u8, if full { 1.0 } else { 0.0 }, self.t.lock);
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
        let a = m::atan2(self.t.lock_dir.y, self.t.lock_dir.x) + (k as f32 - 1.0) * cfg::LOCK_SPREAD;
        let d = V2::new(m::cos(a), m::sin(a));
        let b = &mut self.balls[bi];
        b.st = BallState::Play; b.slot = -1; b.dwell = 0.0; b.no_lock_until = self.time + cfg::LOCK_NO_LOCK;
        b.p = self.t.lock_from;
        b.v = d.mul(cfg::LOCK_EJECT_SPEED);
        self.emit(ev::EJECT, reason, 0.0, self.t.lock);
        if reason == 1 && self.live() { self.locks = self.locks.saturating_sub(1); self.emit(ev::LOCK_TIMEOUT, self.locks, 0.0, self.t.lock); }
    }
    fn update_lock(&mut self) {
        if self.mb.n > 0 {
            if self.time < self.mb.start_at + self.mb.next as f32 * cfg::MB_STAGGER { return; }
            if self.mb.next == 0 {
                self.multiball_active = true;
                let n = self.mb.n;
                if self.live() { self.locks = 0; self.playing = n as u8; self.jackpot_set = 0; }
                self.emit(ev::MULTIBALL, n as u8, 0.0, self.t.lock);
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
        let dx = (b.p.x - self.t.portal.x) / self.t.portal_r.x;
        let dy = (b.p.y - self.t.portal.y) / self.t.portal_r.y;
        dx * dx + dy * dy <= 1.0 && b.v.y > cfg::PORTAL_MIN_RISE
    }
    fn enter_portal(&mut self, bi: usize) {
        let b = &mut self.balls[bi];
        b.st = BallState::Portal; b.dwell = 0.0; b.portal_at = self.time; b.portal_from = b.p; b.v = V2::default();
        self.portal_ball = bi as i8;
        self.emit(ev::PORTAL, bi as u8, 0.0, self.t.portal);
        if self.live() {
            self.add(rules::PORTAL_POINTS * if self.multiball_active { rules::MB_FACTOR } else { 1 }, true);
            if self.jackpot_lit { self.jackpot_out(); self.jackpot(self.t.portal); }
        }
    }
    fn portal_exit(&self) -> (V2, V2) {
        let off = self.t.portal_offsets[self.portal_uses as usize % self.t.portal_offsets.len()];
        let v = self.t.portal_vel; let l = v.len().max(1e-6);
        (V2::new(self.t.portal_exit.x + off, self.t.portal_exit.y), v.mul(cfg::PORTAL_EXIT_SPEED / l))
    }
    fn update_portal(&mut self) {
        if self.portal_ball < 0 { return; }
        let bi = self.portal_ball as usize;
        let t = self.time - self.balls[bi].portal_at;
        let s = (t / cfg::PORTAL_SUCK).min(1.0);
        let e = s * s * (3.0 - 2.0 * s);
        let from = self.balls[bi].portal_from;
        self.balls[bi].p = from.add(self.t.portal.sub(from).mul(e));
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
        if self.t.orbit_entry.has(b.p) && b.v.y > cfg::ORBIT_MIN_RISE { self.balls[bi].orbit_at = self.time; }
        else if b.orbit_at >= 0.0 && self.t.orbit_exit.has(b.p) {
            if self.time - b.orbit_at <= cfg::ORBIT_SECS { self.orbit(b.p); }
            self.balls[bi].orbit_at = -1.0;
        } else if b.orbit_at >= 0.0 && self.time - b.orbit_at > cfg::ORBIT_SECS { self.balls[bi].orbit_at = -1.0; }
    }
    fn track_cupid(&mut self, bi: usize) {
        let b = self.balls[bi];
        if b.v.y < cfg::CUPID_MIN_RISE { return; }
        for z in 0..2 {
            if self.t.cupids[z].has(b.p) && self.time >= self.cupid_until[z] {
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
            self.emit(ev::REBORN, bi as u8, 0.0, self.t.post);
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
        if self.hold_balls { b.v = V2::default(); } else { b.v.y -= G_ROLL * SLOPE_SIN * h; }
        b.v = b.v.mul(1.0 - 0.05 * h);
        let sp = b.v.len();
        if sp > MAX_SPEED { b.v = b.v.mul(MAX_SPEED / sp); }
        b.p = b.p.add(b.v.mul(h));

        for k in 0..self.t.segs.len() {
            let s = self.t.segs[k];
            if !s.active { continue; }
            let q = closest_on_seg(b.p, s.a, s.b);
            let d = b.p.sub(q);
            let rr = BALL_R + s.r;
            let d2 = d.dot(d);
            if d2 >= rr * rr { continue; }
            let dist = m::sqrt(d2).max(1e-7);
            let nrm = d.mul(1.0 / dist);
            b.p = b.p.add(nrm.mul(rr - dist));
            let impact = bounce(&mut b.v, nrm, V2::default(), s.e, 0.015);
            if impact <= 0.0 { continue; }
            match s.kind {
                K_BUMPER => {
                    let id = s.id as usize;
                    if self.time - self.last_bumper[id] >= cfg::BUMPER_COOLDOWN {
                        self.last_bumper[id] = self.time;
                        self.bumper_lit[id] = 1.0;
                        let speed = b.v.len();
                        let c = self.t.bumpers[id].0;
                        self.emit(ev::BUMPER, id as u8, speed, c);
                        self.balls[bi] = b;
                        self.hit(rules::BUMPER_SCORE, true, speed);
                        if self.multiball_active && self.live() {
                            self.jackpot_set |= 1 << id;
                            if self.jackpot_set == 7 { self.jackpot(c); }
                        }
                        b = self.balls[bi];
                    }
                }
                K_TARGET => {
                    let pre = b.pre_speed.max(impact);
                    let id = s.id as usize;
                    if pre >= cfg::TARGET_MIN && !self.targets[id].down {
                        self.balls[bi] = b;
                        self.hit_target(id, pre);
                        b = self.balls[bi];
                    } else { self.contact(bi, s.kind, s.id, impact, q); }
                }
                K_SLING => {
                    // his slingshot: a kick along the wall's inward face, if the ball is on that side
                    let pre = b.pre_speed.max(impact);
                    let mut kicked = false;
                    if let Some(sl) = self.t.slings.iter().find(|l| l.wall == s.id).copied() {
                        let side = sl.side as usize;
                        let rel = b.p.sub(sl.centre);
                        if pre >= cfg::SLING_MIN && self.time - self.sling_kick_at[side] >= cfg::SLING_COOLDOWN
                            && rel.dot(sl.face) / rel.len().max(1e-6) >= cfg::SLING_MIN_FACE {
                            let out = b.v.dot(sl.face);
                            b.v = b.v.add(sl.face.mul((cfg::SLING_KICK - out).max(0.0)));
                            self.sling_kick_at[side] = self.time;
                            self.emit(ev::SLING, sl.side, pre, q);
                            self.balls[bi] = b;
                            self.sling(sl.side);
                            b = self.balls[bi];
                            kicked = true;
                        }
                    }
                    if !kicked { self.contact(bi, s.kind, s.id, impact, q); }
                }
                _ => self.contact(bi, s.kind, s.id, impact, q),
            }
        }
        for k in 0..2 {
            if !self.flank[k].solid { continue; }
            let c = self.t.flank[k];
            let d = b.p.sub(c);
            let rr = BALL_R + self.t.post_r;
            let dist = d.len();
            if dist >= rr || dist < 1e-7 { continue; }
            let nrm = d.mul(1.0 / dist);
            b.p = c.add(nrm.mul(rr));
            let impact = bounce(&mut b.v, nrm, V2::default(), cfg::FLANK_E, 0.03);
            if impact > 0.0 && self.flank[k].up {
                // his flank post kick: mostly up the table, leaning toward the middle
                self.flank[k].up = false;
                self.flank[k].hit_at = self.time;
                let lean = if c.x < self.t.post.x { cfg::FLANK_LEAN } else { -cfg::FLANK_LEAN };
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
            let pc = self.t.post;
            let d = b.p.sub(pc);
            let rr = BALL_R + self.t.post_r;
            let dist = d.len();
            if dist < rr && dist > 1e-7 {
                let nrm = d.mul(1.0 / dist);
                b.p = pc.add(nrm.mul(rr));
                let impact = bounce(&mut b.v, nrm, V2::default(), cfg::POST_E, 0.03);
                if impact > 0.0 { self.contact(bi, K_RUBBER, 9, impact, pc); }
            }
        }
        for i in 0..self.flippers.len() {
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
        // his lanterns: touching one lights its lane
        for k in 0..self.t.lanterns.len().min(4) {
            let (c, r) = self.t.lanterns[k];
            if b.p.sub(c).len() < r + BALL_R && self.time - self.lantern_at[k] > 0.4 {
                self.lantern_at[k] = self.time;
                let sp = b.v.len();
                self.emit(ev::LANE, k as u8, sp, c);
                self.balls[bi] = b;
                self.hit(rules::LANE_SCORE, false, sp.max(rules::MIN_HIT_SPEED));
                b = self.balls[bi];
            }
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
    static mut TABLE: Vec<f32> = Vec::new();
    pub const STATE_LEN: usize = 128;
    static mut STATE: [f32; STATE_LEN] = [0.0; STATE_LEN];
    static mut EVENTS: [f32; MAX_EVENTS * 5] = [0.0; MAX_EVENTS * 5];
    static mut GEOM: Vec<f32> = Vec::new();

    #[allow(static_mut_refs)]
    fn g() -> &'static mut Game { unsafe { GAME.as_mut().unwrap() } }

    /// Room for the table records; the page writes them here, then calls pb_init.
    #[allow(static_mut_refs)]
    #[no_mangle] pub extern "C" fn pb_table_buf(len: usize) -> *mut f32 { unsafe { TABLE = vec![0.0; len]; TABLE.as_mut_ptr() } }
    #[allow(static_mut_refs)]
    #[no_mangle] pub extern "C" fn pb_init(seed: u32) { unsafe { GAME = Some(Game::new(seed, &TABLE)); } build_geom(); }

    /// Geometry for the renderer, as [len, type, ...] records like the table input.
    #[allow(static_mut_refs)]
    fn build_geom() {
        let gm = g();
        let t = &gm.t;
        let mut out: Vec<f32> = Vec::new();
        let mut rec = |r: Vec<f32>| { out.push(r.len() as f32 + 1.0); out.extend(r); };
        for w in &t.walls {
            let mut r = vec![1.0, w.id as f32, if w.closed { 1.0 } else { 0.0 }, w.kind as f32, w.pts.len() as f32];
            for p in &w.pts { r.push(p.x); r.push(p.y); }
            rec(r);
        }
        for (i, poly) in t.bumper_polys.iter().enumerate() {
            let (c, rad) = t.bumpers[i];
            let mut r = vec![2.0, i as f32, c.x, c.y, rad, poly.len() as f32];
            for p in poly { r.push(p.x); r.push(p.y); }
            rec(r);
        }
        for (i, poly) in t.target_polys.iter().enumerate() {
            let (_, _, bank, guard) = t.targets[i];
            let mut r = vec![3.0, i as f32, bank as f32, if guard { 1.0 } else { 0.0 }, poly.len() as f32];
            for p in poly { r.push(p.x); r.push(p.y); }
            rec(r);
        }
        for (i, f) in t.flippers.iter().enumerate() { rec(vec![4.0, i as f32, f.side as f32, f.pivot.x, f.pivot.y, f.len, f.r0, f.r1, f.rest, f.up]); }
        rec(vec![5.0, t.serve.x, t.serve.y, t.lane_x0, t.lane_x1, t.travel, t.drain_y]);
        let mut lr = vec![8.0, t.lock_zone.x0, t.lock_zone.x1, t.lock_zone.y0, t.lock_zone.y1];
        for s in &t.lock_slots { lr.push(s.x); lr.push(s.y); }
        lr.push(t.lock_from.x); lr.push(t.lock_from.y);
        rec(lr);
        rec(vec![9.0, t.portal.x, t.portal.y, t.portal_r.x, t.portal_r.y, t.portal_exit.x, t.portal_exit.y]);
        rec(vec![10.0, t.post.x, t.post.y, t.post_r]);
        for (i, f) in t.flank.iter().enumerate() { rec(vec![11.0, i as f32, f.x, f.y, t.post_r]); }
        for (i, z) in t.cupids.iter().enumerate() { rec(vec![14.0, i as f32, z.x0, z.x1, z.y0, z.y1]); }
        for (i, (c, r)) in t.lanterns.iter().enumerate() { rec(vec![15.0, i as f32, c.x, c.y, *r]); }
        rec(vec![12.0, t.orbit_entry.x0, t.orbit_entry.x1, t.orbit_entry.y0, t.orbit_entry.y1]);
        unsafe { GEOM = out; }
    }

    #[allow(static_mut_refs)]
    #[no_mangle] pub extern "C" fn pb_geom_ptr() -> *const f32 { unsafe { GEOM.as_ptr() } }
    #[allow(static_mut_refs)]
    #[no_mangle] pub extern "C" fn pb_geom_len() -> usize { unsafe { GEOM.len() } }
    #[no_mangle] pub extern "C" fn pb_state_ptr() -> *const f32 { core::ptr::addr_of!(STATE) as *const f32 }
    #[no_mangle] pub extern "C" fn pb_events_ptr() -> *const f32 { core::ptr::addr_of!(EVENTS) as *const f32 }
    #[no_mangle] pub extern "C" fn pb_score() -> f64 { g().score as f64 }
    #[no_mangle] pub extern "C" fn pb_pot() -> f64 { g().pot.round() }
    #[no_mangle] pub extern "C" fn pb_bonus() -> f64 { g().bonus as f64 }
    #[no_mangle] pub extern "C" fn pb_high_score() -> f64 { g().high_score as f64 }
    #[no_mangle] pub extern "C" fn pb_set_high_score(v: f64) { g().high_score = v as u64; }
    #[no_mangle] pub extern "C" fn pb_mini_end(points: f64, won: u32) { g().end_mini(points as u64, won != 0); }
    /// Test hooks: 1 lights the jackpot, 3 opens the extra-ball window, 4 arms Valentine night.
    #[no_mangle] pub extern "C" fn pb_debug(cmd: u32) {
        let gm = g();
        match cmd {
            1 => { gm.jackpot_lit = true; let p = gm.t.portal; gm.emit(ev::JACKPOT_LIT, 1, 0.0, p); }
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
            s[10] = if gm.flippers.len() > 2 { gm.flippers[2].angle } else { 0.0 };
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
pub fn test_table() -> Option<Vec<f32>> {
    let b = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../web/assets/gy/table.bin")).ok()?;
    Some(b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(seed: u32) -> Option<Game> { test_table().map(|t| Game::new(seed, &t)) }
    fn start(g: &mut Game) { g.update(STEP, IN_START); g.update(STEP, 0); }
    fn launch(g: &mut Game, steps: usize) { for _ in 0..steps { g.update(STEP, IN_PLUNGE); } g.update(STEP, 0); }

    #[test]
    fn a_full_plunge_goes_round_into_play() {
        let Some(mut g) = game(7) else { return };
        start(&mut g);
        launch(&mut g, 120);
        let mut max_y: f32 = 0.0;
        let mut entered = false;
        for _ in 0..240 * 4 {
            g.update(STEP, 0);
            let b = g.balls.iter().find(|b| b.st != BallState::Off).unwrap();
            max_y = max_y.max(b.p.y);
            if b.p.x < g.t.lane_x0 - 0.02 { entered = true; }
        }
        assert!(max_y > 0.8, "max y {max_y}");
        assert!(entered);
    }

    #[test]
    fn the_centre_post_rises_on_launch_and_saves_the_ball() {
        let Some(mut g) = game(9) else { return };
        start(&mut g);
        launch(&mut g, 120);
        for _ in 0..60 { g.update(STEP, 0); }
        assert!(g.post.up, "post should be up after launch");
        g.balls[0].p = V2::new(g.t.post.x, 0.2); g.balls[0].v = V2::new(0.0, -0.5); g.balls[0].st = BallState::Play;
        let mut drained = false;
        for _ in 0..240 { g.update(STEP, 0); if g.events[..g.nevents].iter().any(|e| e.kind == ev::DRAIN) { drained = true; } }
        assert!(!drained, "the post should block the drain");
    }

    #[test]
    fn three_locks_start_multiball() {
        let Some(mut g) = game(5) else { return };
        start(&mut g);
        let mut saw_mb = false;
        for _ in 0..3 {
            let i = g.balls.iter().position(|b| b.st == BallState::Play).unwrap();
            let z = g.t.lock_zone;
            g.balls[i].p = V2::new((z.x0 + z.x1) / 2.0, (z.y0 + z.y1) / 2.0); g.balls[i].v = V2::default();
            for _ in 0..240 {
                g.update(STEP, 0);
                if g.events[..g.nevents].iter().any(|e| e.kind == ev::MULTIBALL) { saw_mb = true; }
                if g.balls[i].st == BallState::Locked { break; }
            }
        }
        for _ in 0..240 * 3 { g.update(STEP, 0); if g.events[..g.nevents].iter().any(|e| e.kind == ev::MULTIBALL) { saw_mb = true; } }
        assert!(saw_mb, "multiball should start after three locks");
    }

    #[test]
    fn an_untouched_game_ends() {
        let Some(mut g) = game(3) else { return };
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
mod soak {
    use super::*;

    /// A crude player: flip when a ball comes near a flipper, launch at random power.
    #[test]
    fn many_games_with_a_simple_player() {
        let Some(table) = test_table() else { return };
        let mut tally = [0u32; 64];
        let mut total_time = 0.0;
        let mut scores = vec![];
        let mut stuck = vec![];
        for seed in 1..=24u32 {
            let mut g = Game::new(seed * 7919, &table);
            g.update(STEP, IN_START); g.update(STEP, 0);
            let mut r = seed.wrapping_mul(2654435761) | 1;
            let mut rnd = move || { r ^= r << 13; r ^= r >> 17; r ^= r << 5; (r >> 8) as f32 / (1u32 << 24) as f32 };
            let mut hold = [0i32; 2];
            let mut plunge = 0i32;
            let mut steps = 0;
            let fl = [g.flippers[0].pivot, g.flippers[1].pivot];
            while g.mode == 1 && steps < 240 * 900 {
                let mut inp = 0;
                for b in g.balls.iter() {
                    if b.st != BallState::Play { continue; }
                    for side in 0..2 {
                        if b.p.sub(fl[side]).len() < 0.085 && b.v.y < 0.0 && hold[side] <= 0 && rnd() < 0.08 { hold[side] = 40; }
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
                    if e.kind == ev::NUDGE && e.id == 1 && stuck.len() < 12 { let v: Vec<String> = g.balls.iter().filter(|b| b.st == BallState::Play).map(|b| format!("({:.3},{:.3})", b.p.x, b.p.y)).collect(); stuck.push(v.join(" ")); }
                }
                for b in g.balls.iter() {
                    if b.st == BallState::Play {
                        assert!(b.p.x.is_finite() && b.p.y.is_finite(), "NaN ball, seed {seed}");
                    }
                }
                steps += 1;
            }
            total_time += steps as f32 * STEP;
            scores.push(g.score);
        }
        let name = |k: u8| match k {
            4 => "bumper", 5 => "sling", 6 => "lane", 7 => "target", 14 => "lock", 15 => "multiball",
            16 => "jackpot", 17 => "drain", 19 => "reborn", 20 => "flank", 22 => "guard", 23 => "bank", 25 => "portal", 27 => "orbit",
            28 => "cupid", 30 => "nudge", 36 => "game-over", 38 => "extra", 41 => "jp-lit", 45 => "mini", 50 => "valentine", 51 => "lock-timeout",
            _ => "" };
        let mut out = format!("{:.0} s of play, scores {:?}\nstuck at {:?}\n", total_time, scores, stuck);
        for k in 0..64u8 { if !name(k).is_empty() { out += &format!("{}={} ", name(k), tally[k as usize]); } }
        println!("{out}");
        assert!(tally[ev::GAME_OVER as usize] >= 20, "games should end");
    }
}
