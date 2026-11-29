import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { loadSim, EV, IN, S, BALL_R, MAX_BALLS } from './sim.js';
import { buildTable, materials, T, pedestal } from './build.js';
import { paintBackglass, lampLayout, setLamps, BOARD } from './art.js';
import { Dmd, Storage, MINIS, JR } from './dmd.js';
import { Sound } from './audio.js';
import { CameraRig, VIEW_TILT, VIEW_ORDER } from './camera.js';
import { Lamps, lampRules, Moods } from './fx.js';
import { Cast, pinupPortrait } from './cast.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const fmt = n => Math.round(n).toLocaleString('en-US');
const smooth = x => x * x * (3 - 2 * x);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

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
scene.add(new THREE.HemisphereLight(0xffd6c8, 0x2a0a14, 0.55));
const key = new THREE.DirectionalLight(0xffe6dc, 1.25);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -0.45; key.shadow.camera.right = 0.45; key.shadow.camera.top = 0.75; key.shadow.camera.bottom = -0.75;
key.shadow.camera.near = 0.1; key.shadow.camera.far = 4;
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.002;
scene.add(key, key.target);

const floor = new THREE.Mesh(new THREE.CircleGeometry(6, 48), new THREE.MeshStandardMaterial({ color: 0x150609, roughness: 0.6, metalness: 0.2 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

// ---------- boot ----------
const sim = await loadSim();
const M = materials();
const tableGroup = new THREE.Group();
tableGroup.position.set(0, 0.88, 0.45);
// drawn at Graveyard Pinball's steeper viewing tilt; the ball's physics uses a real 6.5 degree table
tableGroup.rotation.x = VIEW_TILT;
scene.add(tableGroup);
const [spots, lampJson] = await Promise.all(['./assets/gy/spots.json', './assets/gy/lamps.json'].map(u => fetch(u).then(r => r.json())));
{
  const K = 0.055 / 0.0135;
  setLamps(lampJson, (u, v) => [(u + 0.0709) / K, 0.11 + (3.5332 - v) / K], sim.table.bumpers);
}
const { root, anim } = buildTable(sim.table, M, { spots });
tableGroup.add(root);
tableGroup.updateMatrixWorld(true);

for (const [x, y] of [[BOARD.x0 - 0.02, BOARD.y0 + 0.03], [BOARD.x1 + 0.02, BOARD.y0 + 0.03], [BOARD.x0 - 0.02, BOARD.y1 - 0.05], [BOARD.x1 + 0.02, BOARD.y1 - 0.05]]) {
  const top = tableGroup.localToWorld(T(x, y, -0.24));
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.014, top.y, 12), M.roseGoldDark);
  leg.position.set(top.x, top.y / 2, top.z); leg.castShadow = true; scene.add(leg);
}
key.position.copy(tableGroup.localToWorld(T(-0.7, 0.75, 1.3)));
key.target.position.copy(tableGroup.localToWorld(T(0, 0.5, 0)));
for (const [x, y] of [[-0.25, 0.45], [-0.25, 0.75], [0.25, 0.5], [0.25, 0.8], [0.0175, 1.05]]) {
  const l = new THREE.PointLight(0xffc9b5, 0.035, 0.4, 2); l.position.copy(tableGroup.localToWorld(T(x, y, 0.07))); scene.add(l);
}

// ---------- backbox ----------
const head = tableGroup.localToWorld(T(0.0175, BOARD.y1 + 0.01, -0.02));
const backbox = new THREE.Group();
backbox.position.set(head.x, head.y, head.z - 0.04);
scene.add(backbox);
const bbW = 0.62, bbH = 0.66;
const bbBox = new THREE.Mesh(new THREE.BoxGeometry(bbW, bbH, 0.14), M.lacquer); bbBox.position.set(0, bbH / 2, -0.07); bbBox.castShadow = true; backbox.add(bbBox);
const bbFrame = new THREE.Mesh(new THREE.BoxGeometry(bbW + 0.02, bbH + 0.02, 0.01), M.roseGold); bbFrame.position.set(0, bbH / 2, 0); backbox.add(bbFrame);
const transTex = new THREE.CanvasTexture(paintBackglass()); transTex.colorSpace = THREE.SRGBColorSpace;
Promise.all([pinupPortrait('cast-freckled-bikini'), pinupPortrait('cast-swimmer-floral', { mirror: true })]).then(ps => {
  if (!ps.some(Boolean)) return;
  transTex.image = paintBackglass(1024, 720, ps); transTex.needsUpdate = true;
});
const translite = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.394), new THREE.MeshBasicMaterial({ map: transTex, color: new THREE.Color(1.15, 1.1, 1.1) }));
translite.position.set(0, bbH - 0.03 - 0.197, 0.0062); backbox.add(translite);
const storage = new Storage();
const dmd = new Dmd(8, storage);
dmd.touch = matchMedia('(pointer: coarse)').matches;
const dmdTex = new THREE.CanvasTexture(dmd.canvas); dmdTex.colorSpace = THREE.SRGBColorSpace; dmdTex.anisotropy = 4;
const dmdMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.115), new THREE.MeshBasicMaterial({ map: dmdTex, color: new THREE.Color(1.5, 1.4, 1.4) }));
dmdMesh.position.set(0, 0.11, 0.0062); backbox.add(dmdMesh);
const dmdBezel = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.14, 0.004), M.roseGoldDark); dmdBezel.position.set(0, 0.11, 0.003); backbox.add(dmdBezel);
for (const sx of [-0.24, 0.24]) { const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.004, 24), M.roseGoldDark); sp.rotation.x = Math.PI / 2; sp.position.set(sx, 0.11, 0.006); backbox.add(sp); }

