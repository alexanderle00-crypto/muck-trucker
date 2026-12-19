// Muck Trucker — an original 3D off-road mud racing game.
// Plain ES modules + three.js, no build step.
import * as THREE from './lib/three.module.js';

// ---------------------------------------------------------------- tracks
const TRACKS = [
  { name: 'Bog Hollow',  desc: 'Gentle hills, a few soggy patches', seed: 1.7, mud: 0.60, length: 1100, ramps: 3, gates: 5 },
  { name: 'Peat Ridge',  desc: 'Bigger jumps, deeper mud',         seed: 4.3, mud: 0.52, length: 1500, ramps: 5, gates: 6 },
  { name: 'Swamp Gulch', desc: 'Mud everywhere. Bring fuel.',      seed: 9.1, mud: 0.44, length: 1900, ramps: 7, gates: 8 },
];
const ROAD = 9;          // half width of the dirt track
const GRAVITY = 22;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

function makeTrack(cfg) {
  const { seed, length: L } = cfg;
  const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, z) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < 4; i++) { s += a * vnoise(x * f, z * f); f *= 2; a *= 0.5; } return s / 0.9375; };

  const pathX = z => 45 * Math.sin(z * 0.006 + seed) + 18 * Math.sin(z * 0.017 + seed * 2.3);
  const ramps = [];
  for (let i = 0; i < cfg.ramps; i++) ramps.push(-(120 + (L - 220) * (i + 0.5) / cfg.ramps));
  const rampH = z => {
    let h = 0;
    for (const zr of ramps) {
      const u = zr - z;              // distance driven past the ramp start
      if (u > 0 && u < 14) h += 3.4 * Math.pow(u / 14, 1.4);
      else if (u >= 14 && u < 21) h += 3.4 * (1 - smooth(14, 21, u));
    }
    return h;
  };
  const baseTrackH = z => 16 * fbm(pathX(z) * 0.006 + 3, z * 0.006) + 0.5 * Math.sin(z * 0.13);

  const mud = (x, z) => {
    if (z > -50 || z < -L + 10) return 0;
    const d = Math.abs(x - pathX(z));
    const near = 1 - smooth(ROAD + 1, ROAD + 9, d);
    const n = vnoise(x * 0.05 + 11, z * 0.03);
    return smooth(cfg.mud, cfg.mud + 0.1, n) * near;
  };

  const height = (x, z) => {
    const d = Math.abs(x - pathX(z));
    const road = 1 - smooth(ROAD - 1, ROAD + 2, d);
    const t = smooth(ROAD, ROAD + 30, d);
    let h = baseTrackH(z) + rampH(z) * road;
    h += t * (20 * fbm(x * 0.012, z * 0.012) + d * 0.14 - 6);
    h += 0.22 * vnoise(x * 0.4, z * 0.4);
    h -= mud(x, z) * 0.75;
    return h;
  };

  return { cfg, L, hash, vnoise, pathX, ramps, mud, height, roadMask: (x, z) => 1 - smooth(ROAD - 1, ROAD + 3, Math.abs(x - pathX(z))) };
}

// Storage can be missing or throw (private mode, sandboxed frames): never let it crash the game.
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};

// ---------------------------------------------------------------- device
// iPadOS Safari reports itself as a Mac, so detect touch by touch points.
const isTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window || matchMedia('(pointer: coarse)').matches;
if (isTouch) document.body.classList.add('touch');

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9b48f);
scene.fog = new THREE.Fog(0xc9b48f, 80, 330);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.1, 800);

