// Lamp choreography and colour moods. The behaviour follows Graveyard Pinball's lamp
// rules and mood grading; the colours and names are this table's.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

/** Lamps: a base level each, plus flashes and chases that decay on top. */
export class Lamps {
  constructor(layout, meshes) {
    this.items = layout.map(p => ({ ...p, base: 0, flash: 0, decay: 1, shown: 0, mat: meshes[p.id]?.mat }));
    this.byId = new Map(this.items.map(l => [l.id, l]));
    this.chases = [];
  }
  group(g) { return this.items.filter(l => l.group === g); }
  set(id, v) { const l = this.byId.get(id); if (l) l.base = v; }
  setGroup(g, v) { for (const l of this.group(g)) l.base = v; }
  flash(id, { peak = 1.6, decay = 0.5 } = {}) { const l = this.byId.get(id); if (l) { l.flash = Math.max(l.flash, peak); l.decay = decay; } }
  flashGroup(g, o) { for (const l of this.group(g)) this.flash(l.id, o); }
  chase(g, { step = 0.07, peak = 1.6, decay = 0.45 } = {}) { this.chases.push({ list: this.group(g), step, peak, decay, t: 0, i: 0 }); }
  update(dt, t, attract) {
    for (const c of this.chases) {
      c.t += dt;
      while (c.i < c.list.length && c.t >= c.i * c.step) { const l = c.list[c.i++]; l.flash = Math.max(l.flash, c.peak); l.decay = c.decay; }
    }
    this.chases = this.chases.filter(c => c.i < c.list.length);
    this.items.forEach((l, i) => {
      l.flash = Math.max(0, l.flash - dt * (l.flash / Math.max(0.05, l.decay)) - dt * 0.2);
      let v = Math.max(l.base, l.flash);
      if (attract) v = Math.max(v, 0.5 + 0.5 * Math.sin(t * 3 - i * 0.45) > 0.75 ? 1 : 0.05);
      l.shown += (v - l.shown) * Math.min(1, dt * 25);
      if (l.mat) l.mat.emissiveIntensity = l.shown < 0.06 ? 0 : l.shown * 2.4;
    });
  }
}

/**
 * His lamp rules (CGt), with our groups: bumpers light the word letter by letter; lanes,
 * targets, cherries, launch, posts, jackpots and extra balls each have their show.
 */
