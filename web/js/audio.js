import { EV } from './sim.js';
// All sound is synthesised: soft bells, wooden knocks, solenoid thumps, a slow pad.
const NOTES = [0, 3, 5, 7, 10, 12, 15, 17]; // minor pentatonic, warm and a little blue

export class Sound {
  constructor() { this.ctx = null; this.music = false; this.roll = null; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    this.ctx = new C();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.8;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(c.destination);
    // a soft room
    this.verb = c.createConvolver(); this.verb.buffer = this.impulse(2.4);
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.28;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.noiseBuf = this.noise(1.5);
    // ball rolling: looping filtered noise whose level follows speed
    const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    const g = c.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
    this.roll = { g, f };
    this.wire = this.loopNoise('bandpass', 2400, 0);
  }

  impulse(secs) {
    const c = this.ctx, n = c.sampleRate * secs, b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
    return b;
  }
  noise(secs) {
    const c = this.ctx, n = c.sampleRate * secs, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  loopNoise(type, freq, gain) {
    const c = this.ctx, src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = 3;
    const g = c.createGain(); g.gain.value = gain; src.connect(f); f.connect(g); g.connect(this.master); src.start();
    return { g, f };
  }

  out(wet = 0.4) {
    const c = this.ctx, g = c.createGain();
    g.connect(this.master);
    if (wet > 0) { const w = c.createGain(); w.gain.value = wet; g.connect(w); w.connect(this.verb); }
    return g;
  }

  bell(freq, vol = 0.25, decay = 1.2, wet = 0.5, when = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when, o = this.out(wet);
    for (const [mul, amp] of [[1, 1], [2.01, 0.45], [3.03, 0.2], [4.2, 0.08]]) {
      const osc = c.createOscillator(); osc.type = 'sine'; osc.frequency.value = freq * mul;
      const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol * amp, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay / mul);
      osc.connect(g); g.connect(o); osc.start(t); osc.stop(t + decay + 0.1);
    }
  }