scene.add(new THREE.HemisphereLight(0xfff1d6, 0x4a3520, 0.9));
const sun = new THREE.DirectionalLight(0xfff0d0, 1.6);
sun.castShadow = true;
sun.shadow.mapSize.set(isTouch ? 1024 : 2048, isTouch ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- truck model
function buildTruck() {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: 0x2f9e8f, roughness: 0.55, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x9fd3ff, roughness: 0.1, metalness: 0.6 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd24a, emissive: 0x664400, roughness: 0.4 });
  const box = (w, h, d, m, x, y, z) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); me.position.set(x, y, z); me.castShadow = true; g.add(me); return me; };

  const body = new THREE.Group(); g.add(body);
  const addB = (w, h, d, m, x, y, z) => { const me = box(w, h, d, m, x, y, z); g.remove(me); body.add(me); return me; };
  addB(2.3, 0.7, 4.4, paint, 0, 1.55, 0);               // chassis tub
  addB(2.1, 0.95, 1.8, paint, 0, 2.35, -0.25);         // cab
  addB(1.95, 0.6, 0.05, glass, 0, 2.45, -1.16);        // windscreen
  addB(2.4, 0.35, 0.4, dark, 0, 1.35, -2.25);          // front bumper
  addB(2.4, 0.35, 0.4, dark, 0, 1.35, 2.25);           // rear bumper
  addB(0.12, 0.9, 0.12, dark, -0.9, 3.0, 0.75);        // roll bar
  addB(0.12, 0.9, 0.12, dark, 0.9, 3.0, 0.75);
  addB(1.92, 0.12, 0.12, dark, 0, 3.42, 0.75);
  addB(0.35, 0.22, 0.1, yellow, -0.7, 3.42, 0.7);      // light bar
  addB(0.35, 0.22, 0.1, yellow, 0.7, 3.42, 0.7);
  addB(0.4, 0.25, 0.08, yellow, -0.8, 1.62, -2.21);    // headlights
  addB(0.4, 0.25, 0.08, yellow, 0.8, 1.62, -2.21);
  const stripe = addB(2.32, 0.18, 4.42, new THREE.MeshStandardMaterial({ color: 0xffb43b, roughness: 0.6 }), 0, 1.7, 0);

  const wheels = [];
  const tire = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.95 });
  const hub = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, metalness: 0.7, roughness: 0.3 });
  const tireGeo = new THREE.CylinderGeometry(0.85, 0.85, 0.7, 18); tireGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.72, 8); hubGeo.rotateZ(Math.PI / 2);
  const treadGeo = new THREE.BoxGeometry(0.72, 0.16, 0.22);
  for (const [x, z] of [[-1.35, -1.5], [1.35, -1.5], [-1.35, 1.5], [1.35, 1.5]]) {
    const pivot = new THREE.Group(); pivot.position.set(x, 0.85, z);
    const spin = new THREE.Group(); pivot.add(spin);
    const t = new THREE.Mesh(tireGeo, tire); t.castShadow = true; spin.add(t);
    spin.add(new THREE.Mesh(hubGeo, hub));
    for (let i = 0; i < 9; i++) { const tr = new THREE.Mesh(treadGeo, tire); const a = i / 9 * Math.PI * 2; tr.position.set(0, Math.cos(a) * 0.85, Math.sin(a) * 0.85); tr.rotation.x = -a; spin.add(tr); }
    g.add(pivot); wheels.push({ pivot, spin, front: z < 0 });
  }
  return { group: g, body, wheels, paint, stripe };
}

// ---------------------------------------------------------------- world build
let world = null;           // { group, track, gates, cans, minimap }
const truck = buildTruck();
scene.add(truck.group);

function disposeGroup(grp) {
  grp.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); });
  scene.remove(grp);
}

