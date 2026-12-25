// Muckline — an original 3D downhill / dirt-jump mountain bike game.
// Plain ES modules + three.js, no build step.
import * as THREE from './lib/three.module.js';
import { openLink, cleanCode, CODE_LEN } from './net.js';

// =============================================================== helpers
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const wrap = a => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const G = 11.5;            // a little heavier than real gravity: snappier jumps
const W = 4.5;             // half width of the riding line
const COM = 0.75;          // bike/rider centre of mass height (rotation pivot)
const $ = id => document.getElementById(id);
const fmt = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(2).padStart(5, '0')}`; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Storage can be missing or throw (private mode, sandboxed frames).
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* not saved */ } },
};
const isTouch = navigator.maxTouchPoints > 0 || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

const DEFAULTS = { coins: 0, owned: ['jumper'], bike: 'jumper', color: 0, best: {}, course: 'pine', quality: isTouch ? 'low' : 'high', sound: 'on', btn: 'm', hints: 'on', runs: 0 };
let save = { ...DEFAULTS };
try { Object.assign(save, JSON.parse(store.get('muckline-save') || '{}')); } catch (e) { /* fresh */ }
const persist = () => store.set('muckline-save', JSON.stringify(save));

// =============================================================== content
const BIKES = [
  { id: 'jumper', name: 'Clay Jumper', kind: 'Dirt jumper', price: 0, wr: 0.33, pedal: 6.5, pedalMax: 9.8, drag: 1.0, flip: 6.4, spin: 7.4, tol: 0.55, impact: 12.5, pop: 4.0 },
  { id: 'trail', name: 'Ridgeline', kind: 'Trail bike', price: 400, wr: 0.36, pedal: 6.2, pedalMax: 10.5, drag: 0.8, flip: 5.5, spin: 6.3, tol: 0.66, impact: 14.5, pop: 3.7, susp: true },
  { id: 'dh', name: 'Gravity Sled', kind: 'Downhill rig', price: 1000, wr: 0.37, pedal: 5.2, pedalMax: 10.5, drag: 0.62, flip: 4.6, spin: 5.3, tol: 0.8, impact: 17.5, pop: 3.2, susp: true, dh: true },
];
const COLORS = [0xe2733b, 0x2fb3a3, 0xd8d84a, 0xd9445a, 0x4a7fe0, 0xf1ead8];
const COURSES = [
  { id: 'pine', name: 'Pine Drop', desc: 'Downhill trail: rollers, berms, drops', seed: 2.1, L: 760, grade: 0.16, amp: [22, 0.008, 9, 0.021], par: 70, gen: 'downhill' },
  { id: 'clay', name: 'Clay Pits', desc: 'Dirt jump park: doubles and tabletops', seed: 5.3, L: 470, grade: 0.07, amp: [6, 0.01, 3, 0.03], par: 52, gen: 'jumps' },
  { id: 'timber', name: 'Timber Yard', desc: 'Wooden kickers, plank stairs, deck drops', seed: 8.7, L: 600, grade: 0.11, amp: [14, 0.009, 5, 0.025], par: 62, gen: 'wood' },
];
const bikeById = id => BIKES.find(b => b.id === id) || BIKES[0];
const courseById = id => COURSES.find(c => c.id === id) || COURSES[0];

// =============================================================== course geometry
function rng(seed) {
  let a = Math.floor(seed * 99991) >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function makeCourse(cfg) {
  const { seed, L, grade } = cfg;
  const [a1, f1, a2, f2] = cfg.amp;
  const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
    const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
    const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  const fbm = (x, z) => (vnoise(x, z) * 0.57 + vnoise(x * 2, z * 2) * 0.29 + vnoise(x * 4, z * 4) * 0.14);
  const x0 = a1 * Math.sin(seed) + a2 * Math.sin(seed * 2.3);
  const pathX = z => a1 * Math.sin(z * f1 + seed) + a2 * Math.sin(z * f2 + seed * 2.3) - x0;
  const headingAt = z => Math.atan2(-(pathX(z - 1) - pathX(z)), 1);

  // ---- features along the trail (u = distance down the trail = -z)
  const R = rng(seed), feats = [];
  const span = f => ({ roller: f.len, table: f.kl + f.T + f.ll, double: f.kl + f.gap + f.ll, drop: f.lip + 8, deck: f.kl + f.T + 7, stairs: f.n * f.depth + 6, mud: f.len })[f.type];
  let u = 40;
  const put = f => { f.u = u; feats.push(f); u += span(f); };
  const rollers = (n, h) => { for (let i = 0; i < n; i++) put({ type: 'roller', len: 7, h }); };
  const double = (H, gap, wood) => put({ type: 'double', kl: 4.5, H, gap, ll: 10, wood });
  const table = (H, T, wood) => put({ type: 'table', kl: 5, H, T, ll: 9, wood });
  while (u < L - 50) {
    const r = R();
    if (cfg.gen === 'downhill') {
      if (r < 0.28) rollers(3, 0.6 + R() * 0.3);
      else if (r < 0.48) put({ type: 'drop', D: 1.0 + R() * 1.0, lip: 3 });
      else if (r < 0.7) table(1.3 + R() * 0.6, 3 + R() * 2);
      else if (r < 0.84) put({ type: 'mud', len: 14 + R() * 10 });
      else double(1.6, 3.5);
      u += 12 + R() * 14;
    } else if (cfg.gen === 'jumps') {
      if (r < 0.5) double(1.7 + R() * 0.5, 3.5 + R() * 1.0);
      else if (r < 0.8) table(1.6 + R() * 0.5, 3 + R() * 1.5);
      else rollers(2, 0.7);
      u += 7 + R() * 6;
    } else {
      if (r < 0.28) table(1.8, 4, true);
      else if (r < 0.48) put({ type: 'stairs', n: 5 + Math.floor(R() * 4), rise: 0.32, depth: 0.9 });
      else if (r < 0.68) put({ type: 'deck', kl: 6, H: 1.6, T: 5 });
      else if (r < 0.84) double(1.8, 3.6, true);
      else rollers(2, 0.7);
      u += 10 + R() * 12;
    }
  }
  const inFeature = uu => feats.some(f => uu > f.u - 4 && uu < f.u + span(f) + 4);
  const cps = [-8];
  for (let k = 1; k * 90 < L - 30; k++) { let c = k * 90; while (inFeature(c) && c < L - 20) c += 2; if (c < L - 20) cps.push(c); }

  // ---- feature evaluation (results in module-level scratch to avoid allocations)
  let Fc = 0, Fl = 0, Fw = 0, Fm = 0;
  const evalF = uu => {
    let cum = 0, loc = 0, wood = 0, mud = 0;
    for (let i = 0; i < feats.length; i++) {
      const f = feats[i], s = uu - f.u;
      if (s < 0) break;
      switch (f.type) {
        case 'roller': if (s < f.len) { const k = Math.sin(Math.PI * s / f.len); loc += f.h * k * k; } break;
        case 'table': { const e1 = f.kl, e2 = e1 + f.T, e3 = e2 + f.ll;
          if (s < e1) loc += f.H * Math.pow(s / e1, 1.5); else if (s < e2) loc += f.H; else if (s < e3) loc += f.H * (1 - smooth(e2, e3, s));
          if (f.wood && s < e3) wood = 1; } break;
        case 'double': { const e1 = f.kl, e2 = e1 + f.gap, e3 = e2 + f.ll;
          if (s < e1) loc += f.H * Math.pow(s / e1, 1.5); else if (s < e2) loc -= 0.4; else if (s < e3) loc += (s - e2 < 0.7 ? f.H : f.H * (1 - smooth(e2 + 0.7, e3, s)));
          if (f.wood && s < e3 && (s < e1 || s >= e2)) wood = 1; } break;
        case 'drop': if (s < f.lip) loc += 0.45 * (s / f.lip) ** 2; else cum -= f.D; break;
        case 'deck': { const e1 = f.kl, e2 = e1 + f.T;
          if (s < e1) loc += f.H * Math.pow(s / e1, 1.3); else if (s < e2) loc += f.H;
          if (s < e2) wood = 1; } break;
        case 'stairs': { const n = Math.min(f.n, Math.floor(s / f.depth)); cum -= n * f.rise; if (s < f.n * f.depth) wood = 1; } break;
        case 'mud': if (s < f.len) mud = Math.max(mud, smooth(0, 3, s) * smooth(f.len, f.len - 3, s)); break;
      }
    }
    Fc = cum; Fl = loc; Fw = wood; Fm = mud;
  };
  const base = uu => {
    if (uu < 0) return -uu * (grade + 0.22) + 3 * (fbm(0.3, uu * 0.006) - 0.5);
    if (uu > L) return -grade * L - grade * 0.3 * (uu - L) + 3 * (fbm(0.3, L * 0.006) - 0.5);
    return -grade * uu + 3 * (fbm(0.3, uu * 0.006) - 0.5);
  };
  const berm = (z, d) => {
    const c = pathX(z + 1) - 2 * pathX(z) + pathX(z - 1);
    const k = Math.min(Math.abs(c) * 70, 0.32);
    const dc = clamp(d, -(W + 1), W + 1);
    return Math.max(0, -dc * Math.sign(c)) * k;
  };
  let lastWood = 0, lastMud = 0;
  const height = (x, z) => {
    const uu = -z; evalF(uu);
    const d = x - pathX(z), dd = Math.abs(d);
    const lm = 1 - smooth(W - 0.4, W + 1.0, dd);
    let h = base(uu) + Fc + (Fl - Fm * 0.12) * lm + berm(z, d);
    const t = smooth(W + 0.8, W + 16, dd);
    h += t * (6 * fbm(x * 0.03, z * 0.03) + (dd - W) * 0.28);
    lastWood = Fw * lm; lastMud = Fm * lm;
    return h;
  };
  const surface = (x, z) => { height(x, z); return { wood: lastWood, mud: lastMud }; };
  return { cfg, L, feats, cps, pathX, headingAt, height, surface, vnoise, hash, span, base, evalF: uu => { evalF(uu); return { cum: Fc, loc: Fl, wood: Fw }; } };
}

// =============================================================== renderer & scene
let quality = save.quality;
const renderer = new THREE.WebGLRenderer({ antialias: !isTouch, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const SKY = 0xb9cbd2;
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 70, 260);
const camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.1, 700);
scene.add(new THREE.HemisphereLight(0xeef6ff, 0x4a3a26, 1.0));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.7);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 160 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

function applyQuality() {
  const high = quality === 'high';
  renderer.setPixelRatio(Math.min(devicePixelRatio, high ? (isTouch ? 1.5 : 2) : 1));
  const m = high ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== m) { sun.shadow.mapSize.set(m, m); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  renderer.setSize(innerWidth, innerHeight);
}
applyQuality();
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); checkRotate(); });

// =============================================================== world build
let world = null;
function disposeGroup(g) {
  g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); });
  scene.remove(g);
}
function bannerTex(text, bg, fg) {
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 96;
  const x = cv.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, 512, 96);
  x.font = '900 58px Archivo Black, Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = fg; x.fillText(text, 256, 52);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function buildWorld(cfg) {
  if (world) disposeGroup(world.group);
  const C = makeCourse(cfg), group = new THREE.Group(), high = quality === 'high';
  const u0 = -30, u1 = C.L + 45;

  // --- riding strip: fine mesh that follows the trail
  const du = 0.4, dx = 0.4, nU = Math.ceil((u1 - u0) / du) + 1, nX = Math.round(2 * (W + 3) / dx) + 1;
  const pos = new Float32Array(nU * nX * 3), col = new Float32Array(nU * nX * 3), idx = [];
  const cDirt = new THREE.Color(0x7a5230), cDirt2 = new THREE.Color(0x9b6c40), cMud = new THREE.Color(0x3a2714), cGrass = new THREE.Color(0x587a33),
    cWood = new THREE.Color(0xc0905a), cWood2 = new THREE.Color(0xa3743f), c = new THREE.Color();
  for (let i = 0; i < nU; i++) {
    const uu = u0 + i * du, z = -uu, px = C.pathX(z);
    for (let j = 0; j < nX; j++) {
      const d = -(W + 3) + j * dx, x = px + d, k = (i * nX + j) * 3;
      const h = C.height(x, z); const s = C.surface(x, z);
      pos[k] = x; pos[k + 1] = h + 0.02; pos[k + 2] = z;
      c.copy(cDirt).lerp(cDirt2, C.vnoise(x * 0.8, z * 0.8));
      if (Math.abs(Math.abs(d) - 0.9) < 0.35) c.multiplyScalar(0.86);           // worn tyre lines
      c.lerp(cGrass, smooth(W - 0.2, W + 2.4, Math.abs(d)));
      if (s.mud > 0.05) c.lerp(cMud, smooth(0.05, 0.6, s.mud));
      if (s.wood > 0.5) c.copy(Math.floor(uu / 0.33) % 2 ? cWood : cWood2).multiplyScalar(0.92 + C.vnoise(x * 3, z * 0.3) * 0.12);
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
    }
  }
  for (let i = 0; i < nU - 1; i++) for (let j = 0; j < nX - 1; j++) {
    const a = i * nX + j, b = a + 1, cc = a + nX, d = cc + 1;
    idx.push(a, cc, b, b, cc, d);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  sg.setIndex(idx); sg.computeVertexNormals();
  const strip = new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  strip.receiveShadow = true; group.add(strip);

  // --- surrounding hillside: coarse mesh
  const step = 3, wx = 260, nx = Math.round(wx / step) + 1, nz = Math.round((u1 - u0 + 60) / step) + 1;
  const hg = new THREE.PlaneGeometry(wx, (nz - 1) * step, nx - 1, nz - 1);
  hg.rotateX(-Math.PI / 2); hg.translate(0, 0, -(u0 + u1) / 2);
  const hp = hg.attributes.position, hc = new Float32Array(hp.count * 3);
  const g1 = new THREE.Color(0x4f7030), g2 = new THREE.Color(0x7a8a3c), soil = new THREE.Color(0x6b5034);
  for (let i = 0; i < hp.count; i++) {
    const x = hp.getX(i), z = hp.getZ(i), dd = Math.abs(x - C.pathX(z));
    hp.setY(i, C.height(x, z) - (dd < W + 3.5 ? 0.6 : 0));
    c.copy(g1).lerp(g2, C.vnoise(x * 0.05, z * 0.05)).lerp(soil, C.vnoise(x * 0.11 + 7, z * 0.11) > 0.72 ? 0.6 : 0);
    hc[i * 3] = c.r; hc[i * 3 + 1] = c.g; hc[i * 3 + 2] = c.b;
  }
  hg.setAttribute('color', new THREE.BufferAttribute(hc, 3)); hg.computeVertexNormals();
  const hill = new THREE.Mesh(hg, new THREE.MeshLambertMaterial({ vertexColors: true }));
  hill.receiveShadow = true; group.add(hill);

  // --- trees and rocks
  const nTrees = high ? 650 : 280;
  const trunk = new THREE.CylinderGeometry(0.22, 0.35, 3, 6); trunk.translate(0, 1.5, 0);
  const crown = new THREE.ConeGeometry(2.0, 6.5, 7); crown.translate(0, 5.6, 0);
  const trunks = new THREE.InstancedMesh(trunk, new THREE.MeshLambertMaterial({ color: 0x4a3220 }), nTrees);
  const crowns = new THREE.InstancedMesh(crown, new THREE.MeshLambertMaterial({ color: 0x2c5530 }), nTrees);
  crowns.castShadow = true;
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshLambertMaterial({ color: 0x80786a }), 140);
  rocks.castShadow = true;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  let nt = 0, nr = 0;
  for (let tries = 0; tries < 9000 && (nt < nTrees || nr < 140); tries++) {
    const uu = u0 + C.hash(tries, 1) * (u1 - u0), z = -uu;
    const side = C.hash(tries, 2) < 0.5 ? -1 : 1, d = side * (W + 4 + C.hash(tries, 3) ** 1.6 * 110);
    const x = C.pathX(z) + d, y = C.height(x, z);
    if (C.hash(tries, 4) < 0.82 && nt < nTrees) {
      const s = 0.7 + C.hash(tries, 5) * 0.8;
      m4.compose(p.set(x, y - 0.2, z), q.identity(), sc.set(s, s * (0.9 + C.hash(tries, 6) * 0.4), s));
      trunks.setMatrixAt(nt, m4); crowns.setMatrixAt(nt, m4); nt++;
    } else if (nr < 140) {
      const s = 0.4 + C.hash(tries, 7) * 1.4;
      q.setFromEuler(new THREE.Euler(C.hash(tries, 8) * 3, C.hash(tries, 9) * 3, 0));
      m4.compose(p.set(x, y, z), q, sc.set(s, s * 0.7, s)); rocks.setMatrixAt(nr++, m4);
    }
  }
  trunks.count = crowns.count = nt; rocks.count = nr;
  group.add(trunks, crowns, rocks);

  // --- trail-side marker poles and wooden supports
  const poles = [], posts = [];
  for (let uu = 0; uu < C.L; uu += 9) for (const sd of [-1, 1]) { const z = -uu, x = C.pathX(z) + sd * (W + 1.3); poles.push([x, C.height(x, z), z, (uu / 9) % 2]); }
  for (const f of C.feats) {
    if (!(f.wood || f.type === 'deck' || f.type === 'stairs')) continue;
    for (let s = 0.6; s < C.span(f) - 0.5; s += 1.4) for (const sd of [-1, 1]) {
      const uu = f.u + s, z = -uu, x = C.pathX(z) + sd * (W - 0.4);
      const e = C.evalF(uu); if (!e.wood) continue;
      const top = C.height(x, z), bottom = C.base(uu) + e.cum - 0.3 + (f.type === 'stairs' ? 0 : 0);
      if (top - bottom > 0.25) posts.push([x, bottom, z, top - bottom]);
    }
  }
  const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 5).translate(0, 0.6, 0), new THREE.MeshLambertMaterial({ color: 0xffffff }), poles.length);
  const pc = new THREE.Color();
  poles.forEach((pp, i) => { m4.makeTranslation(pp[0], pp[1], pp[2]); poleMesh.setMatrixAt(i, m4); poleMesh.setColorAt(i, pc.set(pp[3] ? 0xe2733b : 0xf1ead8)); });
  group.add(poleMesh);
  if (posts.length) {
    const postMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 1, 0.22).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ color: 0x6e4a26 }), posts.length);
    posts.forEach((pp, i) => { m4.compose(p.set(pp[0], pp[1], pp[2]), q.identity(), sc.set(1, pp[3], 1)); postMesh.setMatrixAt(i, m4); });
    postMesh.castShadow = true; group.add(postMesh);
  }

  // --- start / finish arches, checkpoint flags
  const arch = (uu, text, bg, fg) => {
    const z = -uu, x = C.pathX(z), y = C.height(x, z), g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = C.headingAt(z);
    const pm = new THREE.MeshLambertMaterial({ color: 0x2b2b2b });
    for (const sx of [-(W + 0.8), W + 0.8]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.35, 5, 0.35), pm); m.position.set(sx, 2.5, 0); m.castShadow = true; g.add(m); }
    const b = new THREE.Mesh(new THREE.BoxGeometry(2 * W + 2, 1.1, 0.15), new THREE.MeshLambertMaterial({ map: bannerTex(text, bg, fg) }));
    b.position.y = 4.6; g.add(b); group.add(g);
  };
  arch(-2, 'MUCKLINE', '#16241b', '#e2733b');
  arch(C.L, 'FINISH', '#e2733b', '#ffffff');
  const flagGeo = new THREE.PlaneGeometry(0.8, 0.5).translate(0.4, 1.6, 0);
  const flagMat = new THREE.MeshLambertMaterial({ color: 0x7fae4a, side: THREE.DoubleSide });
  for (const cu of C.cps.slice(1)) for (const sd of [-1, 1]) {
    const z = -cu, x = C.pathX(z) + sd * (W + 0.6), y = C.height(x, z);
    const f = new THREE.Mesh(flagGeo, flagMat); f.position.set(x, y, z); group.add(f);
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.1, 5).translate(0, 1.05, 0), new THREE.MeshLambertMaterial({ color: 0xf1ead8 })); st.position.copy(f.position); group.add(st);
  }

  scene.add(group);
  world = { cfg, C, group };
}

// =============================================================== bike + rider model
const UP = new THREE.Vector3(0, 1, 0), tA = new THREE.Vector3(), tB = new THREE.Vector3();
function tube(a, b, r, mat) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 8), mat); m.castShadow = true;
  placeLimb(m, a, b); return m;
}
function placeLimb(m, a, b) {
  tA.subVectors(b, a); const len = tA.length() || 0.001;
  m.position.copy(a).addScaledVector(tA, 0.5); m.scale.set(1, len, 1);
  m.quaternion.setFromUnitVectors(UP, tA.normalize());
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

function buildBike(spec, color) {
  const root = new THREE.Group();                // pivot at centre of mass
  const content = new THREE.Group(); content.position.y = -COM; root.add(content);
  const r = spec.wr;
  const paint = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.3 });
  const black = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.85 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb8b8b8, roughness: 0.3, metalness: 0.8 });
  const rearAx = V(0, r, 0.56), frontAx = V(0, r, -0.6), bb = V(0, 0.33, 0.1);
  const seat = V(0, spec.dh ? 0.88 : 0.8, 0.3), headTop = V(0, 0.96, -0.42), headBot = V(0, 0.8, -0.48);
  const tr = spec.dh ? 0.032 : 0.026;
  content.add(tube(bb, seat, tr, paint), tube(bb, headBot, tr * 1.15, paint), tube(seat, headTop, tr, paint), tube(headBot, headTop, tr * 1.2, paint));
  content.add(tube(bb, rearAx, 0.016, paint), tube(V(0, seat.y - 0.12, seat.z - 0.02), rearAx, 0.016, paint));
  if (spec.susp) { const sh = tube(V(0, 0.42, 0.02), V(0, 0.66, 0.2), 0.03, metal); content.add(sh); }
  const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.26), black); saddle.position.set(0, seat.y + 0.06, seat.z); content.add(saddle);
  const crank = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.04), metal); crank.position.copy(bb); content.add(crank);
  for (const sx of [-0.17, 0.17]) { const pd = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.09), black); pd.position.set(sx, bb.y, bb.z); content.add(pd); }

  const wheelGeo = new THREE.TorusGeometry(r - 0.035, 0.035 + (spec.dh ? 0.01 : 0), 8, 28); wheelGeo.rotateY(Math.PI / 2);
  const rimGeo = new THREE.TorusGeometry(r - 0.075, 0.012, 6, 24); rimGeo.rotateY(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8); hubGeo.rotateZ(Math.PI / 2);
  const mkWheel = () => {
    const w = new THREE.Group(); const t = new THREE.Mesh(wheelGeo, black); t.castShadow = true; w.add(t, new THREE.Mesh(rimGeo, metal), new THREE.Mesh(hubGeo, metal));
    for (let i = 0; i < 6; i++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.006, (r - 0.08) * 2, 0.006), metal); sp.rotation.x = i / 6 * Math.PI; w.add(sp); }
    return w;
  };
  const rear = mkWheel(); rear.position.copy(rearAx); content.add(rear);
  // steering assembly pivots around the head tube
  const steerPivot = new THREE.Group(); steerPivot.position.copy(headTop); content.add(steerPivot);
  const toLocal = v => v.clone().sub(headTop);
  steerPivot.add(tube(toLocal(headBot), toLocal(frontAx), spec.dh ? 0.03 : 0.022, spec.susp ? metal : paint));
  const front = mkWheel(); front.position.copy(toLocal(frontAx)); steerPivot.add(front);
  const bars = new THREE.Group(); bars.position.set(0, 0.07, 0.03); steerPivot.add(bars);
  bars.add(tube(V(0, -0.07, -0.03), V(0, 0, 0), 0.02, metal));
  const bar = tube(V(-0.36, 0, 0), V(0.36, 0, 0), 0.014, metal); bars.add(bar);
  for (const sx of [-0.33, 0.33]) { const gp = tube(V(sx - 0.05, 0, 0), V(sx + 0.05, 0, 0), 0.02, black); bars.add(gp); }

  // rider (limbs repositioned every frame)
  const rider = new THREE.Group(); content.add(rider);
  const jersey = new THREE.MeshStandardMaterial({ color: spec.dh ? 0x232a33 : 0xf1ead8, roughness: 0.8 });
  const pants = new THREE.MeshStandardMaterial({ color: 0x2b3a2f, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.6 });
  const helmetM = new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.1 });
  const L = {};
  const mk = (n, rad, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad * 0.85, 1, 8), mat); m.castShadow = true; rider.add(m); L[n] = m; };
  mk('torso', 0.14, jersey); mk('thighL', 0.075, pants); mk('thighR', 0.075, pants); mk('shinL', 0.06, pants); mk('shinR', 0.06, pants);
  mk('armL', 0.048, jersey); mk('armR', 0.048, jersey); mk('foreL', 0.042, skin); mk('foreR', 0.042, skin);
  const head = new THREE.Group(); rider.add(head);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), helmetM); helm.castShadow = true; helm.scale.set(1, 0.95, 1.12); head.add(helm);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.03, 0.12), helmetM); visor.position.set(0, 0.04, -0.14); visor.rotation.x = 0.3; head.add(visor);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.04), new THREE.MeshStandardMaterial({ color: 0x111111 })); face.position.set(0, -0.04, -0.15); head.add(face);
  for (const n of ['L', 'R']) { const sh = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.05, 0.26), black); rider.add(sh); L['shoe' + n] = sh; }
  return { root, content, rear, front, steerPivot, bars, rider, L, head, spec, r };
}

const P = { hip: V(0, 0, 0), knee: V(), foot: V(), sh: V(), shc: V(), el: V(), hand: V() };
function poseRider(bk, crouch, hands) {
  const L = bk.L, c = crouch, dy = bk.r - 0.36;
  const hip = P.hip.set(0, lerp(1.02, 0.8, c) + dy, lerp(0.24, 0.3, c));
  const shc = P.shc.set(0, lerp(1.5, 1.24, c) + dy, lerp(-0.02, -0.14, c));
  placeLimb(L.torso, hip, shc);
  bk.head.position.set(0, shc.y + 0.22, shc.z - 0.08);
  for (const [s, n] of [[-1, 'L'], [1, 'R']]) {
    const foot = P.foot.set(s * 0.17, 0.37, 0.1), knee = P.knee.set(s * lerp(0.16, 0.22, c), lerp(0.7, 0.6, c) + dy * 0.5, lerp(-0.06, -0.16, c));
    const hipS = tB.copy(hip).setX(s * 0.1);
    placeLimb(L['thigh' + n], hipS, knee); placeLimb(L['shin' + n], knee, foot);
    L['shoe' + n].position.set(foot.x, foot.y + 0.02, foot.z - 0.02);
    const sh = P.sh.set(s * 0.19, shc.y - 0.04, shc.z);
    const hand = hands ? P.hand.set(s * 0.33, 1.03 + dy, -0.38) : P.hand.set(s * 0.45, shc.y + 0.25, shc.z + 0.1);
    const el = P.el.set(s * 0.32, (sh.y + hand.y) / 2 - 0.02, (sh.z + hand.z) / 2 + 0.06);
    placeLimb(L['arm' + n], sh, el); placeLimb(L['fore' + n], el, hand);
  }
}

// =============================================================== particles
const MAXP = 700;
const pGeo = new THREE.BufferGeometry();
const pPos = new Float32Array(MAXP * 3).fill(-9999), pCol = new Float32Array(MAXP * 3), pVel = new Float32Array(MAXP * 3), pLife = new Float32Array(MAXP);
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
const points = new THREE.Points(pGeo, new THREE.PointsMaterial({ size: 0.16, vertexColors: true }));
points.frustumCulled = false; scene.add(points);
let pNext = 0;
function spawn(x, y, z, vx, vy, vz, r, g, b) {
  const i = pNext; pNext = (pNext + 1) % MAXP;
  pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z; pVel[i * 3] = vx; pVel[i * 3 + 1] = vy; pVel[i * 3 + 2] = vz;
  pCol[i * 3] = r; pCol[i * 3 + 1] = g; pCol[i * 3 + 2] = b; pLife[i] = 1.2;
}
function burst(x, y, z, n, mud) {
  for (let i = 0; i < n; i++) { const a = Math.random() * TAU, s = 1 + Math.random() * 3; spawn(x, y + 0.1, z, Math.cos(a) * s, 1 + Math.random() * 3, Math.sin(a) * s, ...(mud ? [0.25, 0.16, 0.08] : [0.6, 0.47, 0.32])); }
}
function updateParticles(dt) {
  for (let i = 0; i < MAXP; i++) {
    if (pLife[i] <= 0) continue;
    const o = i * 3; pLife[i] -= dt; pVel[o + 1] -= G * 0.8 * dt;
    pPos[o] += pVel[o] * dt; pPos[o + 1] += pVel[o + 1] * dt; pPos[o + 2] += pVel[o + 2] * dt;
    if (pLife[i] <= 0 || pPos[o + 1] < world.C.height(pPos[o], pPos[o + 2])) { pLife[i] = 0; pPos[o + 1] = -9999; }
  }
  pGeo.attributes.position.needsUpdate = true; pGeo.attributes.color.needsUpdate = true;
}

// =============================================================== audio
let AC = null, windA = null;
function audioInit() {
  if (AC) { if (AC.state !== 'running') AC.resume(); return; }
  try {
    AC = new AudioContext();
    const buf = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = AC.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = AC.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.6;
    const g = AC.createGain(); g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(AC.destination); src.start();
    windA = { f, g, buf };
  } catch (e) { AC = null; }
}
function sfx(kind, amt = 1) {
  if (!AC || save.sound !== 'on') return;
  const t = AC.currentTime, g = AC.createGain(); g.connect(AC.destination);
  if (kind === 'land' || kind === 'crash') {
    const s = AC.createBufferSource(); s.buffer = windA.buf; const f = AC.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = kind === 'crash' ? 700 : 300;
    s.connect(f); f.connect(g); g.gain.setValueAtTime(Math.min(0.5, 0.15 * amt), t); g.gain.exponentialRampToValueAtTime(0.001, t + (kind === 'crash' ? 0.6 : 0.2)); s.start(t, Math.random()); s.stop(t + 0.7);
  } else {
    const o = AC.createOscillator(); o.type = 'triangle';
    const fr = { trick: [660, 990], cp: [520, 780], coin: [880, 1320], tick: [440, 440], go: [880, 880] }[kind] || [600, 600];
    o.frequency.setValueAtTime(fr[0], t); o.frequency.linearRampToValueAtTime(fr[1], t + 0.12);
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25); o.connect(g); o.start(t); o.stop(t + 0.3);
  }
}

// =============================================================== players & input
// Each rider owns its physics state, bike model, camera and HUD. One rider = solo,
// two riders = split screen on one display, or this device plus a remote rider (r.remote)
// when two devices are linked. The local rider is always riders[0] in that case.
const KEYMAP = [
  { pedal: ['KeyW'], brake: ['KeyS'], left: ['KeyA'], right: ['KeyD'], crouch: ['Space'], whipL: ['KeyQ'], whipR: ['KeyE'], bar: ['KeyF'] },
  { pedal: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], crouch: ['ShiftRight', 'Numpad0', 'Enter'], whipL: ['Period'], whipR: ['Comma'], bar: ['Slash'] },
];
const SOLO_EXTRA = { pedal: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], crouch: [], whipL: [], whipR: [], bar: [] };
const keys = {}, bots = [{}, {}], touchState = [{}, {}];
let riders = [], layout = 'solo';

addEventListener('keydown', e => {
  if (e.target.matches && e.target.matches('input:not([type=range])')) return;     // typing a code
  if (e.repeat) return;
  keys[e.code] = true;
  if (mode === 'run') {
    if (e.code === 'KeyR' && riders[0]) respawn(riders[0]);
    if (e.code === 'Backspace' && riders[1] && !riders[1].remote) respawn(riders[1]);
  }
  if ((e.code === 'KeyP' || e.code === 'Escape') && (mode === 'run' || mode === 'paused')) togglePause();
  if (e.code === 'KeyC' && mode === 'replay') cycleCam();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Backspace', 'Slash'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// multi-touch: each finger tracked separately and may slide between buttons
const fingers = new Map();
function fingerKey(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const b = el && el.closest && el.closest('.tb'), v = b && b.closest('.view');
  return b && v ? v.dataset.p + ':' + b.dataset.k : null;
}
function refreshTouch() {
  for (const t of touchState) for (const k in t) t[k] = false;
  for (const fk of fingers.values()) if (fk) { const [p, k] = fk.split(':'); touchState[+p][k] = true; }
  document.querySelectorAll('.view .tb').forEach(b => b.classList.toggle('on', !!touchState[+b.closest('.view').dataset.p][b.dataset.k]));
}
function clearTouch() { fingers.clear(); refreshTouch(); }
$('views').addEventListener('pointerdown', e => {
  if (!e.target.closest('.touch')) return;
  fingers.set(e.pointerId, fingerKey(e)); refreshTouch(); e.preventDefault();
});
addEventListener('pointermove', e => { if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, fingerKey(e)); refreshTouch(); } });
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { if (fingers.delete(e.pointerId)) refreshTouch(); });
for (const ev of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu']) addEventListener(ev, e => e.preventDefault());
document.addEventListener('touchmove', e => { if (!e.target.closest('.side, .card')) e.preventDefault(); }, { passive: false });
addEventListener('pointerdown', () => { if (AC && AC.state !== 'running') AC.resume(); });

function readInput(r) {
  const km = KEYMAP[r.idx], solo = layout === 'solo', t = touchState[r.idx], b = bots[r.idx];
  const on = n => km[n].some(c => keys[c]) || (solo && SOLO_EXTRA[n].some(c => keys[c])) || !!b[n];
  const i = {
    pedal: on('pedal') || !!t.pedal, brake: on('brake') || !!t.brake,
    left: on('left') || !!t.left, right: on('right') || !!t.right,
    crouch: on('crouch') || !!t.crouch, whipL: on('whipL') || !!t.whip, whipR: on('whipR'),
  };
  const barNow = on('bar') || !!t.bar;
  i.barPress = barNow && !r.prevBar; r.prevBar = barNow;
  return i;
}

// ---- split-screen views (HUD + touch controls per player)
const VIEW_HTML = p => `
<div class="view" data-p="${p}">
  <div class="hud">
    <div class="hud-tl">
      <div class="chip"><span>${layout !== 'solo' ? 'P' + (p + 1) + ' time' : 'Time'}</span><b class="h-time">0:00.00</b></div>
      <div class="chip"><span>Score</span><b class="h-score">0</b></div>
      ${riders[1] && riders[1].remote ? '<div class="chip them"><span>Them</span><b class="h-them">0</b></div>' : ''}
    </div>
    <div class="progress"><i></i>${riders[1] && riders[1].remote ? '<u></u>' : ''}</div>
    <div class="h-trick"></div>
    <div class="h-pop"></div>
    <div class="h-speed"><b class="h-kmh">0</b><span>km/h</span></div>
    <div class="countdown"></div>
    <div class="toast"></div>
    <div class="hint"></div>
    <div class="wait hidden">Finished! Waiting for the other rider…</div>
  </div>
  <div class="touch${isTouch ? '' : ' hidden'}">
    <div class="tg">
      <div class="tb" data-k="left">◀<small>spin</small></div>
      <div class="tb" data-k="right">▶<small>spin</small></div>
    </div>
    <div class="tg tricks">
      <div class="tb sm" data-k="whip">WHIP</div>
      <div class="tb sm" data-k="bar">BAR</div>
    </div>
    <div class="tg">
      <div class="tb pop" data-k="crouch">POP<small>hold</small></div>
      <div class="tb brake" data-k="brake">BRAKE<small>backflip</small></div>
      <div class="tb gas" data-k="pedal">PEDAL<small>frontflip</small></div>
    </div>
  </div>
  <button class="vreset${isTouch ? '' : ' hidden'}" aria-label="Back to checkpoint">↺</button>