// ---------- topper: two dolphins nose to nose (from Narayana; fetched locally, optional) ----------
const dolphins = [];
let mixer = null;
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load('assets/dolphin.glb', gltf => {
  mixer = new THREE.AnimationMixer(backbox);
  const src = gltf.scene;
  const bb = new THREE.Box3().setFromObject(src), size = bb.getSize(new THREE.Vector3()), centre = bb.getCenter(new THREE.Vector3());
  const longest = Math.max(size.x, size.y, size.z), k = 0.2 / longest;
  const clip = THREE.AnimationClip.findByName(gltf.animations, 'Dolphin_Swim') || gltf.animations[0];
  for (const side of [-1, 1]) {
    const d = SkeletonUtils.clone(src);
    d.scale.setScalar(k); d.position.copy(centre).multiplyScalar(-k);
    d.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    const inner = new THREE.Group(); inner.add(d);
    if (size.z === longest) inner.rotation.y = -Math.PI / 2; else if (size.y === longest) inner.rotation.z = Math.PI / 2;
    const holder = new THREE.Group(); holder.add(inner);
    holder.position.set(-side * 0.105, bbH + 0.13, 0.0); holder.scale.x = side; holder.rotation.z = side * 0.55;
    backbox.add(holder);
    const act = mixer.clipAction(clip, d); act.play(); act.time = side > 0 ? 0.5 : 0;
    dolphins.push({ holder, side });
  }
}, undefined, () => {});
const heartGlow = new THREE.PointLight(0xff6f8f, 0.6, 0.8, 2); heartGlow.position.set(0, bbH + 0.12, 0.02); backbox.add(heartGlow);

// ---------- balls ----------
const ballGeo = new THREE.SphereGeometry(BALL_R, 40, 28);
const shadowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,0.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const balls = [];
for (let i = 0; i < MAX_BALLS; i++) {
  const mesh = new THREE.Mesh(ballGeo, M.chrome); mesh.castShadow = true; mesh.visible = false;
  const sh = new THREE.Mesh(new THREE.PlaneGeometry(BALL_R * 3.2, BALL_R * 3.2), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  sh.rotation.x = -Math.PI / 2; sh.visible = false;
  root.add(mesh, sh);
  balls.push({ mesh, sh });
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
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.32, 0.35, 1.0));
const moods = new Moods();
composer.addPass(moods.pass);
composer.addPass(new OutputPass());
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

// ---------- cameras ----------
const rig = new CameraRig(camera, tableGroup, T);
const startView = params.get('view');
if (startView && VIEW_ORDER.includes(startView)) rig.setMode(startView);
try { const saved = localStorage.getItem('kiss-view'); if (!startView && saved && VIEW_ORDER.includes(saved)) rig.setMode(saved); } catch {}
const override = { pos: new THREE.Vector3(), target: new THREE.Vector3(), w: 0, rate: 0 };
rig.override = override;

// ---------- the cast: four adult beachgoers in swimwear watching the game (his skeleton actors) ----------
// his skeleton actors stand where the swimwear cast now stands, turned toward the player and the ball
const actorSpots = spots.filter(p => /^skeleton_(king|mage|crossbow|swordsman|grunt)$/.test(p.type))
  .map(p => ({ x: p.x, y: p.y, h: p.h || 0, face: p.x < -0.05 ? 0.6 : p.x > 0.05 ? -0.6 : 0, base: p.type === 'skeleton_king' ? 'wave' : 'idle' }));