function buildWorld(cfg) {
  if (world) disposeGroup(world.group);
  const track = makeTrack(cfg);
  const group = new THREE.Group();
  const L = track.L, W = 380, zTop = 70, zBot = -L - 200, D = zTop - zBot;

  // terrain
  const segX = 160, segZ = Math.round(D / 2.2);
  const geo = new THREE.PlaneGeometry(W, D, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, (zTop + zBot) / 2);
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
  const grass = new THREE.Color(0x5f7d34), grass2 = new THREE.Color(0x87843f), dirt = new THREE.Color(0x9a7046), mudC = new THREE.Color(0x3d2814), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, track.height(x, z));
    c.copy(grass).lerp(grass2, track.vnoise(x * 0.03, z * 0.03));
    c.lerp(dirt, track.roadMask(x, z) * 0.95);
    c.lerp(mudC, smooth(0.05, 0.5, track.mud(x, z)));
    const jitter = 0.92 + track.vnoise(x * 0.7, z * 0.7) * 0.16;
    cols.set([c.r * jitter, c.g * jitter, c.b * jitter], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
  terrain.receiveShadow = true;
  group.add(terrain);

  // trees and rocks
  const trunkGeo = new THREE.CylinderGeometry(0.3, 0.45, 3, 6); trunkGeo.translate(0, 1.5, 0);
  const crownGeo = new THREE.ConeGeometry(2.4, 7, 7); crownGeo.translate(0, 6, 0);
  const nTrees = isTouch ? 420 : 700;
  const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshLambertMaterial({ color: 0x4a3220 }), nTrees);
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshLambertMaterial({ color: 0x2f5a2a }), nTrees);
  crowns.castShadow = true;
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const nRocks = 160;
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshLambertMaterial({ color: 0x7c7466 }), nRocks);
  rocks.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let k = 0, r = 0, tries = 0;
  while ((k < nTrees || r < nRocks) && tries++ < 20000) {
    const x = (track.hash(tries, 1) - 0.5) * W * 0.95, z = zTop - track.hash(tries, 2) * D;
    const d = Math.abs(x - track.pathX(z));
    if (d < ROAD + 10) continue;
    const y = track.height(x, z);
    if (k < nTrees && track.hash(tries, 3) > 0.2) {
      const sc = 0.7 + track.hash(tries, 4) * 0.8;
      m4.compose(p.set(x, y - 0.2, z), q.identity(), s.set(sc, sc, sc));
      trunks.setMatrixAt(k, m4); crowns.setMatrixAt(k, m4); k++;
    } else if (r < nRocks) {
      const sc = 0.6 + track.hash(tries, 5) * 1.8;
      q.setFromEuler(new THREE.Euler(track.hash(tries, 6) * 3, track.hash(tries, 7) * 3, 0));
      m4.compose(p.set(x, y, z), q, s.set(sc, sc * 0.7, sc));
      rocks.setMatrixAt(r, m4); r++;
    }
  }
  trunks.count = crowns.count = k; rocks.count = r;
  group.add(trunks, crowns, rocks);

  // gates
  const gates = [];
  const postMat = new THREE.MeshLambertMaterial({ color: 0x3b2614 });
  for (let i = 1; i <= cfg.gates; i++) {
    const z = -track.L * i / cfg.gates, x = track.pathX(z), finish = i === cfg.gates;
    const gg = new THREE.Group();
    const y = track.height(x, z);
    gg.position.set(x, 0, z);
    const ang = headingAt(track, z);
    gg.rotation.y = ang;
    const span = ROAD * 2 + 2;
    for (const sx of [-span / 2, span / 2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 9, 0.6), postMat);
      post.position.set(sx, track.height(x + Math.cos(ang) * sx, z - Math.sin(ang) * sx) + 3.5, 0);
      post.castShadow = true; gg.add(post);
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span, 1.6, 0.2), new THREE.MeshLambertMaterial({ map: bannerTexture(finish ? 'FINISH' : `GATE ${i}`, finish) }));
    banner.position.y = y + 7.2; gg.add(banner);
    group.add(gg);
    gates.push({ x, z, y, finish, mesh: gg, banner });
  }

  // fuel cans
  const cans = [];
  const canGeo = new THREE.BoxGeometry(0.9, 1.2, 0.5);
  const canMat = new THREE.MeshStandardMaterial({ color: 0xd8261b, roughness: 0.4, metalness: 0.3, emissive: 0x330000 });
  for (let z = -150; z > -track.L + 40; z -= 80) {
    const x = track.pathX(z) + (track.hash(z, 9) - 0.5) * 9;
    const can = new THREE.Mesh(canGeo, canMat); can.castShadow = true;
    can.position.set(x, track.height(x, z) + 1.3, z);
    group.add(can); cans.push({ mesh: can, taken: false });
  }

  // start line
  const startX = track.pathX(-4);
  const line = new THREE.Mesh(new THREE.PlaneGeometry(ROAD * 2, 1.5), new THREE.MeshBasicMaterial({ map: bannerTexture('', true), transparent: true, opacity: .9 }));
  line.rotation.x = -Math.PI / 2; line.position.set(startX, track.height(startX, -4) + 0.06, -4); line.rotation.z = headingAt(track, -4);
  group.add(line);

  scene.add(group);

  // minimap path
  const pts = []; for (let z = 0; z >= -track.L; z -= 10) pts.push([track.pathX(z), z]);
  world = { group, track, gates, cans, pts };
}

function headingAt(track, z) { const dx = track.pathX(z - 1) - track.pathX(z); return Math.atan2(-dx, 1); }

function bannerTexture(text, checker) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 64;
  const x = cv.getContext('2d');
  if (checker) { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111' : '#fff'; x.fillRect(i * 16, j * 16, 16, 16); } }
  else { x.fillStyle = '#ffb43b'; x.fillRect(0, 0, 512, 64); x.fillStyle = '#3b2614'; x.fillRect(0, 0, 512, 6); x.fillRect(0, 58, 512, 6); }
  if (text) { x.font = 'bold 44px Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 6; x.strokeStyle = checker ? '#000' : '#fff'; x.strokeText(text, 256, 34); x.fillStyle = checker ? '#ffd24a' : '#3b2614'; x.fillText(text, 256, 34); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------------------------------------------------------------- particles (mud + dust)
const MAXP = 900;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(MAXP * 3).fill(-9999), pCol = new Float32Array(MAXP * 3);
const pVel = new Float32Array(MAXP * 3), pLife = new Float32Array(MAXP);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const particles = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.45, vertexColors: true }));
particles.frustumCulled = false;
scene.add(particles);
let pNext = 0;
function spawn(x, y, z, vx, vy, vz, r, g, b) {
  const i = pNext; pNext = (pNext + 1) % MAXP;
  pPos.set([x, y, z], i * 3); pVel.set([vx, vy, vz], i * 3); pCol.set([r, g, b], i * 3); pLife[i] = 1.6;
}
function updateParticles(dt) {
  for (let i = 0; i < MAXP; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    const o = i * 3;
    pVel[o + 1] -= GRAVITY * 0.7 * dt;
    pPos[o] += pVel[o] * dt; pPos[o + 1] += pVel[o + 1] * dt; pPos[o + 2] += pVel[o + 2] * dt;
    if (pLife[i] <= 0 || (world && pPos[o + 1] < world.track.height(pPos[o], pPos[o + 2]) - 0.2)) { pLife[i] = 0; pPos[o + 1] = -9999; }
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}

// ---------------------------------------------------------------- input
const keys = {};
addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'KeyR' && state === 'racing') resetToCheckpoint();
  if (e.code === 'KeyM') toggleMute();
  if (e.code === 'Escape' && state !== 'menu') showMenu();
  if (e.code === 'KeyP') togglePause();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
