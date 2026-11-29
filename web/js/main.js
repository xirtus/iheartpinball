import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadSim, EV, IN, BALL_R, MAX_BALLS } from './sim.js';
import { buildTable, materials, T } from './build.js';
import { paintBackglass, BOARD } from './art.js';
import { Dmd } from './dmd.js';
import { Sound } from './audio.js';
import { CameraRig, VIEW_TILT, VIEW_ORDER } from './camera.js';

// The playfield is drawn at the same steep viewing tilt as Graveyard Pinball; the ball's
// physics uses a real 6.5 degree table regardless.
const SLOPE = VIEW_TILT;
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);

// ---------- renderer and scene ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0407);
scene.fog = new THREE.Fog(0x0b0407, 2.6, 6);
const pmrem = new THREE.PMREMGenerator(renderer);
// A dim plum room with a few warm softboxes, so metals read as rose gold and glossy
// surfaces catch long soft highlights instead of a hard white ceiling.
function makeEnv() {
  const e = new THREE.Scene();
  const c = document.createElement('canvas'); c.width = 16; c.height = 256;
  const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#8a7470'); gr.addColorStop(0.45, '#4a3234'); gr.addColorStop(0.55, '#24151a'); gr.addColorStop(1, '#0c0608');
  g.fillStyle = gr; g.fillRect(0, 0, 16, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  e.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide })));
  const box = (w, h, col, k, pos) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(...pos); m.lookAt(0, 0, 0); e.add(m);
  };
  box(3, 1.4, 0xfff0e8, 6, [-6, 4, 2]);
  box(3, 1.4, 0xffe0d4, 5, [6, 3.5, 1]);
  box(5, 0.9, 0xffc8c8, 3, [0, 3, -7]);
  box(2.5, 2.5, 0xfff4ee, 2.2, [0, 8, 3]);
  box(4, 0.7, 0xffe2d2, 4, [0, 1.5, 7]);
  return e;
}
scene.environment = pmrem.fromScene(makeEnv(), 0.02).texture;
scene.environmentIntensity = 1.15;

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 20);

const hemi = new THREE.HemisphereLight(0xffd6c8, 0x2a0a14, 0.55); scene.add(hemi);
const key = new THREE.DirectionalLight(0xffe6dc, 1.25);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -0.45; key.shadow.camera.right = 0.45; key.shadow.camera.top = 0.75; key.shadow.camera.bottom = -0.75;
key.shadow.camera.near = 0.1; key.shadow.camera.far = 4;
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002; key.shadow.radius = 4;
scene.add(key, key.target);
const rim = new THREE.SpotLight(0xff6f8f, 0, 4, 0.6, 0.6, 1.5); scene.add(rim, rim.target);

// ---------- floor ----------
const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0x150609, roughness: 0.6, metalness: 0.2 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
const glow = new THREE.Mesh(new THREE.CircleGeometry(1.4, 48), new THREE.MeshBasicMaterial({ color: 0xff7a8c, transparent: true, opacity: 0.04, depthWrite: false }));
glow.rotation.x = -Math.PI / 2; glow.position.y = 0.002; scene.add(glow);

// ---------- boot ----------
const sim = await loadSim();
const M = materials();
const tableGroup = new THREE.Group();
tableGroup.position.set(0, 0.88, 0.45);
tableGroup.rotation.x = SLOPE;
scene.add(tableGroup);
const { root, anim } = buildTable(sim.table, M);
tableGroup.add(root);
tableGroup.updateMatrixWorld(true);

// legs under the cabinet
for (const [x, y] of [[BOARD.x0 - 0.02, BOARD.y0 + 0.03], [BOARD.x1 + 0.02, BOARD.y0 + 0.03], [BOARD.x0 - 0.02, BOARD.y1 - 0.05], [BOARD.x1 + 0.02, BOARD.y1 - 0.05]]) {
  const top = tableGroup.localToWorld(T(x, y, -0.24));
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, top.y, 12), M.roseGoldDark);
  leg.position.set(top.x, top.y / 2, top.z); leg.castShadow = true; scene.add(leg);
}

