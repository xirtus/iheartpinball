// Builds the 3D table from the geometry the Rust core reports.
// Table space: x across, y up the table, h above the playfield. Three space inside the
// tilted table group: (x, h, -y).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { K, BALL_R } from './sim.js';
import { BOARD, paintPlayfield, paintApron, paintTargetFace, lampLayout, insertPath, LIPS_UPPER, LIPS_LOWER } from './art.js';

export const T = (x, y, h = 0) => new THREE.Vector3(x, h, -y);

export function materials(env) {
  const roseGold = new THREE.MeshPhysicalMaterial({ color: 0xf0b39c, metalness: 1, roughness: 0.3, clearcoat: 0.4, clearcoatRoughness: 0.2, envMapIntensity: 0.75 });
  const roseGoldDark = new THREE.MeshPhysicalMaterial({ color: 0xb9806c, metalness: 1, roughness: 0.4, envMapIntensity: 0.55 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xffeee6, metalness: 1, roughness: 0.04, envMapIntensity: 1.35 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0xf7ddd6, roughness: 0.65, metalness: 0 });
  const rubberRose = new THREE.MeshStandardMaterial({ color: 0xd9667e, roughness: 0.6 });
  const pearl = new THREE.MeshPhysicalMaterial({ color: 0xfff3ee, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1, sheen: 1, sheenColor: new THREE.Color(0xffc9d6), sheenRoughness: 0.4 });
  const acrylic = new THREE.MeshPhysicalMaterial({ color: 0xff9fb3, roughness: 0.08, transmission: 0.75, thickness: 0.004, ior: 1.45, transparent: true, opacity: 0.92, emissive: 0xff4f7a, emissiveIntensity: 0.15 });
  const velvet = new THREE.MeshPhysicalMaterial({ color: 0x8c1d3a, roughness: 0.85, sheen: 1, sheenColor: new THREE.Color(0xff8fa8), sheenRoughness: 0.45, side: THREE.DoubleSide, emissive: 0x4a0716, emissiveIntensity: 0.2 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x2a0914, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.1, envMapIntensity: 0.35 });
  return { roseGold, roseGoldDark, chrome, rubber, rubberRose, pearl, acrylic, velvet, lacquer };
}

function boxAlong(ax, ay, bx, by, thick, height, h0 = 0) {
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
  const g = new THREE.BoxGeometry(len + thick, height, thick);
  g.rotateY(Math.atan2(dy, dx));
  g.translate((ax + bx) / 2, h0 + height / 2, -(ay + by) / 2);
  return g;
}

function cyl(x, y, r, height, h0 = 0, seg = 20) {
  const g = new THREE.CylinderGeometry(r, r, height, seg);
  g.translate(x, h0 + height / 2, -y);
  return g;
}