export function lampRules(L) {
  const st = { letters: 0, lanes: new Set(), banks: [new Set(), new Set()], mult: 0 };
  let blinker = null;
  const stopBlink = () => { clearInterval(blinker); blinker = null; };
  const word = () => {
    L.chase('letters'); setTimeout(() => L.chase('letters'), 900);
    L.flash('moon', { peak: 2.2, decay: 1.4 }); L.flash('jackpot', { peak: 2, decay: 1 });
    L.flashGroup('bonus', { peak: 1.5, decay: 0.8 }); L.setGroup('letters', 1);
    setTimeout(() => { L.setGroup('letters', 0); st.letters = 0; }, 2600);
  };
  return {
    reset() { for (const g of ['letters', 'lanes', 'targets', 'bonus', 'ritual', 'locks']) L.setGroup(g, 0); for (const id of ['ball_save', 'extra_ball', 'jackpot', 'special', 'lock', 'fork']) L.set(id, 0); stopBlink(); st.letters = 0; st.mult = 0; st.lanes.clear(); st.banks.forEach(b => b.clear()); },
    bumper(i) {
      L.flash(`bumper${i}`, { peak: 1.5, decay: 0.5 });
      const g = L.group('letters');
      if (st.letters < g.length) { L.set(g[st.letters].id, 1); st.letters++; }
      L.chase('ritual', { step: 0.05, peak: 1.3, decay: 0.35 });
      if (st.letters >= g.length) { word(); return 'word'; }
      return st.letters;
    },
    lane(i) {
      L.set(`lane${i}`, 1); st.lanes.add(i);
      if (st.lanes.size >= 3) { L.flashGroup('lanes', { peak: 1.6, decay: 0.7 }); L.flash('jackpot', { peak: 2, decay: 0.9 }); setTimeout(() => { L.setGroup('lanes', 0); st.lanes.clear(); }, 1200); }
    },
    target(i) {
      L.set(`target${i}`, 1);
      const b = i < 3 ? 0 : 1; st.banks[b].add(i);
      if (st.banks[b].size >= 3) { L.chase('bonus', { step: 0.1, peak: 1.5, decay: 0.5 }); const g = L.group('bonus'); if (st.mult < g.length) L.set(g[st.mult++].id, 1); }
    },
    cherry() { L.flashGroup('specials', { peak: 1.4, decay: 0.6 }); },
    event(name, arg) {
      switch (name) {
        case 'launch': L.chase('arrows', { step: 0.12, peak: 1.2, decay: 0.4 }); break;
        case 'post_up': L.set('ball_save', 1); break;
        case 'post_off': L.set('ball_save', 0); break;
        case 'reborn': L.flash('ball_save', { peak: 2, decay: 1 }); break;
        case 'target_reset': L.setGroup('targets', 0); st.banks.forEach(b => b.clear()); break;
        case 'guard': L.flash('ball_save', { peak: 2.2, decay: 1.2 }); break;
        case 'jackpot_lit': L.set('jackpot', arg ? 1 : 0); break;
        case 'jackpot': word(); break;
        case 'extra_window': if (arg) { stopBlink(); blinker = setInterval(() => { L.flash('extra_ball', { peak: 1.4, decay: 0.3 }); L.flash('fork', { peak: 1.4, decay: 0.3 }); }, 450); } else stopBlink(); break;
        case 'extra_ball': stopBlink(); L.set('extra_ball', 1); L.flash('extra_ball', { peak: 2.2, decay: 1 }); break;
        case 'extra_used': L.set('extra_ball', 0); break;
        case 'drain': L.flashGroup('specials', { peak: 1.2, decay: 0.5 }); break;
        case 'locks': L.group('locks').forEach((l, k) => L.set(l.id, k < arg ? 1 : 0)); L.set('lock', arg > 0 ? 0.5 : 0); break;
        case 'ramp': L.flash('ramp', { peak: 1.8, decay: 0.6 }); break;
        case 'orbit': L.flash('fork', { peak: 1.8, decay: 0.6 }); break;
      }
    },
  };
}

