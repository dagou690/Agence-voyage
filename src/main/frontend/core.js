/* Baobab Voyages – socle 3D commun (accueil « Envol » et plan de l'avion).
   Monde : un A320 en croisière au-dessus d'une mer de nuages, cabine visible en coupe,
   sièges colorés selon les vraies places, vue depuis un siège à travers un hublot.
   Repère : l'avion reste à l'origine, nez vers -z, envergure selon x. La caméra choisit son « haut »
   pour afficher le nez à droite, à gauche ou en haut de l'écran. */
import {
  WebGLRenderer, Scene, PerspectiveCamera, PMREMGenerator, Group, Box3, Vector3, Plane, Color,
  MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial, ShaderMaterial, DirectionalLight, HemisphereLight,
  PlaneGeometry, SphereGeometry, Mesh, InstancedMesh, Object3D, CanvasTexture, Sprite, SpriteMaterial,
  SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, DoubleSide, BackSide, MathUtils, Raycaster, Vector2
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const seg = (p, a, b) => clamp((p - a) / (b - a), 0, 1);
export const ease = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
export const V = (x, y, z) => new Vector3(x, y, z);

/* Cabine : 24 rangées, 3 + 3 sièges (mêmes repères que le plan 2D) */
export const ROW0 = -8.4, PITCH = .8, FLOOR = 2.05, XS = [-1.5, -1.02, -.54, .54, 1.02, 1.5];
export const rowZ = r => ROW0 + (r - 1) * PITCH;            // r : numéro de rangée (1 à 24)
export const DECK = -48;                                     // altitude de la mer de nuages sous l'avion

const COLORS = { free: new Color(0x22c3a6), taken: new Color(0xe24b66), mine: new Color(0xffc94a), sel: new Color(0xff7a1a), dim: new Color(0x55606f) };

function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t; }

