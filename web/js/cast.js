// The cast: adult beachgoers in swimwear (Meshy bodies from Suprasurfer) standing round
// the table as little figures, in place of Graveyard Pinball's skeleton actors. Like his
// actors they watch the ball and react to the play. The bodies come with no animation, so
// the poses are made here by aiming each arm at a direction and swaying the spine.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const FILES = ['cast-freckled-bikini', 'cast-retro-beach', 'cast-swimmer-floral', 'cast-swimmer-black'];
const HEIGHT = 0.11;
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();

// Arm targets in the figure's own space: x to her left, y up, z forward. [upper arm, forearm] per side.
const POSES = {
  idle: t => ({ L: [V(0.22, -1, 0.05), V(0.12, -0.85, 0.45)], R: [V(-0.22, -1, 0.05), V(-0.12, -0.85, 0.45)], sway: 0.04, bounce: 0 }),
  cheer: t => ({ L: [V(0.5, 0.9, 0.15), V(0.15, 1, 0.1 + 0.2 * Math.sin(t * 14))], R: [V(-0.5, 0.9, 0.15), V(-0.15, 1, 0.1 + 0.2 * Math.sin(t * 14 + 1))], sway: 0.06, bounce: 0.06 }),
  wave: t => ({ L: [V(0.22, -1, 0.05), V(0.12, -0.85, 0.45)], R: [V(-0.75, 0.55, 0.2), V(-0.25 + 0.45 * Math.sin(t * 10), 1, 0.15)], sway: 0.05, bounce: 0 }),
  kiss: t => {
    const k = (t % 1.6) / 1.6, out = k > 0.55 ? (k - 0.55) / 0.45 : 0;
    return { L: [V(0.22, -1, 0.05), V(0.12, -0.85, 0.45)], R: [V(-0.15 - 0.1 * out, -0.25 + 0.35 * out, 1), V(0.55 - 0.65 * out, 0.75 - 0.6 * out, 0.4 + 0.6 * out)], sway: 0.03, bounce: 0 };
  },
  dance: t => {
    const s = Math.sin(t * 7);
    return { L: [V(0.6, 0.4 + 0.6 * s, 0.2), V(0.2, 1, 0.2)], R: [V(-0.6, 0.4 - 0.6 * s, 0.2), V(-0.2, 1, 0.2)], sway: 0.18, bounce: 0.04 };
  },
  clap: t => {
    const c = 0.25 + 0.2 * Math.sin(t * 16);
    return { L: [V(0.25, -0.55, 0.8), V(-c, 0.15, 1)], R: [V(-0.25, -0.55, 0.8), V(c, 0.15, 1)], sway: 0.03, bounce: 0.02 };
  },
  // the classic pin-up: one hand behind her head, the other on her hip
  pinup: t => ({ L: [V(0.62, -0.55, -0.15), V(-0.55, -0.25, 0.45)], R: [V(-0.55, 0.8, -0.05), V(0.65, 0.35, -0.35)], sway: 0, bounce: 0 }),
  despair: t => ({ L: [V(0.55, 0.55, 0.45), V(-0.5, 0.65, 0.2)], R: [V(-0.55, 0.55, 0.45), V(0.5, 0.65, 0.2)], sway: 0.02, bounce: 0, slump: 0.25 }),
};

/**
 * Fishnet stockings painted onto the legs in the shader: a diamond net over the skin from the
 * ankle to the upper thigh, finished with a lace band. Leg vertices are found from the skin
 * weights on the leg bones, so hands hanging beside the thighs stay bare.
 */