// key light from above the player's right shoulder, rim light from behind the backbox
key.position.copy(tableGroup.localToWorld(T(-0.7, 0.75, 1.3)));
key.target.position.copy(tableGroup.localToWorld(T(0, 0.5, 0)));
rim.position.copy(tableGroup.localToWorld(T(0, 1.6, 0.8)));
rim.target.position.copy(tableGroup.localToWorld(T(0, 0.3, 0)));

// playfield GI: warm bulbs along both sides and a wash from under the backbox
for (const [x, y] of [[-0.25, 0.45], [-0.25, 0.75], [0.25, 0.5], [0.25, 0.8], [0.0175, 1.05]]) {
  const l = new THREE.PointLight(0xffc9b5, 0.035, 0.4, 2); l.position.copy(tableGroup.localToWorld(T(x, y, 0.07))); scene.add(l);
}
const wash = new THREE.SpotLight(0xffe0d2, 0, 2.2, 0.75, 0.9, 1.2);
wash.position.copy(tableGroup.localToWorld(T(0.0175, 1.15, 0.32))); wash.target.position.copy(tableGroup.localToWorld(T(0.0175, 0.3, 0)));
scene.add(wash, wash.target);

// ---------- backbox ----------
const head = tableGroup.localToWorld(T(0.0175, BOARD.y1 + 0.01, -0.02));
const backbox = new THREE.Group();
backbox.position.set(head.x, head.y, head.z - 0.04);
scene.add(backbox);
const bbW = 0.62, bbH = 0.66;
const box = new THREE.Mesh(new THREE.BoxGeometry(bbW, bbH, 0.14), M.lacquer); box.position.set(0, bbH / 2, -0.07); box.castShadow = true; backbox.add(box);
const bbFrame = new THREE.Mesh(new THREE.BoxGeometry(bbW + 0.02, bbH + 0.02, 0.01), M.roseGold); bbFrame.position.set(0, bbH / 2, 0); backbox.add(bbFrame);
const transTex = new THREE.CanvasTexture(paintBackglass()); transTex.colorSpace = THREE.SRGBColorSpace;
const translite = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.394), new THREE.MeshBasicMaterial({ map: transTex, color: new THREE.Color(1.15, 1.1, 1.1) }));
translite.position.set(0, bbH - 0.03 - 0.197, 0.0062); backbox.add(translite);
const dmd = new Dmd(8);
const dmdTex = new THREE.CanvasTexture(dmd.canvas); dmdTex.colorSpace = THREE.SRGBColorSpace; dmdTex.anisotropy = 4;
const dmdMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), new THREE.MeshBasicMaterial({ map: dmdTex, color: new THREE.Color(1.5, 1.4, 1.4) }));
dmdMesh.position.set(0, 0.11, 0.0062); backbox.add(dmdMesh);
const dmdBezel = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.004), M.roseGoldDark); dmdBezel.position.set(0, 0.11, 0.003); backbox.add(dmdBezel);
// backbox speakers: two rose-gold grilles
for (const sx of [-0.24, 0.24]) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.004, 24), M.roseGoldDark); sp.rotation.x = Math.PI / 2; sp.position.set(sx, 0.11, 0.006); backbox.add(sp); }

