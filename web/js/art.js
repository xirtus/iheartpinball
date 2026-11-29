// Painted artwork: the playfield, the backglass, apron card and drop-target faces.
// Everything is drawn here from vector shapes; no images are borrowed.

export const LIPS_UPPER = 'M0,87 C29,68 56.9,26.5 78,12 C90.6,3.4 100.6,-0.8 113,10 C123.7,19.3 129,25 134,25 C139,25 144.3,19.3 155,10 C167.4,-0.8 177.4,3.4 190,12 C211.1,26.5 239,68 268,87 C224,77 204,52 184,51 C174,50.5 171.4,64.3 162,76 C155.4,84.3 144,86 134,86 C124,86 112.6,84.3 106,76 C96.6,64.3 94,50.5 84,51 C64,52 44,77 0,87Z';
export const LIPS_LOWER = 'M6,87 C35,95 47.9,103.4 64,125 C80.1,146.6 110,159 134,159 C158,159 187.9,146.6 204,125 C220.1,103.4 233,95 262,87 C259,81 203.7,85.7 193,97 C176.2,114.7 159,125 134,125 C109,125 91.8,114.7 75,97 C64.3,85.7 9,81 6,87Z';

// Board extents in table metres.
export const BOARD = { x0: -0.262, x1: 0.297, y0: -0.13, y1: 1.10 };
const PPM = 2300; // pixels per metre

function roseGrad(ctx, x0, x1, y = 0) {
  const g = ctx.createLinearGradient(x0, y, x1, y);
  g.addColorStop(0, '#6b4238'); g.addColorStop(0.38, '#b07a66'); g.addColorStop(0.72, '#f5b195'); g.addColorStop(1, '#ffd6c2');
  return g;
}

export function drawLips(ctx, cx, cy, width, fill, opts = {}) {
  const s = width / 268;
  ctx.save();
  ctx.translate(cx - 134 * s, cy - 80 * s);
  ctx.scale(s, s);
  if (opts.glow) { ctx.shadowColor = opts.glow; ctx.shadowBlur = opts.blur ?? 40; }
  ctx.fillStyle = fill;
  ctx.fill(new Path2D(LIPS_UPPER));
  ctx.fill(new Path2D(LIPS_LOWER));
  if (opts.stroke) { ctx.lineWidth = opts.lineWidth ?? 2; ctx.strokeStyle = opts.stroke; ctx.stroke(new Path2D(LIPS_UPPER)); ctx.stroke(new Path2D(LIPS_LOWER)); }
  ctx.restore();
}

function petal(ctx, x, y, size, angle, fill) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(size * 0.55, -size * 0.25, size * 0.75, -size * 0.95, 0, -size);
  ctx.bezierCurveTo(-size * 0.75, -size * 0.95, -size * 0.55, -size * 0.25, 0, 0);
  ctx.fillStyle = fill; ctx.fill();
  ctx.restore();
}

function heart(ctx, x, y, s) {
  ctx.beginPath();
  ctx.moveTo(x, y + s * 0.35);
  ctx.bezierCurveTo(x - s * 1.1, y - s * 0.45, x - s * 0.45, y - s * 1.05, x, y - s * 0.45);
  ctx.bezierCurveTo(x + s * 0.45, y - s * 1.05, x + s * 1.1, y - s * 0.45, x, y + s * 0.35);
  ctx.closePath();
}

function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