for (const a of actorSpots) if (a.h > 0.004) root.add(pedestal(a.x, a.y, a.h, 0.03, M));
const cast = new Cast(root, actorSpots, T);
const ballWorld = new THREE.Vector3();
const one = () => [Math.floor(Math.random() * Math.max(1, actorSpots.length))];

// ---------- lamps ----------
const lamps = new Lamps(lampLayout(), anim.lamps);
const lampRule = lampRules(lamps);

// ---------- time: launch slow motion, cupid, mini games, the jackpot reels ----------
const slow = { active: false, secs: 0, scale: 1, amount: 0 };
const cupid = { active: false, secs: 0, scale: 1, zone: null };
const focus = { value: 0, target: 0, dim: 0, dimTarget: 0, timeScale: 1 };
let mini = null, jackpotSeq = null, portalCam = null, intro = null;

function leadBall(st) {
  let best = -1;
  for (let i = 0; i < MAX_BALLS; i++) {
    const s = st[S.BALL0 + i * 8];
    if (s === 1 || s === 2 || s === 3) { if (best < 0 || st[S.BALL0 + i * 8 + 2] < st[S.BALL0 + best * 8 + 2]) best = i; }
  }
  return best < 0 ? null : { x: st[S.BALL0 + best * 8 + 1], y: st[S.BALL0 + best * 8 + 2], z: st[S.BALL0 + best * 8 + 3] };
}

