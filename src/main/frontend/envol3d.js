/* Baobab Voyages – section « Envol » en 3D (Three.js).
   Source du fichier public/js/envol3d.min.js. Pour le régénérer, voir src/main/frontend/LISEZMOI.md.

   Le défilement de la page (window.BVFly.p, de 0 à 1) pilote toute la scène :
     0.00 – 0.32  assemblage : voilure, fuselage, empennage puis moteurs viennent se placer ;
     0.36 – 0.62  vue de dessus : le fuselage est coupé, la cabine montre les vraies places du prochain vol ;
     0.58 – 1.00  roulage sur la piste, rotation puis montée à travers les nuages.
   Modèle : Airbus A320 du dépôt Flightradar24/fr24-3d-models (GPL-2.0), issu du projet FlightGear. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, PMREMGenerator, Group, Box3, Vector3, Plane, Color,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, DirectionalLight, HemisphereLight,
  PlaneGeometry, SphereGeometry, Mesh, InstancedMesh, Object3D, CanvasTexture, RepeatWrapping,
  SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, DoubleSide, Sprite, SpriteMaterial, MathUtils
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const S = window.BVFly || (window.BVFly = { p: 0 });
const pin = document.getElementById('flyPin');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const seg = (p, a, b) => clamp((p - a) / (b - a), 0, 1);
const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
const light = () => document.documentElement.getAttribute('data-theme') === 'light';

/* ---------- Rendu ---------- */
let renderer;
try {
  renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
} catch (e) { throw new Error('WebGL indisponible'); }
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = SRGBColorSpace;
renderer.toneMapping = ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
renderer.localClippingEnabled = true;
const cv = renderer.domElement;
cv.className = 'fly-gl';
cv.setAttribute('aria-hidden', 'true');

const scene = new Scene();
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.9;

const camera = new PerspectiveCamera(32, 1, 0.5, 4000);

const hemi = new HemisphereLight(0xdbe8ff, 0x1a2230, 0.7);
scene.add(hemi);
const sun = new DirectionalLight(0xffffff, 2.4);
sun.position.set(22, 40, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

/* ---------- Piste : asphalte, marquages, balisage lumineux ---------- */
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); return t; }
function asphalt(dark) {
  return canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = dark ? '#23272e' : '#5d636b'; g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * (dark ? 18 : 26); d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
    g.fillStyle = 'rgba(0,0,0,.18)'; for (let i = 0; i < 40; i++) g.fillRect(w * .5 - 60 + Math.random() * 120, Math.random() * h, 6 + Math.random() * 20, 60 + Math.random() * 200);
    g.fillStyle = dark ? 'rgba(235,240,245,.82)' : 'rgba(250,250,250,.92)';
    g.fillRect(w / 2 - 5, 0, 10, h * .55);            // axe central en tirets
    g.fillRect(18, 0, 9, h); g.fillRect(w - 27, 0, 9, h);   // bords
  });
}
const RUN_W = 45, RUN_L = 900, TILE = 60;
const runTex = asphalt(true);
runTex.wrapS = runTex.wrapT = RepeatWrapping; runTex.repeat.set(1, RUN_L / TILE); runTex.colorSpace = SRGBColorSpace; runTex.anisotropy = 8;
const runFade = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#000'); gr.addColorStop(.55, '#fff'); gr.addColorStop(.92, '#fff'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
const runMat = new MeshStandardMaterial({ map: runTex, alphaMap: runFade, transparent: true, roughness: .92, metalness: 0 });
const runway = new Mesh(new PlaneGeometry(RUN_W, RUN_L), runMat);
runway.rotation.x = -Math.PI / 2; runway.position.set(0, 0, -RUN_L / 2 + 160); runway.receiveShadow = true;
scene.add(runway);
/* ombre douce sous l'avion quand il quitte la piste (sol transparent ailleurs) */
const LIGHT_GAP = 30, LIGHTS = 2 * Math.ceil(RUN_L / LIGHT_GAP);
const lamps = new InstancedMesh(new SphereGeometry(.28, 10, 8), new MeshBasicMaterial({ color: 0xfff1c9 }), LIGHTS);
scene.add(lamps);
const tmp = new Object3D();
function placeLamps(shift) {
  for (let i = 0; i < LIGHTS / 2; i++) for (let s = 0; s < 2; s++) {
    const z = 160 - i * LIGHT_GAP + (shift % LIGHT_GAP);
    tmp.position.set(s ? RUN_W / 2 + .8 : -RUN_W / 2 - .8, .25, z); tmp.scale.setScalar(z < -500 ? 0 : 1); tmp.updateMatrix();
    lamps.setMatrixAt(i * 2 + s, tmp.matrix);
  }
  lamps.instanceMatrix.needsUpdate = true;
}
placeLamps(0);