// Multi-touch: every finger is tracked on its own, and a finger can slide
// from one button to another (e.g. from ◀ to ▶) without lifting.
const touch = {};
const fingers = new Map();
const touchBtns = [...document.querySelectorAll('.tbtn')];
function refreshTouch() {
  for (const b of touchBtns) touch[b.dataset.k] = false;
  for (const k of fingers.values()) if (k) touch[k] = true;
  for (const b of touchBtns) b.classList.toggle('on', !!touch[b.dataset.k]);
}
function fingerAt(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const b = el && el.closest && el.closest('.tbtn');
  return b ? b.dataset.k : null;
}
const touchLayer = document.getElementById('touch');
touchLayer.addEventListener('pointerdown', e => { fingers.set(e.pointerId, fingerAt(e)); refreshTouch(); e.preventDefault(); });
addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, fingerAt(e)); refreshTouch(); } });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (fingers.delete(e.pointerId)) refreshTouch(); });
function clearTouch() { fingers.clear(); refreshTouch(); }
// stop Safari zoom / callouts / scrolling
for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) addEventListener(ev, e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('.overlay')) e.preventDefault(); }, { passive: false });

// Tilt steering (hold the iPad like a steering wheel, sideways).
let tiltOn = false, tiltRaw = 0, tiltZero = 0, tiltSeen = false;
function screenAngle() { return (screen.orientation && screen.orientation.angle) ?? window.orientation ?? 0; }
addEventListener('deviceorientation', e => {
  if (e.beta == null) return;
  tiltSeen = true;
  const a = ((screenAngle() % 360) + 360) % 360;
  // In landscape the steering axis is beta; its sign flips with which way the iPad is turned.
  tiltRaw = a === 90 ? -e.beta : a === 270 ? e.beta : e.gamma;
});
async function enableTilt() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (await DeviceOrientationEvent.requestPermission() !== 'granted') return false;
    }
    return true;
  } catch (err) { return false; }
}
function setTilt(on) {
  tiltOn = on; store.set('muck-trucker-tilt', on ? '1' : '0');
  document.body.classList.toggle('tilt', on);
  $('btn-tilt').textContent = 'Steering: ' + (on ? 'Tilt iPad' : 'Buttons');
}
function tiltSteer() {
  if (!tiltOn || !tiltSeen) return null;
  const d = tiltRaw - tiltZero;
  const v = clamp(d / 22, -1, 1);
  return Math.abs(v) < 0.06 ? 0 : v;
}

function input() {
  const left = keys.KeyA || keys.ArrowLeft || touch.left, right = keys.KeyD || keys.ArrowRight || touch.right;
  let steer = (left ? 1 : 0) - (right ? 1 : 0);
  const t = tiltSteer();
  if (t !== null && !left && !right) steer = t;
  return {
    gas: keys.KeyW || keys.ArrowUp || touch.gas,
    brake: keys.KeyS || keys.ArrowDown || touch.brake,
    steer,
    hand: keys.Space || touch.hand,
  };
}

// ---------------------------------------------------------------- audio
let actx = null, eng = null, muted = false;
function initAudio() {
  if (actx) return;
  try {
    actx = new AudioContext();
    const o1 = actx.createOscillator(), o2 = actx.createOscillator(), f = actx.createBiquadFilter(), gn = actx.createGain();
    o1.type = 'sawtooth'; o2.type = 'square'; o2.detune.value = 9;
    f.type = 'lowpass'; f.frequency.value = 520; gn.gain.value = 0;
    o1.connect(f); o2.connect(f); f.connect(gn); gn.connect(actx.destination);
    o1.start(); o2.start();
    eng = { o1, o2, gn };
  } catch (e) { actx = null; }
}
function toggleMute() { muted = !muted; toast(muted ? 'MUTED' : 'SOUND ON', 0.8); $('btn-mute').textContent = 'Sound: ' + (muted ? 'Off' : 'On'); }
addEventListener('pointerdown', () => { if (actx && actx.state !== 'running') actx.resume(); });
function blip(freq, dur = 0.15) {
  if (!actx || muted) return;
  const o = actx.createOscillator(), g = actx.createGain();
  o.type = 'triangle'; o.frequency.value = freq; g.gain.setValueAtTime(0.12, actx.currentTime); g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + dur);
  o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + dur);
}

// ---------------------------------------------------------------- game state
const $ = id => document.getElementById(id);
let state = 'menu', trackIdx = 0, raceTime = 0, countdown = 0;
const car = { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0, vy: 0, air: false, steer: 0, pitch: 0, roll: 0, fuel: 100, dirt: 0, nextGate: 0, cp: null, stall: 0, wheelSpin: 0, airTime: 0 };

function bestKey(i) { return 'muck-trucker-best-' + i; }
function fmt(t) { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; }