export function buildTable(table, M, extra = {}) {
  const root = new THREE.Group();
  const anim = { lamps: {}, targets: [], bumpers: [], flippers: [], slings: [], lanterns: [], plunger: null, upperLip: null, kissLight: null };
  const B = table.bounds;
  BOARD.x0 = B.x0 - 0.018; BOARD.x1 = B.x1 + 0.012; BOARD.y0 = -0.14; BOARD.y1 = B.y1 + 0.012;

  // ---- the board and its painting ----
  const art = paintPlayfield(table);
  const artTex = new THREE.CanvasTexture(art);
  artTex.colorSpace = THREE.SRGBColorSpace; artTex.anisotropy = 8;
  const bw = BOARD.x1 - BOARD.x0, bl = BOARD.y1 - BOARD.y0;
  const boardTop = new THREE.Mesh(new THREE.PlaneGeometry(bw, bl), new THREE.MeshPhysicalMaterial({ map: artTex, roughness: 0.62, clearcoat: 0.35, clearcoatRoughness: 0.22, envMapIntensity: 0.6 }));
  boardTop.rotation.x = -Math.PI / 2;
  boardTop.position.set((BOARD.x0 + BOARD.x1) / 2, 0, -(BOARD.y0 + BOARD.y1) / 2);
  boardTop.receiveShadow = true;
  root.add(boardTop);
  const boardBody = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.02, bl), M.lacquer);
  boardBody.position.set(boardTop.position.x, -0.0101, boardTop.position.z);
  root.add(boardBody);

  // ---- his walls, in our materials ----
  const shapeOf = pts => { const s = new THREE.Shape(); pts.forEach(([x, y], k) => k ? s.lineTo(x, y) : s.moveTo(x, y)); s.closePath(); return s; };
  const extrude = (pts, h, mats, bevel = 0.0015) => {
    const g = new THREE.ExtrudeGeometry(shapeOf(pts), { depth: h, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelSegments: 2, curveSegments: 4 });
    g.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, mats); m.castShadow = true; m.receiveShadow = true; return m;
  };
  const area = pts => { let a = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
  const islandTop = new THREE.MeshPhysicalMaterial({ color: 0x5a1426, roughness: 0.55, sheen: 0.8, sheenColor: new THREE.Color(0xff9db4), clearcoat: 0.5, clearcoatRoughness: 0.2 });
  const rails = [];
  for (const w of table.walls) {
    if (w.kind === 2) {
      const mat = M.acrylic.clone();
      const m = extrude(w.pts, 0.026, [mat, M.rubber]); root.add(m);
      const cx = w.pts.reduce((a, p) => a + p[0], 0) / w.pts.length, cy = w.pts.reduce((a, p) => a + p[1], 0) / w.pts.length;
      const light = new THREE.PointLight(0xff7a96, 0, 0.25, 2); light.position.copy(T(cx, cy, 0.03)); root.add(light);
      anim.slings[cx < table.post.x ? 0 : 1] = { mat, light, k: 0 };
    } else if (w.closed && area(w.pts) > 0.0035) {
      // his big carved pieces become velvet islands trimmed in rose gold
      root.add(extrude(w.pts, 0.034, [islandTop, M.roseGold]));
    } else if (w.closed) {
      root.add(extrude(w.pts, 0.03, [M.roseGold, M.roseGoldDark]));
    } else {
      for (let k = 0; k < w.pts.length - 1; k++) rails.push(boxAlong(w.pts[k][0], w.pts[k][1], w.pts[k + 1][0], w.pts[k + 1][1], 0.006, 0.036));
    }
  }
  if (rails.length) { const m = new THREE.Mesh(mergeGeometries(rails), M.roseGold); m.castShadow = true; m.receiveShadow = true; root.add(m); }

  // ---- pop bumpers: velvet roses on rose-gold stems, where his cauldrons were ----
  for (const b of table.bumpers) {
    const r = b.r * 0.95;
    const g = new THREE.Group(); g.position.copy(T(b.x, b.y, 0));
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.004, r + 0.006, 0.006, 32), M.roseGold); skirt.position.y = 0.012; g.add(skirt);
    const bodyMat = M.acrylic.clone(); bodyMat.emissiveIntensity = 0.05; bodyMat.opacity = 0.7; bodyMat.color = new THREE.Color(0xffc4cf);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.7, 0.022, 32), bodyMat); body.position.y = 0.011; g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r * 0.8, 0.004, 32), M.roseGold); cap.position.y = 0.024; g.add(cap);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.97, 0.0035, 10, 40), M.rubber); ring.rotation.x = Math.PI / 2; ring.position.y = 0.006; g.add(ring);
    const rose = makeRose(r * 1.05, M.velvet.clone()); rose.position.y = 0.027; g.add(rose);
    const light = new THREE.PointLight(0xff6c8c, 0, 0.3, 2); light.position.y = 0.05; g.add(light);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    root.add(g);
    anim.bumpers[b.id] = { group: g, bodyMat, rose, light };
  }

  // ---- flippers: pearl bats with rose rubbers, three of them like his ----
  for (const f of table.flippers) {
    const body = new THREE.ExtrudeGeometry(taper(f.len, f.r0 - 0.0015, f.r1 - 0.0015), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.001, bevelSegments: 2, curveSegments: 20 });
    body.rotateX(-Math.PI / 2); body.translate(0, 0.002, 0);
    const band = new THREE.ExtrudeGeometry(taper(f.len, f.r0, f.r1), { depth: 0.008, bevelEnabled: false, curveSegments: 24 });
    band.rotateX(-Math.PI / 2); band.translate(0, 0.008, 0);
    const piv = new THREE.Group(); piv.position.copy(T(f.px, f.py, 0));
    const mb = new THREE.Mesh(body, M.pearl); mb.castShadow = true; piv.add(mb);
    const mr = new THREE.Mesh(band, M.rubberRose); mr.castShadow = true; piv.add(mr);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.026, 16), M.roseGold); cap.position.y = 0.012; piv.add(cap);
    piv.rotation.y = f.rest;
    root.add(piv);
    anim.flippers[f.id] = piv;
  }

  // ---- his tombstones become hearts: drop targets ----
  for (const t of table.targets) {
    const faceTex = new THREE.CanvasTexture(paintTargetFace(t.guard ? 'guard' : 'heart')); faceTex.colorSpace = THREE.SRGBColorSpace;
    const top = new THREE.MeshPhysicalMaterial({ color: 0xffe0e6, roughness: 0.3, clearcoat: 1, map: faceTex });
    const grp = new THREE.Group();
    const m = extrude(t.pts, 0.03, [top, M.pearl], 0.001);
    // map the heart across the top face
    const cx = t.pts.reduce((a, p) => a + p[0], 0) / t.pts.length, cy = t.pts.reduce((a, p) => a + p[1], 0) / t.pts.length;
    const uv = m.geometry.attributes.uv, pos = m.geometry.attributes.position;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (pos.getX(k) - cx) / 0.05 + 0.5, (-pos.getZ(k) - cy) / 0.035 + 0.5);
    grp.add(m); root.add(grp);
    anim.targets[t.id] = { grp, down: 0 };
  }

  // ---- his lanterns become glass hearts on rose-gold stems ----
  for (const l of table.lanterns) {
    const g = new THREE.Group(); g.position.copy(T(l.x, l.y, 0));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.0025, 0.004, 0.03, 10), M.roseGold); stem.position.y = 0.015; g.add(stem);
    const glass = new THREE.MeshPhysicalMaterial({ color: 0xff8fb0, roughness: 0.1, transmission: 0.6, thickness: 0.01, transparent: true, opacity: 0.9, emissive: 0xff3f7a, emissiveIntensity: 0.2 });
    const globe = new THREE.Mesh(new THREE.SphereGeometry(l.r * 0.55, 18, 14), glass); globe.position.y = 0.036; g.add(globe);
    const light = new THREE.PointLight(0xff6f9f, 0, 0.25, 2); light.position.y = 0.036; g.add(light);
    root.add(g);
    anim.lanterns[l.id] = { mat: glass, light, k: 0 };
  }

  // ---- plunger ----
  {
    const g = new THREE.Group(); g.position.copy(T((table.lane.x0 + table.lane.x1) / 2, table.serve.y - BALL_R - 0.004, 0.012));
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 20), M.rubberRose); tip.rotation.x = Math.PI / 2; tip.position.z = 0.002; g.add(tip);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.16, 10), M.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.085; g.add(rod);
    g.userData.z0 = g.position.z; root.add(g); anim.plunger = g;
  }

  // ---- lamp inserts ----
  const S = m => m;
  for (const p of lampLayout()) {
    const shape = new THREE.Shape();
    insertPath(shapeCtx(shape), p, S);
    const geo = new THREE.ShapeGeometry(shape, 24);
    geo.rotateX(-Math.PI / 2); geo.scale(1, 1, -1);
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color).multiplyScalar(0.22), emissive: new THREE.Color(p.color), emissiveIntensity: 0.0, roughness: 0.45, metalness: 0, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(T(p.x, p.y, 0.0006)); mesh.rotation.y = p.rot || 0;
    root.add(mesh);
    anim.lamps[p.id] = { mat, level: 0 };
  }

  // ---- his crypt saucer becomes a mouth: the lock (DAEMON) ----
  const lips = makeMouth(Math.max(0.07, (table.lock.x1 - table.lock.x0) * 1.9), Math.max(0.02, (table.lock.y1 - table.lock.y0) * 0.55));
  lips.group.position.copy(T(table.lock.x, table.lock.y, 0));
  root.add(lips.group);
  anim.upperLip = lips.upperPivot;
  anim.lipsMat = lips.mat;
  const kiss = new THREE.PointLight(0xff5c7a, 0.0, 0.3, 2); kiss.position.copy(T(table.lock.x, table.lock.y, 0.04)); root.add(kiss);
  anim.kissLight = kiss;

  // ---- the Cupid post (his centre post) ----
  {
    const g = new THREE.Group(); g.position.copy(T(table.post.x, table.post.y, 0));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(table.post.r, table.post.r * 1.15, 0.028, 20), M.roseGold); stem.position.y = 0.014; g.add(stem);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x5a1020, emissive: 0xff4f7a, emissiveIntensity: 2 });
    const cap = new THREE.Mesh(new THREE.TorusGeometry(table.post.r * 0.8, table.post.r * 0.24, 10, 24), capMat); cap.rotation.x = Math.PI / 2; cap.position.y = 0.028; g.add(cap);
    root.add(g);
    anim.post = { group: g, capMat };
  }
  // ---- lipstick flank posts at the outlanes ----
  anim.flanks = table.flanks.map(f => {
    const g = new THREE.Group(); g.position.copy(T(f.x, f.y, 0));
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(f.r * 1.05, f.r * 1.1, 0.02, 20), M.roseGold); tube.position.y = 0.01; g.add(tube);
    const bulletMat = new THREE.MeshPhysicalMaterial({ color: 0xc8143c, roughness: 0.3, clearcoat: 1, emissive: 0xff2050, emissiveIntensity: 0.4 });
    const bullet = new THREE.Mesh(new THREE.CylinderGeometry(f.r * 0.55, f.r * 0.85, 0.012, 16), bulletMat); bullet.position.y = 0.026; g.add(bullet);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(f.r * 0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), bulletMat); tip.position.y = 0.032; tip.scale.set(1, 1.6, 1); g.add(tip);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    root.add(g);
    return { group: g, mat: bulletMat };
  });
  // ---- his skull crypt portal becomes a wide-open mouth (ROOT SHELL) ----
  {
    const P = table.portal;
    const g = new THREE.Group(); g.position.copy(T(P.x, P.y, 0.001));
    const mouth = makeMouth(P.rx * 3.4, P.ry * 1.5);
    g.add(mouth.group);
    const swirlMat = new THREE.MeshBasicMaterial({ color: 0xff6f8f, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const swirl = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const petal = new THREE.Mesh(new THREE.CircleGeometry(1, 20, 0, Math.PI * 0.55), swirlMat);
      petal.rotation.x = -Math.PI / 2; petal.rotation.z = i / 6 * Math.PI * 2; petal.scale.set(P.rx * 0.5, P.ry * 0.42, 1); petal.position.y = 0.0015 + i * 0.0002;
      swirl.add(petal);
    }
    g.add(swirl);
    const light = new THREE.PointLight(0xff5c8a, 0, 0.3, 2); light.position.y = 0.03; g.add(light);
    root.add(g);
    anim.portal = { group: g, swirl, swirlMat, light, mouth };
  }
  // ---- cupid markers over his two mage zones ----
  anim.cupids = table.cupids.map(z => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffa0c0, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(z.x1 - z.x0, z.y1 - z.y0), mat);
    m.rotation.x = -Math.PI / 2; m.position.copy(T((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2, 0.0012)); root.add(m);
    return { mat, k: 0 };
  });
  // ---- candles where his torches, candles and braziers stand ----
  // his skeleton actors' spots get clusters of tall pillar candles instead of figures
  const flameSpots = (extra.spots || []).filter(s => /torch|candles|brazier|skeleton_(king|mage|crossbow|swordsman|grunt)$/.test(s.type));
  const waxMat = new THREE.MeshPhysicalMaterial({ color: 0xfff0ea, roughness: 0.5, transmission: 0.2, thickness: 0.01 });
  const candle = (parent, x, z, r, hgt, lightK = 1) => {
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.05, hgt, 16), waxMat); wax.position.set(x, hgt / 2, z); wax.castShadow = true; parent.add(wax);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.003, r * 0.4), 10, 8), flameMat); flame.scale.set(1, 2.2, 1); flame.position.set(x, hgt + 0.006, z); parent.add(flame);
    const light = new THREE.PointLight(0xffb070, 0.02 * lightK, 0.25, 2); light.position.set(x, hgt + 0.01, z); parent.add(light);
    return { flame, light, k: 0 };
  };
  anim.candles = [];
  for (const sp of flameSpots) {
    const actor = sp.type.startsWith('skeleton'), big = sp.type === 'brazier';
    const base = Math.max(0, sp.h - 0.03);
    if (base > 0.004) root.add(pedestal(sp.x, sp.y, base, actor ? 0.03 : big ? 0.012 : 0.008, M));
    const g = new THREE.Group(); g.position.copy(T(sp.x, sp.y, base)); root.add(g);
    if (actor) {
      // three pillars of different heights, lit, standing where his figures stood
      anim.candles.push(candle(g, 0, 0, 0.0095, 0.07), candle(g, 0.016, 0.01, 0.008, 0.048, 0.5), candle(g, -0.014, 0.012, 0.0075, 0.034, 0.5));
    } else anim.candles.push(candle(g, 0, 0, big ? 0.009 : 0.006, 0.03));
  }

  // ---- apron below the drain, with the uterus plate ----
  const apronTex = new THREE.CanvasTexture(paintApron()); apronTex.colorSpace = THREE.SRGBColorSpace;
  const aw = table.lane.x0 - BOARD.x0;
  const apron = new THREE.Mesh(new THREE.BoxGeometry(aw, 0.028, 0.13), [M.roseGoldDark, M.roseGoldDark, new THREE.MeshPhysicalMaterial({ map: apronTex, roughness: 0.4, clearcoat: 0.6 }), M.lacquer, M.roseGold, M.lacquer]);
  apron.position.copy(T(BOARD.x0 + aw / 2, -0.065, 0.014)); apron.castShadow = true; apron.receiveShadow = true;
  root.add(apron);

  // ---- cabinet: padded side rails, lacquered body ----
  const cab = new THREE.Group();
  const lw = new THREE.TextureLoader();
  let leatherMat;
  const dropMaps = () => { if (leatherMat) { leatherMat.map = null; leatherMat.normalMap = null; leatherMat.needsUpdate = true; } };
  const leather = lw.load('assets/padded-leather-color.png', undefined, undefined, dropMaps); leather.colorSpace = THREE.SRGBColorSpace; leather.wrapS = leather.wrapT = THREE.RepeatWrapping; leather.repeat.set(1, 10);
  const leatherN = lw.load('assets/padded-leather-normal.png', undefined, undefined, dropMaps); leatherN.wrapS = leatherN.wrapT = THREE.RepeatWrapping; leatherN.repeat.set(1, 10);
  leatherMat = new THREE.MeshPhysicalMaterial({ map: leather, normalMap: leatherN, normalScale: new THREE.Vector2(0.6, 0.6), color: 0x6e2f3c, roughness: 0.7, sheen: 0.35, sheenColor: new THREE.Color(0xffc0b0), envMapIntensity: 0.4 });
  const len = BOARD.y1 - BOARD.y0 + 0.04, midY = (BOARD.y0 + BOARD.y1) / 2;
  // a slight hourglass: the cabinet sides flare out toward the head and the foot and come in
  // at the waist. The playfield itself keeps his exact walls; the flare is in the deck around it.
  const FLARE = 0.055, N = 40, ya = BOARD.y0 - 0.02, yb = BOARD.y1 + 0.02;
  const flare = y => { const t = (y - midY) / (len / 2); return FLARE * Math.pow(Math.min(1, Math.abs(t)), 2.2); };
  const ys = Array.from({ length: N + 1 }, (_, k) => ya + (yb - ya) * k / N);
  const deckMat = new THREE.MeshPhysicalMaterial({ color: 0x3a0c1a, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xff9db4), clearcoat: 0.4 });
  for (const side of [-1, 1]) {
    const edge = side < 0 ? BOARD.x0 : BOARD.x1;
    const inner = y => edge + side * flare(y), outer = y => inner(y) + side * 0.045;
    const deck = [...ys.map(y => [edge, y]), ...ys.slice().reverse().map(y => [inner(y) + side * 0.002, y])];
    const dm = extrude(deck, 0.002, [deckMat, M.roseGold], 0); dm.position.y = -0.004; cab.add(dm);
    const rail = [...ys.map(y => [inner(y), y]), ...ys.slice().reverse().map(y => [outer(y), y])];
    const rm = extrude(rail, 0.05, [M.lacquer, leatherMat], 0.004); rm.position.y = -0.015; cab.add(rm);
    const trim = [...ys.map(y => [inner(y) - side * 0.002, y]), ...ys.slice().reverse().map(y => [inner(y) + side * 0.004, y])];
    const tm = extrude(trim, 0.052, [M.roseGold, M.roseGold], 0.001); tm.position.y = -0.015; cab.add(tm);
  }
  const bodyPts = [...ys.map(y => [BOARD.x1 + flare(y) + 0.045, y]), ...ys.slice().reverse().map(y => [BOARD.x0 - flare(y) - 0.045, y])];
  const body = extrude(bodyPts, 0.22, [M.lacquer, M.lacquer], 0.006); body.position.y = -0.24; body.receiveShadow = true; cab.add(body);
  const wide = BOARD.x1 - BOARD.x0 + 0.09 + 2 * FLARE;
  const front = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.05, 0.03), [M.lacquer, M.lacquer, leatherMat, M.lacquer, M.lacquer, M.lacquer]);
  front.position.copy(T((BOARD.x0 + BOARD.x1) / 2, BOARD.y0 - 0.015, 0.01)); cab.add(front);
  const head = new THREE.Mesh(new THREE.BoxGeometry(wide, 0.05, 0.03), M.lacquer);
  head.position.copy(T((BOARD.x0 + BOARD.x1) / 2, BOARD.y1 + 0.015, 0.01)); cab.add(head);
  root.add(cab);

  return { root, anim };
}