/* ---------- Nuages traversés pendant la montée ---------- */
const puff = canvasTex(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,.95)'); r.addColorStop(.45, 'rgba(255,255,255,.5)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
puff.colorSpace = SRGBColorSpace;
const clouds = [];
for (let i = 0; i < 26; i++) {
  const m = new SpriteMaterial({ map: puff, transparent: true, opacity: 0, depthWrite: false, color: 0xe9f1ff });
  const sp = new Sprite(m);
  const s = 25 + Math.random() * 45;
  sp.scale.set(s * 1.8, s, 1);
  sp.position.set((Math.random() - .5) * 220, 28 + Math.random() * 70, -40 - Math.random() * 260);
  sp.userData.o = .35 + Math.random() * .4;
  scene.add(sp); clouds.push(sp);
}

/* ---------- Avion ---------- */
const ac = new Group();            // avion complet (bouge au décollage)
const parts = { body: new Group(), wing: new Group(), tail: new Group(), engL: new Group(), engR: new Group() };
Object.values(parts).forEach(g => ac.add(g));
scene.add(ac);
const cut = new Plane(new Vector3(0, -1, 0), 50);   // coupe horizontale du fuselage (cabine)
const fans = [];

const PAINT = new MeshPhysicalMaterial({ color: 0xf3f5f8, roughness: .3, metalness: .05, clearcoat: .7, clearcoatRoughness: .12 });
const BODY_PAINT = PAINT.clone(); BODY_PAINT.clippingPlanes = [cut]; BODY_PAINT.side = DoubleSide; BODY_PAINT.clipShadows = true;
const TAIL_PAINT = new MeshPhysicalMaterial({ color: 0xff7a1a, roughness: .32, metalness: .05, clearcoat: .8, clearcoatRoughness: .1 });
const GLASS = new MeshPhysicalMaterial({ color: 0x0c1824, roughness: .06, metalness: .2, clearcoat: 1, clippingPlanes: [cut] });
const METAL = new MeshStandardMaterial({ color: 0xb4bcc6, roughness: .32, metalness: 1 });
const DARK = new MeshStandardMaterial({ color: 0x23272d, roughness: .5, metalness: .55 });
const RUBBER = new MeshStandardMaterial({ color: 0x15171a, roughness: .85, metalness: 0 });

function pickMaterial(mesh, group) {
  const o = mesh.material || {}, n = ((o.name || '') + ' ' + (mesh.name || '')).toLowerCase();
  const c = o.color ? o.color : new Color(1, 1, 1), lum = .2126 * c.r + .7152 * c.g + .0722 * c.b;
  if (n.includes('glass')) return GLASS;
  if (/blade|fanwheel|intakeinterior|cone|shroud/.test(n)) return DARK;
  if (/nozzle|exhaust|casing|alumin|grey/.test(n)) return METAL;
  if (/black|tire|tyre|wheel/.test(n) || lum < .18) return group === 'body' ? RUBBER : DARK;
  return group === 'body' ? BODY_PAINT : PAINT;
}

/* Cabine : plancher + 24 rangées de 6 sièges, couleurs = places réelles */
const ROW0 = -8.4, PITCH = .8, FLOOR = 2.05, XS = [-1.5, -1.02, -.54, .54, 1.02, 1.5];
const cabin = new Group(); parts.body.add(cabin);
const floor = new Mesh(new PlaneGeometry(3.6, 23), new MeshStandardMaterial({ color: 0x1d2a40, roughness: .95 }));
floor.rotation.x = -Math.PI / 2; floor.position.set(0, FLOOR, ROW0 + 9.5); floor.receiveShadow = true; cabin.add(floor);
const seatMat = new MeshStandardMaterial({ color: 0xffffff, roughness: .72, metalness: 0 });
const cushion = new InstancedMesh(new RoundedBoxGeometry(.44, .14, .46, 2, .05), seatMat, 24 * 6);
const back = new InstancedMesh(new RoundedBoxGeometry(.44, .72, .11, 2, .05), seatMat, 24 * 6);
cushion.castShadow = back.castShadow = true;
cabin.add(cushion, back);
const FREE = new Color(0x22c3a6), TAKEN = new Color(0xe24b66);
function seats(rows, letters, taken) {
  const set = new Set(taken || []), n = Math.min(rows * letters.length, 144);
  cushion.count = back.count = n;
  let k = 0;
  for (let r = 0; r < rows && k < n; r++) letters.forEach((l, j) => {
    if (k >= n) return;
    const z = ROW0 + r * PITCH, x = XS[j] ?? 0, col = set.has((r + 1) + l) ? TAKEN : FREE;
    tmp.position.set(x, FLOOR + .42, z); tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1); tmp.updateMatrix(); cushion.setMatrixAt(k, tmp.matrix); cushion.setColorAt(k, col);
    tmp.position.set(x, FLOOR + .8, z + .24); tmp.rotation.set(-.14, 0, 0); tmp.updateMatrix(); back.setMatrixAt(k, tmp.matrix); back.setColorAt(k, col);
    k++;
  });
  [cushion, back].forEach(m => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
}
seats(24, ['A', 'B', 'C', 'D', 'E', 'F'], []);
addEventListener('bvcabin', () => { const c = S.cabin; if (c) seats(c.rows, c.letters, c.taken); });

