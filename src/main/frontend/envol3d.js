/* Baobab Voyages – section « Envol » de l'accueil.
   Compilé dans public/js/3d/envol3d.js (voir LISEZMOI.md pour le régénérer).
   Le défilement (window.BVFly.p, de 0 à 1) pilote un plan-séquence :
     0.00 – 0.20  décollage : roulage sur la piste d'Abidjan, rotation, montée ;
     0.16 – 0.27  traversée de la couche de nuages (fondu blanc qui masque le changement de décor) ;
     puis, sur la suite du défilement (r de 0 à 1) :
     0.00 – 0.24  croisière : l'A320 vu de haut au-dessus de la mer de nuages ;
     0.24 – 0.60  cabine : le fuselage s'ouvre, on parcourt les zones avant, milieu, arrière (vraies places) ;
     0.60 – 1.00  plongée sur un siège hublot libre, jusqu'à la vue par le hublot.
   L'avion reste à l'origine : au décollage, c'est le sol qui défile puis s'éloigne. */
import {
  Group, Mesh, PlaneGeometry, SphereGeometry, MeshStandardMaterial, MeshBasicMaterial, InstancedMesh,
  Object3D, CanvasTexture, RepeatWrapping, SRGBColorSpace, Box3, MathUtils
} from 'three';
import { createWorld, hublot, clamp, seg, ease, V, rowZ, mixView, view } from './core.js';

const S = window.BVFly || (window.BVFly = { p: 0 });
const pin = document.getElementById('flyPin');
/* « Animations réduites » (souvent coché sous Windows) : le défilement pilote toujours la scène,
   seul le lissage est supprimé, la caméra suit exactement la barre de défilement. */
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* Bornes du décollage dans le défilement (mêmes valeurs dans index.html pour les légendes et jauges) */
const TAKEOFF = .2, CRUISE = .225;
const rest = p => p < CRUISE ? 0 : (p - CRUISE) / (1 - CRUISE);   // avancement dans la suite du plan-séquence

const w = await createWorld(pin);
const hb = hublot(pin);

/* ---------- Sol : piste avec marquages et balisage, savane autour ---------- */
function tex(wd, ht, draw) { const c = document.createElement('canvas'); c.width = wd; c.height = ht; draw(c.getContext('2d'), wd, ht); const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t; }
function grain(g, wd, ht, amp) { const img = g.getImageData(0, 0, wd, ht), d = img.data; for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - .5) * amp; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(img, 0, 0); }
const RUN_W = 45, RUN_L = 3000, TILE = 60;
const runTex = tex(512, 1024, (g, wd, ht) => {
  g.fillStyle = '#3a3f46'; g.fillRect(0, 0, wd, ht); grain(g, wd, ht, 22);
  g.fillStyle = 'rgba(0,0,0,.2)'; for (let i = 0; i < 40; i++) g.fillRect(wd * .5 - 70 + Math.random() * 140, Math.random() * ht, 6 + Math.random() * 22, 60 + Math.random() * 220);
  g.fillStyle = 'rgba(245,247,250,.9)';
  g.fillRect(wd / 2 - 5, 0, 10, ht * .5);                    // axe central en tirets
  g.fillRect(20, 0, 9, ht); g.fillRect(wd - 29, 0, 9, ht);   // bords de piste
});
runTex.wrapS = runTex.wrapT = RepeatWrapping; runTex.repeat.set(1, RUN_L / TILE);
const grassTex = tex(512, 512, (g, wd, ht) => {
  g.fillStyle = '#7d8a4c'; g.fillRect(0, 0, wd, ht);
  for (let i = 0; i < 260; i++) { g.fillStyle = Math.random() < .5 ? 'rgba(160,140,80,.25)' : 'rgba(70,95,45,.25)'; g.beginPath(); g.ellipse(Math.random() * wd, Math.random() * ht, 10 + Math.random() * 40, 6 + Math.random() * 24, Math.random() * 3, 0, 7); g.fill(); }
  grain(g, wd, ht, 18);
});
grassTex.wrapS = grassTex.wrapT = RepeatWrapping; grassTex.repeat.set(40, 40);
/* le sol s'efface vers l'horizon pour se fondre dans le ciel */
const fade = tex(256, 256, (g, wd) => { const r = g.createRadialGradient(wd / 2, wd / 2, 0, wd / 2, wd / 2, wd / 2); r.addColorStop(0, '#fff'); r.addColorStop(.55, '#fff'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, wd, wd); });