/* ---------- Mer de nuages : bruit fractal calculé sur le GPU, qui défile sous l'avion ---------- */
const CLOUD_VS = `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const CLOUD_FS = `
uniform vec2 uOff; uniform vec3 uFog; uniform float uFar; uniform float uCover;
varying vec3 vW;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), u.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; mat2 m = mat2(1.6, 1.2, -1.2, 1.6); for (int i = 0; i < 6; i++){ v += a * n(p); p = m * p; a *= 0.5; } return v; }
void main(){
  vec2 p = vW.xz * 0.017 + uOff;
  /* déformation du domaine : bords de cumulus plus naturels */
  vec2 q = vec2(fbm(p + vec2(1.7, 9.2)), fbm(p + vec2(8.3, 2.8)));
  vec2 pp = p + 1.4 * q;
  float c = fbm(pp), l = fbm(pp + vec2(0.04, 0.06));
  float d = smoothstep(0.44 - uCover, 0.6 - uCover, c);
  float shade = clamp(0.6 + (c - l) * 9.0, 0.0, 1.0);
  vec3 sea = vec3(0.06, 0.20, 0.33);
  vec3 col = mix(vec3(0.60, 0.67, 0.77), vec3(1.0), shade);
  col += (fbm(pp * 4.3) - 0.5) * 0.16 * d;
  col = mix(sea, col, d);
  float dist = length(vW - cameraPosition);
  col = mix(col, uFog, smoothstep(uFar * 0.3, uFar, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const SKY_FS = `varying vec3 vW; uniform vec3 uTop; uniform vec3 uHor;
void main(){ float k = clamp(normalize(vW - cameraPosition).y * 2.2, 0.0, 1.0); gl_FragColor = vec4(mix(uHor, uTop, k), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export async function createWorld(mount, opts = {}) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  const DPR = Math.min(devicePixelRatio || 1, matchMedia('(pointer:coarse)').matches ? 1.5 : 2);
  renderer.setPixelRatio(DPR);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  const cv = renderer.domElement; cv.className = 'gl3d'; cv.setAttribute('aria-hidden', 'true');

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = .85;
  const camera = new PerspectiveCamera(32, 1, .05, 6000);

  scene.add(new HemisphereLight(0xdcebff, 0x8090a8, 1.1));
  const sun = new DirectionalLight(0xfff6e8, 3.0);
  sun.position.set(24, 50, 18); sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, near: 1, far: 140 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .02;
  scene.add(sun, sun.target);

  /* Ciel (visible depuis le hublot) et mer de nuages */
  const HOR = new Color(0xcfe0f1), TOP = new Color(0x2f6fbf);
  const sky = new Mesh(new SphereGeometry(3000, 32, 16), new ShaderMaterial({ vertexShader: CLOUD_VS, fragmentShader: SKY_FS, side: BackSide, depthWrite: false, uniforms: { uTop: { value: TOP }, uHor: { value: HOR } } }));
  scene.add(sky);
  const deckMat = new ShaderMaterial({ vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, uniforms: { uOff: { value: new Vector2() }, uFog: { value: HOR }, uFar: { value: 2600 }, uCover: { value: 0 } } });
  const deck = new Mesh(new PlaneGeometry(6000, 6000), deckMat);
  deck.rotation.x = -Math.PI / 2; deck.position.y = DECK; scene.add(deck);

  /* Ombre de l'avion projetée sur les nuages (silhouette floutée) */
  const shadowTex = canvasTex(256, 256, (g, w) => {
    g.filter = 'blur(7px)'; g.fillStyle = 'rgba(20,35,60,.38)'; g.translate(w / 2, w / 2);
    g.beginPath(); g.ellipse(0, 0, 9, 104, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(-8, -18); g.lineTo(-110, 34); g.lineTo(-110, 44); g.lineTo(-8, 14); g.lineTo(8, 14); g.lineTo(110, 44); g.lineTo(110, 34); g.lineTo(8, -18); g.fill();
    g.beginPath(); g.moveTo(-6, 78); g.lineTo(-38, 100); g.lineTo(38, 100); g.lineTo(6, 78); g.fill();
  });
  const planeShadow = new Mesh(new PlaneGeometry(46, 46), new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
  planeShadow.rotation.x = -Math.PI / 2; planeShadow.position.set(-24, DECK + .5, -18); scene.add(planeShadow);

  /* Bancs de nuages plus proches : parallaxe en vue de dessus et depuis le hublot */
  const puffTex = canvasTex(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,.95)'); r.addColorStop(.5, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  const puffs = [];
  for (let i = 0; i < 34; i++) {
    const sp = new Sprite(new SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false, opacity: .22 + Math.random() * .25 }));
    const s = 14 + Math.random() * 30; sp.scale.set(s * 1.6, s, 1);
    sp.position.set((Math.random() - .5) * 260, DECK + 6 + Math.random() * 26, (Math.random() - .5) * 400);
    scene.add(sp); puffs.push(sp);
  }

  /* ---------- Avion ---------- */
  const ac = new Group(); scene.add(ac);
  const shell = [];                                      // fuselage et vitrages : coupés, masqués en vue hublot
  const cut = new Plane(new Vector3(0, -1, 0), 1e5);
  const PAINT = new MeshPhysicalMaterial({ color: 0xf3f5f8, roughness: .3, metalness: .05, clearcoat: .7, clearcoatRoughness: .12 });
  const BODY = PAINT.clone(); BODY.clippingPlanes = [cut]; BODY.side = DoubleSide; BODY.clipShadows = true;
  const TAIL = new MeshPhysicalMaterial({ color: 0xff7a1a, roughness: .32, metalness: .05, clearcoat: .8, clearcoatRoughness: .1 });
  const GLASS = new MeshPhysicalMaterial({ color: 0x0c1824, roughness: .06, metalness: .2, clearcoat: 1, clippingPlanes: [cut] });
  const METAL = new MeshStandardMaterial({ color: 0xb4bcc6, roughness: .32, metalness: 1 });
  const DARK = new MeshStandardMaterial({ color: 0x23272d, roughness: .5, metalness: .55 });
  const fans = [];

  const gltf = await new GLTFLoader().loadAsync(opts.model || '/img/3d/a320.glb');
  const root = gltf.scene; root.updateMatrixWorld(true);
  const box = new Box3(), c = new Vector3(), sz = new Vector3(), meshes = [];
  root.traverse(o => { if (o.isMesh) meshes.push(o); });
  meshes.forEach(m => {
    let eng = false; for (let a = m; a; a = a.parent) if (/^Engine/.test(a.name)) eng = true;
    box.setFromObject(m); box.getCenter(c); box.getSize(sz);
    const n = ((m.material && m.material.name) || '') + ' ' + m.name, low = n.toLowerCase();
    const col = m.material && m.material.color ? m.material.color : new Color(1, 1, 1), lum = .2126 * col.r + .7152 * col.g + .0722 * col.b;
    const tail = !eng && c.z > 14.5 && (c.y > 3.05 || Math.abs(c.x) > 2.3);
    const wing = !eng && !tail && (sz.x > 18 || (Math.abs(c.x) > 2.4 && c.z < 13));
    const body = !eng && !tail && !wing;
    let mat;
    if (low.includes('glass')) mat = GLASS;
    else if (/blade|fanwheel|intakeinterior|cone|shroud/.test(low)) mat = DARK;
    else if (/nozzle|exhaust|casing|alumin|grey/.test(low)) mat = METAL;
    else if (/black|tire|tyre|wheel/.test(low) || lum < .18) mat = DARK;
    else mat = tail && c.y > 5 ? TAIL : body ? BODY : PAINT;
    m.material = mat; m.castShadow = true; m.receiveShadow = true;
    if (/blade|fanwheel/i.test(m.name)) fans.push(m);
    ac.attach(m);
    if (body && !(c.y < 1.3)) shell.push(m);            // le train d'atterrissage reste visible
  });

  /* Cabine : plancher, cloisons de zones, sièges instanciés */
  const cabin = new Group(); ac.add(cabin);
  const floor = new Mesh(new PlaneGeometry(3.6, 23), new MeshStandardMaterial({ color: 0x24324a, roughness: .95 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, FLOOR, ROW0 + 9.5); floor.receiveShadow = true; cabin.add(floor);
  const aisle = new Mesh(new PlaneGeometry(.62, 22), new MeshStandardMaterial({ color: 0x3a4a66, roughness: .9 }));
  aisle.rotation.x = -Math.PI / 2; aisle.position.set(0, FLOOR + .005, ROW0 + 9.2); cabin.add(aisle);
  [8.5, 16.5].forEach(r => {   // cloisons entre zones avant / milieu / arrière
    const wall = new Mesh(new RoundedBoxGeometry(3.3, .9, .06, 2, .02), new MeshStandardMaterial({ color: 0xe8ecf2, roughness: .6 }));
    wall.position.set(0, FLOOR + .45, rowZ(r) + .42); wall.castShadow = true; cabin.add(wall);
  });
  const seatMat = new MeshStandardMaterial({ color: 0xffffff, roughness: .7, metalness: 0 });
  const MAX = 24 * 6;
  const cushion = new InstancedMesh(new RoundedBoxGeometry(.44, .14, .46, 2, .05), seatMat, MAX);
  const back = new InstancedMesh(new RoundedBoxGeometry(.44, .72, .11, 2, .05), seatMat, MAX);
  const head = new InstancedMesh(new RoundedBoxGeometry(.3, .14, .02, 1, .01), new MeshStandardMaterial({ color: 0xf2f4f7, roughness: .8 }), MAX);
  [cushion, back].forEach(m => { m.castShadow = true; m.receiveShadow = true; cabin.add(m); });
  cabin.add(head);
  const ids = [], tmp = new Object3D();
  let layout = { rows: 24, letters: ['A', 'B', 'C', 'D', 'E', 'F'] }, state = {};

  function place(rows, letters) {
    const n = Math.min(rows * letters.length, MAX); ids.length = 0;
    cushion.count = back.count = head.count = n;
    let k = 0;
    for (let r = 1; r <= rows && k < n; r++) letters.forEach((l, j) => {
      if (k >= n) return;
      const z = rowZ(r), x = XS[j] ?? 0;
      tmp.rotation.set(0, 0, 0); tmp.scale.setScalar(1);
      tmp.position.set(x, FLOOR + .42, z); tmp.updateMatrix(); cushion.setMatrixAt(k, tmp.matrix);
      tmp.position.set(x, FLOOR + .8, z + .24); tmp.rotation.set(-.14, 0, 0); tmp.updateMatrix(); back.setMatrixAt(k, tmp.matrix);
      tmp.position.set(x, FLOOR + 1.08, z + .27); tmp.updateMatrix(); head.setMatrixAt(k, tmp.matrix);
      ids.push(r + l); k++;
    });
    [cushion, back, head].forEach(m => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); });
  }
  /* s : {taken:[], mine:[], sel, hover, zone:[r1, r2] (zone mise en avant, le reste est atténué)} */
  function paint(s) {
    state = Object.assign(state, s);
    const taken = new Set(state.taken || []), mine = new Set(state.mine || []), z = state.zone;
    const out = new Color();
    ids.forEach((id, k) => {
      const r = parseInt(id, 10);
      out.copy(id === state.sel ? COLORS.sel : mine.has(id) ? COLORS.mine : taken.has(id) ? COLORS.taken : COLORS.free);
      if (id === state.hover && id !== state.sel) out.lerp(new Color(1, 1, 1), .45);
      if (z && (r < z[0] || r > z[1])) out.lerp(COLORS.dim, .72);
      cushion.setColorAt(k, out); back.setColorAt(k, out);
    });
    [cushion, back].forEach(m => { if (m.instanceColor) m.instanceColor.needsUpdate = true; });
  }
  function seats(rows, letters, s) { if (rows !== layout.rows || letters.join() !== layout.letters.join()) { layout = { rows, letters }; place(rows, letters); renderer.shadowMap.needsUpdate = true; } paint(s || {}); }
  place(24, layout.letters); paint({});

  /* Position d'un siège et point de vue d'un passager assis, regard vers son hublot */
  function seatPos(id) { const r = parseInt(id, 10), j = layout.letters.indexOf(id.slice(-1)); return V(XS[j] ?? 0, FLOOR + .42, rowZ(r)); }
  function eyeView(id) {
    const p = seatPos(id), side = p.x < 0 ? -1 : 1;
    return { pos: V(p.x + side * .05, FLOOR + 1.12, p.z + .05), at: V(side * 9, FLOOR + .1, p.z - 2.2), up: V(0, 1, 0) };
  }

  /* Clic sur un siège */
  const ray = new Raycaster(), ndc = new Vector2();
  function seatAt(x, y) {
    const r = cv.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([cushion, back], false)[0];
    return hit && hit.instanceId != null ? ids[hit.instanceId] : null;
  }

  /* Vue hublot : on masque la carlingue (la scène extérieure reste), le cadre est dessiné en CSS */
  let inside = false;
  function setInside(on) { if (on === inside) return; inside = on; shell.forEach(m => { m.visible = !on; }); cabin.visible = !on; renderer.shadowMap.needsUpdate = true; }

  /* Coupe horizontale de la cabine : 0 = fermée, 1 = ouverte au-dessus des dossiers */
  function setOpen(k) { const c = k > .001 ? MathUtils.lerp(9, 3.0, k) : 1e5; if (c !== cut.constant) { cut.constant = c; renderer.shadowMap.needsUpdate = true; } }

  /* Défilement des nuages (vitesse en m/s, le long de l'axe de l'avion) */
  let flow = 0;
  function tick(dt, speed = 70) {
    flow += speed * dt;
    deckMat.uniforms.uOff.value.set(0, -flow * .017);
    puffs.forEach(p => { p.position.z += speed * dt * 1.15; if (p.position.z > 220) p.position.z -= 440; });
    fans.forEach(f => f.rotateX(dt * 42));
  }

  /* Caméra : position / cible / haut de l'écran */
  function look(pos, at, up) { camera.position.copy(pos); camera.up.copy(up).normalize(); camera.lookAt(at); }
  function size(w, h) {
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function render() { renderer.render(scene, camera); }
  /* Mer de nuages, bancs de nuages et ombre portée : masqués tant que l'avion est encore au sol (accueil) */
  let cruise = true;
  function setCruise(on) { if (on === cruise) return; cruise = on; deck.visible = planeShadow.visible = on; puffs.forEach(p => { p.visible = on; }); }

  /* Qualité adaptative : sur les PC peu puissants (ou sans accélération graphique),
     on baisse la résolution puis on fige les ombres pour garder un défilement fluide. */
  const LEVELS = [DPR, Math.min(DPR, 1.25), 1, .75, .6];
  let level = 0, acc = 0, frames = 0;
  function setLevel(l) {
    level = Math.max(level, Math.min(l, LEVELS.length - 1));
    renderer.setPixelRatio(LEVELS[level]);
    if (level >= 2 && renderer.shadowMap.autoUpdate) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true; }
  }
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    if (/swiftshader|llvmpipe|software|basic render/i.test(name)) setLevel(LEVELS.length - 1);
  } catch (e) { /* info indisponible : on mesure */ }
  function adapt(dt) {
    if (dt <= 0 || dt > .5) return;             // onglet en pause, saut de défilement
    acc += dt; frames++;
    if (acc < 1.2) return;
    const fps = frames / acc; acc = 0; frames = 0;
    if (fps < 40 && level < LEVELS.length - 1) setLevel(level + 1);
  }

  mount.prepend(cv);
  return { renderer, scene, camera, cv, ac, cut, seats, paint, seatPos, eyeView, seatAt, setInside, setOpen, tick, look, size, render, adapt, setCruise, sun, get layout() { return layout; } };
}

/* Cadre de hublot dessiné en CSS au-dessus du canevas (paroi de cabine + vitrage) */
export function hublot(mount) {
  const el = document.createElement('div');
  el.className = 'hublot'; el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<div class="hb-win"><i></i></div>';
  mount.appendChild(el);
  return { el, set(o) { el.style.opacity = o; el.style.visibility = o > .01 ? 'visible' : 'hidden'; el.style.setProperty('--hb', o); } };
}

/* Interpolation de vues {pos, at, up} */
export function mixView(a, b, t, out) {
  out.pos.lerpVectors(a.pos, b.pos, t); out.at.lerpVectors(a.at, b.at, t); out.up.lerpVectors(a.up, b.up, t);
  if (out.up.lengthSq() < 1e-4) out.up.copy(b.up);
  return out;
}
export const view = (pos, at, up) => ({ pos, at, up });