  thump(freq = 70, vol = 0.5, decay = 0.12, noiseAmt = 0.3, noiseFreq = 1800) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = this.out(0.08);
    const osc = c.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 2.2, t); osc.frequency.exponentialRampToValueAtTime(freq, t + 0.04);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    osc.connect(g); g.connect(o); osc.start(t); osc.stop(t + decay + 0.05);
    if (noiseAmt > 0) {
      const n = c.createBufferSource(); n.buffer = this.noiseBuf;
      const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = noiseFreq; f.Q.value = 1.2;
      const ng = c.createGain(); ng.gain.setValueAtTime(noiseAmt, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      n.connect(f); f.connect(ng); ng.connect(o); n.start(t, Math.random()); n.stop(t + 0.08);
    }
  }

  note(i) { return 220 * Math.pow(2, NOTES[((i % NOTES.length) + NOTES.length) % NOTES.length] / 12 + Math.floor(i / NOTES.length)); }

  play(e) {
    if (!this.ctx) return;
    const v = Math.min(1, (e.speed || 0) / 2.5);
    const E = EV;
    switch (e.kind) {
      case E.WALL: if (v > 0.03) this.thump(140 + Math.random() * 40, 0.12 + 0.3 * v, 0.06, 0.2 * v, 2600); break;
      case E.RUBBER: this.thump(220, 0.1 + 0.25 * v, 0.05, 0.25 * v, 3200); break;
      case E.FLIPPER_HIT: this.thump(110, 0.15 + 0.3 * v, 0.06, 0.1, 1200); break;
      case E.BUMPER: this.bell(this.note(5 + e.id * 2) * 2, 0.22, 0.9); this.thump(60, 0.45, 0.1, 0.35, 900); break;
      case E.SLING: this.thump(90, 0.45, 0.08, 0.6, 2200); this.bell(this.note(3) * 2, 0.08, 0.4); break;
      case E.LANE: this.bell(this.note(4 + e.id) * 2, 0.18, 1.4, 0.6); break;
      case E.TARGET: this.thump(160, 0.4, 0.07, 0.5, 900); this.bell(this.note(2 + e.id) * 2, 0.12, 0.7); break;
      case E.CHERRY: this.bell(this.note(9 + e.id) * 2, 0.12, 0.6); this.thump(200, 0.2, 0.04, 0.3, 2000); break;
      case E.SPIN: for (let i = 0; i < Math.min(12, e.id); i++) this.tick(i * 0.045, 0.12); break;
      case E.RAMP_IN: this.wireOn = true; break;
      case E.RAMP_DONE: this.wireOn = false; this.arp([0, 2, 4, 7], 0.07, 0.18); break;
      case E.RAMP_FAIL: this.wireOn = false; break;
      case E.LOCK: this.thump(55, 0.6, 0.25, 0.3, 600); this.arp([0, 4, 7, 9, 12], 0.09, 0.2); break;
      case E.EJECT: this.thump(70, 0.6, 0.12, 0.7, 1400); break;
      case E.MULTIBALL: this.arp([0, 4, 7, 9, 12, 14, 16, 19], 0.08, 0.24); break;
      case E.DRAIN: if (e.id) { this.bell(this.note(-3), 0.25, 2.5, 0.8); this.bell(this.note(-6), 0.18, 2.5, 0.8, 0.25); } break;
      case E.POST: if (e.id === 1) this.thump(120, 0.3, 0.08, 0.3, 1500); break;
      case E.REBORN: this.arp([12, 7, 12, 16], 0.1, 0.2); break;
      case E.FLANK: this.thump(50, 0.8, 0.2, 0.8, 900); this.bell(this.note(12), 0.15, 1); break;
      case E.GUARD: this.arp([0, 7, 12], 0.09, 0.16); break;
      case E.BANK: this.arp([4, 7, 9, 12], 0.08, 0.22); break;
      case E.TARGET_RESET: this.thump(120, 0.4, 0.1, 0.4, 700); break;
      case E.PORTAL: this.glide(880, 140, 0.4, 0.2); break;
      case E.PORTAL_EXIT: this.glide(160, 900, 0.3, 0.2); this.thump(70, 0.5, 0.1, 0.5, 1500); break;
      case E.ORBIT: this.bell(this.note(7) * 2, 0.15, 1); break;
      case E.CUPID: this.glide(1400, 600, 0.6, 0.12); this.bell(this.note(14) * 2, 0.12, 2); break;
      case E.NUDGE: this.thump(45, 0.5, 0.15, 0.4, 400); break;
      case E.LAUNCH: this.thump(80, 0.6, 0.12, 0.6, 1600); break;
      case E.FLIP_UP: this.thump(65, 0.5, 0.07, 0.55, 2400); break;
      case E.FLIP_DOWN: this.thump(90, 0.12, 0.04, 0.15, 3000); break;
      case E.GAME_START: this.arp([0, 4, 7, 12, 16], 0.1, 0.2); break;
      case E.GAME_OVER: this.arp([12, 9, 7, 4, 0], 0.22, 0.2); break;
      case E.EXTRA_BALL: this.arp([0, 4, 7, 12, 16, 19], 0.08, 0.22); break;
      case E.EXTRA_WINDOW: if (e.id) this.glide(300, 900, 0.5, 0.1); break;
      case E.JACKPOT_LIT: if (e.id) this.arp([0, 7, 12, 19], 0.1, 0.2); break;
      case E.MULTIPLIER: case E.SLING_MULT: this.arp([7, 12, 16], 0.06, 0.18); break;
      case E.VALENTINE: this.arp([0, 4, 7, 11, 14, 19], 0.12, 0.22); break;
    }
  }

  /** A pitch sweep, for the portal and cupid's arrow. */
  glide(f0, f1, secs, vol) {
    const c = this.ctx, t = c.currentTime, o = this.out(0.6);
    const osc = c.createOscillator(); osc.type = 'triangle';
    osc.frequency.setValueAtTime(f0, t); osc.frequency.exponentialRampToValueAtTime(f1, t + secs);
    const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + secs + 0.2);
    osc.connect(g); g.connect(o); osc.start(t); osc.stop(t + secs + 0.3);
  }

  /** The jackpot reel: ticks while spinning, clacks on each stop, then the win. */
  reels(stops, win) {
    if (!this.ctx) return;
    for (let t = 0.1; t < stops[2] - 0.2; t += 0.09) this.tick(t, 0.1);
    stops.forEach((t, i) => setTimeout(() => this.thump(180 + i * 40, 0.5, 0.06, 0.6, 2500), t * 1000));
    setTimeout(() => this.arp([7, 9, 12, 14, 16, 19, 21, 24], 0.06, 0.26), win * 1000);
  }
  coin(i, n) { if (this.ctx) this.bell(this.note(12 + Math.round(i / Math.max(1, n - 1) * 7)) * 2, 0.12, 0.5); }
  miniBlip(k) { if (this.ctx) this.bell(this.note(k) * 2, 0.1, 0.4, 0.3); }

  tick(when, vol) {
    const c = this.ctx, t = c.currentTime + when, o = this.out(0.05);
    const n = c.createBufferSource(); n.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4000;
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02);
    n.connect(f); f.connect(g); g.connect(o); n.start(t, Math.random()); n.stop(t + 0.03);
  }

  arp(steps, gap, vol) { steps.forEach((s, i) => this.bell(this.note(5 + s) , vol, 1.6, 0.6, i * gap)); }

  /** Called every frame with the fastest rolling ball speed and whether a ball rides the ramp. */
  frame(rollSpeed, onRamp) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const v = Math.min(1, rollSpeed / 2.5);
    this.roll.g.gain.setTargetAtTime(onRamp ? 0 : v * v * 0.5, t, 0.03);
    this.roll.f.frequency.setTargetAtTime(200 + v * 600, t, 0.05);
    this.wire.g.gain.setTargetAtTime(onRamp ? 0.06 : 0, t, 0.04);
  }

  toggleMusic() {
    if (!this.ctx) return false;
    this.music = !this.music;
    if (this.music) this.startPad(); else this.stopPad();
    return this.music;
  }

  startPad() {
    const c = this.ctx;
    this.pad = { out: c.createGain(), voices: [] };
    this.pad.out.gain.value = 0;
    this.pad.out.gain.setTargetAtTime(0.11, c.currentTime, 1.5);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.6;
    this.pad.out.connect(lp); lp.connect(this.master);
    const wet = c.createGain(); wet.gain.value = 0.6; lp.connect(wet); wet.connect(this.verb);
    const chords = [[0, 3, 7, 10], [-4, 0, 3, 7], [-7, -3, 0, 5], [-2, 2, 5, 9]];
    let k = 0;
    const play = () => {
      if (!this.music) return;
      const t = c.currentTime;
      for (const v of this.pad.voices) { v.g.gain.setTargetAtTime(0, t, 0.8); v.o.forEach(o => o.stop(t + 4)); }
      this.pad.voices = chords[k++ % chords.length].map(semi => {
        const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(0.25, t, 1.2); g.connect(this.pad.out);
        const o = [-6, 6].map(det => { const osc = c.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = 110 * Math.pow(2, semi / 12); osc.detune.value = det; osc.connect(g); osc.start(); return osc; });
        return { g, o };
      });
      this.padTimer = setTimeout(play, 6000);
    };
    play();
  }
  stopPad() {
    if (!this.pad) return;
    const t = this.ctx.currentTime;
    this.pad.out.gain.setTargetAtTime(0, t, 0.6);
    clearTimeout(this.padTimer);
    const voices = this.pad.voices; setTimeout(() => voices.forEach(v => v.o.forEach(o => { try { o.stop(); } catch {} })), 4000);
    this.pad = null;
  }
}
