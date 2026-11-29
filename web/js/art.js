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
  const cy = 0.33;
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

  // lane numbers beside his lanterns
  g.font = `600 ${S(0.014)}px "Avenir Next", "Futura", sans-serif`;
  g.fillStyle = '#ffd2bb';
  (table.lanterns || []).forEach((l, i) => spaced(g, ['I', 'II', 'III'][i] || '', X(l.x), Y(l.y - 0.022)));

  // labels for the shots, SexOS style
  const label = (txt, x, y, size = 0.011, rot = 0, a = 0.85) => {
    g.save(); g.translate(X(x), Y(y)); g.rotate(rot); g.globalAlpha = a; g.fillStyle = '#ffd2bb';
    g.font = `500 ${S(size)}px "Avenir Next", "Futura", sans-serif`; spaced(g, txt, 0, 0); g.restore();
  };
  const P = table.portal, Lk = table.lock;
  label('ROOT SHELL', P.x, P.y - P.ry - 0.014, 0.0085, 0, 0.9);
  label('DAEMON', Lk.x, Lk.y0 - 0.012, 0.0075, 0, 0.85);
  if (table.orbitEntry) label('FORK', (table.orbitEntry.x0 + table.orbitEntry.x1) / 2, table.orbitEntry.y0 - 0.012, 0.009, 0, 0.85);
  const tg = t => t.pts.reduce((a, p) => [a[0] + p[0] / t.pts.length, a[1] + p[1] / t.pts.length], [0, 0]);
  const up = (table.targets || []).filter(t => t.bank === 1).map(tg), low = (table.targets || []).filter(t => t.bank === 0).map(tg);
  if (up.length) label('GREP -R', up[1][0] + 0.035, up[1][1], 0.0062, -Math.PI / 2, 0.8);
  if (low.length) label('LS -LA', low[1][0] + 0.035, low[1][1], 0.0062, -Math.PI / 2, 0.8);
  const bs = lampLayout().find(l => l.id === 'ball_save');
  if (bs) label('SHOOT AGAIN', bs.x, bs.y + 0.02, 0.0068, 0, 0.75);
  const b0 = lampLayout().find(l => l.id === 'bonus0');
  if (b0) label('BONUS', 0.0, b0.y + 0.018, 0.008, 0, 0.7);

  // the fallopian tubes: from the ovaries at the outlane posts down to the drain, drawn like
  // an old anatomical engraving
  drawTubes(g, X, Y, S, table);

  // sockets for the lamp inserts (the glowing glass sits on top in 3D)
  for (const p of lampLayout()) {
    g.save(); g.translate(X(p.x), Y(p.y)); g.rotate(-(p.rot || 0));
    g.fillStyle = 'rgba(10,2,5,0.65)'; g.strokeStyle = 'rgba(255,200,180,0.55)'; g.lineWidth = 3;
    insertPath(g, p, S); g.fill(); g.stroke();
    g.restore();
  }

  // outline the walls lightly so the art follows the table
  g.strokeStyle = 'rgba(255,190,170,0.18)'; g.lineWidth = 2;
  for (const w of table.walls) {
    g.beginPath(); w.pts.forEach(([x, y], k) => k ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))); if (w.closed) g.closePath(); g.stroke();
  }
  // the lips scoop and the portal mouth
  const sx = X(table.saucer.x), sy = Y(table.saucer.y);
  const ph = g.createRadialGradient(X(table.portal.x), Y(table.portal.y), 0, X(table.portal.x), Y(table.portal.y), S(table.portal.rx * 1.3));
  ph.addColorStop(0, 'rgba(0,0,0,0.95)'); ph.addColorStop(0.6, 'rgba(40,6,16,0.8)'); ph.addColorStop(1, 'rgba(60,20,25,0)');
  g.fillStyle = ph; g.beginPath(); g.ellipse(X(table.portal.x), Y(table.portal.y), S(table.portal.rx * 1.3), S(table.portal.ry * 1.3), 0, 0, Math.PI * 2); g.fill();


  // apron area and drain are covered; paint the wordmark between the flippers
  g.font = `200 ${S(0.012)}px "Avenir Next", "Futura", sans-serif`; g.fillStyle = 'rgba(255,210,190,0.45)';
  spaced(g, 'K I S S', X(table.post.x), Y(table.post.y + 0.07));
  return c;
}

function spaced(g, txt, x, y) { g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, x, y); }

/** Where the lamp inserts sit, and their shape. Shared by the painting and the 3D lamps. */
let LAMPS = [];
export function lampLayout() { return LAMPS; }
/**
 * His lamp layout (board.lamps.json), placed in our coordinates and given our shapes and
 * colours. `toTable(u, v)` converts his table units; `bumpers` lets ring lamps follow the roses.
 */
