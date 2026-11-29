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

export function buildTable(table, M, tex) {
  const root = new THREE.Group();
  const anim = { lamps: {}, targets: [], bumpers: [], flippers: [], slings: [], spinner: null, plunger: null, gate: null, upperLip: null, kissLight: null };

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

  // ---- walls, guides, posts ----
  const metal = [], metalDark = [], rubberG = [], capG = [];
  for (const s of table.segs) {
    const isPost = s.ax === s.bx && s.ay === s.by;
    if (s.kind === K.TARGET) continue;
    // the scoop's soft back wall hides behind the lock's upper lip
    if (!isPost && Math.hypot((s.ax + s.bx) / 2 - table.saucer.x, (s.ay + s.by) / 2 - table.saucer.y) < 0.04) continue;
    if (isPost) {
      rubberG.push(cyl(s.ax, s.ay, s.r, 0.022, 0, 18));
      capG.push(cyl(s.ax, s.ay, s.r * 0.55, 0.03, 0, 12));
      continue;
    }
    if (s.kind === K.WALL) metalDark.push(boxAlong(s.ax, s.ay, s.bx, s.by, 0.007, Math.abs(s.ax - 0.235) < 1e-3 && Math.abs(s.bx - 0.235) < 1e-3 ? 0.02 : 0.038));
    else if (s.kind === K.GUIDE) metal.push(boxAlong(s.ax, s.ay, s.bx, s.by, 0.006, 0.026));
    else if (s.kind === K.LANE) metalDark.push(boxAlong(s.ax, s.ay, s.bx, s.by, 0.007, 0.022));
    else if (s.kind === K.RAMPWALL) metalDark.push(boxAlong(s.ax, s.ay, s.bx, s.by, 0.006, 0.03));
    else if (s.kind === K.RUBBER || s.kind === K.SLING) rubberG.push(boxAlong(s.ax, s.ay, s.bx, s.by, s.r * 2, 0.02, 0.003));
    else if (s.kind === K.GATE) {
      const gate = new THREE.Mesh(boxAlong(0, 0, Math.hypot(s.bx - s.ax, s.by - s.ay), 0, 0.002, 0.02), M.roseGoldDark);
      const piv = new THREE.Group(); piv.position.copy(T(s.ax, s.ay, 0.024)); piv.rotation.y = Math.atan2(s.by - s.ay, s.bx - s.ax);
      gate.position.y = -0.02; piv.add(gate); root.add(piv); anim.gate = piv;
    }
  }
  const addMerged = (list, mat, shadow = true) => {
    if (!list.length) return;
    const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadow; m.receiveShadow = true; root.add(m); return m;
  };
  addMerged(metal, M.roseGold);
  addMerged(metalDark, M.roseGoldDark);
  addMerged(rubberG, M.rubber);
  addMerged(capG, M.roseGold);

  // outer shell skirt: the arch gets a deeper, polished band
  // slingshot plastics, lit when they kick
  for (const side of [-1, 1]) {
    const sh = new THREE.Shape();
    const p = [[0.153, 0.325], [0.153, 0.232], [0.103, 0.203]].map(([x, y]) => [side * x, y]);
    sh.moveTo(p[0][0], p[0][1]); sh.lineTo(p[1][0], p[1][1]); sh.lineTo(p[2][0], p[2][1]); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.003, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2); geo.translate(0, 0.026, 0);
    const mat = M.acrylic.clone();
    const mesh = new THREE.Mesh(geo, mat); root.add(mesh);
    const light = new THREE.PointLight(0xff7a96, 0, 0.25, 2); light.position.copy(T(side * 0.14, 0.26, 0.03)); root.add(light);
    anim.slings.push({ mat, light, k: 0 });
  }

  // ---- pop bumpers: velvet roses on rose-gold stems ----
  for (const b of table.bumpers) {
    const g = new THREE.Group(); g.position.copy(T(b.x, b.y, 0));
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(b.r + 0.004, b.r + 0.006, 0.006, 32), M.roseGold); skirt.position.y = 0.012; g.add(skirt);
    const bodyMat = M.acrylic.clone(); bodyMat.emissiveIntensity = 0.05;
    bodyMat.opacity = 0.7; bodyMat.color = new THREE.Color(0xffc4cf);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.62, b.r * 0.7, 0.022, 32), bodyMat); body.position.y = 0.011; g.add(body);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(b.r * 0.92, b.r * 0.8, 0.004, 32), M.roseGold); cap.position.y = 0.024; g.add(cap);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(b.r * 0.97, 0.0035, 10, 40), M.rubber); ring.rotation.x = Math.PI / 2; ring.position.y = 0.006; g.add(ring);
    const rose = makeRose(b.r * 1.05, M.velvet.clone()); rose.position.y = 0.027; g.add(rose);
    const light = new THREE.PointLight(0xff6c8c, 0, 0.3, 2); light.position.y = 0.05; g.add(light);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    root.add(g);
    anim.bumpers.push({ group: g, bodyMat, rose, light });
  }

  // ---- flippers: pearl bodies with rose rubbers ----
  for (const f of table.flippers) {
    const shape = taper(f.len, f.r0 - 0.0015, f.r1 - 0.0015);
    const rubberShape = taper(f.len, f.r0, f.r1);
    const body = new THREE.ExtrudeGeometry(shape, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.001, bevelSegments: 2, curveSegments: 20 });
    body.rotateX(-Math.PI / 2); body.translate(0, 0.002, 0);
    const band = new THREE.ExtrudeGeometry(rubberShape, { depth: 0.008, bevelEnabled: false, curveSegments: 24 });
    band.rotateX(-Math.PI / 2); band.translate(0, 0.008, 0);
    const piv = new THREE.Group(); piv.position.copy(T(f.px, f.py, 0));
    const mb = new THREE.Mesh(body, M.pearl); mb.castShadow = true; piv.add(mb);
    const mr = new THREE.Mesh(band, M.rubberRose); mr.castShadow = true; piv.add(mr);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.026, 16), M.roseGold); cap.position.y = 0.012; piv.add(cap);
    root.add(piv);
    anim.flippers.push(piv);
  }

  // ---- drop targets: two banks of three; the middle of the lower bank is the guard ----
  const targets = table.segs.filter(s => s.kind === K.TARGET).sort((a, b) => a.id - b.id);
  for (const s of targets) {
    const faceTex = new THREE.CanvasTexture(paintTargetFace(s.id === 1 ? 'guard' : 'heart')); faceTex.colorSpace = THREE.SRGBColorSpace;
    const len = Math.hypot(s.bx - s.ax, s.by - s.ay), th = Math.atan2(s.by - s.ay, s.bx - s.ax);
    const face = new THREE.MeshPhysicalMaterial({ map: faceTex, roughness: 0.3, clearcoat: 1 });
    // +z of the box points to the right of the segment; put the face on the side the ball comes from
    const nz = [Math.sin(th), -Math.cos(th)], mx = (s.ax + s.bx) / 2, my = (s.ay + s.by) / 2;
    const towardCentre = nz[0] * (0 - mx) + nz[1] * (0.45 - my) > 0;
    const mats = [M.roseGoldDark, M.roseGoldDark, M.roseGoldDark, M.roseGoldDark, towardCentre ? face : M.roseGoldDark, towardCentre ? M.roseGoldDark : face];
    const box = new THREE.Mesh(new THREE.BoxGeometry(len, 0.03, 0.007), mats);
    box.rotation.y = th; box.castShadow = true;
    const grp = new THREE.Group(); grp.position.copy(T(mx, my, 0.015)); grp.add(box);
    root.add(grp);
    anim.targets[s.id] = { grp, down: 0 };
  }

  // ---- the wire ramp ----
  const pts = table.ramp.map(([x, y, z]) => T(x, y, z + BALL_R));
  const curve = new THREE.CatmullRomCurve3(pts);
  const N = 160, up = new THREE.Vector3(0, 1, 0);
  const rails = [[-0.0085, -0.0105], [0.0085, -0.0105], [-0.0165, 0.001], [0.0165, 0.001]].map(() => []);
  for (let i = 0; i <= N; i++) {
    const u = i / N, p = curve.getPointAt(u), t = curve.getTangentAt(u);
    const side = new THREE.Vector3().crossVectors(t, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, t).normalize();
    [[-0.0085, -0.0105], [0.0085, -0.0105], [-0.0165, 0.001], [0.0165, 0.001]].forEach(([a, b], k) => {
      // the first stretch is a plastic chute, so the side rails start a little later
      rails[k].push(p.clone().addScaledVector(side, a).addScaledVector(nrm, b));
    });
  }
  const railGeos = rails.map((r, k) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(k >= 2 ? r.slice(18) : r), 200, 0.0016, 6));
  const rampMesh = new THREE.Mesh(mergeGeometries(railGeos), M.roseGold); rampMesh.castShadow = true; root.add(rampMesh);
  // clear chute at the mouth
  const chute = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / N, p = curve.getPointAt(u), t = curve.getTangentAt(u);
    const side = new THREE.Vector3().crossVectors(t, up).normalize();
    const nrm = new THREE.Vector3().crossVectors(side, t).normalize();
    const base = p.clone().addScaledVector(nrm, -BALL_R);
    chute.push([base.clone().addScaledVector(side, -0.03).addScaledVector(nrm, 0.012), base.clone().addScaledVector(side, -0.03), base.clone().addScaledVector(side, 0.03), base.clone().addScaledVector(side, 0.03).addScaledVector(nrm, 0.012)]);
  }
  const cg = new THREE.BufferGeometry(), cv = [], ci = [];
  chute.forEach(row => row.forEach(v => cv.push(v.x, v.y, v.z)));
  for (let i = 0; i < chute.length - 1; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 1, c = a + 4, d = a + 5; ci.push(a, c, b, b, c, d); }
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cv, 3)); cg.setIndex(ci); cg.computeVertexNormals();
  const chuteMat = M.acrylic.clone(); chuteMat.side = THREE.DoubleSide; chuteMat.opacity = 0.3; chuteMat.emissiveIntensity = 0.02;
  root.add(new THREE.Mesh(cg, chuteMat));
  // posts holding the ramp up
  const legs = [];
  for (const u of [0.22, 0.38, 0.5, 0.62, 0.78, 0.9]) {
    const p = curve.getPointAt(u);
    legs.push(cyl(p.x, -p.z, 0.0018, p.y - 0.01, 0, 8));
  }
  addMerged(legs, M.roseGoldDark);

  // ---- spinner in the left orbit ----
  const spLine = table.lines.find(l => l.kind === 2);
  if (spLine) {
    const x = (spLine.x0 + spLine.x1) / 2, y = spLine.y, w = spLine.x1 - spLine.x0 - 0.008;
    const g = new THREE.Group(); g.position.copy(T(x, y, 0.034));
    const bracket = new THREE.Mesh(new THREE.BoxGeometry(w + 0.006, 0.003, 0.004), M.roseGold); bracket.position.y = 0.002; g.add(bracket);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(w - 0.004, 0.024, 0.0015), M.roseGold); plate.position.y = -0.012;
    const piv = new THREE.Group(); piv.add(plate); g.add(piv);
    root.add(g); anim.spinner = piv;
  }

  // ---- plunger ----
  {
    const g = new THREE.Group(); g.position.copy(T(table.misc.plungerX, 0.040, 0.012));
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 20), M.rubberRose); tip.rotation.x = Math.PI / 2; tip.position.z = 0.002; g.add(tip);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.16, 10), M.chrome); rod.rotation.x = Math.PI / 2; rod.position.z = 0.085; g.add(rod);
    g.userData.z0 = g.position.z; root.add(g); anim.plunger = g;
  }

  // ---- lamp inserts ----
  const S = m => m;
  for (const p of lampLayout()) {
    const shape = new THREE.Shape();
    const ctx = shapeCtx(shape);
    insertPath(ctx, p, S);
    const geo = new THREE.ShapeGeometry(shape, 24);
    geo.rotateX(-Math.PI / 2);
    // the painting's y runs down; flip so it matches the table
    geo.scale(1, 1, -1);
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.color).multiplyScalar(0.22), emissive: new THREE.Color(p.color), emissiveIntensity: 0.0, roughness: 0.45, metalness: 0, transparent: true, opacity: 0.95, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(T(p.x, p.y, 0.0006)); mesh.rotation.y = p.rot || 0;
    root.add(mesh);
    anim.lamps[p.id] = { mat, level: 0 };
  }

  // ---- the lips scoop (DAEMON): balls are kept here for multiball ----
  const lips = makeMouth(0.088, 0.022);
  lips.group.position.copy(T(table.saucer.x, table.saucer.y - 0.002, 0));
  root.add(lips.group);
  anim.upperLip = lips.upperPivot;
  anim.lipsMat = lips.mat;
  const kiss = new THREE.PointLight(0xff5c7a, 0.0, 0.3, 2); kiss.position.copy(T(table.saucer.x, table.saucer.y, 0.04)); root.add(kiss);
  anim.kissLight = kiss;

  // ---- the Cupid post: rises between the flippers to save the ball ----
  {
    const g = new THREE.Group(); g.position.copy(T(table.post.x, table.post.y, 0));
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(table.post.r, table.post.r * 1.15, 0.028, 20), M.roseGold); stem.position.y = 0.014; g.add(stem);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x5a1020, emissive: 0xff4f7a, emissiveIntensity: 2 });
    const cap = new THREE.Mesh(new THREE.TorusGeometry(table.post.r * 0.8, table.post.r * 0.24, 10, 24), capMat); cap.rotation.x = Math.PI / 2; cap.position.y = 0.028; g.add(cap);
    const piv = new THREE.Group(); piv.add(g); root.add(piv);
    anim.post = { group: g, capMat };
  }
  // ---- lipstick flank posts at both outlanes ----
  anim.flanks = table.flanks.map(f => {
    const g = new THREE.Group(); g.position.copy(T(f.x, f.y, 0));
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(f.r * 1.05, f.r * 1.1, 0.02, 20), M.roseGold); tube.position.y = 0.01; g.add(tube);
    const bulletMat = new THREE.MeshPhysicalMaterial({ color: 0xc8143c, roughness: 0.3, clearcoat: 1, emissive: 0xff2050, emissiveIntensity: 0.4 });
    const bullet = new THREE.Mesh(new THREE.CylinderGeometry(f.r * 0.55, f.r * 0.85, 0.012, 16), bulletMat);
    bullet.position.y = 0.026; bullet.rotation.z = 0.0; g.add(bullet);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(f.r * 0.55, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), bulletMat); tip.position.y = 0.032; tip.scale.set(1, 1.6, 1); g.add(tip);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    root.add(g);
    return { group: g, mat: bulletMat };
  });
  // ---- cherries (his pots): little standup targets ----
  anim.cherries = table.cherries.map(c => {
    const g = new THREE.Group(); g.position.copy(T(c.x, c.y, 0));
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xa30d2a, roughness: 0.15, clearcoat: 1, emissive: 0xff1040, emissiveIntensity: 0.15 });
    for (const dx of [-0.0035, 0.0035]) { const b = new THREE.Mesh(new THREE.SphereGeometry(c.r * 0.62, 16, 12), mat); b.position.set(dx, c.r * 0.62, 0); b.castShadow = true; g.add(b); }
    const stem = new THREE.Mesh(new THREE.TorusGeometry(0.006, 0.0007, 6, 16, Math.PI * 0.8), new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.6 }));
    stem.position.set(0, c.r * 1.25, 0); stem.rotation.z = Math.PI * 0.1; g.add(stem);
    root.add(g);
    return { group: g, mat, k: 0 };
  });
  // ---- the rose portal (ROOT SHELL) ----
  {
    const P = table.portal;
    const g = new THREE.Group(); g.position.copy(T(P.x, P.y, 0.001));
    // his cave becomes a wide-open mouth in lipstick; the swirl spins in its throat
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
  // ---- the ramp entrance: a mouth standing up, the ramp running through it ----
  {
    // stands where the ramp has climbed enough for the ball to pass between the lips
    const m = makeMouth(0.09, 0.038);
    m.inside.visible = false;
    m.upperPivot.rotation.x = 0;
    const g = new THREE.Group(); g.add(m.group);
    g.rotation.x = Math.PI / 2;
    g.position.copy(T(0.124, 0.765, 0.072));
    root.add(g);
    anim.rampMouth = m;
  }
  // ---- cupid markers over the two slow-motion zones ----
  anim.cupids = table.cupids.map(z => {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffa0c0, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(z.x1 - z.x0, z.y1 - z.y0), mat);
    m.rotation.x = -Math.PI / 2; m.position.copy(T((z.x0 + z.x1) / 2, (z.y0 + z.y1) / 2, 0.0012)); root.add(m);
    return { mat, k: 0 };
  });
  // ---- candles: little flames that flicker with the play (his braziers and torches) ----
  anim.candles = [[-0.23, 0.96, 0], [0.262, 0.92, 0], [-0.12, -0.1, 0.028], [0.155, -0.1, 0.028]].map(([x, y, h]) => {
    const g = new THREE.Group(); g.position.copy(T(x, y, h));
    const wax = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.0065, 0.03, 14), new THREE.MeshPhysicalMaterial({ color: 0xfff0ea, roughness: 0.5, transmission: 0.2, thickness: 0.01 }));
    wax.position.y = 0.015; g.add(wax);
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.003, 10, 8), flameMat); flame.scale.set(1, 2.2, 1); flame.position.y = 0.036; g.add(flame);
    const light = new THREE.PointLight(0xffb070, 0.02, 0.25, 2); light.position.y = 0.04; g.add(light);
    root.add(g);
    return { flame, light, k: 0 };
  });

  // ---- apron ----
  const apronTex = new THREE.CanvasTexture(paintApron()); apronTex.colorSpace = THREE.SRGBColorSpace;
  const apron = new THREE.Mesh(new THREE.BoxGeometry(0.505, 0.028, 0.15), [M.roseGoldDark, M.roseGoldDark, new THREE.MeshPhysicalMaterial({ map: apronTex, roughness: 0.4, clearcoat: 0.6 }), M.lacquer, M.roseGold, M.lacquer]);
  apron.position.copy(T(0.0175, -0.045, 0.014)); apron.castShadow = true; apron.receiveShadow = true;
  root.add(apron);

  // ---- cabinet: padded side rails, lacquered body ----
  const cab = new THREE.Group();
  const lw = new THREE.TextureLoader();
  // The padded leather comes from a private game repo (see scripts/fetch-local-assets.sh);
  // without it the rails fall back to plain plum leather.
  let leatherMat;
  const dropMaps = () => { if (leatherMat) { leatherMat.map = null; leatherMat.normalMap = null; leatherMat.needsUpdate = true; } };
  const leather = lw.load('assets/padded-leather-color.png', undefined, undefined, dropMaps); leather.colorSpace = THREE.SRGBColorSpace; leather.wrapS = leather.wrapT = THREE.RepeatWrapping; leather.repeat.set(1, 10);
  const leatherN = lw.load('assets/padded-leather-normal.png', undefined, undefined, dropMaps); leatherN.wrapS = leatherN.wrapT = THREE.RepeatWrapping; leatherN.repeat.set(1, 10);
  leatherMat = new THREE.MeshPhysicalMaterial({ map: leather, normalMap: leatherN, normalScale: new THREE.Vector2(0.6, 0.6), color: 0x6e2f3c, roughness: 0.7, sheen: 0.35, sheenColor: new THREE.Color(0xffc0b0), envMapIntensity: 0.4 });
  const len = BOARD.y1 - BOARD.y0 + 0.04, midY = (BOARD.y0 + BOARD.y1) / 2;
  for (const x of [BOARD.x0 - 0.022, BOARD.x1 + 0.022]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.05, len), [M.lacquer, M.lacquer, leatherMat, M.lacquer, M.lacquer, M.lacquer]);
    rail.position.copy(T(x, midY, 0.01)); rail.castShadow = true; rail.receiveShadow = true; cab.add(rail);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, len), M.roseGold); trim.position.copy(T(x + (x < 0 ? 0.0225 : -0.0225), midY, 0.035)); cab.add(trim);
  }
  const body = new THREE.Mesh(new THREE.BoxGeometry(BOARD.x1 - BOARD.x0 + 0.09, 0.22, len), M.lacquer);
  body.position.copy(T((BOARD.x0 + BOARD.x1) / 2, midY, -0.13)); body.receiveShadow = true; cab.add(body);
  const front = new THREE.Mesh(new THREE.BoxGeometry(BOARD.x1 - BOARD.x0 + 0.09, 0.05, 0.03), [M.lacquer, M.lacquer, leatherMat, M.lacquer, M.lacquer, M.lacquer]);
  front.position.copy(T((BOARD.x0 + BOARD.x1) / 2, BOARD.y0 - 0.015, 0.01)); cab.add(front);
  root.add(cab);

  return { root, anim, curve };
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