function taper(len, r0, r1) {
  const s = new THREE.Shape();
  const a = Math.asin((r0 - r1) / len);
  s.absarc(0, 0, r0, Math.PI / 2 + a, Math.PI * 1.5 - a, false);
  s.absarc(len, 0, r1, -Math.PI / 2 - a, Math.PI / 2 + a, false);
  s.closePath();
  return s;
}

/** A small adapter so the 2D canvas insert paths can draw into a THREE.Shape (y flipped later). */
function shapeCtx(shape) {
  return {
    beginPath() {}, closePath() { shape.closePath(); },
    moveTo: (x, y) => shape.moveTo(x, y), lineTo: (x, y) => shape.lineTo(x, y),
    bezierCurveTo: (a, b, c, d, e, f) => shape.bezierCurveTo(a, b, c, d, e, f),
    arc: (x, y, r, s0, s1) => shape.absarc(x, y, r, s0, s1, false),
  };
}

/** A velvet rose: rings of cupped petals spiralling in. */
function makeRose(r, mat) {
  const g = new THREE.Group();
  const layers = [[5, 1.0, 1.05], [5, 0.78, 0.75], [4, 0.58, 0.45], [3, 0.4, 0.2]];
  layers.forEach(([n, scale, tilt], li) => {
    for (let i = 0; i < n; i++) {
      const pet = new THREE.SphereGeometry(r * 0.55 * scale, 14, 10, 0, Math.PI * 0.9, 0, Math.PI * 0.55);
      pet.scale(1, 1.25, 0.55);
      const m = new THREE.Mesh(pet, mat);
      const piv = new THREE.Group();
      piv.rotation.y = (i / n) * Math.PI * 2 + li * 0.7;
      m.position.z = r * 0.32 * scale;
      m.rotation.x = -tilt * 0.6;
      piv.add(m);
      g.add(piv);
    }
  });
  const bud = new THREE.Mesh(new THREE.SphereGeometry(r * 0.2, 12, 10), mat); bud.scale.set(1, 1.3, 1); bud.position.y = r * 0.15; g.add(bud);
  g.scale.set(1, 0.7, 1);
  return g;
}