export function setLamps(json, toTable, bumpers) {
  const word = 'SEXOSKISS', tilt = 0.194659, z0 = -1.92443;
  const out = [];
  for (const l of json.lamps) {
    const [x, y] = toTable(l.pos[0], (l.pos[1] - z0) / Math.cos(tilt));
    const base = { x, y, order: l.order ?? 0 };
    const n = parseInt((l.name.match(/(\d+)/) || [0, 1])[1], 10);
    switch (l.group) {
      case 'letters': out.push({ ...base, id: `letter${l.order}`, group: 'letters', shape: 'circle', r: 0.0072, color: '#ffb59a', text: word[l.order] }); break;
      case 'bumpers': {
        let best = 0, bd = 9; (bumpers || []).forEach((b, k) => { const d = Math.hypot(b.x - x, b.y - y); if (d < bd) { bd = d; best = b.id; } });
        out.push({ ...base, id: `bumper${best}`, group: 'bumpers', shape: 'circle', r: 0.006, color: '#ff8fa3' }); break;
      }
      case 'lanes': out.push({ ...base, id: `lane${l.order - 1}`, group: 'lanes', shape: 'pill', r: 0.007, color: '#ffc9a8' }); break;
      case 'jackpot': out.push({ ...base, id: 'jackpot', shape: 'star', r: 0.011, color: '#ffd28c' }); break;
      case 'tombs': out.push({ ...base, id: `target${n - 1}`, group: 'targets', shape: 'diamond', r: 0.0075, color: '#ff8fa3' }); break;
      case 'bonus': out.push({ ...base, id: `bonus${l.order}`, group: 'bonus', shape: 'heart', r: 0.0075, color: '#ffcfb5', text: l.label }); break;
      case 'specials': out.push({ ...base, id: l.name, group: 'specials', shape: l.name === 'special' ? 'star' : 'heart', r: 0.009, color: l.name === 'special' ? '#ffd28c' : '#a8ffcf' }); break;
      case 'ballsave': out.push({ ...base, id: 'ball_save', shape: 'heart', r: 0.014, color: '#ff5f7e' }); break;
      case 'ritual': out.push({ ...base, id: `ritual${l.order}`, group: 'ritual', shape: 'circle', r: 0.004, color: '#ff9ec0' }); break;
      case 'arrows': out.push({ ...base, id: `arrow${l.order}`, group: 'arrows', shape: 'arrow', w: 0.016, h: 0.02, color: '#ffc7a8' }); break;
      case 'moon': out.push({ ...base, id: 'moon', shape: 'heart', r: 0.013, color: '#ff7a92' }); break;
    }
  }
  LAMPS = out;
  return out;
}

/** Fallopian tubes and ovaries in fine rose-gold line work, like a vintage plate. */
function drawTubes(g, X, Y, S, table) {
  g.save();
  g.lineCap = 'round';
  for (const f of table.flanks) {
    const s = f.x < table.post.x ? -1 : 1, cx = table.post.x, dy = table.drainY - 0.03;
    // the tube winds from the ovary at the outlane post down to the middle of the drain
    const pts = [[f.x, f.y], [f.x + s * 0.02, f.y - 0.06], [f.x, f.y - 0.12], [cx + s * 0.09, dy + 0.01], [cx + s * 0.03, dy]].map(([x, y]) => [X(x), Y(y)]);
    for (const [w, col] of [[S(0.012), 'rgba(140,50,60,0.35)'], [S(0.008), 'rgba(230,140,130,0.30)'], [S(0.002), 'rgba(255,215,200,0.55)']]) {
      g.lineWidth = w; g.strokeStyle = col; g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my); }
      g.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); g.stroke();
    }
    // engraved hatching across the tube
    g.strokeStyle = 'rgba(255,210,195,0.25)'; g.lineWidth = 1.2;
    for (let t = 0.06; t < 0.95; t += 0.045) {
      const i = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1))), f = t * (pts.length - 1) - i;
      const x = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, y = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
      const dx = pts[i + 1][0] - pts[i][0], dy = pts[i + 1][1] - pts[i][1], l = Math.hypot(dx, dy) || 1;
      const nx = -dy / l * S(0.005), ny = dx / l * S(0.005);
      g.beginPath(); g.moveTo(x - nx, y - ny); g.lineTo(x + nx, y + ny); g.stroke();
    }
    // the ovary: a soft oval around the flank post, stippled
    const ox = X(f.x), oy = Y(f.y);
    const og = g.createRadialGradient(ox, oy, 0, ox, oy, S(0.02));
    og.addColorStop(0, 'rgba(255,200,190,0.35)'); og.addColorStop(1, 'rgba(255,170,160,0)');
    g.fillStyle = og; g.beginPath(); g.ellipse(ox, oy, S(0.02), S(0.016), 0.3 * s, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(255,225,215,0.45)';
    const r = rng(s > 0 ? 3 : 5);
    for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()) * S(0.015); g.fillRect(ox + Math.cos(a) * d, oy + Math.sin(a) * d * 0.8, 2, 2); }
    // fimbriae: fine fronds where the tube meets the ovary
    g.strokeStyle = 'rgba(255,200,190,0.4)'; g.lineWidth = 1.5;
    for (let k = 0; k < 6; k++) { const a = -1.1 + k * 0.35; g.beginPath(); g.moveTo(ox, oy - S(0.012)); g.quadraticCurveTo(ox + Math.cos(a) * S(0.02), oy - S(0.02), ox + Math.cos(a) * S(0.026), oy - S(0.016) - Math.sin(a) * S(0.008)); g.stroke(); }
  }
  g.restore();
}

