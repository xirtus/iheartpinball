// Turns Graveyard Pinball's table (extracted locally into web/assets/gy/) into the flat
// record list the Rust core loads, in our metres: x across, y up the table.
// Usage: node tools/convert-table.mjs
import fs from 'node:fs';

const dir = new URL('../web/assets/gy/', import.meta.url);
const T = JSON.parse(fs.readFileSync(new URL('table.json', dir), 'utf8'));
const man = JSON.parse(fs.readFileSync(new URL('manifest.json', dir), 'utf8'));
const props = man.reactive || man;

const K = 0.055 / 0.0135, U0 = -0.0709, V0 = 3.5332, Y0 = 0.11;
const X = u => (u - U0) / K, Y = v => Y0 + (V0 - v) / K, L = d => d / K;
const P = ([u, v]) => [X(u), Y(v)];

const recs = [];
const rec = (...a) => recs.push(a.flat(3));

// walls: polylines; 7 and 8 are the slingshots
const slingWalls = [7, 8];
T.walls.forEach((w, i) => {
  const kind = slingWalls.includes(i) ? 2 : 0;
  rec(1, i, w.closed ? 1 : 0, kind, w.points.length, w.points.map(P));
});
// bumpers (convex polygons)
T.bumpers.forEach((b, i) => rec(2, i, b.points.length, b.points.map(P)));
// targets: lower bank is "main", the middle one guards; upper bank
T.targets.forEach((t, i) => rec(3, i, t.bank === 'upper' ? 1 : 0, t.guard ? 1 : 0, t.points.length, t.points.map(P)));
// flippers as tapered capsules fitted to the footprints
const sides = { left: 0, right: 1, rightTop: 1 };
for (const [name, f] of Object.entries(T.flippers)) {
  const a = f.restAngle, ax = [Math.cos(a), Math.sin(a)];
  let tmax = 0;
  for (const [x, y] of f.footprint) tmax = Math.max(tmax, x * ax[0] + y * ax[1]);
  let r0 = 0, r1 = 0;
  for (const [x, y] of f.footprint) {
    const t = x * ax[0] + y * ax[1], d = Math.abs(-x * ax[1] + y * ax[0]);
    if (t < tmax * 0.15) r0 = Math.max(r0, Math.hypot(x, y));
    if (t > tmax * 0.85) r1 = Math.max(r1, d);
  }
  r0 = Math.max(r0, 0.035); r1 = Math.max(r1, 0.02);
  const len = tmax - r1;
  // his angles run with v downwards; ours run with y upwards
  const rest = -a, up = sides[name] === 0 ? rest + 1 : rest - 1;
  rec(4, sides[name], name === 'rightTop' ? 1 : 0, P(f.pivot), L(len), L(r0), L(r1), rest, up);
}
rec(5, P(T.serve.position));
rec(6, X(T.plunger.laneU[0]), X(T.plunger.laneU[1]), Y(T.plunger.restV), L(T.plunger.travel));
rec(7, Y(T.drain.v));
{
  const z = T.lock.zone;
  rec(8, X(z.u[0]), X(z.u[1]), Y(z.v[1]), Y(z.v[0]), T.lock.slots.map(P), P(T.lock.eject.from), T.lock.eject.direction[0], -T.lock.eject.direction[1]);
}
{
  const p = T.portal;
  rec(9, P(p.center), L(p.radius[0]), L(p.radius[1]), P(p.exit.at), p.exit.velocity[0], -p.exit.velocity[1], p.exit.offsets.map(L));
}
// his config: centre post, flank posts, orbit and mage zones, the slingshot middle
const cfg = {
  centerPost: { radius: 0.032, v: 3.64 },
  flankPosts: [{ id: 0, u: -0.944, v: 3.17 }, { id: 1, u: 0.8, v: 3.17 }],
  orbit: { entry: { u: [-0.92, -0.62], v: [0.8, 1.3] }, exit: { u: [-0.5, 0], v: [0, 0.2] } },
  mage: [{ u: [-0.52, -0.42], v: [0.62, 0.76] }, { u: [-0.25, -0.09], v: [0.5, 0.64] }],
  slingMiddle: { v: 2.4 },
};
const postU = (T.flippers.left.pivot[0] + T.flippers.right.pivot[0]) / 2;
rec(10, X(postU), Y(cfg.centerPost.v), L(cfg.centerPost.radius));
for (const f of cfg.flankPosts) rec(11, f.id, X(f.u), Y(f.v), L(0.032));
const zone = (t, z, id = 0) => rec(t, id, X(z.u[0]), X(z.u[1]), Y(z.v[1]), Y(z.v[0]));
zone(12, cfg.orbit.entry); zone(13, cfg.orbit.exit);
cfg.mage.forEach((z, i) => zone(14, z, i));
rec(16, X(postU), Y(cfg.slingMiddle.v));
// lanterns: his three lane lights, hit when the ball touches them
const fr = T.frame, c = Math.cos(fr.tilt), s = Math.sin(fr.tilt);
const uv = p => { const dy = p[1] - fr.origin[1], dz = p[2] - fr.origin[2]; return [p[0], -dy * s + dz * c]; };
props.filter(p => p.type === 'lantern').forEach((p, i) => rec(15, i, P(uv(p.position)), L(p.collider?.radius ?? 0.036)));

const flat = Float32Array.from(recs.flatMap(r => [r.length + 1, ...r]));
fs.writeFileSync(new URL('table.bin', dir), Buffer.from(flat.buffer));
// spots for the renderer: his actors and ambient props, in our metres (h = height above the board)
const spots = props.filter(p => p.position).map(p => { const [u, v] = uv(p.position); const h = (p.position[1] - fr.origin[1]) * c + (p.position[2] - fr.origin[2]) * s; return { id: p.id, type: p.type, x: X(u), y: Y(v), h: L(h) }; });
fs.writeFileSync(new URL('spots.json', dir), JSON.stringify(spots));
console.log('records', recs.length, 'floats', flat.length, 'spots', spots.length);