// ---- moods: a colour grade over the whole picture ----
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, mixAmt: { value: 0 }, cShadow: { value: new THREE.Color() }, cMid: { value: new THREE.Color() },
    cLight: { value: new THREE.Color() }, cLift: { value: new THREE.Color() }, gain: { value: 1 }, vigOff: { value: 0.4 }, vigDark: { value: 0.8 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float mixAmt; uniform vec3 cShadow; uniform vec3 cMid; uniform vec3 cLight; uniform vec3 cLift;
    uniform float gain; uniform float vigOff; uniform float vigDark; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      vec3 g = l < 0.5 ? mix(cShadow, cMid, l * 2.0) : mix(cMid, cLight, (l - 0.5) * 2.0);
      vec3 col = mix(c.rgb, g * (0.6 + 0.8 * l), mixAmt) + cLift;
      vec2 d = vUv - 0.5; float v = smoothstep(0.8, vigOff * 0.799, length(d) * (vigDark + vigOff));
      gl_FragColor = vec4(col * gain * mix(1.0, v, 0.65), c.a);
    }`,
};

const hex = h => new THREE.Color(h);
// Our moods, in place of his (default, Halloween night, multiball, jackpot, reborn, extra ball, boost, locked, last ball, game over).
export const MOODS = {
  none: { mix: 0, shadow: '#000000', mid: '#808080', light: '#ffffff', lift: '#000000', vigOff: 0.4, vigDark: 0.8 },
  valentine: { mix: 0.75, shadow: '#14001a', mid: '#c0186a', light: '#ffd0e8', lift: '#120010', vigOff: 0.4, vigDark: 0.95, pulse: 0.3, bpm: 96 },
  neon: { mix: 0.7, shadow: '#08001f', mid: '#ff2d95', light: '#7fe8ff', lift: '#100428', vigOff: 0.4, vigDark: 0.95, pulse: 0.2, bpm: 118 },
  gold: { mix: 0.65, shadow: '#140800', mid: '#c77a1c', light: '#fff0c8', lift: '#0c0400', vigOff: 0.45, vigDark: 0.9 },
  crimson: { mix: 0.75, shadow: '#120000', mid: '#a0101e', light: '#ffb0a8', lift: '#0e0000', vigOff: 0.45, vigDark: 1.0, flicker: 0.2 },
  blush: { mix: 0.5, shadow: '#120408', mid: '#c06070', light: '#fff0ea', lift: '#060002', vigOff: 0.45, vigDark: 0.9 },
  rosy: { mix: 0.55, shadow: '#0c0206', mid: '#ff4f8a', light: '#ffe6f0', lift: '#08000a', vigOff: 0.45, vigDark: 0.9 },
  velvet: { mix: 0.45, shadow: '#0a0012', mid: '#6a2a8a', light: '#f0d8ff', lift: '#04000a', vigOff: 0.45, vigDark: 0.95 },
  noir: { mix: 0.6, shadow: '#000000', mid: '#5a2a30', light: '#f4dcd4', lift: '#000000', vigOff: 0.4, vigDark: 1.1, flicker: 0.1 },
  film: { mix: 0.9, shadow: '#050403', mid: '#7a7068', light: '#f2eadc', lift: '#020202', vigOff: 0.35, vigDark: 1.2, flicker: 0.3 },
};

export class Moods {
  constructor() {
    this.pass = new ShaderPass(GradeShader);
    this.cur = { ...MOODS.none, shadow: hex('#000'), mid: hex('#808080'), light: hex('#fff'), lift: hex('#000') };
    this.target = 'none'; this.flashes = new Map();
    this.next = 0; this.dim = 0;
  }
  flash(name, secs) { this.flashes.set(name, performance.now() + secs * 1000); }
  /** Pick the mood from the game state, like his mood table. */
  choose(st) {
    const now = performance.now();
    for (const [k, until] of this.flashes) if (until < now) this.flashes.delete(k);
    if (st.mode === 2) return 'film';
    if (st.mode !== 1) return 'none';
    if (st.valentine > 0) return 'valentine';
    if (this.flashes.has('jackpot')) return 'gold';
    if (this.flashes.has('reborn')) return 'crimson';
    if (this.flashes.has('extra')) return 'blush';
    if (st.multiball) return 'neon';
    if (st.boost > 0) return 'rosy';
    if (st.locked > 0) return 'velvet';
    if (st.lastBall) return 'noir';
    return 'none';
  }
  update(dt, t, st) {
    const name = this.choose(st), m = MOODS[name];
    const k = 1 - Math.exp(-dt * 3 / 0.6);
    const c = this.cur;
    c.mix += (m.mix - c.mix) * k; c.vigOff += (m.vigOff - c.vigOff) * k; c.vigDark += (m.vigDark - c.vigDark) * k;
    c.shadow.lerp(hex(m.shadow), k); c.mid.lerp(hex(m.mid), k); c.light.lerp(hex(m.light), k); c.lift.lerp(hex(m.lift), k);
    let gain = 1 - this.dim * 0.5;
    if (m.flicker && t > this.next) { this.next = t + 0.15 + Math.random() * 1.4 / m.flicker; gain *= 0.85; }
    if (m.pulse) { const y = (t * m.bpm / 60) % 1; gain *= 1 + 0.35 * m.pulse * (Math.exp(-((y * 13) ** 2)) + 0.6 * Math.exp(-(((y - 0.22) * 13) ** 2))); }
    const u = this.pass.uniforms;
    u.mixAmt.value = c.mix; u.cShadow.value.copy(c.shadow); u.cMid.value.copy(c.mid); u.cLight.value.copy(c.light); u.cLift.value.copy(c.lift);
    u.gain.value = gain; u.vigOff.value = c.vigOff; u.vigDark.value = c.vigDark;
    return name;
  }
}