/** Glossy lipstick. */
function lipstick() {
  return new THREE.MeshPhysicalMaterial({ color: 0xb0102c, roughness: 0.16, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.04, sheen: 0.6, sheenColor: new THREE.Color(0xff8aa0), emissive: 0x5a0012, emissiveIntensity: 0.15 });
}
let mouthTex = null;
function mouthInside() {
  if (!mouthTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const r = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    r.addColorStop(0, '#000'); r.addColorStop(0.55, '#14020a'); r.addColorStop(0.85, '#5a0d22'); r.addColorStop(1, '#9a2a44');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    mouthTex = new THREE.CanvasTexture(c); mouthTex.colorSpace = THREE.SRGBColorSpace;
  }
  return new THREE.MeshBasicMaterial({ map: mouthTex, color: 0xffffff });
}
/**
 * An open mouth in lipstick, lying in the table plane (x across, -z up the table): the
 * upper lip sits back and lifts, the lower lip comes forward, the dark inside between.
 * `open` is the gap between the lips at the middle, in metres.
 */
/** A rose-gold stand with a velvet top, raising a figure or candle to the height his prop stood at. */
export function pedestal(x, y, h, r, M) {
  const outside = x < BOARD.x0 || x > BOARD.x1 || y > BOARD.y1;
  const z0 = outside ? -0.06 : 0, len = h - z0;
  const g = new THREE.Group(); g.position.copy(T(x, y, z0));
  const col = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.8, len, 18), M.roseGold); col.position.y = len / 2; col.castShadow = true; g.add(col);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.9, 0.005, 24), M.velvet || M.roseGold); cap.position.y = len - 0.0025; cap.castShadow = true; cap.receiveShadow = true; g.add(cap);
  return g;
}