function renderMenu() {
  const box = $('tracks'); box.innerHTML = '';
  TRACKS.forEach((t, i) => {
    const b = document.createElement('button'); b.className = 'track-btn';
    const best = store.get(bestKey(i));
    b.innerHTML = `<span>${t.name}<br><small>${t.desc}</small></span><span><small>BEST</small><br>${best ? fmt(+best) : '--'}</span>`;
    b.onclick = () => startRace(i);
    box.appendChild(b);
  });
}
function showTouchUI(on) { $('touch').classList.toggle('hidden', !(on && isTouch)); $('touch-top').classList.toggle('hidden', !(on && isTouch)); if (!on) clearTouch(); }
function showMenu() {
  state = 'menu'; renderMenu();
  $('menu').classList.remove('hidden'); $('end').classList.add('hidden'); $('pause').classList.add('hidden'); $('hud').classList.add('hidden'); showTouchUI(false);
  if (eng) eng.gn.gain.setTargetAtTime(0, actx.currentTime, 0.1);
}

function placeCar(x, z, h) {
  Object.assign(car, { x, z, h, y: world.track.height(x, z), vx: 0, vz: 0, vy: 0, air: false, steer: 0, pitch: 0, roll: 0, stall: 0 });
}
function startRace(i) {
  initAudio(); if (actx && actx.state === 'suspended') actx.resume();
  trackIdx = i;
  buildWorld(TRACKS[i]);
  const z0 = 8, x0 = world.track.pathX(z0);
  placeCar(x0, z0, headingAt(world.track, z0));
  car.fuel = 100; car.dirt = 0; car.nextGate = 0; car.cp = { x: x0, z: z0, h: car.h };
  raceTime = 0; countdown = 3.5; state = 'countdown';
  $('menu').classList.add('hidden'); $('end').classList.add('hidden'); $('pause').classList.add('hidden'); $('hud').classList.remove('hidden');
  showTouchUI(true);
  tiltZero = 0;   // level = straight; hold the iPad level-ish sideways
  snapCamera();
}
function resetToCheckpoint() {
  const cp = car.cp; placeCar(cp.x, cp.z, cp.h); raceTime += 3;
  toast('RESET +3s', 1);
}
function finish(success, reason) {
  state = 'finished';
  $('end').classList.remove('hidden'); showTouchUI(false);
  if (success) {
    const prev = +store.get(bestKey(trackIdx)) || Infinity;
    const isBest = raceTime < prev;
    if (isBest) store.set(bestKey(trackIdx), raceTime);
    $('end-title').textContent = 'FINISHED!';
    $('end-text').innerHTML = `${TRACKS[trackIdx].name}<br><b style="font-size:32px">${fmt(raceTime)}</b><br>${isBest ? '🏆 New best time!' : 'Best: ' + fmt(prev)}<br>Truck ${Math.round(car.dirt * 100)}% covered in mud`;
    blip(660, 0.2); setTimeout(() => blip(880, 0.3), 180);
  } else {
    $('end-title').textContent = 'STUCK!';
    $('end-text').textContent = reason;
    blip(180, 0.4);
  }
}
$('btn-retry').onclick = () => startRace(trackIdx);
let pausedFrom = null;
function togglePause(force) {
  const want = force ?? (state !== 'paused');
  if (want && (state === 'racing' || state === 'countdown')) {
    pausedFrom = state; state = 'paused'; $('pause').classList.remove('hidden'); showTouchUI(false);
    if (eng) eng.gn.gain.setTargetAtTime(0, actx.currentTime, 0.05);
  } else if (!want && state === 'paused') {
    state = pausedFrom; $('pause').classList.add('hidden'); showTouchUI(true);
  }
}
$('btn-pause').onclick = () => togglePause(true);
$('btn-reset').onclick = () => { if (state === 'racing') resetToCheckpoint(); };
$('btn-resume').onclick = () => togglePause(false);
$('btn-restart').onclick = () => startRace(trackIdx);
$('btn-quit').onclick = showMenu;
$('btn-mute').onclick = toggleMute;
document.addEventListener('visibilitychange', () => { if (document.hidden) togglePause(true); });
if (isTouch) {
  $('touch-opts').classList.remove('hidden');
  if (store.get('muck-trucker-tilt') === '1') setTilt(true);
  $('btn-tilt').onclick = async () => {
    if (tiltOn) return setTilt(false);
    if (await enableTilt()) { setTilt(true); toast('Tilt the iPad to steer', 1.5); }
    else toast('Tilt not allowed. Using buttons.', 1.8);
  };
}
// portrait warning on phones/tablets
function checkRotate() { $('rotate').classList.toggle('hidden', !(isTouch && innerHeight > innerWidth)); }
addEventListener('resize', checkRotate); checkRotate();
$('btn-menu').onclick = showMenu;

let toastTimer = 0;
function toast(msg, dur = 1.4) { $('toast').textContent = msg; $('toast').style.opacity = 1; toastTimer = dur; }