/** The playfield picture. `table` is the geometry from the Rust core. */
export function paintPlayfield(table) {
  const W = Math.round((BOARD.x1 - BOARD.x0) * PPM), H = Math.round((BOARD.y1 - BOARD.y0) * PPM);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = x => (x - BOARD.x0) * PPM, Y = y => (BOARD.y1 - y) * PPM, S = m => m * PPM;

  // satin ground: deep plum with soft folds of light
  let bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2b0d19'); bg.addColorStop(0.45, '#3a1322'); bg.addColorStop(1, '#1a070e');
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 9; i++) {
    const y0 = H * (i / 8);
    const fold = g.createLinearGradient(0, y0 - 220, W, y0 + 260);
    fold.addColorStop(0, 'rgba(255,190,170,0)'); fold.addColorStop(0.5, `rgba(255,170,150,${0.03 + 0.03 * (i % 3)})`); fold.addColorStop(1, 'rgba(255,190,170,0)');
    g.fillStyle = fold;
    g.beginPath(); g.moveTo(0, y0 - 140);
    g.bezierCurveTo(W * 0.3, y0 - 260, W * 0.6, y0 + 120, W, y0 - 60);
    g.lineTo(W, y0 + 80); g.bezierCurveTo(W * 0.6, y0 + 260, W * 0.3, y0 - 80, 0, y0 + 40); g.closePath(); g.fill();
  }
  // a warm pool of light in the middle
  const pool = g.createRadialGradient(X(0), Y(0.45), 0, X(0), Y(0.45), S(0.42));
  pool.addColorStop(0, 'rgba(255,150,120,0.16)'); pool.addColorStop(1, 'rgba(255,150,120,0)');
  g.fillStyle = pool; g.fillRect(0, 0, W, H);

  // drifting rose petals
  const r = rng(7);
  for (let i = 0; i < 70; i++) {
    const x = BOARD.x0 + r() * (BOARD.x1 - BOARD.x0), y = BOARD.y0 + r() * (BOARD.y1 - BOARD.y0);
    const a = r() * 0.2 + 0.05;
    petal(g, X(x), Y(y), S(0.008 + r() * 0.012), r() * Math.PI * 2, `rgba(${230 + r() * 25 | 0},${110 + r() * 50 | 0},${120 + r() * 30 | 0},${a})`);
  }

  // fine rose-gold contour lines, like the curve of a lip, sweeping across the field
  g.lineWidth = 3; g.strokeStyle = roseGrad(g, 0, W); g.globalAlpha = 0.22;
  for (let k = 0; k < 7; k++) {
    g.beginPath();
    const yy = 0.2 + k * 0.11;
    g.moveTo(X(-0.24), Y(yy));
    g.bezierCurveTo(X(-0.12), Y(yy + 0.1), X(-0.04), Y(yy - 0.05), X(0), Y(yy + 0.02));
    g.bezierCurveTo(X(0.04), Y(yy - 0.05), X(0.12), Y(yy + 0.1), X(0.24), Y(yy));
    g.stroke();
  }
  g.globalAlpha = 1;

  // centre piece: the lips mark, softly glowing, with a ring of light
  const cy = 0.40;
  g.save();
  const halo = g.createRadialGradient(X(0), Y(cy), S(0.02), X(0), Y(cy), S(0.13));
  halo.addColorStop(0, 'rgba(255,170,140,0.25)'); halo.addColorStop(1, 'rgba(255,170,140,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(X(0), Y(cy), S(0.13), 0, Math.PI * 2); g.fill();
  g.lineWidth = 4; g.strokeStyle = 'rgba(255,200,180,0.35)';
  g.beginPath(); g.arc(X(0), Y(cy), S(0.085), 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.beginPath(); g.arc(X(0), Y(cy), S(0.093), 0, Math.PI * 2); g.stroke();
  drawLips(g, X(0), Y(cy), S(0.13), roseGrad(g, X(-0.065), X(0.065)), { glow: 'rgba(255,140,110,0.6)', blur: 50 });
  g.restore();
  g.fillStyle = 'rgba(255,214,196,0.75)'; g.textAlign = 'center';
  g.font = `300 ${S(0.016)}px "Avenir Next", "Futura", sans-serif`;
  spaced(g, 'S E X O S', X(0), Y(cy - 0.075));

  // shooter lane: a rose-gold runner
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(X(0.237), Y(0.79), S(0.031), S(0.85));
  g.fillStyle = roseGrad(g, X(0.24), X(0.268)); g.globalAlpha = 0.5;
  for (let y = 0.07; y < 0.72; y += 0.05) { g.fillRect(X(0.249), Y(y), S(0.007), S(0.018)); }
  g.globalAlpha = 1;

  // lane inserts are lamps (3D); paint letters and sockets under them
  g.font = `600 ${S(0.02)}px "Avenir Next", "Futura", sans-serif`;
  g.fillStyle = '#ffd2bb';
  ['K', 'I', 'S', 'S'].forEach((ch, i) => { g.fillText(ch, X(-0.09 + 0.06 * i), Y(0.775)); });
  // R O S E beside the targets
  g.font = `600 ${S(0.014)}px "Avenir Next", "Futura", sans-serif`;
  ['R', 'O', 'S', 'E'].forEach((ch, i) => { g.fillText(ch, X(0.172), Y(0.418 + 0.031 * (3 - i) - 0.004)); });

  // labels for the shots
  const label = (txt, x, y, size = 0.011, rot = 0, a = 0.85) => {
    g.save(); g.translate(X(x), Y(y)); g.rotate(rot); g.globalAlpha = a; g.fillStyle = '#ffd2bb';
    g.font = `500 ${S(size)}px "Avenir Next", "Futura", sans-serif`; spaced(g, txt, 0, 0); g.restore();
  };
  label('KISS LOCK', -0.055, 0.405, 0.0085, -0.6);
  label('RAMP', 0.12, 0.475, 0.009);
  label('JACKPOT', 0.12, 0.455, 0.008, 0, 0.6);
  label('ORBIT', -0.158, 0.52, 0.009, -1.1);
  label('KICKBACK', 0.216, 0.205, 0.0065, -Math.PI / 2);
  label('BONUS', 0, 0.305, 0.008, 0, 0.7);
  label('SHOOT AGAIN', 0, 0.205, 0.0068, 0, 0.75);
  label('SPINNER', -0.21, 0.70, 0.0065, -Math.PI / 2, 0.6);

  // sockets for the lamp inserts (the glowing glass sits on top in 3D)
  for (const p of lampLayout()) {
    g.save(); g.translate(X(p.x), Y(p.y)); g.rotate(-(p.rot || 0));
    g.fillStyle = 'rgba(10,2,5,0.65)'; g.strokeStyle = 'rgba(255,200,180,0.55)'; g.lineWidth = 3;
    insertPath(g, p, S); g.fill(); g.stroke();
    g.restore();
  }

  // outline the walls lightly so the art follows the table
  g.strokeStyle = 'rgba(255,190,170,0.18)'; g.lineWidth = 2;
  for (const s of table.segs) {
    if (s.ax === s.bx && s.ay === s.by) continue;
    g.beginPath(); g.moveTo(X(s.ax), Y(s.ay)); g.lineTo(X(s.bx), Y(s.by)); g.stroke();
  }
  // saucer hole under the lips
  const sx = X(table.saucer.x), sy = Y(table.saucer.y);
  const hole = g.createRadialGradient(sx, sy, 0, sx, sy, S(0.02));
  hole.addColorStop(0, '#000'); hole.addColorStop(0.75, '#140409'); hole.addColorStop(1, 'rgba(60,20,25,0)');
  g.fillStyle = hole; g.beginPath(); g.arc(sx, sy, S(0.02), 0, Math.PI * 2); g.fill();

  // apron area and drain are covered; paint the wordmark between the flippers
  g.font = `200 ${S(0.012)}px "Avenir Next", "Futura", sans-serif`; g.fillStyle = 'rgba(255,210,190,0.45)';
  spaced(g, 'K I S S', X(0), Y(0.135));
  return c;
}

function spaced(g, txt, x, y) { g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y); }

