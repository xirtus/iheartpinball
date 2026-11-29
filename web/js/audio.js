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
    switch (e.kind) {
      case 1: if (v > 0.03) this.thump(140 + Math.random() * 40, 0.12 + 0.3 * v, 0.06, 0.2 * v, 2600); break; // wall
      case 2: this.thump(220, 0.1 + 0.25 * v, 0.05, 0.25 * v, 3200); break; // rubber
      case 3: this.thump(110, 0.15 + 0.3 * v, 0.06, 0.1, 1200); break; // flipper hit
      case 4: this.bell(this.note(5 + e.id * 2) * 2, 0.22, 0.9); this.thump(60, 0.45, 0.1, 0.35, 900); break; // bumper
      case 5: this.thump(90, 0.45, 0.08, 0.6, 2200); this.bell(this.note(3) * 2, 0.08, 0.4); break; // sling
      case 6: this.bell(this.note(e.id >= 10 ? 1 : 4 + e.id) * 2, 0.18, 1.4, 0.6); break; // lane
      case 7: this.thump(160, 0.4, 0.07, 0.5, 900); this.bell(this.note(2 + e.id) * 2, 0.12, 0.7); break; // target
      case 8: for (let i = 0; i < Math.min(12, e.id); i++) this.tick(i * 0.045, 0.12); break; // spinner
      case 9: this.wireOn = true; break;
      case 10: this.wireOn = false; this.arp([0, 2, 4, 7], 0.07, 0.18); break;
      case 11: this.wireOn = false; break;
      case 12: this.thump(55, 0.6, 0.25, 0.3, 600); this.bell(this.note(0), 0.2, 1.8); break;
      case 13: this.thump(70, 0.6, 0.12, 0.7, 1400); break;
      case 14: this.arp([0, 4, 7, 9, 12], 0.09, 0.2); break;
      case 15: this.arp([0, 4, 7, 9, 12, 14, 16, 19], 0.08, 0.24); break;
      case 16: this.arp([7, 9, 12, 14, 16, 19, 21, 24], 0.06, 0.26); break;
      case 17: this.bell(this.note(-3), 0.25, 2.5, 0.8); this.bell(this.note(-6), 0.18, 2.5, 0.8, 0.25); break;
      case 18: this.arp([12, 7, 12], 0.1, 0.18); break;
      case 19: this.thump(50, 0.8, 0.2, 0.8, 900); break;
      case 20: this.arp([0, 2, 4, 7, 9, 12], 0.07, 0.2); break;
      case 21: this.arp([4, 7, 9, 12], 0.08, 0.22); break;
      case 22: this.bell(this.note(7) * 2, 0.15, 1); break;
      case 23: this.arp([12, 14, 16, 19, 24], 0.05, 0.22); break;
      case 24: this.thump(40, 0.9, 0.3, 0.6, 300); break;
      case 25: this.thump(35, 1, 0.6, 0.8, 200); break;
      case 26: this.arp([12, 9, 7, 4, 0], 0.22, 0.2); break;
      case 28: this.thump(80, 0.6, 0.12, 0.6, 1600); break;
      case 29: this.thump(65, 0.5, 0.07, 0.55, 2400); break;
      case 30: this.thump(90, 0.12, 0.04, 0.15, 3000); break;
      case 31: this.arp([0, 4, 7], 0.12, 0.15); break;
      case 33: this.arp([0, 4, 7, 12, 16], 0.1, 0.2); break;
      case 34: this.thump(120, 0.4, 0.1, 0.4, 700); break;
      case 35: this.thump(45, 0.5, 0.15, 0.4, 400); break;
      case 36: this.arp([7, 12, 16 + e.id], 0.06, 0.2); break;
      case 37: case 38: this.arp([0, 7, 12], 0.09, 0.16); break;
    }
  }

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