// ---------------------------------------------------------------- physics
const tmpC = new THREE.Color(), cleanC = new THREE.Color(0x2f9e8f), mudBodyC = new THREE.Color(0x4a3018);
function updateCar(dt) {
  const T = world.track, inp = state === 'racing' ? input() : {};
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h), rx = Math.cos(car.h), rz = -Math.sin(car.h);
  const mud = T.mud(car.x, car.z);
  const grounded = !car.air;

  let vF = car.vx * fx + car.vz * fz, vR = car.vx * rx + car.vz * rz;
  const hasFuel = car.fuel > 0;
  const off = 1 - T.roadMask(car.x, car.z);          // 1 on grass
  const maxF = lerp(lerp(34, 22, off), 17, mud);

  // steering
  const steerIn = inp.steer || 0;
  car.steer = lerp(car.steer, steerIn, 1 - Math.exp(-8 * dt));

  if (grounded) {
    const accel = lerp(17, 9, mud);
    if (inp.gas && hasFuel) vF += accel * dt * (vF < maxF ? 1 : 0);
    if (inp.brake) vF += (vF > 0.5 ? -28 : (hasFuel ? -9 : 0)) * dt;
    vF = Math.max(vF, -10);
    if (inp.hand) vF *= Math.exp(-1.6 * dt);
    // slope
    const L = 1.6;
    const hF = T.height(car.x + fx * L, car.z + fz * L), hB = T.height(car.x - fx * L, car.z - fz * L);
    vF -= GRAVITY * 0.45 * ((hF - hB) / (2 * L)) * dt;
    // rolling + mud drag
    vF -= vF * (0.18 + off * 0.35 + mud * 1.15) * dt;
    if (vF > maxF) vF = lerp(vF, maxF, 1 - Math.exp(-3 * dt));
    if (!inp.gas && !inp.brake && Math.abs(vF) < 0.3) vF = 0;
    // lateral grip — low in mud, lower with handbrake
    const grip = lerp(9, 1.6, mud) * (inp.hand ? 0.25 : 1);
    vR *= Math.exp(-grip * dt);
    // mud wobble
    if (mud > 0.3 && Math.abs(vF) > 4) car.h += (Math.random() - 0.5) * mud * 0.6 * dt * 10 * dt * 6;
    const turn = 1.7 * clamp(vF / 7, -1, 1) / (1 + Math.abs(vF) * 0.025);
    car.h += car.steer * turn * dt;
    if (inp.hand) car.h += car.steer * 0.9 * clamp(vF / 10, -1, 1) * dt;
    // fuel use
    car.fuel = Math.max(0, car.fuel - dt * (inp.gas ? 1.35 + mud * 1.4 : 0.2));
  } else {
    car.h += car.steer * 0.35 * dt;
    vF -= vF * 0.04 * dt;
  }

  const nfx = -Math.sin(car.h), nfz = -Math.cos(car.h), nrx = Math.cos(car.h), nrz = -Math.sin(car.h);
  car.vx = nfx * vF + nrx * vR; car.vz = nfz * vF + nrz * vR;
  car.x = clamp(car.x + car.vx * dt, -180, 180);
  car.z = clamp(car.z + car.vz * dt, -T.L - 190, 65);

  // vertical
  const g = T.height(car.x, car.z);
  if (car.air) {
    car.vy -= GRAVITY * dt; car.y += car.vy * dt; car.airTime += dt;
    if (car.y <= g) {
      if (car.airTime > 0.6) { toast(car.airTime > 1.2 ? 'BIG AIR!' : 'AIR TIME!', 1); blip(520, 0.12); }
      if (car.vy < -14) { vF *= 0.7; }
      car.y = g; car.air = false; car.vy = 0; car.bounce = Math.min(1, -car.vy * 0.05 + 0.4);
    }
  } else {
    const predicted = car.y + car.vy * dt - GRAVITY * dt * dt;
    if (predicted > g + 0.12 && car.vy > 0.8) { car.air = true; car.airTime = 0; car.y = predicted; car.vy -= GRAVITY * dt; }
    else { car.vy = clamp((g - car.y) / dt, -30, 14); car.y = g; }
  }

  // orientation
  let tp, tr;
  if (!car.air) {
    const L = 1.6, Wd = 1.3;
    const hF = T.height(car.x + nfx * L, car.z + nfz * L), hB = T.height(car.x - nfx * L, car.z - nfz * L);
    const hR = T.height(car.x + nrx * Wd, car.z + nrz * Wd), hL = T.height(car.x - nrx * Wd, car.z - nrz * Wd);
    tp = Math.atan2(hF - hB, 2 * L); tr = Math.atan2(hR - hL, 2 * Wd);
    car.pitch = lerp(car.pitch, tp, 1 - Math.exp(-14 * dt));
    car.roll = lerp(car.roll, tr, 1 - Math.exp(-14 * dt));
  } else {
    car.pitch = lerp(car.pitch, Math.atan2(car.vy, Math.max(Math.abs(vF), 4)) * 0.6, 1 - Math.exp(-2 * dt));
    car.roll = lerp(car.roll, 0, 1 - Math.exp(-2 * dt));
  }

  // mud spray, dirt
  if (!car.air && Math.abs(vF) > 2) {
    const amt = (mud > 0.15 ? mud * 1.3 : 0.12) * Math.abs(vF) * dt * 3.2;
    let n = Math.floor(amt) + (Math.random() < amt % 1 ? 1 : 0);
    while (n-- > 0) {
      const side = Math.random() < 0.5 ? -1.35 : 1.35;
      const px = car.x - nfx * 1.6 * Math.sign(vF) + nrx * side, pz = car.z - nfz * 1.6 * Math.sign(vF) + nrz * side;
      const back = -vF * (0.2 + Math.random() * 0.3);
      const col = mud > 0.15 ? [0.24 + Math.random() * 0.08, 0.15, 0.07] : [0.62, 0.5, 0.36];
      spawn(px, car.y + 0.5, pz, nfx * back + (Math.random() - 0.5) * 4 + nrx * side, 2 + Math.random() * 6 * (mud + 0.3), nfz * back + (Math.random() - 0.5) * 4 + nrz * side, ...col);
    }
    if (mud > 0.15) car.dirt = Math.min(1, car.dirt + mud * Math.abs(vF) * dt * 0.004);
  }
  truck.paint.color.copy(tmpC.copy(cleanC).lerp(mudBodyC, car.dirt * 0.85));

  car.wheelSpin += vF * dt / 0.85;
  return { vF, mud };
}