</div>`;
function buildViews() {
  const v = $('views');
  v.className = layout + (layout !== 'solo' ? ' split' : '');
  v.innerHTML = riders.filter(r => !r.remote).map(r => VIEW_HTML(r.idx)).join('');
  for (const r of riders) {
    if (r.remote) continue;
    const el = v.querySelector(`.view[data-p="${r.idx}"]`), q = s => el.querySelector(s);
    r.ui = { el, time: q('.h-time'), score: q('.h-score'), prog: q('.progress i'), trick: q('.h-trick'), pop: q('.h-pop'), kmh: q('.h-kmh'),
      count: q('.countdown'), toast: q('.toast'), hint: q('.hint'), wait: q('.wait'), them: q('.h-them'), themAt: q('.progress u') };
    q('.vreset').onclick = () => { if (mode === 'run' && !r.B.crashed) respawn(r); };
  }
}
function viewRect(r) {
  const w = innerWidth, h = innerHeight;
  if (riders.length < 2 || layout === 'solo') return { x: 0, y: 0, w, h };
  if (layout === 'lr') return r.idx === 0 ? { x: 0, y: 0, w: w / 2, h } : { x: w / 2, y: 0, w: w / 2, h };
  return r.idx === 0 ? { x: 0, y: 0, w, h: h / 2 } : { x: 0, y: h / 2, w, h: h / 2 };   // P1 bottom, P2 top
}

// =============================================================== rider state & physics
function makeRider(idx, bikeSpec, color) {
  const bike = buildBike(bikeSpec, COLORS[color] ?? COLORS[0]);
  scene.add(bike.root); poseRider(bike, 0, true);
  return {
    idx, spec: bikeSpec, color, bike, B: {}, cs: { rv: V(), spin: V(), bv: V(), bspin: V() },
    cpIdx: 0, score: 0, time: 0, finished: false, dnf: false, result: null,
    stats: { tricks: 0, best: '', bestPts: 0, crashes: 0, air: 0 }, frames: [], recT: 0,
    cam: new THREE.PerspectiveCamera(66, 1, 0.1, 700), camPos: V(), camLook: V(), shake: 0, prevBar: false, side: 0, remote: false,
    ui: null, toastT: 0, popT: 0, hintT: 0,
  };
}
function clearRiders() {
  for (const r of riders) { disposeGroup(r.bike.rider); disposeGroup(r.bike.root); }
  riders = [];
}
function resetRider(r, uu, v = 0, lat = 0) {
  const C = world.C, z = -uu, x = C.pathX(z) + lat;
  Object.assign(r.B, {
    x, z, y: C.height(x, z), h: C.headingAt(z), v, vy: 0, air: false, airT: 0,
    pitch: 0, yaw: 0, roll: 0, steer: 0, pv: 0, yv: 0, crouch: 0, prevCrouch: false,
    bar: 0, barT: -1, wheel: r.B.wheel || 0, flipAcc: 0, spinAcc: 0, whips: 0, whipArmed: true, bars: 0,
    crashed: false, crashT: 0, u: uu,
  });
  attachRider(r.bike);
}
function attachRider(bk) {
  if (bk.rider.parent !== bk.content) bk.content.add(bk.rider);
  bk.rider.position.set(0, 0, 0); bk.rider.quaternion.identity();
}
function crash(r, reason) {
  const B = r.B, s = r.cs;
  if (B.crashed) return;
  B.crashed = true; B.crashT = 0; B.air = false;
  r.bike.root.updateMatrixWorld(true);
  scene.attach(r.bike.rider);
  const fx = -Math.sin(B.h), fz = -Math.cos(B.h);
  s.rv.set(fx * B.v * 0.9, Math.max(B.vy, 0) + 3, fz * B.v * 0.9);
  s.spin.set((Math.random() - 0.5) * 8 - 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6);
  s.bv.set(fx * B.v * 0.6, Math.max(B.vy, 0) + 1.5, fz * B.v * 0.6);
  s.bspin.set((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 7);
  popup(r, reason, true); sfx('crash'); r.shake = 0.5;
  burst(B.x, B.y, B.z, 30, world.C.surface(B.x, B.z).mud > 0.2);
  B.flipAcc = B.spinAcc = 0; B.whips = B.bars = 0; liveTrick(r, '');
  r.stats.crashes++;
}
function respawn(r) {
  if (r.finished) return;
  resetRider(r, world.C.cps[r.cpIdx], 3, r.side);
  toast(r, 'Back to checkpoint');
}

function slopeAt(x, z, h) {
  const fx = -Math.sin(h), fz = -Math.cos(h), C = world.C;
  return (C.height(x + fx * 0.7, z + fz * 0.7) - C.height(x - fx * 0.7, z - fz * 0.7)) / 1.4;
}

function physics(r, dt, inp) {
  const C = world.C, B = r.B, spec = r.spec;
  if (B.crashed) { crashStep(r, dt); return; }
  const fx = -Math.sin(B.h), fz = -Math.cos(B.h);
  const mud = C.surface(B.x, B.z).mud;

  if (!B.air) {
    const slope = slopeAt(B.x, B.z, B.h), th = Math.atan(slope);
    let a = -G * Math.sin(th) * 0.85;
    if (inp.pedal && B.v < spec.pedalMax) a += spec.pedal * (1 - Math.max(0, B.v) / spec.pedalMax);
    if (inp.brake) a -= B.v > 0.2 ? 9 : 0;
    a -= Math.sign(B.v) * (spec.drag * (0.011 * B.v * B.v + 0.22) + mud * (1.6 + 0.05 * B.v * B.v));
    B.v += a * dt;
    if (inp.brake && B.v < 0.3 && B.v > -0.3 && Math.abs(slope) < 0.25) B.v = 0;
    if (!inp.pedal && Math.abs(B.v) < 0.08 && Math.abs(slope) < 0.03) B.v = 0;
    B.v = clamp(B.v, -2.5, 32);
    const steerIn = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
    B.steer = lerp(B.steer, steerIn, damp(7, dt));
    B.h += B.steer * 1.9 * Math.min(1, Math.abs(B.v) / 2.5) / (1 + Math.abs(B.v) * 0.05) * Math.sign(B.v || 1) * dt;
    // crouch, then release to pop (and pump on a downslope)
    if (inp.crouch) B.crouch = Math.min(1, B.crouch + dt * 3);
    else if (B.prevCrouch) {
      const power = 0.35 + 0.65 * B.crouch;
      if (slope < -0.05) { B.v += Math.min(2.2, 10 * (-slope - 0.05)) * power; toast(r, 'Pump!', 0.7); }
      B.vy = Math.max(B.vy, 0) + spec.pop * power;
      B.y += 0.02; takeOff(B, th);
      B.crouch = 0;
    } else B.crouch = Math.max(0, B.crouch - dt * 4);
    B.prevCrouch = inp.crouch;
    B.pitch = lerp(B.pitch, th, damp(16, dt));
    B.roll = lerp(B.roll, -B.steer * Math.min(1, B.v / 8) * 0.32, damp(8, dt));
    if (mud > 0.15 && B.v > 2 && Math.random() < mud * 0.9) {
      spawn(B.x - fx * 0.55, B.y + 0.25, B.z - fz * 0.55, -fx * B.v * 0.25 + (Math.random() - 0.5) * 2, 1.5 + Math.random() * 3, -fz * B.v * 0.25 + (Math.random() - 0.5) * 2, 0.24, 0.15, 0.07);
    } else if (inp.brake && B.v > 4 && Math.random() < 0.7) {
      spawn(B.x - fx * 0.55, B.y + 0.1, B.z - fz * 0.55, (Math.random() - 0.5) * 2, 0.6 + Math.random(), (Math.random() - 0.5) * 2, 0.62, 0.5, 0.36);
    }
  } else {
    airControl(r, dt, inp);
    B.v *= 1 - 0.01 * dt;
  }

  B.x += fx * B.v * dt; B.z += fz * B.v * dt;
  B.u = -B.z;
  B.wheel += B.v * dt / spec.wr;

  const g = C.height(B.x, B.z);
  if (!B.air) {
    if (g - B.y > 0.9) { crash(r, 'Cased it!'); return; }
    const pred = B.y + B.vy * dt - 0.5 * G * dt * dt;
    if (pred > g + 0.08) { B.y = pred; B.vy -= G * dt; takeOff(B, B.pitch); }
    else { B.vy = clamp((g - B.y) / dt, -25, 16); B.y = g; }
  } else {
    B.vy -= G * dt; B.y += B.vy * dt; B.airT += dt;
    if (B.y <= g) land(r, g);
  }
  if (Math.abs(B.x - C.pathX(B.z)) > W + 11) crash(r, 'Off the trail!');
}

function takeOff(B, th) {
  B.air = true; B.airT = 0; B.pitch = th; B.pv = 0; B.yv = 0;
  B.flipAcc = 0; B.spinAcc = 0; B.whips = 0; B.bars = 0; B.whipArmed = true; B.crouch = 0;
}

function airControl(r, dt, inp) {
  const B = r.B, spec = r.spec;
  const pin = (inp.brake ? 1 : 0) - (inp.pedal ? 1 : 0);          // brake = backflip, pedal = frontflip
  B.pv = lerp(B.pv, pin * spec.flip, damp(7, dt));
  B.pitch += B.pv * dt; B.flipAcc += B.pv * dt;
  if (!pin && Math.abs(B.flipAcc) < 0.6) B.pitch = lerp(B.pitch, Math.atan2(B.vy, Math.max(B.v, 3)) * 0.85, damp(1.6, dt));
  const sin = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
  B.yv = lerp(B.yv, sin * spec.spin, damp(7, dt));
  B.yaw += B.yv * dt; B.spinAcc += B.yv * dt;
  const rt = inp.whipL ? 1.05 : inp.whipR ? -1.05 : 0;
  B.roll = lerp(B.roll, rt, damp(9, dt));
  if (Math.abs(B.roll) > 0.8 && B.whipArmed) { B.whips++; B.whipArmed = false; }
  if (Math.abs(B.roll) < 0.2) B.whipArmed = true;
  if (inp.barPress && B.barT < 0) B.barT = 0;
  if (B.barT >= 0) { B.barT += dt; B.bar = TAU * smooth(0, 0.42, B.barT); if (B.barT >= 0.42) { B.bars++; B.barT = -1; B.bar = 0; } }
  B.steer = lerp(B.steer, 0, damp(5, dt));
  liveTrick(r, trickName(B, false));
}

function trickParts(B) {
  const n = Math.round(B.flipAcc / TAU), m = Math.round(Math.abs(B.spinAcc) / TAU), w = B.whips, b = B.bars;
  const parts = []; let pts = 0, types = 0;
  const times = k => ['', '', 'Double ', 'Triple ', 'Quad '][k] || `${k}× `;
  if (n) { const k = Math.abs(n); parts.push(times(k) + (k > 1 ? (n > 0 ? 'backflip' : 'frontflip') : (n > 0 ? 'Backflip' : 'Frontflip'))); pts += k * (n > 0 ? 500 : 650); types++; }
  if (m) { parts.push(String(m * 360)); pts += m * 350; types++; }
  if (w) { parts.push(w > 1 ? `Whip ×${w}` : 'Whip'); pts += w * 150; types++; }
  if (b) { parts.push(b > 1 ? `${times(b)}barspin` : 'Barspin'); pts += b * 250; types++; }
  return { parts, pts, types };
}
function trickName(B, final) {
  const { parts } = trickParts(B);
  if (final) return parts.join(' + ');
  const extra = [], fp = Math.abs(B.flipAcc % TAU), sp = Math.abs(B.spinAcc % TAU);
  if (fp > 0.6 && fp < TAU - 0.6) extra.push(`${B.flipAcc > 0 ? 'Back' : 'Front'} ${Math.round(fp / TAU * 360)}°`);
  if (sp > 0.6 && sp < TAU - 0.6) extra.push(`Spin ${Math.round(sp / TAU * 360)}°`);
  return parts.concat(extra).join(' + ');
}

function land(r, g) {
  const C = world.C, B = r.B, spec = r.spec;
  const slope = slopeAt(B.x, B.z, B.h), th = Math.atan(slope);
  const pd = wrap(B.pitch - th), yd = wrap(B.yaw), rl = Math.abs(B.roll);
  const vn = -B.vy * Math.cos(th) + B.v * Math.sin(th);
  B.y = g; B.air = false;
  if (B.airT < 0.25 && !B.bars && !B.whips && Math.abs(B.flipAcc) < 1 && Math.abs(B.spinAcc) < 1) {
    if (Math.abs(pd) > 1.3 || Math.abs(yd) > 1.1) { crash(r, 'Bad landing'); return; }
    settle(B, th, slope); return;
  }
  let reason = null;
  if (B.barT >= 0) reason = 'Landed mid-barspin!';
  else if (rl > 0.6) reason = 'Whip not tucked!';
  else if (Math.abs(yd) > 0.75) reason = 'Landed sideways!';
  else if (Math.abs(pd) > spec.tol + 0.4) reason = pd > 0 ? 'Looped out!' : 'Over the bars!';
  else if (vn > spec.impact) reason = 'Too hard!';
  if (reason) { crash(r, reason); return; }
  const sketchy = Math.abs(pd) > spec.tol;
  const { parts, pts, types } = trickParts(B);
  const air = B.airT;
  r.stats.air = Math.max(r.stats.air, air);
  const total = Math.round((pts + (air > 0.5 ? air * 60 : 0)) * Math.max(1, types) * (sketchy ? 0.5 : 1));
  if (parts.length) {
    r.stats.tricks += parts.length;
    const name = parts.join(' + ');
    if (total > r.stats.bestPts) { r.stats.bestPts = total; r.stats.best = name; }
    popup(r, `${sketchy ? 'Sketchy! ' : ''}${name}${types > 1 ? `  ×${types}` : ''}\n+${total.toLocaleString()}`);
    sfx('trick');
  } else if (air > 0.8) popup(r, `${sketchy ? 'Sketchy ' : ''}Big air\n+${total}`);
  else if (sketchy) toast(r, 'Sketchy landing', 0.7);
  r.score += total;
  if (sketchy) B.v *= 0.72; else if (th < -0.12) B.v += 0.6;
  sfx('land', Math.max(0.3, vn / 6)); r.shake = Math.min(0.35, vn * 0.025);
  burst(B.x, B.y, B.z, Math.min(24, Math.round(vn * 2)), C.surface(B.x, B.z).mud > 0.2);
  settle(B, th, slope);
  liveTrick(r, '');
}
function settle(B, th, slope) {
  B.pitch = th; B.yaw = 0; B.roll = 0; B.pv = B.yv = 0; B.bar = 0; B.barT = -1;
  B.vy = B.v * slope; B.flipAcc = B.spinAcc = 0; B.whips = B.bars = 0;
}

function crashStep(r, dt) {
  const C = world.C, B = r.B, s = r.cs, rd = r.bike.rider;
  B.crashT += dt;
  s.rv.y -= G * dt; rd.position.addScaledVector(s.rv, dt);
  const gr = C.height(rd.position.x, rd.position.z) + 0.3;
  if (rd.position.y < gr) { rd.position.y = gr; s.rv.y = Math.abs(s.rv.y) * 0.3; s.rv.x *= 0.55; s.rv.z *= 0.55; s.spin.multiplyScalar(0.6); }
  rd.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(s.spin.x * dt, s.spin.y * dt, s.spin.z * dt)));
  s.bv.y -= G * dt; B.x += s.bv.x * dt; B.y += s.bv.y * dt; B.z += s.bv.z * dt;
  const gb = C.height(B.x, B.z);
  if (B.y < gb) { B.y = gb; s.bv.y = Math.abs(s.bv.y) * 0.25; s.bv.x *= 0.6; s.bv.z *= 0.6; s.bspin.multiplyScalar(0.55); }
  B.pitch += s.bspin.x * dt; B.yaw += s.bspin.y * dt; B.roll += s.bspin.z * dt;
  B.v = 0;
  if (B.crashT > 2.0) respawn(r);
}

// =============================================================== pose (live & replay)
function currentPose(r) {
  const B = r.B, rd = r.bike.rider;
  return [B.x, B.y, B.z, B.h + B.yaw, B.pitch, B.roll, B.steer, B.bar, B.crouch, B.wheel, B.crashed ? 1 : 0,
    rd.position.x, rd.position.y, rd.position.z, rd.quaternion.x, rd.quaternion.y, rd.quaternion.z, rd.quaternion.w, B.h];
}
function applyPose(bk, p) {
  bk.root.position.set(p[0], p[1] + COM, p[2]);
  bk.root.rotation.set(p[4], p[3], p[5], 'YXZ');
  bk.steerPivot.rotation.y = p[6] * 0.45;
  bk.bars.rotation.y = p[7];
  bk.front.rotation.x = bk.rear.rotation.x = -p[9];
  if (p[10]) {
    if (bk.rider.parent !== scene) scene.add(bk.rider);
    bk.rider.position.set(p[11], p[12], p[13]); bk.rider.quaternion.set(p[14], p[15], p[16], p[17]);
  } else {
    if (bk.rider.parent !== bk.content) attachRider(bk);
    poseRider(bk, p[8], p[7] === 0);
    bk.rider.rotation.z = -p[5] * 0.55;
  }
}

// =============================================================== cameras
const tv = V();
function chaseCam(c, dt, x, y, z, h, air, snap) {    // c = { cam, camPos, camLook, shake }
  const fx = -Math.sin(h), fz = -Math.cos(h);
  tv.set(x - fx * 5.2, y + 2.3 + (air ? 0.5 : 0), z - fz * 5.2);
  tv.y = Math.max(tv.y, world.C.height(tv.x, tv.z) + 1.3);
  if (snap) c.camPos.copy(tv); else c.camPos.lerp(tv, damp(5, dt));
  c.cam.position.copy(c.camPos);
  if (c.shake > 0.01) { c.cam.position.x += (Math.random() - 0.5) * c.shake; c.cam.position.y += (Math.random() - 0.5) * c.shake; c.shake *= Math.exp(-7 * dt); }
  tv.set(x + fx * 2.6, y + 0.9, z + fz * 2.6);
  if (snap) c.camLook.copy(tv); else c.camLook.lerp(tv, damp(9, dt));
  c.cam.lookAt(c.camLook);
}
function riderCam(r, dt, snap) {
  const B = r.B;
  if (B.crashed) {
    const p = r.bike.rider.position;
    r.cam.position.lerp(tv.set(p.x + 3, p.y + 2.5, p.z + 4), damp(2, dt)); r.cam.lookAt(p);
  } else chaseCam(r, dt, B.x, B.y, B.z, B.h, B.air, snap);
  if (layout === 'tb' && r.idx === 1 && riders.length > 1) r.cam.rotateZ(Math.PI);    // top / bottom: top view upside down for the player across
}
function sunFollow(x, y, z) { sun.position.set(x + 25, y + 50, z + 15); sun.target.position.set(x, y, z); }

// =============================================================== HUD
function toast(r, msg, t = 1.4) { if (!r.ui) return; r.ui.toast.textContent = msg; r.ui.toast.style.opacity = 1; r.toastT = t; }
function popup(r, msg, bad) { if (!r.ui) return; r.ui.pop.textContent = msg; r.ui.pop.classList.toggle('bad', !!bad); r.ui.pop.style.opacity = 1; r.popT = 1.6; }
function liveTrick(r, s) { if (r.ui && r.ui.trick.textContent !== s) r.ui.trick.textContent = s; }
function hint(r, msg, t = 4) { if (save.hints !== 'on' || !r.ui) return; r.ui.hint.textContent = msg; r.ui.hint.style.opacity = 1; r.hintT = t; }
function updateHUD(r, dt) {
  const u = r.ui; if (!u) return;
  u.time.textContent = fmt(r.time);
  u.score.textContent = r.score.toLocaleString();
  u.kmh.textContent = Math.round(Math.abs(r.B.v) * 3.6);
  u.prog.style.width = clamp(r.B.u / world.C.L, 0, 1) * 100 + '%';
  const o = u.them && riders[1];
  if (o) { u.them.textContent = o.score.toLocaleString(); u.themAt.style.left = clamp(o.B.u / world.C.L, 0, 1) * 100 + '%'; }
  if (r.toastT > 0 && (r.toastT -= dt) <= 0) u.toast.style.opacity = 0;
  if (r.popT > 0 && (r.popT -= dt) <= 0) u.pop.style.opacity = 0;
  if (r.hintT > 0 && (r.hintT -= dt) <= 0) u.hint.style.opacity = 0;
}
function updateCoins() { $('coin-n').textContent = save.coins.toLocaleString(); }

// =============================================================== game modes
let mode = 'lobby', countdown = 0, lobbyAngle = 0, endTimer = -1, lastReplay = null, runPlayers = 1;
const replays = [];
const SCREENS = ['lobby', 'courses', 'versus', 'net', 'garage', 'replays', 'controls', 'settings'];
const menuCam = { cam: camera, camPos: V(), camLook: V(), shake: 0 };

function show(name) {
  for (const s of SCREENS) $('s-' + s).classList.toggle('hidden', s !== name);
  $('coins').classList.toggle('hidden', !['lobby', 'courses', 'garage', 'versus', 'net'].includes(name));
  ({ courses: renderCourses, garage: renderGarage, replays: renderReplays, settings: renderSettings, versus: renderVersus, net: renderNet })[name]?.();
  updateCoins();
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { audioInit(); show(b.dataset.go); }));

function setLobbyRider() {
  clearRiders();
  const r = makeRider(0, bikeById(save.bike), save.color);
  riders = [r]; layout = 'solo';
  resetRider(r, -14, 0);
}
function goLobby() {
  mode = 'lobby'; rp = null;
  for (const id of ['s-pause', 's-results', 'replay-bar', 'touch-top']) $(id).classList.add('hidden');
  $('views').innerHTML = ''; clearTouch();
  const cfg = courseById(save.course);
  if (!world || world.cfg !== cfg) buildWorld(cfg);
  setLobbyRider();
  show('lobby'); checkRotate();
}

function courseItems(onPick) {
  return COURSES.map(c => {
    const b = save.best[c.id];
    return `<button class="item${c.id === save.course ? ' sel' : ''}" data-c="${c.id}"><span><b>${esc(c.name)}</b><br><small>${esc(c.desc)}</small></span>
      <span class="right"><small>Best</small><b>${b ? b.score.toLocaleString() : '—'}</b><small>${b ? fmt(b.time) : ''}</small></span></button>`;
  }).join('');
}
function renderCourses() {
  $('course-list').innerHTML = courseItems();
  $('course-list').querySelectorAll('[data-c]').forEach(el => el.onclick = () => startRun(el.dataset.c, 1));
}

function statBars(b) {
  const sp = (1 / b.drag) / (1 / 0.62), tr = b.flip / 6.4, la = b.tol / 0.8;
  return `<span class="stats"><span>Speed</span><i style="--w:${Math.round(sp * 100)}%"></i><span>Tricks</span><i style="--w:${Math.round(tr * 100)}%"></i><span>Landing</span><i style="--w:${Math.round(la * 100)}%"></i></span>`;
}
function refreshLobbyBike() { if (mode === 'lobby') setLobbyRider(); }
function renderGarage() {
  $('bike-list').innerHTML = BIKES.map(b => {
    const own = save.owned.includes(b.id), sel = save.bike === b.id;
    const act = sel ? '<button disabled>Riding</button>' : own ? `<button data-ride="${b.id}">Ride this</button>` :
      `<button data-buy="${b.id}" ${save.coins < b.price ? 'disabled' : ''}>Unlock · ${b.price.toLocaleString()} coins</button>`;
    return `<div class="item${sel ? ' sel' : ''}"><span><b>${esc(b.name)}</b><br><small>${esc(b.kind)}</small></span><span class="right">${own ? 'Owned' : `<b>${b.price.toLocaleString()}</b><small>coins</small>`}</span>
      ${statBars(b)}<span class="act">${act}</span></div>`;
  }).join('');
  $('bike-list').querySelectorAll('[data-ride]').forEach(el => el.onclick = () => { save.bike = el.dataset.ride; persist(); refreshLobbyBike(); renderGarage(); });
  $('bike-list').querySelectorAll('[data-buy]').forEach(el => el.onclick = () => {
    const b = bikeById(el.dataset.buy); if (save.coins < b.price) return;
    save.coins -= b.price; save.owned.push(b.id); save.bike = b.id; persist(); sfx('coin');
    refreshLobbyBike(); renderGarage(); updateCoins();
  });
  $('swatches').innerHTML = swatchHTML(save.color);
  $('swatches').querySelectorAll('[data-col]').forEach(el => el.onclick = () => { save.color = +el.dataset.col; persist(); refreshLobbyBike(); renderGarage(); });
}
const swatchHTML = sel => COLORS.map((c, i) => `<button aria-label="Colour ${i + 1}" data-col="${i}" class="${i === sel ? 'sel' : ''}" style="background:#${c.toString(16).padStart(6, '0')}"></button>`).join('');

// ---- 2-player setup
function renderVersus() {
  if (save.layout !== 'tb') save.layout = 'lr'; save.p2bike = save.p2bike || 'jumper'; save.p2color = save.p2color ?? 1;
  document.querySelectorAll('#vs-layout button').forEach(b => { b.classList.toggle('on', b.dataset.val === save.layout); b.onclick = () => { save.layout = b.dataset.val; persist(); renderVersus(); }; });
  for (const p of [0, 1]) {
    const bk = p ? 'p2bike' : 'bike', ck = p ? 'p2color' : 'color';
    if (!save.owned.includes(save[bk])) save[bk] = 'jumper';
    $('vs-b' + p).innerHTML = BIKES.filter(b => save.owned.includes(b.id)).map(b => `<button class="${save[bk] === b.id ? 'on' : ''}" data-b="${b.id}">${esc(b.name)}</button>`).join('');
    $('vs-b' + p).querySelectorAll('[data-b]').forEach(el => el.onclick = () => { save[bk] = el.dataset.b; persist(); if (!p) refreshLobbyBike(); renderVersus(); });
    $('vs-c' + p).innerHTML = swatchHTML(save[ck]);
    $('vs-c' + p).querySelectorAll('[data-col]').forEach(el => el.onclick = () => { save[ck] = +el.dataset.col; persist(); if (!p) refreshLobbyBike(); renderVersus(); });
  }
  $('vs-courses').innerHTML = courseItems();
  $('vs-courses').querySelectorAll('[data-c]').forEach(el => el.onclick = () => startRun(el.dataset.c, 2));
}

function renderReplays() {
  $('replay-list').innerHTML = replays.length ? replays.map((r, i) =>
    `<button class="item" data-r="${i}"><span><b>${esc(r.course.name)}</b><br><small>${esc(r.label)} · ${r.when}</small></span><span class="right"><b>${r.score.toLocaleString()}</b><small>${fmt(r.time)}</small></span></button>`).join('')
    : '<p class="fine">No runs yet. Finish a run and it shows up here.</p>';
  $('replay-list').querySelectorAll('[data-r]').forEach(el => el.onclick = () => startReplay(replays[+el.dataset.r]));
}

function renderSettings() {
  document.querySelectorAll('#s-settings .seg').forEach(seg => {
    const k = seg.dataset.set;
    seg.querySelectorAll('button').forEach(b => { b.classList.toggle('on', save[k] === b.dataset.val); b.onclick = () => { save[k] = b.dataset.val; persist(); applySettings(k); renderSettings(); }; });
  });
}
function applySettings(k) {
  if (!k || k === 'btn') document.documentElement.style.setProperty('--tbu', { s: 0.8, m: 1, l: 1.2 }[save.btn] || 1);
  if (k === 'quality') { quality = save.quality; applyQuality(); buildWorld(courseById(save.course)); setLobbyRider(); }
}
$('b-wipe').onclick = () => {
  if ($('b-wipe').dataset.sure !== '1') { $('b-wipe').dataset.sure = '1'; $('b-wipe').textContent = 'Tap again to erase coins, bikes and bests'; return; }
  const keep = { quality: save.quality, sound: save.sound, btn: save.btn, hints: save.hints };
  save = { ...DEFAULTS, ...keep, owned: ['jumper'], best: {} }; persist();
  $('b-wipe').dataset.sure = ''; $('b-wipe').textContent = 'Progress reset';
  setLobbyRider(); updateCoins();
};

// ---- runs
function startRun(courseId, players, isNet = false) {
  audioInit();
  runPlayers = players; netRun = isNet; rp = null;
  save.course = courseId; persist();
  const cfg = courseById(courseId);
  if (!world || world.cfg !== cfg) buildWorld(cfg);
  clearRiders();
  riders = [makeRider(0, bikeById(save.bike), save.color)];
  if (players > 1) riders.push(makeRider(1, bikeById(save.p2bike || 'jumper'), save.p2color ?? 1));
  if (isNet) {
    const tc = net.them.c === save.color ? (net.them.c + 1) % COLORS.length : net.them.c;     // never two identical riders
    riders.push(makeRider(1, bikeById(net.them.b), tc));
    riders[1].remote = true; net.buf = []; net.k = null;
  }
  const mySide = isNet && net.role === 'guest' ? 1.4 : -1.4;
  if (riders.length > 1) { riders[0].side = mySide; riders[1].side = -mySide; }
  layout = players > 1 ? (save.layout === 'tb' || save.layout === 'ftf' ? 'tb' : 'lr') : 'solo';
  for (const s of SCREENS) $('s-' + s).classList.add('hidden');
  for (const id of ['coins', 's-pause', 's-results', 'replay-bar']) $(id).classList.add('hidden');
  $('touch-top').classList.toggle('hidden', !isTouch);
  $('touch-top').className = (isTouch ? '' : 'hidden ') + layout;
  camera.clearViewOffset();
  buildViews(); clearTouch();
  for (const r of riders) {
    resetRider(r, world.C.cps[0], 0, r.side);
    if (r.remote) continue;
    r.ui.count.textContent = isNet ? '' : '3';
    if (isNet) { r.ui.wait.textContent = 'Waiting for the other device…'; r.ui.wait.classList.remove('hidden'); }
    riderCam(r, 0, true);
  }
  mode = 'run'; countdown = 3.2; endTimer = -1;
  checkRotate();
  save.runs++; persist();
  if (save.runs <= 2 && players === 1 && !isNet) {
    const r = riders[0], k = isTouch ? ['POP', 'BRAKE', 'PEDAL', '◀ ▶'] : ['Space', 'S', 'W', 'A / D'];
    setTimeout(() => hint(r, `Hold ${k[0]} on the way up a jump, let go at the lip to pop higher.`, 5), 3500);
    setTimeout(() => hint(r, `In the air: ${k[1]} = backflip, ${k[2]} = frontflip, ${k[3]} = spin. Land lined up with the slope.`, 6), 10000);
  }
}

function finishRider(r) {
  r.finished = true;
  const cfg = world.cfg, bonus = Math.max(0, Math.round((cfg.par - r.time) * 25));
  r.result = { time: r.time, bonus, total: r.score + bonus };
  popup(r, 'FINISH!'); sfx('cp');
  if (riders.some(o => !o.finished)) { r.ui.wait.textContent = 'Finished! Waiting for the other rider…'; r.ui.wait.classList.remove('hidden'); if (endTimer < 0) endTimer = netRun ? 75 : 60; }
  else endRun();
}
function endRun() {
  endTimer = -1;
  const cfg = world.cfg;
  for (const r of riders) if (!r.finished) { r.finished = true; r.dnf = true; r.result = { time: r.time, bonus: 0, total: r.score }; }
  if (netRun) netSnapshot();
  let coins = 0;
  const mine = riders.filter(r => !r.remote);       // a linked rider's coins and bests belong to their device
  for (const r of riders) { r.coins = Math.floor(r.result.total / 120) + (r.dnf ? 0 : 15); if (!r.remote) coins += r.coins; }
  save.coins += coins;
  const top = Math.max(...mine.map(r => r.result.total));
  const prev = save.best[cfg.id], isBest = !prev || top > prev.score;
  if (isBest) { const w = mine.find(r => r.result.total === top); save.best[cfg.id] = { score: top, time: w.result.time }; }
  persist();
  const rep = {
    course: cfg, riders: riders.map(r => ({ spec: r.spec, color: r.color, frames: r.frames })),
    time: Math.max(...riders.map(r => r.time)), score: top,
    net: netRun, label: netRun ? '2 devices' : riders.length > 1 ? '2 players' : riders[0].spec.name,
    when: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
  replays.unshift(rep); if (replays.length > 6) replays.pop();
  lastReplay = rep;
  const ran = riders;
  setTimeout(() => {
    if (mode !== 'run' || riders !== ran) return;
    mode = 'results'; $('s-pause').classList.add('hidden');
    $('touch-top').classList.add('hidden');
    document.querySelectorAll('.view .touch, .view .vreset').forEach(e => e.classList.add('hidden'));
    showResults(isBest);
  }, 1300);
}
function showResults(isBest) {
  const solo = riders.length === 1;
  if (solo) {
    const r = riders[0], res = r.result;
    $('r-title').textContent = isBest ? 'New best!' : 'Run complete';
    const rows = [['Time', fmt(res.time)], ['Trick score', r.score.toLocaleString()], ['Time bonus', '+' + res.bonus.toLocaleString()],
      ['Best trick', r.stats.best || '—'], ['Wipeouts', r.stats.crashes], ['Coins earned', '+' + r.coins]];
    $('r-stats').className = '';
    $('r-stats').innerHTML = rows.map(x => `<span>${esc(x[0])}</span><b>${esc(x[1])}</b>`).join('') + `<span class="total">Total</span><b class="total">${res.total.toLocaleString()}</b>`;
  } else {
    const [a, b] = riders, ta = a.result.total, tb = b.result.total;
    $('r-title').textContent = ta === tb ? 'It’s a draw!' : netRun ? (ta > tb ? 'You win!' : 'They win!') : `Player ${ta > tb ? 1 : 2} wins!`;
    const rows = [['', ...(netRun ? ['You', 'Them'] : ['P1', 'P2'])],
      ['Time', a.dnf ? 'DNF' : fmt(a.result.time), b.dnf ? 'DNF' : fmt(b.result.time)],
      ['Tricks', a.score.toLocaleString(), b.score.toLocaleString()],
      ['Time bonus', '+' + a.result.bonus, '+' + b.result.bonus],
      ['Best trick', a.stats.best || '—', b.stats.best || '—'],
      ['Wipeouts', a.stats.crashes, b.stats.crashes],
      ['Coins', '+' + a.coins, '+' + b.coins]];
    $('r-stats').className = 'vs';
    $('r-stats').innerHTML = rows.map((x, i) => x.map((c, j) => `<${i === 0 || j === 0 ? 'span' : 'b'}>${esc(c)}</${i === 0 || j === 0 ? 'span' : 'b'}>`).join('')).join('') +
      `<span class="total">Total</span><b class="total${ta >= tb ? ' win' : ''}">${ta.toLocaleString()}</b><b class="total${tb >= ta ? ' win' : ''}">${tb.toLocaleString()}</b>`;
  }
  $('s-results').classList.remove('hidden');
  netButtons();
  sfx('coin');
}
$('b-again').onclick = () => { if (netRun && net.on) hostStart(save.course); else startRun(save.course, runPlayers); };
$('b-lobby').onclick = () => { const back = netRun && net.on; goLobby(); if (back) show('net'); };
$('b-watch').onclick = () => lastReplay && startReplay(lastReplay);

function togglePause(force) {
  if (netRun && (mode === 'run' || mode === 'paused')) {      // linked race: a menu, but the clock keeps running
    if (document.hidden) return;
    $('s-pause').classList.toggle('hidden', !(force ?? $('s-pause').classList.contains('hidden')));
    netButtons(); clearTouch(); return;
  }
  const want = force ?? mode !== 'paused';
  if (want && mode === 'run') { mode = 'paused'; $('s-pause').classList.remove('hidden'); netButtons(); clearTouch(); }
  else if (!want && mode === 'paused') { mode = 'run'; $('s-pause').classList.add('hidden'); }
}
$('b-resume').onclick = () => togglePause(false);
$('b-restart').onclick = () => startRun(save.course, runPlayers);
$('b-quit').onclick = () => { if (netRun) leaveNet(); goLobby(); };
$('t-pause').onclick = () => togglePause(true);
document.addEventListener('visibilitychange', () => { if (document.hidden) togglePause(true); });

// =============================================================== two linked devices
// Each device simulates only its own rider and shares: its bike, which run it is in,
// and a snapshot (pose, time, score, result). The host picks trails and says "go".
// Everything that arrives is checked before use.
let netRun = false;
const freshNet = () => ({ link: null, role: null, on: false, code: '', msg: '', n: 0, run: null, rd: 0, go: 0, them: { b: 'jumper', c: 1 }, buf: [], k: null });
let net = freshNet();
const num = (v, lo, hi, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
const r3 = v => Math.round(v * 1000) / 1000;

function connect(role, code) {
  audioInit(); leaveNet();
  net.role = role;
  const me = net;                                   // ignore callbacks from an older link
  const cur = f => (...a) => { if (net === me) f(...a); };
  net.msg = role === 'host' ? 'Making a game…' : 'Looking for that game…';
  net.link = openLink(role, code, {
    getState: () => ({ b: save.bike, c: save.color, run: me.run, rd: me.rd, go: me.go, k: me.k }),
    onCode: cur(c => { net.code = c; net.msg = ''; renderNet(); }),
    onJoined: cur(() => { net.on = true; net.msg = ''; sfx('cp'); renderNet(); }),
    onState: cur(onNetState),
    onLeft: cur(() => { netGone(); if (net.role === 'guest') { net = freshNet(); net.msg = 'The other device left the game.'; } renderNet(); netButtons(); }),
    onFail: cur(m => { netGone(); net = freshNet(); net.msg = m; renderNet(); netButtons(); }),
  });
  renderNet();
}
function leaveNet() { if (net.link) net.link.close(); net = freshNet(); }
function netGone() {                                // other rider vanished: finish the run alone
  Object.assign(net, { on: false, run: null, rd: 0, go: net.n, k: null, them: { b: 'jumper', c: 1 } });
  const r = riders[1];
  if (!netRun || mode !== 'run' || !r || !r.remote || r.finished) return;
  r.finished = r.dnf = true; r.result = { time: r.time, bonus: 0, total: r.score };
  r.bike.root.visible = r.bike.rider.visible = false;
  riders[0].ui.wait.classList.add('hidden');
  toast(riders[0], 'The other rider left', 3);
  if (riders[0].finished) endRun();
}
function hostStart(courseId) {
  if (!net.on || net.role !== 'host') return;
  net.n = (net.n || Math.floor(Math.random() * 1e6)) + 1;
  net.run = { n: net.n, c: courseId };
  startRun(courseId, 1, true);
}
function onNetState(s) {
  if (!s || typeof s !== 'object') return;
  net.them = { b: bikeById(s.b).id, c: Math.floor(num(s.c, 0, COLORS.length - 1)) };
  if (net.role === 'guest') {
    const run = s.run;
    if (run && Number.isInteger(run.n) && run.n !== net.n && COURSES.some(c => c.id === run.c)) {
      net.n = run.n; startRun(run.c, 1, true); net.rd = run.n;
    }
    if (net.n && s.go === net.n) net.go = net.n;
  } else if (net.run && s.rd === net.n) net.go = net.n;
  const k = s.k, r = riders[1];
  if (!k || typeof k !== 'object' || k.n !== net.n || !netRun || mode !== 'run' || !r || !r.remote) return;
  if (Array.isArray(k.p) && k.p.length === 19 && k.p.every(v => typeof v === 'number' && Math.abs(v) < 1e5)) {
    const last = net.buf[net.buf.length - 1];
    if (!last || k.t !== last.t) net.buf.push({ at: performance.now(), t: k.t, p: k.p });
    if (net.buf.length > 40) net.buf.shift();
  }
  if (r.finished) return;
  r.time = num(k.t, 0, 3600); r.score = Math.round(num(k.s, 0, 1e7));
  const f = k.f;
  if (f && typeof f === 'object') {
    const bonus = Math.round(num(f.b, 0, 1e5));
    r.finished = true; r.dnf = !!f.d; r.result = { time: r.time, bonus, total: r.score + bonus };
    r.stats.best = String(f.best || '').slice(0, 40); r.stats.crashes = Math.round(num(f.cr, 0, 999));
    if (riders[0].finished) endRun();
    else { toast(riders[0], 'They finished! 60 seconds left', 3); endTimer = 60; }
  }
}
function netSnapshot() {
  const r = riders[0], f = r.result;
  net.k = { n: net.n, p: currentPose(r).map(r3), t: r3(r.time), s: r.score, f: f ? { b: f.bonus, d: r.dnf ? 1 : 0, best: r.stats.best, cr: r.stats.crashes } : null };
}
// Draw the other rider slightly in the past, blending between the two nearest snapshots.
const ANGLES = new Set([3, 4, 5, 18]);
function remoteStep(r, dt, now) {
  const buf = net.buf, at = performance.now() - 130;
  let p = null;
  if (!buf.length) p = currentPose(r);
  else {
    let i = buf.length - 1; while (i > 0 && buf[i].at > at) i--;
    const a = buf[i], b = buf[i + 1] || a, t = b === a ? 0 : clamp((at - a.at) / Math.max(1, b.at - a.at), 0, 1);
    const jump = Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) > 8 || a.p[10] !== b.p[10];
    if (jump) p = b.p;
    else {
      const q = a.p[14] * b.p[14] + a.p[15] * b.p[15] + a.p[16] * b.p[16] + a.p[17] * b.p[17] < 0 ? -1 : 1;
      p = a.p.map((v, j) => ANGLES.has(j) ? v + wrap(b.p[j] - v) * t : j >= 14 && j <= 17 ? lerp(v, b.p[j] * q, t) : lerp(v, b.p[j], t));
      const l = Math.hypot(p[14], p[15], p[16], p[17]) || 1; for (let j = 14; j < 18; j++) p[j] /= l;
    }
    Object.assign(r.B, { x: p[0], y: p[1], z: p[2], u: -p[2] });
  }
  applyPose(r.bike, p);
  r.recT += dt;
  if (countdown <= 0 && r.recT >= 1 / 30 && r.frames.length < 30 * 60 * 6) { r.recT = 0; r.frames.push(p); }
}
function netButtons() {                             // pause and results buttons depend on who may restart
  const linked = netRun && net.on, guest = linked && net.role === 'guest';
  $('pause-title').textContent = netRun ? 'Menu' : 'Paused';
  $('pause-note').classList.toggle('hidden', !netRun);
  $('b-restart').classList.toggle('hidden', netRun);
  $('b-quit').textContent = netRun ? 'Leave the race' : 'Quit to lobby';
  $('b-again').disabled = guest; $('b-again').textContent = guest ? 'Host starts the next race' : 'Ride again';
  $('b-lobby').textContent = linked ? 'Pick a trail / bikes' : 'Lobby';
}
function renderNet() {
  const open = !!net.link, host = net.role === 'host';
  $('n-start').classList.toggle('hidden', open); $('n-room').classList.toggle('hidden', !open);
  $('n-msg').textContent = net.msg; $('n-msg').classList.toggle('hidden', !net.msg);
  $('n-codebox').classList.toggle('hidden', !(host && net.code && !net.on)); $('n-code').textContent = net.code;
  $('n-linked').classList.toggle('hidden', !net.on);
  $('n-linked').textContent = host ? 'Linked! Pick a trail to start the race on both devices.' : 'Linked! The other device picks the trail, and the race starts here by itself.';
  $('n-pick').classList.toggle('hidden', !(net.on && host));
  $('n-courses').innerHTML = courseItems();
  $('n-courses').querySelectorAll('[data-c]').forEach(el => el.onclick = () => hostStart(el.dataset.c));
  $('n-join').disabled = $('n-input').value.length !== CODE_LEN;
}
$('n-host').onclick = () => connect('host');
$('n-input').addEventListener('input', () => { $('n-input').value = cleanCode($('n-input').value); $('n-join').disabled = $('n-input').value.length !== CODE_LEN; });
$('n-form').addEventListener('submit', e => { e.preventDefault(); const c = cleanCode($('n-input').value); $('n-input').blur(); if (c.length === CODE_LEN) connect('guest', c); });
$('n-leave').onclick = () => { leaveNet(); renderNet(); };
addEventListener('pagehide', e => { if (!e.persisted) leaveNet(); });

// ---- replays (always shown full screen; every rider of the run is played back)
let rp = null;
function startReplay(rep) {
  if (!rep || !rep.riders[0].frames.length) return;
  if (!world || world.cfg !== rep.course) buildWorld(rep.course);
  clearRiders();
  riders = rep.riders.map((x, i) => makeRider(i, x.spec, x.color));
  layout = 'solo';
  for (const s of SCREENS) $('s-' + s).classList.add('hidden');
  for (const id of ['coins', 's-results', 's-pause', 'touch-top']) $(id).classList.add('hidden');
  $('views').innerHTML = '';
  $('replay-bar').classList.remove('hidden');
  camera.clearViewOffset();
  const cams = rep.riders.length > 1 ? [...(rep.net ? ['Chase you', 'Chase them'] : ['Chase P1', 'Chase P2']), 'Trackside', 'Orbit'] : ['Chase cam', 'Trackside', 'Orbit'];
  rp = { rep, t: 0, playing: true, speed: 1, cam: 0, cams, dur: Math.max(...rep.riders.map(x => x.frames.length)) / 30 };
  mode = 'replay';
  replayStep(0, true);
  syncReplayBar(); checkRotate();
}
function syncReplayBar() { $('rp-play').textContent = rp.playing ? 'Pause' : 'Play'; $('rp-speed').textContent = rp.speed === 1 ? '1×' : '¼×'; $('rp-cam').textContent = rp.cams[rp.cam]; }
function cycleCam() { rp.cam = (rp.cam + 1) % rp.cams.length; syncReplayBar(); }
$('rp-play').onclick = () => { if (rp.t >= rp.dur) rp.t = 0; rp.playing = !rp.playing; syncReplayBar(); };
$('rp-speed').onclick = () => { rp.speed = rp.speed === 1 ? 0.25 : 1; syncReplayBar(); };
$('rp-cam').onclick = cycleCam;
$('rp-exit').onclick = () => { goLobby(); show('replays'); };
$('rp-scrub').addEventListener('input', e => { rp.t = (+e.target.value / 1000) * rp.dur; });

function replayStep(dt, snap) {
  if (rp.playing) rp.t = Math.min(rp.dur, rp.t + dt * rp.speed);
  if (rp.t >= rp.dur && rp.playing) { rp.playing = false; syncReplayBar(); }
  const fr = rp.rep.riders.map((x, i) => { const f = x.frames[clamp(Math.floor(rp.t * 30), 0, x.frames.length - 1)]; applyPose(riders[i].bike, f); return f; });
  $('rp-scrub').value = Math.round(rp.t / rp.dur * 1000);
  const name = rp.cams[rp.cam], C = world.C;
  const fi = riders.length > 1 && rp.cam === 1 ? 1 : 0, f = fr[fi];
  const tx = f[10] ? f[11] : f[0], ty = f[10] ? f[12] : f[1], tz = f[10] ? f[13] : f[2];
  if (name.startsWith('Chase')) chaseCam(menuCam, dt, f[0], f[1], f[2], f[18], false, snap);
  else if (name === 'Trackside') {
    const cu = Math.ceil((-tz + 6) / 40) * 40, z = -cu, side = (cu / 40) % 2 ? 1 : -1, x = C.pathX(z) + side * (W + 6);
    camera.position.set(x, C.height(x, z) + 2.6, z); camera.lookAt(tx, ty + 0.8, tz);
  } else { const a = rp.t * 0.6; camera.position.set(tx + Math.sin(a) * 6, ty + 2.4, tz + Math.cos(a) * 6); camera.lookAt(tx, ty + 0.8, tz); }
  sunFollow(tx, ty, tz);
}

// =============================================================== main loop
function checkRotate() {
  const portrait = innerHeight > innerWidth;
  const stacked = riders.length > 1 && layout === 'tb' && (mode === 'run' || mode === 'paused');
  $('rotate').classList.toggle('hidden', !(isTouch && portrait && (mode === 'run' || mode === 'paused' || mode === 'replay') && !stacked));
}
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.033, (now - last) / 1000); last = now;
  let maxV = 0;

  if (mode === 'lobby') {
    const r = riders[0], B = r.B;
    lobbyAngle += dt * 0.25;
    if (innerWidth > 760) camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight); else camera.clearViewOffset();
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    camera.position.set(B.x + Math.sin(lobbyAngle) * 4.2, B.y + 1.7, B.z + Math.cos(lobbyAngle) * 4.2);
    camera.lookAt(B.x, B.y + 0.85, B.z);
    sunFollow(B.x, B.y, B.z);
    applyPose(r.bike, currentPose(r));
  } else if (mode === 'run') {
    const held = netRun && net.on && net.go !== net.n;          // both devices must be loaded first
    if (countdown > 0 && !held) {
      if (netRun) riders[0].ui.wait.classList.add('hidden');
      const before = Math.ceil(countdown); countdown -= dt;
      for (const r of riders) if (r.ui) r.ui.count.textContent = countdown > 0 ? Math.ceil(countdown) : '';
      if (Math.ceil(countdown) !== before) sfx(countdown > 0 ? 'tick' : 'go');
      if (countdown <= 0) for (const r of riders) toast(r, 'GO!', 0.8);
    }
    if (endTimer > 0 && (endTimer -= dt) <= 0) endRun();
    for (const r of riders) {
      if (r.remote) { remoteStep(r, dt, now); continue; }
      let inp = readInput(r);
      if (netRun && !$('s-pause').classList.contains('hidden')) inp = {};
      if (countdown > 0 || r.finished) { inp = { brake: true }; r.B.crouch = 0; }
      physics(r, dt, inp);
      if (countdown <= 0 && !r.finished) {
        r.time += dt;
        const cps = world.C.cps;
        if (!r.B.crashed && r.cpIdx + 1 < cps.length && r.B.u > cps[r.cpIdx + 1]) { r.cpIdx++; toast(r, 'Checkpoint'); sfx('cp'); }
        if (!r.B.crashed && r.B.u >= world.C.L) finishRider(r);
      }
      applyPose(r.bike, currentPose(r));
      r.recT += dt;
      if (countdown <= 0 && r.recT >= 1 / 30 && r.frames.length < 30 * 60 * 6) { r.recT = 0; r.frames.push(currentPose(r)); }
      riderCam(r, dt, false);
      updateHUD(r, dt);
      maxV = Math.max(maxV, Math.abs(r.B.v));
    }
    if (netRun) netSnapshot();
  } else if (mode === 'replay') replayStep(dt, false);
  else if (mode === 'paused' || mode === 'results') for (const r of riders) updateHUD(r, dt);

  if (windA) {
    const on = save.sound === 'on' && mode === 'run';
    windA.g.gain.setTargetAtTime(on ? Math.min(0.2, maxV * 0.012) : 0, AC.currentTime, 0.1);
    windA.f.frequency.setTargetAtTime(250 + maxV * 45, AC.currentTime, 0.1);
  }
  if (world) updateParticles(dt);
  render();
}

function render() {
  const inRun = mode === 'run' || mode === 'paused' || mode === 'results';
  if (inRun && layout !== 'solo') {
    renderer.setScissorTest(true);
    for (const r of riders) {
      const v = viewRect(r);
      renderer.setViewport(v.x, v.y, v.w, v.h); renderer.setScissor(v.x, v.y, v.w, v.h);
      r.cam.aspect = v.w / v.h; r.cam.updateProjectionMatrix();
      sunFollow(r.B.x, r.B.y, r.B.z);
      renderer.render(scene, r.cam);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
  } else {
    let cam = camera;
    if (inRun) { cam = riders[0].cam; cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); sunFollow(riders[0].B.x, riders[0].B.y, riders[0].B.z); }
    else if (mode === 'replay') { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
    renderer.render(scene, cam);
  }
}

// =============================================================== boot
applySettings();
goLobby();
$('loading').remove();
requestAnimationFrame(frame);

// hook for automated tests
window.__ml = { bots, get riders() { return riders; }, get mode() { return mode; }, get world() { return world; }, save, startRun, replays, get net() { return net; } };