// ---------- topper: two dolphins tracing a heart ----------
const dolphins = [];
const heartCentre = new THREE.Vector3(0, bbH + 0.12, 0.02);
let mixer = null;
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('assets/dolphin.glb', gltf => {
  mixer = new THREE.AnimationMixer(backbox);
  const src = gltf.scene;
  const bb = new THREE.Box3().setFromObject(src), size = bb.getSize(new THREE.Vector3()), centre = bb.getCenter(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z), k = 0.2 / longest;
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'Dolphin_Swim') || gltf.animations[0];
  // Two dolphins nose to nose on top of the backbox, their arched bodies drawing a heart.
  for (const side of [-1, 1]) {
    const d = SkeletonUtils.clone(src);
    d.scale.setScalar(k); d.position.copy(centre).multiplyScalar(-k);
    d.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    const inner = new THREE.Group(); inner.add(d);
    // long axis onto +x, head first (DOLPHIN_HEAD flips it if the model faces the other way)
    if (size.z === longest) inner.rotation.y = -Math.PI / 2 * DOLPHIN_HEAD; else if (size.y === longest) inner.rotation.z = Math.PI / 2 * DOLPHIN_HEAD; else if (DOLPHIN_HEAD < 0) inner.rotation.y = Math.PI;
    const holder = new THREE.Group(); holder.add(inner);
    holder.position.set(-side * 0.105, bbH + 0.13, 0.0);
    holder.scale.x = side; // mirror the right one
    holder.rotation.z = side * 0.55;
    backbox.add(holder);
    const act = mixer.clipAction(clip, d); act.play(); act.time = side > 0 ? 0.5 : 0;
    dolphins.push({ holder, side });
  }
}, undefined, () => {});
const DOLPHIN_HEAD = +(params.get('dh') || 1);
const heartGlow = new THREE.PointLight(0xff6f8f, 0.6, 0.8, 2); heartGlow.position.copy(heartCentre); backbox.add(heartGlow);

// ---------- balls ----------
const ballGeo = new THREE.SphereGeometry(BALL_R, 40, 28);
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const balls = [];
for (let i = 0; i < MAX_BALLS; i++) {
  const mesh = new THREE.Mesh(ballGeo, M.chrome); mesh.castShadow = true; mesh.visible = false;
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(BALL_R * 3.2, BALL_R * 3.2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.visible = false;
  root.add(mesh, sh);
  balls.push({ mesh, sh, q: new THREE.Quaternion() });
}

// ---------- rose petal bursts ----------
const petalGeo = (() => { const s = new THREE.Shape(); s.moveTo(0, 0); s.bezierCurveTo(0.006, 0.003, 0.007, 0.011, 0, 0.012); s.bezierCurveTo(-0.007, 0.011, -0.006, 0.003, 0, 0); return new THREE.ShapeGeometry(s, 6); })();
const petalMat = new THREE.MeshStandardMaterial({ color: 0xff7f98, emissive: 0xff3f6a, emissiveIntensity: 0.6, side: THREE.DoubleSide, roughness: 0.6 });
const PET = 240;
const petals = new THREE.InstancedMesh(petalGeo, petalMat, PET); petals.frustumCulled = false; root.add(petals);
const pstate = Array.from({ length: PET }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3() }));
let pnext = 0;
function burst(x, y, n = 14, power = 1) {
  for (let i = 0; i < n; i++) {
    const s = pstate[pnext++ % PET];
    s.life = 1; s.p.copy(T(x, y, 0.03));
    const a = Math.random() * Math.PI * 2;
    s.v.set(Math.cos(a) * 0.25 * power, (0.2 + Math.random() * 0.35) * power, Math.sin(a) * 0.25 * power);
    s.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.w.set(Math.random() * 8 - 4, Math.random() * 8 - 4, Math.random() * 8 - 4);
  }
}
const dummy = new THREE.Object3D();
function updatePetals(dt) {
  for (let i = 0; i < PET; i++) {
    const s = pstate[i];
    if (s.life > 0) {
      s.life -= dt * 0.7;
      s.v.y -= 0.6 * dt; s.v.multiplyScalar(1 - 1.5 * dt);
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < 0.001) { s.p.y = 0.001; s.v.set(0, 0, 0); s.w.multiplyScalar(0.9); }
      s.r.x += s.w.x * dt; s.r.y += s.w.y * dt; s.r.z += s.w.z * dt;
      dummy.position.copy(s.p); dummy.rotation.copy(s.r); dummy.scale.setScalar(Math.min(1, s.life * 3));
    } else dummy.scale.setScalar(0);
    dummy.updateMatrix(); petals.setMatrixAt(i, dummy.matrix);
  }
  petals.instanceMatrix.needsUpdate = true;
}

// ---------- post ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.35, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());
function resize() {
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize);