export function insertPath(g, p, S) {
  g.beginPath();
  if (p.shape === 'circle') g.arc(0, 0, S(p.r), 0, Math.PI * 2);
  else if (p.shape === 'heart') heart(g, 0, S(p.r * 0.35), S(p.r * 1.4));
  else if (p.shape === 'pill') { const r = S(p.r); g.moveTo(-r * 1.6, -r); g.lineTo(r * 1.6, -r); g.arc(r * 1.6, 0, r, -Math.PI / 2, Math.PI / 2); g.lineTo(-r * 1.6, r); g.arc(-r * 1.6, 0, r, Math.PI / 2, Math.PI * 1.5); g.closePath(); }
  else if (p.shape === 'diamond') { const r = S(p.r); g.moveTo(0, -r * 1.4); g.lineTo(r, 0); g.lineTo(0, r * 1.4); g.lineTo(-r, 0); g.closePath(); }
  else if (p.shape === 'star') { const r = S(p.r); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; k ? g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : g.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); }
  else if (p.shape === 'arrow') {
    const w = S(p.w), h = S(p.h);
    g.moveTo(0, -h / 2); g.lineTo(w / 2, h * 0.1); g.lineTo(w * 0.2, h * 0.1); g.lineTo(w * 0.2, h / 2);
    g.lineTo(-w * 0.2, h / 2); g.lineTo(-w * 0.2, h * 0.1); g.lineTo(-w / 2, h * 0.1); g.closePath();
  }
}

/** The backglass picture above the display. */
export function paintBackglass(w = 1024, h = 720, pinups = []) {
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
  // pin-up girls either side of the lips, like the painted ladies on an old backglass
  pinups.forEach((p, i) => {
    if (!p) return;
    const ph = h * 0.9, pw = ph * p.width / p.height, x = i ? w * 0.84 - pw / 2 : w * 0.16 - pw / 2;
    g.save(); g.shadowColor = 'rgba(255,120,150,0.55)'; g.shadowBlur = 30; g.drawImage(p, x, h * 0.06, pw, ph); g.restore();
  });
  const lipsW = pinups.some(Boolean) ? 0.42 : 0.52;
  drawLips(g, w / 2, h * 0.42, w * lipsW, roseGrad(g, w * 0.24, w * 0.76), { glow: 'rgba(255,140,110,0.9)', blur: 60, stroke: 'rgba(255,230,215,0.6)', lineWidth: 1.4 });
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

export function paintTargetFace(kind) {
  const c = document.createElement('canvas'); c.width = 96; c.height = 64;
  const g = c.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 96, 0);
  bg.addColorStop(0, '#f3c1ad'); bg.addColorStop(0.5, '#ffe6da'); bg.addColorStop(1, '#d99a84');
  g.fillStyle = bg; g.fillRect(0, 0, 96, 64);
  g.fillStyle = kind === 'guard' ? '#2d5f8a' : '#8a1f35';
  g.save(); g.translate(48, 34);
  if (kind === 'guard') { g.beginPath(); g.moveTo(-14, -16); g.lineTo(14, -16); g.lineTo(14, 0); g.quadraticCurveTo(10, 12, 0, 18); g.quadraticCurveTo(-10, 12, -14, 0); g.closePath(); g.fill(); }
  else { heart(g, 0, 6, 16); g.fill(); }
  g.restore();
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
    g.fillStyle = 'rgba(255,225,210,0.9)'; g.fillRect(x, 50, 300, 220);
    g.fillStyle = '#5a1f2d'; g.textAlign = 'center'; g.font = '600 21px "Avenir Next", sans-serif';
    lines.forEach((t, i) => g.fillText(t, x + 150, 84 + i * 32));
  };
  card(36, ['DAEMON: lock 3 balls', 'for multiball (x3)', 'ROOT SHELL: jackpot', 'when both banks fall', 'Roses 2x after a shell', 'Hits raise the bonus']);
  card(w - 336, ['FORK twice for an', 'extra ball', 'Loops start the', 'mini games', 'Cupid post saves', 'every launch']);
  drawUterus(g, w / 2, h / 2 + 8, 150);
  g.fillStyle = 'rgba(255,215,200,0.7)'; g.font = '500 15px "Avenir Next", sans-serif'; g.textAlign = 'center';
  g.fillText('SEGFAULT  ·  CORE DUMPED', w / 2, h - 26);
  return c;
}

