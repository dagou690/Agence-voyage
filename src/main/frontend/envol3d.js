/* Baobab Voyages – section « Envol » de l'accueil.
   Source de public/js/envol3d.min.js (voir LISEZMOI.md pour le régénérer).
   Le défilement (window.BVFly.p, de 0 à 1) pilote un plan-séquence :
     0.00 – 0.24  croisière : l'A320 vu de haut au-dessus de la mer de nuages, la caméra descend ;
     0.24 – 0.60  cabine : le fuselage s'ouvre, on parcourt les zones avant, milieu, arrière (vraies places) ;
     0.60 – 1.00  plongée sur un siège hublot libre, jusqu'à la vue par le hublot. */
import { createWorld, hublot, clamp, seg, ease, V, rowZ, mixView, view } from './core.js';

const S = window.BVFly || (window.BVFly = { p: 0 });
const pin = document.getElementById('flyPin');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

const w = await createWorld(pin);
const hb = hublot(pin);

/* Orientation : nez à droite sur grand écran, nez en haut sur écran vertical */
let UP = V(-1, 0, 0);
function keys() {
  const dive = S.dive || '12F', p = w.seatPos(dive), eye = w.eyeView(dive);
  const top = (h, z, x = 0) => view(V(x, h, z + .01), V(x, 1.5, z), UP.clone());
  return [
    { p: 0, v: top(150, 2) },
    { p: .2, v: top(64, 1) },
    { p: .3, v: top(38, rowZ(4.5)) },
    { p: .42, v: top(38, rowZ(12.5)) },
    { p: .54, v: top(38, rowZ(20.5)) },
    { p: .64, v: top(18, p.z, p.x * .6) },
    { p: .74, v: view(V(p.x * .9, 6.5, p.z + 3.5), V(p.x, 2.4, p.z), V(0, 1, 0)) },
    { p: .84, v: eye },
    { p: 1, v: view(eye.pos, eye.at.clone().add(V(0, -.6, -1.5)), V(0, 1, 0)) }
  ];
}
let K = keys();
addEventListener('bvcabin', () => { const c = S.cabin; if (c) w.seats(c.rows, c.letters, { taken: c.taken }); K = keys(); });

const cur = view(V(), V(), V());
let shown = 0, last = performance.now(), zKey = '', sKey = '';
function frame(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const target = still ? .5 : clamp(S.p || 0, 0, 1);
  shown += (target - shown) * (still ? 1 : 1 - Math.pow(.0012, dt));
  const p = shown;

  let i = 0; while (i < K.length - 2 && p > K[i + 1].p) i++;
  mixView(K[i].v, K[i + 1].v, ease(seg(p, K[i].p, K[i + 1].p)), cur);
  w.look(cur.pos, cur.at, cur.up);

  /* cabine ouverte pendant la visite et la plongée, zone mise en avant */
  w.setOpen(ease(seg(p, .2, .28)));
  const zone = p < .24 || p > .6 ? null : p < .37 ? [1, 8] : p < .49 ? [9, 16] : [17, 24];
  const sel = p > .6 ? S.dive : null;
  if (String(zone) !== zKey || sel !== sKey) { w.paint({ zone, sel }); zKey = String(zone); sKey = sel; }

  /* entrée dans la cabine : la carlingue disparaît, le cadre du hublot apparaît */
  const inside = seg(p, .8, .86);
  w.setInside(inside > .5);
  hb.set(inside);

  w.tick(dt, 70);
  w.render();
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