// ---------- cameras ----------
const rig = new CameraRig(camera, tableGroup, T);
const startView = params.get('view');
if (startView && VIEW_ORDER.includes(startView)) rig.setMode(startView);
try { const saved = localStorage.getItem('kiss-view'); if (!startView && saved && VIEW_ORDER.includes(saved)) rig.setMode(saved); } catch {}
// slow motion, as on his launch: the world eases down to 13% speed while the ball rides the lane
const slow = { active: false, secs: 0, scale: 1, amount: 0 };
function slowFrame(dt, ballLeftLane) {
  if (slow.active) { slow.secs += dt; if ((ballLeftLane && slow.secs > 0.5) || slow.secs > 3) slow.active = false; }
  const want = slow.active ? 0.13 : 1;
  slow.scale += (want - slow.scale) * (1 - Math.exp(-(slow.active ? 14 : 4) * dt));
  slow.amount = (1 - slow.scale) / 0.87;
  if (!slow.active && slow.scale > 0.995) { slow.scale = 1; slow.amount = 0; }
}
function leadBall(st) {
  let best = -1;
  for (let i = 0; i < MAX_BALLS; i++) {
    const s = st[64 + i * 8];
    if (s === 1 || s === 2 || s === 3) { if (best < 0 || st[64 + i * 8 + 2] < st[64 + best * 8 + 2]) best = i; }
  }
  return best < 0 ? null : { x: st[64 + best * 8 + 1], y: st[64 + best * 8 + 2], z: st[64 + best * 8 + 3] };
}
function placeCamera(dt, t) {
  if (params.has('eye')) {
    const e = params.get('eye').split(',').map(Number), a = params.get('at').split(',').map(Number);
    camera.position.copy(tableGroup.localToWorld(T(...e))); camera.lookAt(tableGroup.localToWorld(T(...a)));
    camera.fov = +(params.get('fov') || 35); camera.updateProjectionMatrix(); return;
  }
  const st = sim.state;
  const waiting = st[0] === 1 && waitingOnPlunger(st);
  rig.update(dt, t, leadBall(st), waiting, slow.amount, st[7]);
}
function waitingOnPlunger(st) {
  for (let i = 0; i < MAX_BALLS; i++) { const o = 64 + i * 8; if (st[o] === 1 && st[o + 1] > 0.236 && st[o + 2] < 0.09 && Math.hypot(st[o + 4], st[o + 5]) < 0.3) return true; }
  return false;
}