/* ---------- Thème clair / sombre ---------- */
function theme() {
  const l = light();
  const t = asphalt(!l); t.wrapS = t.wrapT = RepeatWrapping; t.repeat.copy(runTex.repeat); t.offset.copy(runTex.offset); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  runMat.map.dispose(); runMat.map = t; runMat.needsUpdate = true;
  renderer.toneMappingExposure = l ? 1.05 : .95;
  hemi.intensity = l ? 1.1 : .6; sun.intensity = l ? 2.8 : 2.2;
  lamps.material.color.set(l ? 0xffffff : 0xfff1c9); lamps.visible = !l;
  clouds.forEach(c => c.material.color.set(l ? 0xffffff : 0xc9d6ee));
  dirty = true;
}
addEventListener('bvtheme', theme);

/* ---------- Caméra : images clés le long du défilement ---------- */
const V = (x, y, z) => new Vector3(x, y, z);
const KEYS = [
  { p: 0, pos: V(50, 34, 56), at: V(0, 4, -2) },
  { p: .3, pos: V(38, 17, -40), at: V(0, 2.4, 0) },
  { p: .4, pos: V(0, 82, 15), at: V(0, 2, 1.5) },
  { p: .56, pos: V(0, 74, 13), at: V(0, 2, 1.5) },
  { p: .67, pos: V(34, 8, 50), at: V(0, 3, -2) },
  { p: .8, pos: V(26, 5, 50), at: V(0, 3.2, -6) },
  { p: 1, pos: V(22, 4.5, 54), at: V(0, 3.2, -6) }
];
const cPos = new Vector3(), cAt = new Vector3(), off = new Vector3();
function cameraAt(p, planePos) {
  let i = 0; while (i < KEYS.length - 2 && p > KEYS[i + 1].p) i++;
  const a = KEYS[i], b = KEYS[i + 1], t = ease(seg(p, a.p, b.p));
  cPos.lerpVectors(a.pos, b.pos, t); cAt.lerpVectors(a.at, b.at, t);
  // en montée, la caméra suit l'avion du regard
  const f = ease(seg(p, .8, 1)); cAt.lerp(off.copy(planePos).add(V(0, 2.5, 0)), f);
  // écrans étroits : on recule pour garder tout l'avion dans le cadre
  const k = clamp(1.3 / camera.aspect, 1, 2.4), top = seg(p, .34, .4) * (1 - seg(p, .58, .64));
  off.subVectors(cPos, cAt).multiplyScalar(MathUtils.lerp(k, Math.max(1, k * .8), top));
  camera.position.copy(cAt).add(off);
  camera.lookAt(cAt);
}