export function makeMouth(width, open, mat = lipstick()) {
  const loader = new SVGLoader();
  const data = loader.parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 268 159"><path d="${LIPS_UPPER}"/><path d="${LIPS_LOWER}"/></svg>`);
  const s = width / 268, depth = 10;
  const mk = path => {
    const geo = new THREE.ExtrudeGeometry(SVGLoader.createShapes(path), { depth, bevelEnabled: true, bevelThickness: 4, bevelSize: 3, bevelSegments: 5, curveSegments: 28 });
    geo.translate(-134, -87, 0); geo.scale(s, s, s); geo.rotateX(Math.PI / 2); geo.translate(0, (depth + 4) * s, 0);
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; return m;
  };
  const group = new THREE.Group();
  const upperPivot = new THREE.Group(), hingeZ = -82 * s - open / 2;
  upperPivot.position.set(0, 0, hingeZ);
  const upper = mk(data.paths[0]); upper.position.z = -hingeZ - open / 2; upperPivot.add(upper);
  upperPivot.rotation.x = -0.22;
  const lower = mk(data.paths[1]); lower.position.z = open / 2;
  const inside = new THREE.Mesh(new THREE.CircleGeometry(1, 40), mouthInside());
  inside.rotation.x = -Math.PI / 2; inside.scale.set(width * 0.33, open * 0.5 + 0.004, 1); inside.position.y = 0.0007;
  group.add(inside, upperPivot, lower);
  return { group, upperPivot, lower, inside, mat };
}