// ---------- input ----------
let input = 0, startPulse = 0;
const keyBits = {
  KeyZ: IN.LEFT, ShiftLeft: IN.LEFT, ArrowLeft: IN.LEFT, ControlLeft: IN.LEFT,
  Slash: IN.RIGHT, ShiftRight: IN.RIGHT, ArrowRight: IN.RIGHT, ControlRight: IN.RIGHT,
  Space: IN.PLUNGE, ArrowDown: IN.PLUNGE, Enter: IN.PLUNGE,
  KeyX: IN.NUDGE_L, Period: IN.NUDGE_R, ArrowUp: IN.NUDGE_UP,
};
const sound = new Sound();
let paused = false, started = false;
function begin() {
  sound.start();
  if (!started) { started = true; $('title').classList.add('gone'); }
  if (sim.state[0] !== 1) startPulse = 2;
}
addEventListener('keydown', e => {
  if (e.repeat) { if (keyBits[e.code]) e.preventDefault(); return; }
  if (e.code === 'KeyC') { rig.next(); try { localStorage.setItem('kiss-view', rig.mode); } catch {} return; }
  if (e.code === 'KeyM') { sound.start(); sound.toggleMusic(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { paused = !paused; $('pause').hidden = !paused; return; }
  if (e.code === 'KeyS' || e.code === 'Digit1' || (e.code === 'Enter' && sim.state[0] !== 1)) { begin(); e.preventDefault(); return; }
  const b = keyBits[e.code];
  if (b) { input |= b; e.preventDefault(); if (!started) begin(); }
});
addEventListener('keyup', e => { const b = keyBits[e.code]; if (b) { input &= ~b; e.preventDefault(); } });
addEventListener('blur', () => { input = 0; });
$('start').addEventListener('click', begin);
const hold = (el, bit) => {
  el.addEventListener('pointerdown', e => { e.preventDefault(); if (!started || sim.state[0] !== 1) begin(); input |= bit; });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { input &= ~bit; });
};
hold($('tl'), IN.LEFT); hold($('tr'), IN.RIGHT); hold($('tp'), IN.PLUNGE);

// ---------- events -> display, sound, light ----------
const fmt = n => Math.round(n).toLocaleString('en-US');
const fx = { flash: 0 };
let high = 0;
try { high = +(localStorage.getItem('kiss-high') || 0); sim.setHighScore(high); } catch {}
function handle(e) {
  sound.play(e);
  switch (e.kind) {
    case EV.BUMPER: burst(e.x, e.y, 6, 0.7); rig.bumper(e.speed); break;
    case EV.SLING: anim.slings[e.id].k = 1; rig.addTrauma(0.08); break;
    case EV.GAME_START: dmd.clear(); dmd.show('two', 'K I S S', 'ENJOY THE TABLE', 2.2, 2); break;
    case EV.NEW_BALL: dmd.show('two', `BALL ${e.id}`, 'SKILL SHOT: THE BLINKING LANE', 2.2); break;
    case EV.LANES_DONE: dmd.show('two', 'K  I  S  S', `BONUS ${e.id}X  ·  KICKBACK LIT`, 2.2, 2); burst(0, 0.82, 20); break;
    case EV.TARGETS_DONE: dmd.show('lips', 'R O S E', 'COMPLETE', 1.6); break;
    case EV.LOCK_LIT: dmd.show('lips', 'LOCK LIT', 'SHOOT THE LIPS', 2.2, 2); break;
    case EV.LOCK: dmd.show('lips', `LOCK ${e.id}`, 'A KISS IS KEPT', 2.4, 3); burst(e.x, e.y, 24); fx.flash = 1; break;
    case EV.MULTIBALL: dmd.show('jackpot', 'MULTIBALL', 'SHOOT THE RAMP FOR JACKPOTS', 3.5, 4); burst(e.x, e.y, 60, 1.6); rig.addTrauma(0.4); rig.fovVel += 15; fx.flash = 1.5; break;
    case EV.JACKPOT: dmd.show('jackpot', 'JACKPOT', fmt(250000 * e.id), 2.6, 4); burst(e.x, e.y, 50, 1.4); fx.flash = 1.2; rig.addTrauma(0.3); rig.fovVel += 12; break;
    case EV.MULTIBALL_END: dmd.show('two', 'MULTIBALL', 'OVER', 1.4, 2); break;
    case EV.SKILL: dmd.show('two', 'SKILL SHOT', '25,000', 2, 3); burst(e.x, e.y, 30); break;
    case EV.ORBIT: dmd.show('big', 'ORBIT', '', 1); break;
    case EV.RAMP_DONE: if (!sim.state[13]) dmd.show('big', 'RAMP', '', 1); break;
    case EV.COMBO: dmd.show('two', `COMBO ×${e.id + 1}`, fmt(15000 * e.id), 1.4, 2); burst(e.x, e.y, 10); break;
    case EV.BALL_SAVE: dmd.show('two', 'BALL SAVED', 'ANOTHER KISS', 1.8, 3); break;
    case EV.KICKBACK: dmd.show('big', 'KICKBACK', '', 1.2, 2); rig.launch(0.6); break;
    case EV.KICKBACK_LIT: break;
    case EV.BONUS: dmd.show('two', `BONUS ${fmt(e.speed)}`, `${e.id}X MULTIPLIER`, 2.2, 3); break;
    case EV.TILT_WARN: dmd.show('big', 'CAREFUL', '', 1.2, 4); rig.thud(); break;
    case EV.TILT: dmd.show('big', 'TILT', '', 3, 5); rig.thud(); rig.addTrauma(0.3); break;
    case EV.NUDGE: if (e.id === 0) rig.nudge(1); break;
    case EV.LAUNCH: rig.launch(e.speed); slow.active = true; slow.secs = 0; break;
    case EV.DRAIN: rig.thud(); break;
    case EV.GAME_OVER: {
      const s = sim.score();
      if (s > high) { high = s; try { localStorage.setItem('kiss-high', String(s)); } catch {} dmd.show('two', 'NEW HIGH SCORE', fmt(s), 3, 5); }
      else dmd.show('two', 'GAME OVER', fmt(s), 3, 5);
      break;
    }
    case EV.SAUCER_IN: burst(e.x, e.y, 8, 0.6); break;
  }
}

// ---------- lamps ----------
function setLamp(id, level) { const l = anim.lamps[id]; if (l) l.level = level; }
function lampFrame(t, st, dt) {
  const blink = Math.sin(t * 12) > 0 ? 1 : 0.08, slow = Math.sin(t * 4) > 0 ? 1 : 0.15;
  const mode = st[0];
  if (mode !== 1) {
    // attract: a slow chase across every insert
    const ids = Object.keys(anim.lamps);
    ids.forEach((id, i) => setLamp(id, 0.5 + 0.5 * Math.sin(t * 3 - i * 0.45) > 0.75 ? 1 : 0.06));
  } else {
    for (let i = 0; i < 4; i++) setLamp(`lane${i}`, st[16 + i] === 1 ? 1 : st[16 + i] === 2 ? blink : 0.05);
    for (let i = 0; i < 4; i++) setLamp(`rose${i}`, st[20 + i] ? 1 : 0.05);
    setLamp('lock', st[13] ? 0.05 : st[24] ? blink : 0.05);
    for (let i = 0; i < 3; i++) setLamp(`lockheart${i}`, st[13] ? slow : st[12] > i ? 1 : 0.05);
    setLamp('ramp', st[13] ? blink : st[30] ? slow : 0.12);
    setLamp('orbit', st[30] ? slow : 0.12);
    setLamp('kickback', st[14] ? 1 : 0.05);
    for (let i = 0; i < 5; i++) setLamp(`mult${i}`, st[3] >= i + 2 ? 1 : 0.05);
    const save = st[6];
    setLamp('save', save > 3 ? 1 : save > 0 ? blink : 0.05);
    setLamp('inlane0', st[30] ? slow : 0.08); setLamp('inlane1', st[30] ? slow : 0.08);
  }
  for (const id in anim.lamps) {
    const l = anim.lamps[id];
    l.shown = l.shown === undefined ? l.level : l.shown + (l.level - l.shown) * Math.min(1, dt * 25);
    l.mat.emissiveIntensity = l.shown < 0.1 ? 0 : l.shown * 2.6;
  }
}

// ---------- the frame loop ----------
const clock = new THREE.Clock();
let last = 0, dmdAcc = 0, scoreShown = -1;
placeCamera(0, 0);
$('loading').textContent = '';
const tmpV = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), axis = new THREE.Vector3();
let lastInfo = '', lastCam = '';