/* ---------- Animation ---------- */
const home = {};      // positions finales des pièces
let ready = false, dirty = true, shown = 0, last = performance.now();
function frame(now) {
  const dt = Math.min(.12, (now - last) / 1000); last = now;
  const target = still ? .5 : clamp(S.p || 0, 0, 1);
  shown += (target - shown) * (still ? 1 : 1 - Math.pow(.0009, dt));   // lissage du défilement
  const p = shown;

  /* 1. assemblage (positions relatives à la position finale) */
  const w = ease(seg(p, 0, .15)), b = ease(seg(p, .05, .21)), t = ease(seg(p, .12, .27)), e = ease(seg(p, .18, .32));
  parts.wing.position.set(0, (1 - w) * 2, -(1 - w) * 38);
  parts.body.position.set(0, (1 - b) * 15, (1 - b) * -4);
  parts.tail.position.set(0, (1 - t) * 8, (1 - t) * 26);
  parts.tail.rotation.x = (1 - t) * -.25;
  parts.engL.position.set(-(1 - e) * 16, (1 - e) * 3, (1 - e) * -8);
  parts.engR.position.set((1 - e) * 16, (1 - e) * 3, (1 - e) * -8);

  /* 2. coupe du fuselage pour montrer la cabine, puis fermeture */
  const open = ease(seg(p, .36, .48)) * (1 - ease(seg(p, .58, .65)));
  // la coupe est un plan fixe dans la scène : on ne l'active qu'avion au sol, sinon il serait tranché en vol
  cut.constant = open > .001 ? MathUtils.lerp(9, 3.02, open) + parts.body.position.y : 1e5;

  /* 3. roulage, rotation, montée */
  const roll = Math.pow(seg(p, .6, .82), 2) * 650;
  const lift = ease(seg(p, .78, 1)), pitch = seg(p, .74, .84) * MathUtils.degToRad(11) * (1 - .35 * lift);
  ac.position.set(0, Math.pow(lift, 1.4) * 52, -lift * 120);
  ac.rotation.x = pitch;
  runTex.offset.y = -(roll / TILE) % 1; if (runMat.map !== runTex) runMat.map.offset.y = runTex.offset.y;
  placeLamps(roll);
  clouds.forEach(c => { c.material.opacity = c.userData.o * ease(seg(p, .82, .98)); });
  const spin = .25 + seg(p, .55, .8) * 1.4;
  fans.forEach(f => f.rotateX(spin * dt * 30));

  sun.target.position.copy(ac.position); sun.position.copy(ac.position).add(V(22, 40, 14));
  cameraAt(p, ac.position);
  renderer.render(scene, camera);
  dirty = false;
}

/* Boucle active seulement quand la section est à l'écran */
let running = false;
function loop(now) { if (!running) return; frame(now); requestAnimationFrame(loop); }
function run(on) {
  if (on && !running && ready) { running = true; last = performance.now(); requestAnimationFrame(loop); }
  else if (!on) running = false;
}
function size() {
  const w = pin.clientWidth, h = pin.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h;
  // grands écrans : l'avion est décalé vers la droite pour laisser respirer les textes à gauche
  if (w / h > 1.25) camera.setViewOffset(w, h, -w * .09, 0, w, h); else camera.clearViewOffset();
  camera.updateProjectionMatrix();
  if (ready && !running) frame(performance.now());
}

/* ---------- Chargement du modèle et tri des pièces ---------- */
new GLTFLoader().load('/img/3d/a320.glb', gltf => {
  const root = gltf.scene; root.updateMatrixWorld(true);
  const box = new Box3(), c = new Vector3(), meshes = [];
  root.traverse(o => { if (o.isMesh) meshes.push(o); });
  const groundY = new Box3().setFromObject(root).min.y;
  meshes.forEach(m => {
    let eng = null; for (let a = m; a; a = a.parent) { if (/^EngineL/.test(a.name)) eng = 'engL'; if (/^EngineR/.test(a.name)) eng = 'engR'; }
    box.setFromObject(m); box.getCenter(c); const sz = box.getSize(new Vector3());
    let g = eng || 'body';
    if (!eng) {
      if (c.z > 14.5 && (c.y > 3.05 || Math.abs(c.x) > 2.3)) g = 'tail';
      else if (sz.x > 18 || (Math.abs(c.x) > 2.4 && c.z < 13)) g = 'wing';
    }
    const fin = g === 'tail' && c.y > 5;
    m.material = fin ? TAIL_PAINT : pickMaterial(m, g);
    m.castShadow = true; m.receiveShadow = true;
    if (/blade|fanwheel/i.test(m.name)) fans.push(m);
    parts[g].attach(m);
  });
  ac.position.y = 0; ac.children.forEach(g => g.children.forEach(m => { if (m !== cabin) m.position.y -= groundY; }));
  cabin.position.y = -groundY;
  if (S.cabin) seats(S.cabin.rows, S.cabin.letters, S.cabin.taken);
  pin.prepend(cv);
  ready = true; theme(); size();
  pin.classList.add('fly3d');
  new ResizeObserver(size).observe(pin);
  if ('IntersectionObserver' in window) new IntersectionObserver(es => run(es[0].isIntersecting), { rootMargin: '10% 0px' }).observe(pin);
  else run(true);
  document.addEventListener('visibilitychange', () => run(!document.hidden && pin.getBoundingClientRect().bottom > 0));
  frame(performance.now());
}, undefined, err => { console.warn('Envol 3D indisponible, avion dessiné conservé.', err); });