/** Where the lamp inserts sit, and their shape. Shared by the painting and the 3D lamps. */
export function lampLayout() {
  const L = [];
  for (let i = 0; i < 4; i++) L.push({ id: `lane${i}`, shape: 'circle', x: -0.09 + 0.06 * i, y: 0.80, r: 0.011, color: '#ffb59a' });
  for (let i = 0; i < 4; i++) L.push({ id: `rose${i}`, shape: 'circle', x: 0.19, y: 0.418 + 0.031 * (3 - i), r: 0.0065, color: '#ff8fa3' });
  L.push({ id: 'lock', shape: 'arrow', x: -0.055, y: 0.43, w: 0.024, h: 0.032, rot: 0.6, color: '#ff7a92' });
  for (let i = 0; i < 3; i++) L.push({ id: `lockheart${i}`, shape: 'heart', x: -0.09 + 0.02 * i, y: 0.452 - 0.012 * i, r: 0.0065, rot: 0.6, color: '#ff6d8a' });
  L.push({ id: 'ramp', shape: 'arrow', x: 0.12, y: 0.50, w: 0.026, h: 0.034, rot: 0, color: '#ffc7a8' });
  L.push({ id: 'orbit', shape: 'arrow', x: -0.162, y: 0.47, w: 0.022, h: 0.03, rot: 0.42, color: '#ffc7a8' });
  L.push({ id: 'kickback', shape: 'circle', x: 0.216, y: 0.17, r: 0.008, color: '#ffd28c' });
  for (let i = 0; i < 5; i++) L.push({ id: `mult${i}`, shape: 'circle', x: -0.06 + 0.03 * i, y: 0.285, r: 0.0075, color: '#ffcfb5', text: `${i + 2}x` });
  L.push({ id: 'save', shape: 'heart', x: 0, y: 0.18, r: 0.016, color: '#ff5f7e' });
  for (let i = 0; i < 2; i++) L.push({ id: `inlane${i}`, shape: 'circle', x: i ? 0.175 : -0.175, y: 0.28, r: 0.0075, color: '#ffcfb5' });
  return L;
}