/** The SexOS lips as two extruded pieces; the upper lip lifts on a hinge to open the mouth. */
function makeLips(M) {
  const loader = new SVGLoader();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 268 159"><path d="${LIPS_UPPER}"/><path d="${LIPS_LOWER}"/></svg>`;
  const data = loader.parse(svg);
  const width = 0.1, s = width / 268, depth = 9;
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xf2a68f, metalness: 0.85, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0xff5a74, emissiveIntensity: 0.0 });
  const group = new THREE.Group();
  const mk = (path) => {
    const shapes = SVGLoader.createShapes(path);
    const geo = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: 3, bevelSize: 2.2, bevelSegments: 4, curveSegments: 24 });
    // svg x right, y down; centre on the mouth, lay flat with y running toward the player
    geo.translate(-134, -87, 0);
    geo.scale(s, s, s);
    geo.rotateX(Math.PI / 2);
    geo.translate(0, (depth + 3) * s, 0);
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  };
  const upper = mk(data.paths[0]);
  const lower = mk(data.paths[1]);
  // hinge the upper lip along its back edge (svg y = 5, i.e. 82 units behind the mouth line)
  const hingeZ = -82 * s;
  const upperPivot = new THREE.Group(); upperPivot.position.set(0, 0, hingeZ);
  upper.position.z = -hingeZ; upperPivot.add(upper);
  group.add(upperPivot, lower);
  return { group, upperPivot, mat };
}