const NET_COLORS = [0x120608, 0x1a0a10, 0x2a0c14, 0x0c0608];
function fishnets(mesh, i) {
  const geo = mesh.geometry, bones = mesh.skeleton.bones;
  const legBone = bones.map(b => /(Up)?Leg$|Foot$|ToeBase$/.test(b.name) ? 1 : 0);
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, pos = geo.attributes.position, n = pos.count;
  const leg = new Float32Array(n);
  let y0 = Infinity, y1 = -Infinity;
  for (let v = 0; v < n; v++) {
    let w = 0; for (let k = 0; k < 4; k++) w += legBone[si.getComponent(v, k)] * sw.getComponent(v, k);
    leg[v] = w; const y = pos.getY(v); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  geo.setAttribute('legness', new THREE.BufferAttribute(leg, 1));
  const mat = mesh.material.clone();
  const col = new THREE.Color(NET_COLORS[i % NET_COLORS.length]);
  mat.onBeforeCompile = sh => {
    sh.uniforms.netY = { value: new THREE.Vector2(y0, y1) };
    sh.uniforms.netCol = { value: col };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float legness;\nvarying float vLeg;\nvarying vec3 vRest;\nvarying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeg = legness; vRest = position; vRestN = normal;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec2 netY;\nuniform vec3 netCol;\nvarying float vLeg;\nvarying vec3 vRest;\nvarying vec3 vRestN;')
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float h = (vRest.y - netY.x) / (netY.y - netY.x);
        float top = 0.40, cell = (netY.y - netY.x) * 0.008;
        float on = smoothstep(0.55, 0.85, vLeg) * step(0.004, h) * (1.0 - step(top, h));
        if (on > 0.0) {
          vec3 an = abs(normalize(vRestN));
          float side = vRest.z * an.x / max(an.x + an.z, 1e-4) + vRest.x * an.z / max(an.x + an.z, 1e-4);
          vec2 q = vec2(side + vRest.y, side - vRest.y) / cell;
          vec2 f = abs(fract(q) - 0.5);
          float thread = 1.0 - smoothstep(0.05, 0.12, min(f.x, f.y));
          float band = smoothstep(top - 0.022, top - 0.018, h);
          float sheer = 0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb, netCol, on * clamp(max(thread * 0.92, band * 0.95) + sheer, 0.0, 1.0));
        }
      }`);
  };
  mat.customProgramCacheKey = () => 'fishnet';
  mesh.material = mat;
}

export class Cast {
  constructor(parent, spots, T) {
    this.figures = [];
    this.parent = parent;
    this.T = T;
    this.tmp = { q: new THREE.Quaternion(), q2: new THREE.Quaternion(), v: new THREE.Vector3(), v2: new THREE.Vector3(), d: new THREE.Vector3(), m: new THREE.Matrix4() };
    const loader = new GLTFLoader();
    spots.forEach((spot, i) => {
      loader.load(`assets/cast/${FILES[i % FILES.length]}.glb`, g => this.add(g.scene, spot, i), undefined, () => {});
    });
  }

  add(model, spot, i) {
    const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
    const k = HEIGHT / size.y;
    const holder = new THREE.Group();
    model.scale.multiplyScalar(k);
    model.position.set(-(box.min.x + box.max.x) / 2 * k, -box.min.y * k, -(box.min.z + box.max.z) / 2 * k);
    holder.add(model);
    holder.position.copy(this.T(spot.x, spot.y, spot.h || 0));
    holder.rotation.y = spot.face || 0;
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; if (o.material) { o.material.envMapIntensity = 0.6; } if (o.isSkinnedMesh) fishnets(o, i); } });
    this.parent.add(holder);
    const bone = n => { let b = null; model.traverse(o => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
    const B = { hips: bone('Hips'), spine: bone('Spine01') || bone('Spine'), chest: bone('Spine02'), head: bone('Head'), neck: bone('neck'),
      lu: bone('LeftArm'), lf: bone('LeftForeArm'), lh: bone('LeftHand'), ru: bone('RightArm'), rf: bone('RightForeArm'), rh: bone('RightHand') };
    const bind = new Map();
    model.traverse(o => { if (o.isBone) bind.set(o, o.quaternion.clone()); });
    const hipY = B.hips ? B.hips.position.y : 0;
    this.figures.push({ holder, model, B, bind, hipY, pose: 'idle', poseUntil: 0, phase: i * 1.7, mix: null, base: spot.base || 'idle' });
  }

  /** React to the play like his actors: a pose for a few seconds, then back to watching. */
  react(pose, secs = 2.5, who = null) {
    const now = performance.now() / 1000;
    this.figures.forEach((f, i) => {
      if (who !== null && !who.includes(i)) return;
      f.pose = pose; f.poseUntil = now + secs * (0.85 + 0.3 * Math.random());
    });
  }
  setBase(pose) { for (const f of this.figures) f.base = pose; }

  aim(bone, child, dirLocal, rootQ) {
    if (!bone || !child) return;
    const { q, q2, v, v2, d } = this.tmp;
    bone.updateWorldMatrix(true, true);
    bone.getWorldPosition(v); child.getWorldPosition(v2);
    const cur = v2.sub(v).normalize();
    d.copy(dirLocal).applyQuaternion(rootQ).normalize();
    q.setFromUnitVectors(cur, d);
    bone.getWorldQuaternion(q2);
    q2.premultiply(q);
    bone.parent.getWorldQuaternion(q);
    bone.quaternion.copy(q.invert().multiply(q2));
  }

  update(dt, t, ballWorld) {
    const now = performance.now() / 1000;
    for (const f of this.figures) {
      if (now > f.poseUntil) f.pose = f.base;
      const p = POSES[f.pose](t + f.phase);
      for (const [b, q] of f.bind) b.quaternion.copy(q);
      const B = f.B, sway = Math.sin(t * 1.3 + f.phase);
      if (B.hips) { B.hips.rotation.z += sway * p.sway * 0.5; B.hips.position.y = f.hipY * (1 + Math.abs(Math.sin(t * 7 + f.phase)) * p.bounce); }
      if (B.spine) B.spine.rotation.z -= sway * p.sway * 0.4;
      if (B.chest) B.chest.rotation.x += (p.slump || 0) + 0.02 * Math.sin(t * 2.1 + f.phase);
      const rootQ = new THREE.Quaternion();
      f.model.getWorldQuaternion(rootQ);
      // the model is scaled, not rotated, inside its holder; figure space = holder space
      this.aim(B.lu, B.lf, p.L[0], rootQ); this.aim(B.lf, B.lh, p.L[1], rootQ);
      this.aim(B.ru, B.rf, p.R[0], rootQ); this.aim(B.rf, B.rh, p.R[1], rootQ);
      // eyes on the ball, a little (his head tracking)
      if (B.head && ballWorld) {
        const hp = new THREE.Vector3(); B.head.getWorldPosition(hp);
        const to = ballWorld.clone().sub(hp); to.applyQuaternion(rootQ.clone().invert());
        const yaw = THREE.MathUtils.clamp(Math.atan2(to.x, to.z), -0.9, 0.9), pitch = THREE.MathUtils.clamp(-Math.atan2(to.y, Math.hypot(to.x, to.z)), -0.5, 0.5);
        f.look = f.look || { yaw: 0, pitch: 0 };
        f.look.yaw += (yaw - f.look.yaw) * Math.min(1, dt * 5); f.look.pitch += (pitch - f.look.pitch) * Math.min(1, dt * 5);
        B.head.rotateY(f.look.yaw * 0.7); B.head.rotateX(f.look.pitch * 0.6);
      }
    }
  }
}

/**
 * A pin-up portrait for the backglass: one of the cast in a classic pin-up stance (hand behind
 * her head, hand on her hip, one knee popped) wearing her swimsuit and the fishnets, rendered
 * once into a transparent canvas the 2D artwork can paint from.
 */
export function pinupPortrait(file = 'cast-freckled-bikini', { w = 420, h = 840, mirror = false } = {}) {
  return new Promise(resolve => {
    new GLTFLoader().load(`assets/cast/${file}.glb`, gltf => {
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
      const r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15;
      r.setClearColor(0x000000, 0);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffd6c8, 0x3a0a18, 1.1));
      const key = new THREE.DirectionalLight(0xffe2d0, 2.4); key.position.set(0.3, 0.5, 0.6); scene.add(key);
      const rim = new THREE.DirectionalLight(0xff5f8a, 2.2); rim.position.set(-0.5, 0.3, -0.5); scene.add(rim);
      const cast = new Cast(scene, [], (x, y, hh) => new THREE.Vector3(x, hh, -y));
      cast.add(gltf.scene, { x: 0, y: 0, h: 0, face: mirror ? -0.35 : 0.35 }, 0);
      const f = cast.figures[0];
      f.pose = f.base = 'pinup'; f.poseUntil = Infinity;
      cast.update(0, 0, null);
      const leg = n => { let b = null; f.model.traverse(o => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
      const rootQ = new THREE.Quaternion(); f.model.getWorldQuaternion(rootQ);
      cast.aim(leg('LeftUpLeg'), leg('LeftLeg'), V(-0.22, -1, 0.42), rootQ);
      cast.aim(leg('LeftLeg'), leg('LeftFoot'), V(0.05, -1, -0.12), rootQ);
      cast.aim(leg('RightUpLeg'), leg('RightLeg'), V(-0.04, -1, 0.02), rootQ);
      if (f.B.hips) f.B.hips.rotation.z += 0.07;
      if (f.B.head) { f.B.head.rotateZ(-0.18); f.B.head.rotateY(0.25); }
      if (mirror) f.holder.scale.x = -1;
      const cam = new THREE.PerspectiveCamera(22, w / h, 0.01, 10);
      cam.position.set(0, 0.06, 0.32); cam.lookAt(0, 0.057, 0);
      r.render(scene, cam);
      resolve(canvas);
    }, undefined, () => resolve(null));
  });
}