const ground = new Group(); w.scene.add(ground);
const grass = new Mesh(new PlaneGeometry(4000, 4000), new MeshStandardMaterial({ map: grassTex, alphaMap: fade, transparent: true, roughness: 1, depthWrite: false }));
grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; ground.add(grass);
const runway = new Mesh(new PlaneGeometry(RUN_W, RUN_L), new MeshStandardMaterial({ map: runTex, roughness: .9 }));
runway.rotation.x = -Math.PI / 2; runway.position.set(0, .05, -RUN_L / 2 + 300); runway.receiveShadow = true; ground.add(runway);
const GAP = 30, N = 2 * Math.ceil(RUN_L / GAP);
const lamps = new InstancedMesh(new SphereGeometry(.3, 10, 8), new MeshBasicMaterial({ color: 0xfff3d6 }), N); ground.add(lamps);
const tmp = new Object3D();
function placeLamps(shift) {
  for (let i = 0; i < N / 2; i++) for (let s = 0; s < 2; s++) {
    const z = 300 - i * GAP + (shift % GAP);
    tmp.position.set(s ? RUN_W / 2 + 1 : -RUN_W / 2 - 1, .3, z); tmp.scale.setScalar(z < -RUN_L + 400 ? 0 : 1); tmp.updateMatrix();
    lamps.setMatrixAt(i * 2 + s, tmp.matrix);
  }
  lamps.instanceMatrix.needsUpdate = true;
}
placeLamps(0);
/* hauteur du train d'atterrissage : la piste est posée juste sous les roues */
const GEAR = new Box3().setFromObject(w.ac).min.y;

/* Fondu blanc pendant la traversée des nuages */
const fog = document.createElement('div');
fog.className = 'cloudfx'; fog.setAttribute('aria-hidden', 'true'); pin.appendChild(fog);

/* ---------- Caméra : images clés ---------- */
let UP = V(-1, 0, 0);   // nez à droite sur grand écran, nez en haut sur écran vertical
const Y = () => V(0, 1, 0);
function keys() {
  const dive = S.dive || '12F', p = w.seatPos(dive), eye = w.eyeView(dive);
  const top = (h, z, x = 0) => view(V(x, h, z + .01), V(x, 1.5, z), UP.clone());
  const tall = UP.z !== 0, k = tall ? 2.6 : 1, t = tall ? 8 : 0;   // écran vertical : on recule et on vise vers la queue pour garder l'avion entier
  const takeoff = [
    { p: 0, v: view(V(54 * k, 6, 50 * k), V(0, 2.4, -2 + t), Y()) },            // en bout de piste, vue basse de trois quarts
    { p: .09, v: view(V(50 * k, 4, 30 * k), V(0, 2.8, -4 + t), Y()) },          // roulage : la caméra longe l'avion
    { p: .15, v: view(V(42 * k, -3, 46 * k), V(0, 3.4, -6 + t), Y()) },         // rotation et envol, vu d'en dessous
    { p: TAKEOFF, v: view(V(32 * k, -10, 64 * k), V(0, 4, -8 + t), Y()) }       // l'avion s'éloigne vers les nuages
  ];
  const cruise = [
    { p: 0, v: top(150, 2) },
    { p: .2, v: top(64, 1) },
    { p: .3, v: top(38, rowZ(4.5)) },
    { p: .42, v: top(38, rowZ(12.5)) },
    { p: .54, v: top(38, rowZ(20.5)) },
    { p: .64, v: top(18, p.z, p.x * .6) },
    { p: .74, v: view(V(p.x * .9, 6.5, p.z + 3.5), V(p.x, 2.4, p.z), V(0, 1, 0)) },
    { p: .84, v: eye },
    { p: 1, v: view(eye.pos, eye.at.clone().add(V(0, -.6, -1.5)), V(0, 1, 0)) }
  ].map(o => ({ p: CRUISE + o.p * (1 - CRUISE), v: o.v }));
  return [...takeoff, ...cruise];
}
let K = keys();
addEventListener('bvcabin', () => { const c = S.cabin; if (c) w.seats(c.rows, c.letters, { taken: c.taken }); K = keys(); });

