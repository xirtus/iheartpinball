// The camera rig. Its behaviour follows Graveyard Pinball (studied with its author's
// blessing): the same set of views, the same exponential easing with a soft start after
// each cut, a fit-the-table dolly, a ball-level chase while the ball waits on the plunger,
// a slow-motion launch, a springy field-of-view punch and trauma-based shake.
// Positions are given in his table units and converted to this table.
import * as THREE from 'three';

// His ball is 0.055 units across the radius; ours is 0.0135 m.
const K = 0.055 / 0.0135;
// His table frame (world origin of the playfield's top edge, and its visual tilt).
const HO = new THREE.Vector3(0, 1.12287, -1.92443);
export const VIEW_TILT = 0.194659;
// His flipper pivots are at v = 3.5332, centred on u = -0.0709; ours sit at y = 0.11, x = 0.
const HU0 = -0.0709, HV0 = 3.5332, OY0 = 0.11;

const VIEWS = {
  far: { label: 'FAR', kind: 'fixed', pos: [-0.09, 1.9, 2.3], target: [0, 0, 0], fitWidth: 2.9, rate: 4 },
  arcade: { label: 'ARCADE', kind: 'fixed', pos: [-0.1, 1.65, 3], target: [-0.1, 0.55, -1.1], fitWidth: 3, rate: 4 },
  cinema: { label: 'CINEMA', kind: 'low', pos: [-0.1, 1.35, 2.6], target: [-0.1, 0.7, -1.4], lean: 0.4, fitWidth: 3, rate: 4 },
  close: { label: 'CLOSE', kind: 'zones', zones: [{ pos: [-0.05, 1.35, 2.3], target: [-0.05, 0.47, 1.41] }, { pos: [-0.05, 1.7, 0.53], target: [-0.05, 0.82, -0.36] }], split: { up: 1.75, down: 2.1 }, fitWidth: 2.3, rate: 3 },
  top: { label: 'TOP', kind: 'fixed', pos: [-0.05, 3.5, 1], target: [-0.05, 0, 0], fitWidth: 2.7, rate: 4 },
  follow: { label: 'FOLLOW', kind: 'follow', fitWidth: 1.5, rate: 8 },
  horizon: { label: 'HORIZON', kind: 'chase', back: 1.1, side: 0, up: 0.42, ahead: 1.8, lookUp: 0.3, fitWidth: 1.6, rate: 5 },
};
export const VIEW_ORDER = ['far', 'arcade', 'cinema', 'close', 'top', 'follow', 'horizon'];
const FOLLOW = { back: 0.5, up: 1.1, lookDown: 0.1, ahead: 0.3 };
// a touch higher than his: our plunger tip sits in front of the lens otherwise
const LAUNCH = { back: 0.34, side: 0, up: 0.3, ahead: 1.5, lookUp: 0.05 };
const BASE_FOV = 70;