// ---------- input (his keys: arrows/A/D/Shift flip, Down/S pull, Space nudge) ----------
let input = 0, startPulse = 0, started = false, paused = false;
const sound = new Sound();
const FLIP_L = ['ArrowLeft', 'KeyA', 'ShiftLeft', 'KeyZ', 'ControlLeft'], FLIP_R = ['ArrowRight', 'KeyD', 'ShiftRight', 'Slash', 'ControlRight'];
const PLUNGE = ['ArrowDown', 'KeyS', 'Enter', 'NumpadEnter'], NUDGE = ['Space', 'KeyX', 'Period', 'ArrowUp'];
const bitOf = code => FLIP_L.includes(code) ? IN.LEFT : FLIP_R.includes(code) ? IN.RIGHT : PLUNGE.includes(code) ? IN.PLUNGE : NUDGE.includes(code) ? IN.NUDGE : 0;
function begin() {
  sound.start();
  if (!started) { started = true; $('title').classList.add('gone'); intro = null; }
  if (sim.state[S.MODE] !== 1) startPulse = 2;
}
function miniPress(side) { if (mini && !mini.done) { mini.press(side); sound.miniBlip(side === 'left' ? 2 : 5); } }
addEventListener('keydown', e => {
  if (e.repeat) { if (bitOf(e.code)) e.preventDefault(); return; }
  if (e.code === 'KeyC') { rig.next(); try { localStorage.setItem('kiss-view', rig.mode); } catch {} return; }
  if (e.code === 'KeyM') { sound.start(); sound.toggleMusic(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { paused = !paused; $('pause').hidden = !paused; return; }
  const mode = sim.state[S.MODE];
  if (dmd.mode === 'gameover' && dmd.R.phase && dmd.R.phase !== 'over') {
    const k = { ArrowUp: 'ArrowUp', KeyW: 'ArrowUp', ArrowDown: 'ArrowDown', KeyS: 'ArrowDown', ArrowLeft: 'ArrowLeft', KeyA: 'ArrowLeft', ArrowRight: 'ArrowRight', KeyD: 'ArrowRight', Enter: 'Enter', Space: 'Space', Backspace: 'Backspace' }[e.code];
    if (k) { dmd.input(k); e.preventDefault(); return; }
  }
  if (mode !== 1 && (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Digit1')) { begin(); e.preventDefault(); return; }
  const b = bitOf(e.code);
  if (b) {
    input |= b; e.preventDefault(); if (!started) begin();
    if (b === IN.LEFT) miniPress('left'); if (b === IN.RIGHT) miniPress('right');
  }
});
addEventListener('keyup', e => { const b = bitOf(e.code); if (b) { input &= ~b; e.preventDefault(); } });
addEventListener('blur', () => { input = 0; });
$('start').addEventListener('click', begin);
const hold = (el, bit, side) => {
  el.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (dmd.mode === 'gameover' && dmd.R.phase === 'entry') { dmd.input(side === 'left' ? 'ArrowUp' : 'ArrowRight'); return; }
    if (!started || sim.state[S.MODE] !== 1) begin();
    input |= bit; if (side) miniPress(side);
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { input &= ~bit; });
};
hold($('tl'), IN.LEFT, 'left'); hold($('tr'), IN.RIGHT, 'right'); hold($('tp'), IN.PLUNGE);

// ---------- events -> display, sound, lamps, camera ----------
const EXTRA_SUB = ['FORK LOOP', 'SCORE REWARD', 'MINI GAME WON'];
function handle(e, st) {
  sound.play(e);
  const live = st[S.MODE] === 1;
  switch (e.kind) {
    case EV.BUMPER: {
      burst(e.x, e.y, 6, 0.7); rig.bumper(e.speed); anim.candles.forEach(c => { c.k = 1; }); if (Math.random() < 0.25) cast.react('clap', 1.2, one());
      const r = lampRule.bumper(e.id);
      if (live) dmd.push('spell', { lit: r === 'word' ? 9 : r, flash: r === 'word' ? -1 : r - 1, duration: r === 'word' ? 2.4 : 1.1 }, 'spell');
      break;
    }
    case EV.SLING: anim.slings[e.id].k = 1; rig.addTrauma(0.08); break;
    case EV.LANE: lampRule.lane(e.id); { const l = anim.lanterns[e.id]; if (l) l.k = 1; } anim.candles.forEach(c => { c.k = 0.6; }); break;
    case EV.TARGET: rig.bumper(e.speed * 0.3); lampRule.target(e.id); burst(e.x, e.y, 5, 0.5); break;
    case EV.TARGET_RESET: lampRule.event('target_reset'); break;
    case EV.GAME_START: cast.react('wave', 2.5); dmd.setMode('game'); dmd.clearOverlays(); lampRule.reset(); storage.d.games++; storage.save(); break;
    case EV.LAUNCH: rig.launch(e.speed); slow.active = true; slow.secs = 0; lampRule.event('launch'); anim.candles.forEach(c => { c.k = 1; }); break;
    case EV.POST: lampRule.event(e.id === 1 ? 'post_up' : e.id === 0 ? 'post_off' : 'post_down'); break;
    case EV.REBORN: cast.react('cheer', 2); dmd.card('reborn'); lampRule.event('reborn'); moods.flash('reborn', 3.5); break;
    case EV.FLANK: cast.react('clap', 1.5); dmd.card('outlane_save'); burst(e.x, e.y, 10); rig.launch(0.5); { const f = anim.flanks[e.id]; if (f) f.k = 1; } break;
    case EV.GUARD: dmd.card('guard'); lampRule.event('guard'); break;
    case EV.BANK: cast.react('clap', 2); dmd.card('bank', { subtitle: `BONUS X${e.speed | 0}` }); burst(e.id ? -0.13 : 0.19, e.id ? 0.72 : 0.46, 16); break;
    case EV.SLING_MULT: dmd.card('slings', { subtitle: `HEARTBEAT X${e.id}` }); break;
    case EV.MULTIPLIER: dmd.push('bonus', { x: e.id }, 'bonus'); break;
    case EV.JACKPOT_LIT: lampRule.event('jackpot_lit', e.id); if (e.id) dmd.card('jackpot_lit'); break;
    case EV.LOCK: cast.react('kiss', 3.2, one()); lampRule.event('locks', e.id); burst(e.x, e.y, 18); if (e.speed < 0.5) dmd.card('lock', { subtitle: `DAEMON ${e.id} OF 3` }); break;
    case EV.LOCK_TIMEOUT: lampRule.event('locks', e.id); break;
    case EV.MULTIBALL: cast.setBase('dance'); dmd.card('multiball'); burst(e.x, e.y, 60, 1.6); rig.addTrauma(0.4); rig.fovVel += 15; lampRule.event('locks', 0); break;
    case EV.PORTAL:
      if (live) dmd.card('portal');
      if (st[S.PLAYING] <= 1) portalCam = { t: 0 };
      rig.bumper(7); burst(e.x, e.y, 20, 1.1);
      break;
    case EV.PORTAL_EXIT: cast.react('wave', 2, one()); rig.launch(0.5); burst(e.x, e.y, 12); break;
    case EV.BOOST: if (e.id) dmd.card('portal_boost'); break;
    case EV.JACKPOT: cast.react('cheer', 5); startJackpot(e.speed); burst(e.x, e.y, 50, 1.4); moods.flash('jackpot', 3); lampRule.event('jackpot'); break;
    case EV.EXTRA_WINDOW: lampRule.event('extra_window', e.id); if (e.id) dmd.card('extra_window'); break;
    case EV.EXTRA_BALL: cast.react('cheer', 3); dmd.card('extra_ball', { subtitle: EXTRA_SUB[e.id] || 'SHOOT AGAIN' }); lampRule.event('extra_ball'); moods.flash('extra', 3); break;
    case EV.EXTRA_USED: dmd.card('extra_used'); lampRule.event('extra_used'); break;
    case EV.ORBIT: lampRule.event('orbit'); break;
    case EV.RAMP_DONE: lampRule.event('ramp'); break;
    case EV.CUPID:
      { const z = anim.cupids[e.id]; if (z) z.k = 1; }
      if (live && st[S.PLAYING] <= 1 && st[S.PORTAL] === 0) { cupid.active = true; cupid.secs = 0; cupid.zone = e; dmd.card('cupid'); }
      break;
    case EV.DRAIN: if (e.id && live) { cast.react('despair', 2.6); dmd.card('drain'); rig.thud(); lampRule.event('drain'); } break;
    case EV.BONUS: dmd.card('bonus_end', { subtitle: `${fmt(e.speed / Math.max(1, e.id))} X ${e.id}` }); break;
    case EV.MULTIBALL_END: cast.setBase('idle'); break;
    case EV.NUDGE: if (e.id === 0) rig.nudge(e.speed); break;
    case EV.VALENTINE: cast.react('dance', 10); dmd.card('valentine'); burst(0, 0.5, 60, 1.6); break;
    case EV.MINI_START: startMini(e.id); break;
    case EV.MINI_ABORT: if (mini) mini.abort(); endMini(true); break;
    case EV.GAME_OVER:
      cast.setBase('idle'); cast.react('kiss', 4);
      dmd.clearOverlays(); dmd.setState({ score: sim.score() }); dmd.setMode('gameover');
      endMini(true); jackpotSeq = null; focus.target = 0; focus.dimTarget = 0; focus.timeScale = 1;
      break;
  }
}

function startMini(id) {
  const Mini = MINIS[id];
  if (!Mini) return;
  mini = new Mini((Date.now() & 65535) | 1);
  dmd.push('minigame', { run: mini }, 'minigame');
  focus.target = 1; focus.dimTarget = 0.72; focus.timeScale = 0.3;
}
function endMini(aborted) {
  if (!mini) return;
  if (!aborted) sim.miniEnd(mini.points, mini.result === 'win');
  mini = null;
  if (!jackpotSeq) { focus.target = 0; focus.dimTarget = 0; focus.timeScale = 1; }
}
function startJackpot(value) {
  dmd.push('jackpot', { value }, 'jackpot');
  sound.reels(JR.reelStops, JR.win);
  const digits = String(Math.round(value)).length;
  for (let i = 0; i < digits; i++) setTimeout(() => sound.coin(i, digits), (JR.lockStart + (JR.lockEnd - JR.lockStart) * i / Math.max(1, digits - 1)) * 1000);
  jackpotSeq = { t: 0 };
  focus.target = 0.45; focus.dimTarget = 0.55; focus.timeScale = 0.35;
}

// ---------- the intro fly-through (his opening camera move) ----------
function makeIntro() {
  const L = (x, y, h) => tableGroup.localToWorld(T(x, y, h));
  const bb = (x, y, z) => backbox.localToWorld(new THREE.Vector3(x, y, z));
  return { t: 0, secs: 18, keys: [
    { at: 0, pos: bb(0, bbH + 0.35, 0.55), look: bb(0, bbH + 0.12, 0) },
    { at: 3, pos: bb(0, bbH - 0.05, 0.55), look: bb(0, 0.3, 0) },
    { at: 7, pos: L(0.1, 0.75, 0.22), look: L(0, 0.45, 0.02) },
    { at: 11, pos: L(-0.18, 0.2, 0.26), look: L(-0.05, 0.6, 0.03) },
    { at: 15, pos: L(0.22, 0.05, 0.32), look: L(0.05, 0.55, 0.0) },
    { at: 18, pos: null, look: null },
  ] };
}
function sampleIntro(it) {
  const k = it.keys, last = k[k.length - 1];
  if (!last.pos) { last.pos = rig.his([-0.09, 1.9, 2.3]); last.look = rig.his([0, 0, 0]); }
  const t = clamp(it.t, 0, it.secs);
  let i = 0; while (i < k.length - 2 && t > k[i + 1].at) i++;
  const f = smooth((t - k[i].at) / (k[i + 1].at - k[i].at));
  override.pos.lerpVectors(k[i].pos, k[i + 1].pos, f);
  override.target.lerpVectors(k[i].look, k[i + 1].look, f);
}

// ---------- the frame loop ----------
const clock = new THREE.Clock();
let dmdAcc = 0, scoreShown = -1, lastInfo = '', lastCam = '';
const tmpQ = new THREE.Quaternion(), axis = new THREE.Vector3(), dmdWorld = new THREE.Vector3(), up = new THREE.Vector3(0, 0.17, 0.42);
$('loading').textContent = '';
if (params.has('autostart')) { started = true; $('title').style.display = 'none'; startPulse = 2; }
else if (!params.has('nointro')) intro = makeIntro();

function frame() {
  const dt = Math.min(0.05, clock.getDelta());
  const t = clock.elapsedTime;
  let st = sim.state;

  // time scale: the slowest of the launch, cupid, mini-game and jackpot effects
  if (slow.active) { slow.secs += dt; const lb = leadBall(st); if ((lb && lb.x < 0.215 && slow.secs > 0.5) || slow.secs > 3) slow.active = false; }
  slow.scale += ((slow.active ? 0.13 : 1) - slow.scale) * (1 - Math.exp(-(slow.active ? 14 : 4) * dt));
  slow.amount = (1 - slow.scale) / 0.87;
  if (cupid.active) { cupid.secs += dt; if (cupid.secs > 1.9) cupid.active = false; }
  cupid.scale += ((cupid.active ? 0.12 : 1) - cupid.scale) * (1 - Math.exp(-(cupid.active ? 12 : 2.5) * dt));
  focus.value += (focus.target - focus.value) * Math.min(1, dt * 4);
  focus.dim += (focus.dimTarget - focus.dim) * Math.min(1, dt * 4);
  const timeScale = Math.min(slow.scale, cupid.scale, focus.timeScale);

  if (!paused) {
    let bits = input;
    if (startPulse > 0) { bits |= IN.START; startPulse--; }
    const events = sim.update(dt * timeScale, bits);
    st = sim.state;
    for (const e of events) handle(e, st);
  }
  if (mini && mini.done) endMini(false);
  if (jackpotSeq) {
    jackpotSeq.t += dt;
    if (jackpotSeq.t > JR.count && focus.timeScale < 1 && !mini) { focus.target = 0.3; focus.dimTarget = 0.2; focus.timeScale = 1; }
    if (jackpotSeq.t > JR.total) { jackpotSeq = null; if (!mini) { focus.target = 0; focus.dimTarget = 0; } }
  }

  // table pieces
  anim.flippers[0].rotation.y = st[S.FLIP_L];
  anim.flippers[1].rotation.y = st[S.FLIP_R];
  if (anim.flippers[2]) anim.flippers[2].rotation.y = st[S.FLIP_T];
  if (anim.plunger) anim.plunger.position.z = anim.plunger.userData.z0 + st[S.PLUNGER] * 0.045;
  const lockOpen = st[S.LOCKED] > 0 || st[S.MULTIBALL] ? 1 : 0;
  anim.lipsOpen = (anim.lipsOpen ?? 0) + (lockOpen - (anim.lipsOpen ?? 0)) * Math.min(1, dt * 4);
  anim.upperLip.rotation.x = -0.22 - anim.lipsOpen * 0.25;
  anim.lipsMat.emissiveIntensity = lockOpen ? 0.4 + 0.3 * Math.sin(t * 5) : 0.15;
  anim.kissLight.intensity = lockOpen ? 0.012 + 0.008 * Math.sin(t * 5) : 0;
  for (let i = 0; i < 3; i++) {
    const b = anim.bumpers[i], lit = st[S.BUMPER_LIT + i], boost = st[S.BOOST] > 0 ? 0.6 + 0.4 * Math.sin(t * 10) : 0;
    b.bodyMat.emissiveIntensity = 0.05 + lit * 2.5 + boost;
    b.light.intensity = lit * 1.5;
    const s = 1 + lit * 0.12; b.rose.scale.set(s, 0.7 * s, s);
    b.rose.rotation.y += dt * (0.2 + lit * 6);
  }
  for (const s of anim.slings) { s.k = Math.max(0, s.k - dt * 6); s.mat.emissiveIntensity = 0.15 + s.k * 3; s.light.intensity = s.k * 1.2; }
  anim.targets.forEach((tg, i) => { if (!tg) return; const want = st[S.TARGETS + i] ? 1 : 0; tg.down += (want - tg.down) * Math.min(1, dt * 18); tg.grp.position.y = 0.015 - tg.down * 0.031; });
  {
    const p = anim.post, rise = st[S.POST_RISE], warn = st[S.POST_WARN] ? 0.5 + 0.5 * Math.sin(t * 22) : 1;
    p.group.position.y = (rise - 1) * 0.03; p.group.visible = rise > 0.001;
    p.capMat.emissiveIntensity = 0.4 + 3 * warn;
  }
  anim.flanks.forEach((f, i) => {
    const rise = st[S.FLANK_L + i]; f.group.position.y = (rise - 1) * 0.036; f.group.visible = rise > 0.001;
    f.k = Math.max(0, (f.k || 0) - dt * 3); f.mat.emissiveIntensity = 0.4 + f.k * 3;
  });
  for (const l of anim.lanterns) { if (!l) continue; l.k = Math.max(0, l.k - dt * 2); l.mat.emissiveIntensity = 0.3 + l.k * 2.5; if (l.light) l.light.intensity = 0.006 + l.k * 0.03; }
  {
    const pt = anim.portal, active = st[S.PORTAL] > 0, lit = st[S.JACKPOT_LIT] > 0;
    pt.swirl.rotation.y += dt * (active ? 9 : lit ? 3 : 0.8);
    pt.swirlMat.opacity = active ? 0.9 : lit ? 0.6 + 0.3 * Math.sin(t * 6) : 0.35;
    pt.light.intensity = active ? 0.05 : lit ? 0.02 : 0.004;
    pt.mouth.upperPivot.rotation.x = -0.22 - (active ? 0.25 + 0.05 * Math.sin(t * 12) : lit ? 0.1 + 0.06 * Math.sin(t * 4) : 0);
    pt.mouth.mat.emissiveIntensity = active ? 0.6 : lit ? 0.3 + 0.2 * Math.sin(t * 6) : 0.15;
  }
  for (const z of anim.cupids) { z.k = Math.max(0, z.k - dt * 0.8); z.mat.opacity = z.k * 0.6; }
  anim.candles.forEach((c, i) => {
    c.k = Math.max(0, c.k - dt * 1.5);
    const f = 1 + 0.15 * Math.sin(t * 23 + i * 1.7) + 0.1 * Math.sin(t * 37 + i) + c.k * 0.8;
    c.flame.scale.set(f, 2.2 * f, f); c.light.intensity = 0.015 * f;
  });

  // balls
  let fastest = 0, onRamp = false;
  for (let i = 0; i < MAX_BALLS; i++) {
    const o = S.BALL0 + i * 8, s = st[o], b = balls[i];
    const visible = s === 1 || s === 2 || s === 3 || s === 4;
    const scale = s === 3 ? st[o + 6] : 1;
    b.mesh.visible = visible && scale > 0.02; b.sh.visible = b.mesh.visible && s !== 2;
    if (!visible) continue;
    const x = st[o + 1], y = st[o + 2], z = st[o + 3], vx = st[o + 4], vy = st[o + 5];
    b.mesh.position.copy(T(x, y, z + BALL_R * scale));
    b.mesh.scale.setScalar(Math.max(scale, 0.001));
    b.sh.position.copy(T(x + 0.006, y + 0.004, 0.0008));
    const sp = Math.hypot(vx, vy);
    if (s === 1) fastest = Math.max(fastest, sp);
    if (s === 2) onRamp = true;
    if (sp > 1e-4) { axis.set(-vy, 0, -vx).normalize(); tmpQ.setFromAxisAngle(axis, sp * dt * timeScale / BALL_R); b.mesh.quaternion.premultiply(tmpQ); }
  }
  sound.frame(fastest * timeScale, onRamp);

  if (mixer) mixer.update(dt);
  dolphins.forEach(d => { d.holder.position.y = bbH + 0.13 + 0.008 * Math.sin(t * 1.6 + d.side); d.holder.rotation.z = d.side * (0.55 + 0.05 * Math.sin(t * 1.6)); });
  heartGlow.intensity = 0.5 + 0.3 * Math.sin(t * 1.3);

  { const lb = leadBall(st); if (lb) tableGroup.localToWorld(ballWorld.copy(T(lb.x, lb.y, lb.z))); }
  cast.update(dt, t, ballWorld);
  lamps.update(dt, t, st[S.MODE] !== 1);
  updatePetals(dt * Math.max(timeScale, 0.3));

  // display
  dmd.setState({
    score: sim.score(), ball: st[S.BALL], multiplier: st[S.MULT], extraBalls: st[S.EXTRA], pot: sim.pot(),
    ballSave: st[S.POST_UP] > 0,
    modes: [...(st[S.JACKPOT_LIT] ? ['crown'] : []), ...(st[S.MULTIBALL] ? ['lips'] : []), ...(st[S.LOCKED] > 0 && !st[S.MULTIBALL] ? ['lock'] : []), ...(st[S.BOOST] > 0 ? ['rose'] : [])],
  });
  dmdAcc += dt;
  if (dmdAcc > 1 / 30) { dmd.update(dmdAcc); dmdTex.needsUpdate = true; dmdAcc = 0; }

  // camera: intro, portal and cupid moments, and the display during mini games and jackpots
  let w = 0;
  if (intro) {
    intro.t += dt; sampleIntro(intro); w = 1; override.rate = 9;
    if (intro.t >= intro.secs) intro = null;
  } else {
    override.rate = 0;
    if (focus.value > 0.01) {
      dmdMesh.getWorldPosition(dmdWorld);
      override.target.copy(dmdWorld); override.pos.copy(dmdWorld).add(up);
      w = Math.max(w, focus.value * 0.85);
    }
    if (portalCam) {
      portalCam.t += dt;
      const P = sim.table.portal, k = portalCam.t;
      if (k < 1.5) {
        override.target.copy(tableGroup.localToWorld(T(P.x - 0.01, P.y + 0.01, 0.04)));
        override.pos.copy(tableGroup.localToWorld(T(P.x + 0.025, P.y - 0.18, 0.1)));
      } else {
        const f = smooth(clamp((k - 0.9) / 2, 0, 1));
        override.target.copy(tableGroup.localToWorld(T(P.x + (P.exitX - P.x) * f, P.y + (P.exitY - P.y) * f, 0.02)));
        override.pos.copy(tableGroup.localToWorld(T(P.x + (P.exitX - P.x) * f + 0.02, P.y + (P.exitY - P.y) * f - 0.25, 0.16)));
      }
      w = Math.max(w, smooth(clamp(k / 0.4, 0, 1)) * (1 - smooth(clamp((k - 2.6) / 0.6, 0, 1))));
      if (k > 3.3) portalCam = null;
    }
    if (cupid.active && cupid.zone) {
      const z = cupid.zone;
      override.target.copy(tableGroup.localToWorld(T(z.x, z.y, 0.02)));
      override.pos.copy(tableGroup.localToWorld(T(z.x - 0.15, z.y - 0.19, 0.12)));
      w = Math.max(w, smooth(clamp(cupid.secs / 0.4, 0, 1)));
    }
  }
  override.w = w;
  const waiting = st[S.MODE] === 1 && st[S.WAITING] > 0 && !mini;
  rig.update(dt, t, leadBall(st), waiting, slow.amount, st[S.PLUNGER]);
  if (params.has('eye')) {
    const e = params.get('eye').split(',').map(Number), a = params.get('at').split(',').map(Number);
    camera.position.copy(tableGroup.localToWorld(T(...e))); camera.lookAt(tableGroup.localToWorld(T(...a)));
    camera.fov = +(params.get('fov') || 35); camera.updateProjectionMatrix();
  }
  moods.dim = focus.dim;
  moods.update(dt, t, { mode: st[S.MODE], valentine: st[S.VALENTINE], multiball: st[S.MULTIBALL] > 0, boost: st[S.BOOST], locked: st[S.LOCKED], lastBall: st[S.BALL] >= st[S.BALLS] && st[S.EXTRA] === 0 });

  // HUD
  const sc = sim.score();
  if (sc !== scoreShown) { scoreShown = sc; $('score').textContent = fmt(sc); }
  const info = st[S.MODE] === 1 ? `BALL ${st[S.BALL]} OF ${st[S.BALLS]}${st[S.EXTRA] ? ` · +${st[S.EXTRA]}` : ''}${st[S.MULTIBALL] ? ' · MULTIBALL' : ''}` : st[S.MODE] === 2 ? 'GAME OVER · ENTER TO PLAY' : 'PRESS ENTER TO START';
  if (info !== lastInfo) { $('ballinfo').textContent = info; lastInfo = info; }
  const cn = intro ? 'INTRO' : rig.label(); if (cn !== lastCam) { $('camname').textContent = cn; lastCam = cn; }
  $('plunger-meter').classList.toggle('show', waiting);
  $('plunger-fill').style.height = `${st[S.PLUNGER] * 100}%`;

  composer.render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__pinball = { sim, camera, scene, rig, dmd, cast, startMini, startJackpot, handle: e => handle(e, sim.state), setInput: v => { input = v; } };