/** A uterus in rose-gold line work, in the manner of an old anatomical plate. */
function drawUterus(g, cx, cy, s) {
  g.save(); g.translate(cx, cy);
  const line = (w, col) => { g.lineWidth = w; g.strokeStyle = col; };
  // body: an inverted pear
  const body = new Path2D();
  body.moveTo(-0.32 * s, -0.42 * s);
  body.bezierCurveTo(-0.36 * s, -0.05 * s, -0.22 * s, 0.22 * s, -0.08 * s, 0.32 * s);
  body.lineTo(-0.07 * s, 0.52 * s); body.lineTo(0.07 * s, 0.52 * s); body.lineTo(0.08 * s, 0.32 * s);
  body.bezierCurveTo(0.22 * s, 0.22 * s, 0.36 * s, -0.05 * s, 0.32 * s, -0.42 * s);
  body.bezierCurveTo(0.2 * s, -0.5 * s, -0.2 * s, -0.5 * s, -0.32 * s, -0.42 * s);
  const fill = g.createRadialGradient(0, -0.1 * s, 0.05 * s, 0, 0, 0.5 * s);
  fill.addColorStop(0, 'rgba(255,190,175,0.35)'); fill.addColorStop(1, 'rgba(150,60,70,0.25)');
  g.fillStyle = fill; g.fill(body);
  line(3, 'rgba(255,205,190,0.8)'); g.stroke(body);
  // inner cavity
  const cav = new Path2D();
  cav.moveTo(-0.2 * s, -0.3 * s); cav.quadraticCurveTo(0, -0.18 * s, 0.2 * s, -0.3 * s);
  cav.quadraticCurveTo(0.06 * s, 0.02 * s, 0, 0.3 * s); cav.quadraticCurveTo(-0.06 * s, 0.02 * s, -0.2 * s, -0.3 * s);
  line(2, 'rgba(255,215,205,0.65)'); g.stroke(cav);
  // engraved hatching on the body
  g.save(); g.clip(body); line(1, 'rgba(255,220,210,0.22)');
  for (let x = -0.4 * s; x < 0.4 * s; x += 7) { g.beginPath(); g.moveTo(x, -0.5 * s); g.lineTo(x + 0.3 * s, 0.55 * s); g.stroke(); }
  g.restore();
  // the tubes leave the top corners and curl outward toward the ovaries
  for (const k of [-1, 1]) {
    line(10, 'rgba(150,60,70,0.4)');
    const p = new Path2D(); p.moveTo(k * 0.3 * s, -0.4 * s); p.bezierCurveTo(k * 0.7 * s, -0.62 * s, k * 1.05 * s, -0.25 * s, k * 1.25 * s, -0.48 * s);
    g.stroke(p); line(2, 'rgba(255,210,195,0.7)'); g.stroke(p);
    g.beginPath(); g.ellipse(k * 1.3 * s, -0.32 * s, 0.13 * s, 0.09 * s, k * 0.4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,190,180,0.3)'; g.fill(); line(2, 'rgba(255,210,195,0.7)'); g.stroke();
  }
  // leaves, as on a botanical plate
  g.strokeStyle = 'rgba(190,220,170,0.45)'; g.lineWidth = 2;
  for (const k of [-1, 1]) for (let i = 0; i < 4; i++) {
    const x = k * (0.6 + i * 0.12) * s, y = -0.05 * s + i * 0.05 * s;
    g.beginPath(); g.ellipse(x, y, 0.05 * s, 0.022 * s, k * 0.7, 0, Math.PI * 2); g.stroke();
  }
  g.restore();
}