function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  if (!paused) {
    let bits = input;
    if (startPulse > 0) { bits |= IN.START; startPulse--; }
    const events = sim.update(dt * slow.scale, bits);
    for (const e of events) handle(e);
  }
  const st = sim.state;

  // flippers, spinner, plunger, lips
  anim.flippers[0].rotation.y = st[8];
  anim.flippers[1].rotation.y = st[9];
  if (anim.spinner) anim.spinner.rotation.x = st[10];
  if (anim.plunger) anim.plunger.position.z = anim.plunger.userData.z0 + st[7] * 0.045;
  anim.upperLip.rotation.x = -st[11] * 0.28;
  anim.lipsMat.emissiveIntensity = st[24] || st[13] ? 0.25 + 0.25 * Math.sin(t * 5) : 0.02;
  anim.kissLight.intensity = st[24] || st[13] ? 0.012 + 0.008 * Math.sin(t * 5) : 0;
  for (let i = 0; i < 3; i++) {
    const b = anim.bumpers[i], lit = st[25 + i];
    b.bodyMat.emissiveIntensity = 0.05 + lit * 2.5;
    b.light.intensity = lit * 1.5;
    const s = 1 + lit * 0.12; b.rose.scale.set(s, 0.7 * s, s);
    b.rose.rotation.y += dt * (0.2 + lit * 6);
  }
  for (const s of anim.slings) { s.k = Math.max(0, s.k - dt * 6); s.mat.emissiveIntensity = 0.15 + s.k * 3; s.light.intensity = s.k * 1.2; }
  anim.targets.forEach((tg, i) => { const want = st[20 + i] ? 1 : 0; tg.down += (want - tg.down) * Math.min(1, dt * 18); tg.grp.position.y = 0.015 - tg.down * 0.031; });

  // balls
  let fastest = 0, onRamp = false;
  for (let i = 0; i < MAX_BALLS; i++) {
    const o = 64 + i * 8, s = st[o], b = balls[i];
    const visible = s === 1 || s === 2 || s === 3;
    b.mesh.visible = visible; b.sh.visible = visible && s !== 2;
    if (!visible) continue;
    const x = st[o + 1], y = st[o + 2], z = st[o + 3], vx = st[o + 4], vy = st[o + 5];
    b.mesh.position.copy(T(x, y, z + BALL_R));
    b.sh.position.copy(T(x + 0.006, y + 0.004, 0.0008));
    const sp = Math.hypot(vx, vy);
    if (s === 1) fastest = Math.max(fastest, sp);
    if (s === 2) onRamp = true;
    if (sp > 1e-4) { axis.set(-vy, 0, -vx).normalize(); tmpQ.setFromAxisAngle(axis, sp * dt * slow.scale / BALL_R); b.mesh.quaternion.premultiply(tmpQ); }
  }
  sound.frame(fastest * slow.scale, onRamp);

  // dolphins
  if (mixer) mixer.update(dt);
  dolphins.forEach(d => { d.holder.position.y = bbH + 0.13 + 0.008 * Math.sin(t * 1.6 + d.side); d.holder.rotation.z = d.side * (0.55 + 0.05 * Math.sin(t * 1.6)); });
  heartGlow.intensity = 0.5 + 0.3 * Math.sin(t * 1.3) + fx.flash;
  fx.flash = Math.max(0, fx.flash - dt * 1.5);
  rim.intensity = fx.flash * 6;

  lampFrame(t, st, dt);
  updatePetals(dt);

  // display and HUD
  dmdAcc += dt;
  if (dmdAcc > 1 / 30) {
    dmd.update(dmdAcc, { mode: st[0], score: sim.score(), ball: st[1], mult: st[3], multiball: st[13], lockLit: st[24], high: Math.max(high, sim.highScore()) });
    dmdTex.needsUpdate = true; dmdAcc = 0;
  }
  const sc = sim.score();
  if (sc !== scoreShown) { scoreShown = sc; $('score').textContent = fmt(sc); }
  const info = st[0] === 1 ? `BALL ${st[1]} OF ${st[31]}${st[13] ? ' · MULTIBALL' : ''}${st[5] ? ' · TILT' : ''}` : st[0] === 2 ? 'GAME OVER · PRESS S' : 'PRESS S TO START';
  if (info !== lastInfo) { $('ballinfo').textContent = info; lastInfo = info; }
  const waiting = balls.some((_, i) => st[64 + i * 8] === 1 && st[64 + i * 8 + 1] > 0.236 && st[64 + i * 8 + 2] < 0.09);
  $('plunger-meter').classList.toggle('show', st[0] === 1 && waiting);
  $('plunger-fill').style.height = `${st[7] * 100}%`;

  const lb = leadBall(st);
  slowFrame(dt, lb && lb.x < 0.215);
  placeCamera(dt, t);
  const cn = rig.label(); if (cn !== lastCam) { $('camname').textContent = cn; lastCam = cn; }
  composer.render();
  requestAnimationFrame(frame);
}
if (params.has('autostart')) { started = true; $('title').style.display = 'none'; startPulse = 2; }
requestAnimationFrame(frame);
window.__pinball = { sim, camera, scene, setInput: v => { input = v; }, rig };
