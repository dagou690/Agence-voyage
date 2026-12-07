/* Baobab Voyages – cabine 3D interactive de la page « Plan de l'avion ».
   Source de public/js/cabine3d.min.js (voir LISEZMOI.md pour le régénérer).
   La page expose window.BVPlan : state() -> {rows, letters, taken, mine, sel}, pick(id).
   Ce module expose window.BVCabin3D : sync() (redessine les sièges), view(id) (vue depuis le siège), back(). */
import { createWorld, hublot, clamp, ease, V, mixView, view } from './core.js';

const stage = document.getElementById('stage');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const Plan = () => window.BVPlan;

const w = await createWorld(stage);
w.setOpen(1);
const hb = hublot(stage);

/* Bulle d'information au survol + barre de la vue hublot */
const tip = document.createElement('div'); tip.className = 'seat-tip'; tip.hidden = true; stage.appendChild(tip);
const bar = document.createElement('div'); bar.className = 'hb-bar'; bar.hidden = true;
bar.innerHTML = '<span></span><button class="btn g sm" type="button">Revenir à la cabine</button>';
stage.appendChild(bar);
bar.querySelector('button').onclick = () => back();

/* Vue de dessus cadrée sur la cabine : nez à gauche (comme le plan 2D) ou en haut sur écran vertical */
function topView() {
  const a = w.camera.aspect, fov = w.camera.fov * Math.PI / 360;
  const wide = a >= 1, along = 27, across = 7.5;          // mètres à faire tenir à l'écran
  const d = wide ? Math.max(along / 2 / (Math.tan(fov) * a), across / 2 / Math.tan(fov)) : Math.max(along / 2 / Math.tan(fov), across / 2 / (Math.tan(fov) * a));
  const z = .8;                                            // centre de la cabine
  return view(V(0, 1.5 + d, z + .01), V(0, 1.5, z), wide ? V(1, 0, 0) : V(0, 0, -1));
}
let from = topView(), to = from, t0 = 0, dur = 1, inSeat = null, toEye = false, fromEye = false;
const cur = view(V(), V(), V());
function go(v, ms, eye = false) { fromEye = toEye; toEye = eye; from = view(cur.pos.clone(), cur.at.clone(), cur.up.clone()); to = v; t0 = performance.now(); dur = still ? 1 : ms; kick(); }

function view3(id) {
  const p = w.seatPos(id), eye = w.eyeView(id);
  inSeat = id; tip.hidden = true; stage.classList.add('in-seat');
  // plongée en deux temps : au-dessus du siège, puis dans le siège
  go(view(V(p.x * .9, 7, p.z + 3.2), V(p.x, 2.4, p.z), V(0, 1, 0)), 900);
  setTimeout(() => { if (inSeat === id) go(eye, 1100, true); }, still ? 0 : 900);
  bar.querySelector('span').textContent = 'Vue depuis le siège ' + id;
  bar.hidden = false;
}
function back() {
  inSeat = null; stage.classList.remove('in-seat'); bar.hidden = true;
  go(topView(), 1200);
}

function sync() {
  const s = Plan() && Plan().state(); if (!s) return;
  w.seats(s.rows, s.letters, { taken: s.taken, mine: s.mine, sel: s.sel });
  kick();
}

/* Survol et clic */
let hover = null;
stage.addEventListener('pointermove', e => {
  if (inSeat) return;
  const id = w.seatAt(e.clientX, e.clientY);
  if (id !== hover) { hover = id; w.paint({ hover: id }); stage.style.cursor = id ? 'pointer' : ''; kick(); }
  if (!id){ tip.hidden = true; return; }
  const s = Plan().state(), st = s.mine.includes(id) ? 'Votre réservation' : s.taken.includes(id) ? 'Occupée' : 'Libre';
  const r = stage.getBoundingClientRect();
  tip.textContent = 'Place ' + id + ' · ' + st; tip.hidden = false;
  tip.style.transform = 'translate(' + (e.clientX - r.left + 14) + 'px,' + (e.clientY - r.top + 14) + 'px)';
});
stage.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; w.paint({ hover: null }); kick(); });
stage.addEventListener('click', e => {
  if (inSeat) return;
  const id = w.seatAt(e.clientX, e.clientY);
  if (id) Plan().pick(id);
});

/* Rendu : continu pendant une animation, sinon au ralenti (nuages qui défilent) */
let last = performance.now(), raf = 0, visible = true;
function kick() { if (!raf) raf = requestAnimationFrame(loop); }
function loop(now) {
  raf = 0;
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const t = clamp((now - t0) / dur, 0, 1);
  mixView(from, to, ease(t), cur);
  w.look(cur.pos, cur.at, cur.up);
  // le cadre du hublot apparaît en fin de plongée et disparaît dès qu'on ressort
  const k = toEye ? clamp((t - .6) / .3, 0, 1) : fromEye ? 1 - clamp(t / .25, 0, 1) : 0;
  w.setInside(k > .5); hb.set(k);
  w.tick(dt, 60);
  w.render();
  w.adapt(dt);
  if (!document.hidden && visible) raf = requestAnimationFrame(loop);
}
if ('IntersectionObserver' in window) new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) kick(); }).observe(stage);
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

function size() {
  const W = stage.clientWidth, H = stage.clientHeight; if (!W || !H) return;
  w.size(W, H);
  if (!inSeat) { to = from = topView(); t0 = 0; }
  kick();
}
new ResizeObserver(size).observe(stage);
size();
stage.classList.add('three');
window.BVCabin3D = { sync, view: view3, back, get inSeat() { return inSeat; } };
sync();
dispatchEvent(new Event('bvcabin3d'));