// ---------------------------------------------------------------- race logic
function updateRace(dt, vF) {
  const gates = world.gates;
  const gt = gates[car.nextGate];
  if (gt && car.z < gt.z && Math.abs(car.x - gt.x) < ROAD + 8 && car.z > gt.z - 25) {
    car.nextGate++;
    car.cp = { x: gt.x, z: gt.z - 3, h: headingAt(world.track, gt.z) };
    gt.banner.material.color.set(0x88ff88);
    if (gt.finish) { finish(true); return; }
    toast(`GATE ${car.nextGate}/${gates.length}  ${fmt(raceTime)}`, 1.4); blip(740);
  }
  for (const c of world.cans) {
    if (c.taken) continue;
    c.mesh.rotation.y += dt * 2;
    const dx = c.mesh.position.x - car.x, dz = c.mesh.position.z - car.z, dy = c.mesh.position.y - car.y;
    if (dx * dx + dz * dz < 16 && Math.abs(dy) < 4) { c.taken = true; c.mesh.visible = false; car.fuel = Math.min(100, car.fuel + 35); toast('+FUEL', 0.8); blip(990, 0.1); }
  }
  if (car.fuel <= 0 && Math.abs(vF) < 0.6) { car.stall += dt; if (car.stall > 2) finish(false, 'You ran out of fuel. Grab more red cans next time!'); }
  else car.stall = 0;
}

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function camTarget(out) {
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h);
  out.set(car.x - fx * 13, car.y + 6, car.z - fz * 13);
  out.y = Math.max(out.y, world.track.height(out.x, out.z) + 2);
  return out;
}
function snapCamera() { camTarget(camPos); camera.position.copy(camPos); camLook.set(car.x, car.y + 1.5, car.z); camera.lookAt(camLook); }
const tv = new THREE.Vector3();
let shake = 0;
function updateCamera(dt, vF) {
  camTarget(tv);
  camPos.lerp(tv, 1 - Math.exp(-4.5 * dt));
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.x += (Math.random() - 0.5) * shake; camera.position.y += (Math.random() - 0.5) * shake; shake *= Math.exp(-6 * dt); }
  const fx = -Math.sin(car.h), fz = -Math.cos(car.h);
  camLook.lerp(tv.set(car.x + fx * 4, car.y + 1.8, car.z + fz * 4), 1 - Math.exp(-10 * dt));
  camera.lookAt(camLook);
  camera.fov = lerp(camera.fov, 62 + Math.min(Math.abs(vF), 34) * 0.35, 1 - Math.exp(-3 * dt)); camera.updateProjectionMatrix();
  sun.position.set(car.x + 30, car.y + 60, car.z + 20); sun.target.position.set(car.x, car.y, car.z);
}

// ---------------------------------------------------------------- truck visuals
let susp = 0, suspV = 0;
function updateTruckVisual(dt, vF) {
  const g = truck.group;
  g.position.set(car.x, car.y, car.z);
  g.rotation.order = 'YXZ';
  g.rotation.set(car.pitch, car.h, car.roll);
  // springy body
  const target = car.air ? 0.15 : -Math.min(Math.abs(car.vy) * 0.01, 0.1);
  suspV += ((target - susp) * 120 - suspV * 10) * dt; susp += suspV * dt;
  truck.body.position.y = susp;
  truck.body.rotation.x = clamp(-suspV * 0.03, -0.1, 0.1);
  for (const w of truck.wheels) { w.spin.rotation.x = -car.wheelSpin; if (w.front) w.pivot.rotation.y = car.steer * 0.45; w.pivot.position.y = 0.85 + (car.air ? -0.2 : 0); }
}

