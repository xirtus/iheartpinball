// A 128 x 32 dot display in rose gold. Text is drawn small, then each pixel becomes a dot.
import { LIPS_UPPER, LIPS_LOWER } from './art.js';

const DW = 128, DH = 32;
const FONT = '"Avenir Next", "Futura", "Helvetica Neue", sans-serif';

export class Dmd {
  constructor(scale = 8) {
    this.src = document.createElement('canvas'); this.src.width = DW; this.src.height = DH;
    this.s = this.src.getContext('2d', { willReadFrequently: true });
    this.canvas = document.createElement('canvas'); this.canvas.width = DW * scale; this.canvas.height = DH * scale;
    this.g = this.canvas.getContext('2d');
    this.scale = scale;
    this.queue = [];
    this.current = null;
    this.t = 0;
    this.dirty = true;
    this.prev = null;
  }

  /** Show a message for `secs`. kind: 'big' (one line), 'two' (title + sub), 'lips', 'jackpot'. */
  show(kind, a, b = '', secs = 1.8, priority = 1) {
    const m = { kind, a, b, secs, priority, t: 0 };
    if (this.current && priority > this.current.priority) { this.current = m; return; }
    if (this.queue.length < 6) this.queue.push(m);
  }
  clear() { this.queue = []; this.current = null; }

  update(dt, info) {
    this.t += dt;
    if (this.current) { this.current.t += dt; if (this.current.t >= this.current.secs) this.current = null; }
    if (!this.current && this.queue.length) this.current = this.queue.shift();
    const s = this.s;
    s.clearRect(0, 0, DW, DH);
    s.fillStyle = '#fff'; s.textBaseline = 'middle'; s.textAlign = 'center';
    const m = this.current;
    if (m) this.drawMessage(m);
    else if (info.mode === 1) this.drawScore(info);
    else this.drawAttract(info);
    this.render();
  }

  drawScore(info) {
    const s = this.s;
    s.font = `600 17px ${FONT}`;
    s.fillText(info.score.toLocaleString('en-US'), DW / 2, 13);
    s.font = `500 7px ${FONT}`;
    s.textAlign = 'left'; s.fillText(`BALL ${info.ball}`, 2, 28);
    s.textAlign = 'right';
    s.fillText(info.multiball ? 'MULTIBALL' : info.lockLit ? 'LOCK IS LIT' : `${info.mult}X BONUS`, DW - 2, 28);
    s.textAlign = 'center';
  }

  drawAttract(info) {
    const s = this.s;
    const phase = Math.floor(this.t / 3.2) % 4;
    if (phase === 0) { this.lips(DW / 2, 15, 50, 0.5 + 0.5 * Math.sin(this.t * 3)); }
    else if (phase === 1) { s.font = `300 20px ${FONT}`; s.fillText('K I S S', DW / 2, 13); s.font = `500 7px ${FONT}`; s.fillText('PRESS START', DW / 2, 27); }
    else if (phase === 2) { s.font = `500 8px ${FONT}`; s.fillText('HIGH SCORE', DW / 2, 8); s.font = `600 14px ${FONT}`; s.fillText(info.high.toLocaleString('en-US'), DW / 2, 22); }
    else { s.font = `500 8px ${FONT}`; s.fillText(info.mode === 2 ? 'GAME OVER' : 'SEXOS PINBALL', DW / 2, 8); s.font = `600 14px ${FONT}`; s.fillText(info.score.toLocaleString('en-US'), DW / 2, 22); }
  }

  drawMessage(m) {
    const s = this.s, p = m.t / m.secs;
    if (m.kind === 'lips') {
      this.lips(28, 16, 44, 1);
      s.font = `600 12px ${FONT}`; s.fillText(m.a, 88, 11); s.font = `500 7px ${FONT}`; s.fillText(m.b, 88, 24);
    } else if (m.kind === 'jackpot') {
      const on = Math.floor(m.t * 10) % 2 === 0;
      if (on) { s.font = `700 19px ${FONT}`; s.fillText(m.a, DW / 2, 13); }
      s.font = `600 8px ${FONT}`; s.fillText(m.b, DW / 2, 27);
    } else if (m.kind === 'two') {
      s.font = `600 13px ${FONT}`; s.fillText(m.a, DW / 2, 11); s.font = `500 8px ${FONT}`; s.fillText(m.b, DW / 2, 25);
    } else if (m.kind === 'scroll') {
      s.font = `600 16px ${FONT}`; const w = s.measureText(m.a).width; s.textAlign = 'left';
      s.fillText(m.a, DW - (DW + w) * p, 16); s.textAlign = 'center';
    } else {
      const z = Math.min(1, m.t * 6);
      s.font = `600 ${Math.round(8 + 10 * z)}px ${FONT}`; s.fillText(m.a, DW / 2, 16);
    }
  }

  lips(cx, cy, w, k) {
    const s = this.s, sc = w / 268;
    s.save(); s.translate(cx - 134 * sc, cy - 80 * sc); s.scale(sc, sc);
    s.globalAlpha = 0.55 + 0.45 * k;
    s.fill(new Path2D(LIPS_UPPER)); s.fill(new Path2D(LIPS_LOWER)); s.restore();
  }

  render() {
    const px = this.s.getImageData(0, 0, DW, DH).data;
    const g = this.g, sc = this.scale;
    g.fillStyle = '#0b0306'; g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
      const a = px[(y * DW + x) * 4 + 3] / 255;
      const lvl = a > 0.75 ? 1 : a > 0.45 ? 0.66 : a > 0.2 ? 0.33 : 0;
      g.fillStyle = lvl ? `rgba(255,${150 + 60 * lvl | 0},${110 + 50 * lvl | 0},${0.25 + 0.75 * lvl})` : 'rgba(255,140,110,0.07)';
      g.beginPath(); g.arc(x * sc + sc / 2, y * sc + sc / 2, sc * 0.38, 0, Math.PI * 2); g.fill();
    }
    this.dirty = true;
  }
}