export function insertPath(g, p, S) {
  g.beginPath();
  if (p.shape === 'circle') g.arc(0, 0, S(p.r), 0, Math.PI * 2);
  else if (p.shape === 'heart') heart(g, 0, S(p.r * 0.35), S(p.r * 1.4));
  else if (p.shape === 'arrow') {
    const w = S(p.w), h = S(p.h);
    g.moveTo(0, -h / 2); g.lineTo(w / 2, h * 0.1); g.lineTo(w * 0.2, h * 0.1); g.lineTo(w * 0.2, h / 2);
    g.lineTo(-w * 0.2, h / 2); g.lineTo(-w * 0.2, h * 0.1); g.lineTo(-w / 2, h * 0.1); g.closePath();
  }
}

/** The backglass picture above the display. */
export function paintBackglass(w = 1024, h = 720) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  let bg = g.createRadialGradient(w / 2, h * 0.45, 20, w / 2, h * 0.45, w * 0.75);
  bg.addColorStop(0, '#5a1a2c'); bg.addColorStop(0.5, '#2a0b16'); bg.addColorStop(1, '#0c0307');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // velvet curtain folds at the sides
  for (const side of [0, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = side ? w - 30 - i * 26 : 30 + i * 26;
      const fold = g.createLinearGradient(x - 16, 0, x + 16, 0);
      fold.addColorStop(0, 'rgba(0,0,0,0)'); fold.addColorStop(0.5, `rgba(180,40,70,${0.18 - i * 0.025})`); fold.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = fold; g.fillRect(x - 16, 0, 32, h);
    }
  }
  const r = rng(3);
  for (let i = 0; i < 40; i++) petal(g, r() * w, r() * h, 8 + r() * 16, r() * 6.3, `rgba(255,${120 + r() * 60 | 0},${130 + r() * 30 | 0},${0.08 + r() * 0.14})`);
  // rays
  g.save(); g.translate(w / 2, h * 0.42); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 24; i++) {
    g.rotate(Math.PI / 12);
    const ray = g.createLinearGradient(0, 0, w * 0.6, 0);
    ray.addColorStop(0, 'rgba(255,170,140,0.10)'); ray.addColorStop(1, 'rgba(255,170,140,0)');
    g.fillStyle = ray; g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.6, -18); g.lineTo(w * 0.6, 18); g.closePath(); g.fill();
  }
  g.restore();
  drawLips(g, w / 2, h * 0.42, w * 0.52, roseGrad(g, w * 0.24, w * 0.76), { glow: 'rgba(255,140,110,0.9)', blur: 60, stroke: 'rgba(255,230,215,0.6)', lineWidth: 1.4 });
  g.fillStyle = '#ffe0d0'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(255,150,120,0.8)'; g.shadowBlur = 24;
  g.font = `200 ${h * 0.14}px "Avenir Next", "Futura", sans-serif`;
  g.fillText('K  I  S  S', w / 2, h * 0.8);
  g.shadowBlur = 0; g.font = `400 ${h * 0.035}px "Avenir Next", "Futura", sans-serif`; g.fillStyle = 'rgba(255,210,190,0.7)';
  g.fillText('S  E  X  O  S     P  I  N  B  A  L  L', w / 2, h * 0.91);
  // rose-gold frame
  g.lineWidth = 10; g.strokeStyle = roseGrad(g, 0, w); g.strokeRect(5, 5, w - 10, h - 10);
  g.lineWidth = 2; g.strokeStyle = 'rgba(255,220,200,0.5)'; g.strokeRect(20, 20, w - 40, h - 40);
  return c;
}

export function paintTargetFace(ch) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 96;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 64, 0);
  bg.addColorStop(0, '#f3c1ad'); bg.addColorStop(0.5, '#ffe6da'); bg.addColorStop(1, '#d99a84');
  g.fillStyle = bg; g.fillRect(0, 0, 64, 96);
  g.fillStyle = '#6a2333'; g.font = '700 48px "Avenir Next", "Futura", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(ch, 32, 52);
  return c;
}

export function paintApron(w = 1024, h = 320) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#3b1422'); bg.addColorStop(1, '#1b0810');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = roseGrad(g, 0, w); g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
  const card = (x, lines) => {
    g.fillStyle = 'rgba(255,225,210,0.9)'; g.fillRect(x, 60, 300, 200);
    g.fillStyle = '#5a1f2d'; g.textAlign = 'center'; g.font = '600 22px "Avenir Next", sans-serif';
    lines.forEach((t, i) => g.fillText(t, x + 150, 98 + i * 34));
  };
  card(40, ['KISS lanes: bonus ×', 'R·O·S·E lights lock', '3 locks: multiball', 'Ramp: jackpot']);
  card(w - 340, ['Spinner and orbit', 'combo with the ramp', 'Kickback relights', 'on K·I·S·S']);
  drawLips(g, w / 2, h / 2, 180, roseGrad(g, w / 2 - 90, w / 2 + 90), { glow: 'rgba(255,140,110,0.7)', blur: 30 });
  return c;
}