const cur = view(V(), V(), V());
let shown = 0, last = performance.now(), zKey = '', sKey = '';
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const target = clamp(S.p || 0, 0, 1);
  shown += (target - shown) * (still ? 1 : 1 - Math.pow(.0012, dt));
  const p = shown, r = rest(p);

  let i = 0; while (i < K.length - 2 && p > K[i + 1].p) i++;
  mixView(K[i].v, K[i + 1].v, ease(seg(p, K[i].p, K[i + 1].p)), cur);
  w.look(cur.pos, cur.at, cur.up);

  /* 1. décollage : le sol défile en accélérant, l'avion cabre puis le sol s'éloigne */
  const onGround = p < (TAKEOFF + CRUISE) / 2;   // bascule de décor au plus fort du fondu blanc
  ground.visible = onGround; w.setCruise(!onGround);
  if (onGround) {
    const roll = Math.pow(seg(p, 0, TAKEOFF), 1.8) * 1500;
    /* le nez pointe vers -z : le sol doit glisser vers +z, d'où un décalage de texture croissant
       (un décalage décroissant faisait avancer la piste avec l'avion, qui semblait reculer) */
    runTex.offset.y = (roll / TILE) % 1;
    grassTex.offset.y = (roll / 100) % 1;
    placeLamps(roll);
    ground.position.set(0, GEAR - Math.pow(seg(p, .1, TAKEOFF), 1.5) * 90, 0);
    w.ac.rotation.x = seg(p, .085, .115) * MathUtils.degToRad(10) * (1 - .3 * seg(p, .15, TAKEOFF));
  } else w.ac.rotation.x = 0;
  fog.style.opacity = (seg(p, .16, TAKEOFF) * (1 - seg(p, CRUISE, .27))).toFixed(3);

  /* 2. cabine ouverte pendant la visite et la plongée, zone mise en avant */
  w.setOpen(onGround ? 0 : ease(seg(r, .2, .28)));
  const zone = onGround || r < .24 || r > .6 ? null : r < .37 ? [1, 8] : r < .49 ? [9, 16] : [17, 24];
  const sel = r > .6 ? S.dive : null;
  if (String(zone) !== zKey || sel !== sKey) { w.paint({ zone, sel }); zKey = String(zone); sKey = sel; }

  /* 3. entrée dans la cabine : la carlingue disparaît, le cadre du hublot apparaît */
  const inside = seg(r, .8, .86);
  w.setInside(inside > .5);
  hb.set(inside);

  w.tick(dt, still || onGround ? 0 : 70);
  w.render();
  w.adapt(dt);
}

let running = false;
function loop(now) { if (!running) return; frame(now); requestAnimationFrame(loop); }
function run(on) { if (on && !running) { running = true; last = performance.now(); requestAnimationFrame(loop); } else if (!on) running = false; }
function size() {
  const W = pin.clientWidth, H = pin.clientHeight; if (!W || !H) return;
  UP = W / H > 1 ? V(-1, 0, 0) : V(0, 0, -1);
  w.size(W, H);
  // grands écrans : l'avion décalé vers la droite pour laisser les textes à gauche
  if (W / H > 1.25) w.camera.setViewOffset(W, H, -W * .08, 0, W, H); else w.camera.clearViewOffset();
  w.camera.updateProjectionMatrix();
  K = keys();
  if (!running) frame(performance.now());
}
if (S.cabin) w.seats(S.cabin.rows, S.cabin.letters, { taken: S.cabin.taken });
size();
pin.classList.add('fly3d');
new ResizeObserver(size).observe(pin);
if ('IntersectionObserver' in window) new IntersectionObserver(es => run(es[0].isIntersecting), { rootMargin: '10% 0px' }).observe(pin);
else run(true);
document.addEventListener('visibilitychange', () => {
  const r = pin.getBoundingClientRect();
  run(!document.hidden && r.bottom > 0 && r.top < innerHeight);
});