const smooth = x => x * x * (3 - 2 * x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wobble = (t, s) => (Math.sin(t * 23 + s) + 0.6 * Math.sin(t * 37 + s * 2.3) + 0.4 * Math.sin(t * 11 + s * 4.1)) / 2;

export class CameraRig {
  constructor(camera, tableGroup, T) {
    this.camera = camera; this.table = tableGroup; this.T = T;
    this.mode = 'far'; this.view = null; this.since = 0; this.zone = null;
    this.pos = new THREE.Vector3(); this.target = new THREE.Vector3();
    this.wantPos = new THREE.Vector3(); this.wantTarget = new THREE.Vector3();
    this.ball = new THREE.Vector3(); this.tmp = new THREE.Vector3();
    this.down = new THREE.Vector3(0, -Math.sin(VIEW_TILT), Math.cos(VIEW_TILT)); // down the table
    this.normal = new THREE.Vector3(0, Math.cos(VIEW_TILT), Math.sin(VIEW_TILT));
    this.trauma = 0; this.fov = 0; this.fovVel = 0; this.charge = 0; this.slow = 0;
    this.launching = false; this.shotAt = null; this.launchSince = null; this.wasWaiting = false;
    this.first = true;
    this.override = null;
  }

  /** His world point -> our world point. */
  his(p, out = new THREE.Vector3()) {
    const d = this.tmp.set(p[0], p[1], p[2]).sub(HO);
    const c = Math.cos(VIEW_TILT), s = Math.sin(VIEW_TILT);
    const u = d.x, h = d.y * c + d.z * s, v = -d.y * s + d.z * c;
    return out.copy(this.table.localToWorld(this.T((u - HU0) / K, OY0 + (HV0 - v) / K, h / K)));
  }
  /** His table v (distance from the top edge) for a point in our table. */
  hisV(y) { return HV0 - (y - OY0) * K; }

  setMode(m) { this.mode = m; }
  next() { const i = VIEW_ORDER.indexOf(this.mode); this.mode = VIEW_ORDER[(i + 1) % VIEW_ORDER.length]; return VIEWS[this.mode].label; }
  label() { return this.launching ? 'LAUNCH' : VIEWS[this.mode].label; }

  // ---- feel ----
  addTrauma(n) { this.trauma = Math.min(0.55, this.trauma + n); }
  bumper(speed) { const e = clamp(speed * K / 10, 0, 1); this.addTrauma(0.1 + 0.15 * e); this.fovVel += 7 + 10 * e; }
  launch(power) { this.addTrauma(0.1 + 0.25 * power); this.fovVel += 22 * power; }
  nudge(power = 1) { this.addTrauma(0.22 + 0.2 * power); this.fovVel -= 6 * power; }
  thud() { this.addTrauma(0.2); this.fovVel -= 10; }

  /**
   * ball: {x, y, z} in table metres or null; waiting: a ball sits on the plunger;
   * slowAmount: 0..1 how deep the slow-motion is; charge: plunger pull 0..1.
   */
  update(dt, t, ball, waiting, slowAmount, charge) {
    dt = Math.min(dt, 0.1);
    if (ball) this.ball.copy(this.table.localToWorld(this.T(ball.x, ball.y, ball.z + 0.0135)));

    // a ball waiting on the plunger takes the camera down to ball level; it lets go once
    // the shot has left the lane or after a few seconds
    const now = t;
    if (waiting && !this.wasWaiting) this.launching = true;
    if (this.launching) {
      this.launchSince ??= now;
      if (waiting) this.shotAt = null; else if (this.shotAt === null) this.shotAt = now;
      const left = ball && ball.x < 0.235 - 0.02;
      if ((this.shotAt !== null && (left || now - this.shotAt > 6)) || (this.shotAt === null && !waiting && now - this.launchSince > 4)) {
        this.launching = false;
      }
    } else { this.launchSince = null; this.shotAt = null; }
    this.wasWaiting = waiting;

    const viewId = this.launching && this.mode !== 'follow' ? 'launch' : this.mode;
    if (viewId !== this.view) { this.view = viewId; this.since = 0; this.zone = null; }
    this.since += dt;
    const v = VIEWS[this.mode];
    const kind = viewId === 'launch' ? 'chase' : v.kind;
    const spec = viewId === 'launch' ? LAUNCH : v;
    const k = 1 / K;
    switch (kind) {
      case 'chase':
        this.wantPos.copy(this.ball).addScaledVector(this.down, spec.back * k).addScaledVector(this.normal, spec.up * k);
        this.wantPos.x += spec.side * k;
        this.wantTarget.copy(this.ball).addScaledVector(this.down, -spec.ahead * k).addScaledVector(this.normal, spec.lookUp * k);
        break;
      case 'follow':
        this.wantPos.copy(this.ball); this.wantPos.y += FOLLOW.up * k; this.wantPos.z += FOLLOW.back * k;
        this.wantTarget.copy(this.ball); this.wantTarget.y -= FOLLOW.lookDown * k; this.wantTarget.z -= FOLLOW.ahead * k;
        break;
      case 'zones': {
        const hv = ball ? this.hisV(ball.y) : 3;
        if (this.zone === null) this.zone = hv < (v.split.up + v.split.down) / 2 ? 1 : 0;
        else if (this.zone === 0 && hv < v.split.up) this.zone = 1;
        else if (this.zone === 1 && hv > v.split.down) this.zone = 0;
        this.his(v.zones[this.zone].pos, this.wantPos); this.his(v.zones[this.zone].target, this.wantTarget);
        break;
      }
      case 'low':
        this.his(v.pos, this.wantPos); this.his(v.target, this.wantTarget); this.wantTarget.lerp(this.ball, v.lean);
        break;
      default:
        this.his(v.pos, this.wantPos); this.his(v.target, this.wantTarget);
    }
    // other moments (the portal, cupid, the display during a mini game, the intro) can pull the view
    if (this.override && this.override.w > 0) {
      const w = this.override.w;
      this.wantPos.lerp(this.override.pos, w); this.wantTarget.lerp(this.override.target, w);
    }
    // dolly back until the stated width of table fits across the screen
    const fit = viewId === 'launch' || (this.override && this.override.w > 0.5) ? 0 : v.fitWidth;
    if (fit) {
      const dist = this.wantPos.distanceTo(this.wantTarget);
      const half = Math.tan(BASE_FOV * Math.PI / 360) * this.camera.aspect;
      const f = Math.max(1, (fit / K) / (2 * Math.max(dist, 0.001) * half));
      if (f > 1) this.wantPos.sub(this.wantTarget).multiplyScalar(f).add(this.wantTarget);
    }
    const rate = this.override && this.override.rate ? this.override.rate : (v.rate ?? 4) * (viewId === 'launch' ? 1.5 : 1);
    const r = this.first ? 1 : 1 - Math.exp(-rate * (0.35 + 0.65 * smooth(clamp(this.since / 0.9, 0, 1))) * dt);
    this.first = false;
    this.pos.lerp(this.wantPos, r); this.target.lerp(this.wantTarget, r);
    // keep the lens off the glass
    const local = this.table.worldToLocal(this.tmp.copy(this.pos));
    if (local.y < 0.025) { local.y = 0.025; this.pos.copy(this.table.localToWorld(local)); }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.target);

    // field-of-view spring, plunger charge, slow motion, shake
    const s = Math.min(dt, 0.05);
    this.fovVel += (-140 * this.fov - 12 * this.fovVel) * s;
    this.fov += this.fovVel * s;
    this.trauma = Math.max(0, this.trauma - 1.6 * s);
    this.charge += (charge - this.charge) * Math.min(1, 6 * s);
    const fovFit = Math.max(0, (1.1 / this.camera.aspect - 1)) * 18; // portrait screens see a bit wider
    this.camera.fov = BASE_FOV + fovFit + this.fov + smooth(clamp(this.charge, 0, 1)) * 13 + slowAmount * 6;
    this.camera.updateProjectionMatrix();
    const d = Math.pow(this.trauma, 1.5) * 0.035;
    if (d > 1e-5) {
      const e = new THREE.Euler(wobble(t, 1.3) * d, wobble(t, 7.9) * d, wobble(t, 4.2) * d * 0.6);
      this.camera.quaternion.multiply(new THREE.Quaternion().setFromEuler(e));
    }
  }
}