// ---------------------------------------------------------------- HUD + minimap
const mm = $('minimap').getContext('2d');
function updateHUD(vF, mud) {
  $('time').textContent = fmt(raceTime);
  $('gates').textContent = `${car.nextGate}/${world.gates.length}`;
  $('fuel').style.width = car.fuel + '%';
  $('speed').textContent = Math.round(Math.abs(vF) * 3.6);
  $('mudmeter').textContent = mud > 0.4 ? 'DEEP MUD!' : mud > 0.1 ? 'MUD' : '\u00a0';
  // minimap
  const pts = world.pts, Wc = 140, Hc = 200;
  let minX = Infinity, maxX = -Infinity; for (const p of pts) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); }
  const sc = Math.min((Hc - 20) / world.track.L, (Wc - 20) / (maxX - minX + 1));
  const X = x => Wc / 2 + (x - (minX + maxX) / 2) * sc, Y = z => 10 - z * sc;
  mm.clearRect(0, 0, Wc, Hc);
  mm.strokeStyle = '#c98a3a'; mm.lineWidth = 4; mm.beginPath();
  pts.forEach((p, i) => i ? mm.lineTo(X(p[0]), Y(p[1])) : mm.moveTo(X(p[0]), Y(p[1]))); mm.stroke();
  world.gates.forEach((gt, i) => { mm.fillStyle = gt.finish ? '#fff' : i < car.nextGate ? '#6f6' : '#ffd24a'; mm.fillRect(X(gt.x) - 3, Y(gt.z) - 3, 6, 6); });
  mm.fillStyle = '#d8261b'; world.cans.forEach(c => { if (!c.taken) mm.fillRect(X(c.mesh.position.x) - 1.5, Y(c.mesh.position.z) - 1.5, 3, 3); });
  mm.fillStyle = '#2fe0c8'; mm.beginPath(); mm.arc(X(car.x), Y(car.z), 4.5, 0, Math.PI * 2); mm.fill();
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) $('toast').style.opacity = 0; }

  if (!world) { // menu backdrop before first race
    buildWorld(TRACKS[0]); const z0 = -60; placeCar(world.track.pathX(z0), z0, headingAt(world.track, z0)); snapCamera();
  }

  let vF = 0, mud = 0;
  if (state === 'paused') { renderer.render(scene, camera); return; }
  if (state === 'menu') {
    const t = now * 0.0001;
    camera.position.set(car.x + Math.sin(t) * 22, car.y + 9, car.z + Math.cos(t) * 22);
    camera.lookAt(car.x, car.y + 1.5, car.z);
    sun.position.set(car.x + 30, car.y + 60, car.z + 20); sun.target.position.set(car.x, car.y, car.z);
    updateTruckVisual(dt, 0);
  } else {
    if (state === 'countdown') {
      const before = Math.ceil(countdown);
      countdown -= dt;
      const n = Math.ceil(countdown);
      $('countdown').textContent = countdown > 0.5 ? Math.ceil(countdown - 0.5) : 'GO!';
      if (n !== before) blip(n <= 0 ? 880 : 440, 0.2);
      if (countdown <= 0) { state = 'racing'; $('countdown').textContent = ''; }
    }
    if (state === 'racing') raceTime += dt;
    if (state === 'countdown' && countdown < 0.5) $('countdown').textContent = 'GO!';
    const r = updateCar(dt); vF = r.vF; mud = r.mud;
    if (state === 'racing') updateRace(dt, vF);
    updateTruckVisual(dt, vF);
    updateCamera(dt, vF);
    updateHUD(vF, mud);
    if (car.air === false && car.lastAir && car.lastVy < -10) shake = 0.6;
    car.lastAir = car.air; car.lastVy = car.vy;
  }
  updateParticles(dt);

  if (eng && actx) {
    const inp = state === 'racing' ? input() : {};
    const sp = Math.abs(vF);
    const gearRpm = (sp % 9) / 9;
    const f = 38 + gearRpm * 55 + sp * 1.6 + (inp.gas ? 14 : 0) + (car.air && inp.gas ? 30 : 0);
    eng.o1.frequency.setTargetAtTime(f, actx.currentTime, 0.06);
    eng.o2.frequency.setTargetAtTime(f * 0.5, actx.currentTime, 0.06);
    eng.gn.gain.setTargetAtTime(muted || state === 'menu' ? 0 : 0.035 + (inp.gas ? 0.03 : 0), actx.currentTime, 0.08);
  }
  renderer.render(scene, camera);
}
renderMenu();
requestAnimationFrame(frame);

// debug hook for automated tests
window.__muck = { car, get state() { return state; }, get world() { return world; }, startRace, keys };
