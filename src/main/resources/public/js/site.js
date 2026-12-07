/* Baobab Voyages – script commun aux trois pages.
   Fournit : en-tête et pied de page identiques partout, session partagée,
   appels vers le serveur Java, mémoire des réservations, titres « décodés » à l'apparition. */
(function(){
  const $ = id => document.getElementById(id);
  const esc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  /* ------------------------------------------------------------------
     LOGO : bloc laissé tel quel. Quand le logo PNG sera prêt, c'est la
     seule ligne à remplacer (ex. <img src="/img/logo.png" alt="Baobab Voyages">).
     ------------------------------------------------------------------ */
  const LOGO = '<a class="logo" href="/"><i><svg viewBox="0 0 24 24"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg></i>Baobab Voyages</a>';

  /* ------------------------------------------------------------------
     THÈME : sombre par défaut, clair au choix (mémorisé dans ce navigateur).
     Chaque page applique le thème enregistré dès le <head> pour éviter un éclair sombre.
     ------------------------------------------------------------------ */
  const THEME_KEY = 'bv_theme';
  const theme = {
    get(){ return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'; },
    set(t){
      const root = document.documentElement;
      root.classList.add('tt'); setTimeout(() => root.classList.remove('tt'), 450);
      root.setAttribute('data-theme', t);
      try { localStorage.setItem(THEME_KEY, t); } catch(e){}
      const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', t === 'light' ? '#F2F6FC' : '#081A30');
      const b = document.getElementById('theme');
      if (b){ b.setAttribute('aria-pressed', t === 'light'); b.setAttribute('aria-label', t === 'light' ? 'Passer au thème sombre' : 'Passer au thème clair'); b.title = b.getAttribute('aria-label'); }
      window.dispatchEvent(new CustomEvent('bvtheme', {detail: t}));
    },
    toggle(){ theme.set(theme.get() === 'light' ? 'dark' : 'light'); }
  };

  const NAV = [
    ['/#vols', 'Vols'],
    ['/#voyage', 'Comment ça marche'],
    ['/#reservations', 'Mes réservations'],
    ['/plan.html', 'Plan de l\u2019avion'],
    ['/pilotes.html', 'Espace agence', 'staff']
  ];
  const here = location.pathname;
  const onHome = here === '/' || here === '/index.html';

  function buildHeader(){
    const links = NAV.map(([href, label, cls]) => {
      const cur = (href === here) ? ' aria-current="page"' : '';
      return '<a href="' + href + '"' + (cls ? ' class="' + cls + '"' : '') + cur + '>' + label + '</a>';
    }).join('');
    const h = document.createElement('header');
    h.className = 'site-h';
    h.id = 'hd';
    const SUN = '<svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
    const MOON = '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    h.innerHTML = LOGO + '<nav id="nav" aria-label="Navigation principale">' + links + '</nav>' +
      '<div class="hctl"><button class="theme" id="theme" type="button" aria-pressed="false">' + SUN + MOON + '</button>' +
      '<button class="burger" id="burger" type="button" aria-label="Ouvrir le menu" aria-expanded="false">\u2630</button></div>';
    document.body.insertBefore(h, document.body.firstChild);
    $('theme').onclick = theme.toggle;
    theme.set(theme.get());
    $('burger').onclick = () => {
      const open = $('nav').classList.toggle('open');
      $('burger').setAttribute('aria-expanded', open);
    };
    $('nav').addEventListener('click', e => { if (e.target.tagName === 'A') $('nav').classList.remove('open'); });
  }

  function buildFooter(){
    const f = document.createElement('footer');
    f.className = 'site-f';
    f.innerHTML =
      '<div><b>Baobab Voyages</b>Agence de voyages distribuée, Abidjan.<br>Places synchronisées en direct entre toutes nos agences.</div>' +
      '<div><b>Réserver</b><a href="/#vols">Vols</a><a href="/plan.html">Plan de l\u2019avion</a><a href="/#reservations">Mes réservations</a></div>' +
      '<div><b>Équipe</b><a href="/pilotes.html">Espace agence et pilotes</a></div>' +
      '<div class="f-word" aria-hidden="true">Baobab</div>' +
      '<div class="f-legal"><span>\u00a9 ' + new Date().getFullYear() + ' Baobab Voyages \u00b7 Abidjan</span>' +
      (onHome ? '<span>Modèle 3D de l\u2019A320 : projet FlightGear, via <a href="https://github.com/Flightradar24/fr24-3d-models" rel="noopener">Flightradar24/fr24-3d-models</a>, licence GPL-2.0.</span>' : '') + '</div>';
    document.body.appendChild(f);
  }

  /* Tuiles bento : le halo suit le pointeur (variables --mx / --my lues par .tile::before) */
  function spotlight(){
    if (!matchMedia('(hover:hover)').matches) return;
    document.addEventListener('pointermove', e => {
      const t = e.target.closest && e.target.closest('.tile');
      if (!t) return;
      const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      t.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, {passive: true});
  }

  /* En-tête : se resserre dès qu'on défile ; sur l'accueil, la rubrique visible est surlignée */
  const sections = onHome ? NAV.filter(n => n[0].startsWith('/#')).map(n => ({id: n[0].slice(2), a: null})) : [];
  function headerState(y){
    $('hd').classList.toggle('solid', y > 40);
    if (!sections.length) return;
    let cur = null;
    sections.forEach(s => {
      const el = $(s.id); if (!el) return;
      if (el.getBoundingClientRect().top < innerHeight * .45) cur = s.id;
    });
    $('nav').querySelectorAll('a[href^="/#"]').forEach(a => {
      if (a.getAttribute('href') === '/#' + cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
    });
  }

  /* ---- Session (partagée entre les pages, vidée à la fermeture de l'onglet) ---- */
  const session = {
    get(){ try { return JSON.parse(sessionStorage.getItem('bv_session') || 'null'); } catch(e){ return null; } },
    set(u){ try { u ? sessionStorage.setItem('bv_session', JSON.stringify(u)) : sessionStorage.removeItem('bv_session'); } catch(e){} }
  };

  /* ---- Mes réservations (code d'annulation gardé dans ce navigateur) ---- */
  const mine = {
    get(){ try { return JSON.parse(localStorage.getItem('mine') || '{}'); } catch(e){ return {}; } },
    set(m){ try { localStorage.setItem('mine', JSON.stringify(m)); } catch(e){} }
  };

  /* ---- Appel vers le serveur Java ---- */
  async function call(method, url, body, extra){
    const s = session.get();
    const headers = Object.assign({'Content-Type':'application/json'}, s ? {Authorization:'Bearer ' + s.token} : {}, extra || {});
    const r = await fetch(url, {method, headers, body: body ? JSON.stringify(body) : undefined});
    let d = null; try { d = await r.json(); } catch(e){}
    if (!r.ok){
      if (r.status === 401 && s && url.indexOf('/api/login') < 0) session.set(null);
      throw Object.assign(new Error((d && d.error) || ('Erreur ' + r.status)), {status: r.status});
    }
    return d;
  }

  /* ---- Notifications : un message bien visible qui disparaît seul ---- */
  function toast(text, kind){
    if (!text) return;
    let box = document.querySelector('.toasts');
    if (!box){ box = document.createElement('div'); box.className = 'toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    const t = document.createElement('div');
    t.className = 'toast' + (kind === 'err' || kind === true ? ' err' : kind === 'info' ? ' info' : '');
    t.innerHTML = '<span></span><button type="button" aria-label="Fermer">×</button>';
    t.firstChild.textContent = text;
    const close = () => { if (t.classList.contains('out')) return; t.classList.add('out'); setTimeout(() => t.remove(), still ? 0 : 260); };
    t.lastChild.onclick = close;
    box.appendChild(t);
    while (box.children.length > 3) box.firstChild.remove();
    setTimeout(close, t.classList.contains('err') ? 7000 : 4500);
  }

  /* ---- Confirmation stylée : renvoie une promesse (true = confirmé) ---- */
  function ask(o){
    return new Promise(resolve => {
      const d = document.createElement('dialog');
      d.className = 'ask';
      d.innerHTML = '<h2></h2><p></p><div class="row"><button class="btn g" type="button" data-v="0"></button><button class="btn' + (o.danger ? ' d' : '') + '" type="button" data-v="1"></button></div>';
      d.querySelector('h2').textContent = o.title || 'Confirmer';
      d.querySelector('p').textContent = o.text || '';
      d.querySelector('[data-v="0"]').textContent = o.cancel || 'Retour';
      d.querySelector('[data-v="1"]').textContent = o.ok || 'Confirmer';
      let v = false;
      d.addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b){ v = b.dataset.v === '1'; d.close(); } });
      d.addEventListener('close', () => { d.remove(); resolve(v); });
      document.body.appendChild(d); d.showModal(); d.querySelector('[data-v="1"]').focus();
    });
  }

  /* ---- Bouton occupé : désactivé pendant la requête, pas de double envoi ---- */
  async function busy(btn, fn){
    if (!btn || btn.getAttribute('aria-busy') === 'true') return;
    btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
    try { return await fn(); }
    finally { if (btn.isConnected){ btn.removeAttribute('aria-busy'); btn.disabled = false; } }
  }

  /* ---- Dates lisibles : « 2026-12-10 08:30 » -> « jeu. 10 déc. 2026 · 08:30 » ---- */
  function day(d){
    const [a, t] = String(d).split(' ');
    const dt = new Date(a + 'T12:00:00');
    if (isNaN(dt)) return String(d);
    const s = dt.toLocaleDateString('fr-FR', {weekday:'short', day:'numeric', month:'short', year:'numeric'});
    return t ? s + ' · ' + t : s;
  }

  /* ---- Carte d'embarquement ----
     o : {id, route: "Abidjan - Paris", departure: "2026-12-12 08:40", seat, name, code, rows} */
  const IATA = {abidjan:'ABJ', paris:'CDG', dakar:'DSS', casablanca:'CMN', accra:'ACC', lagos:'LOS', bamako:'BKO', ouagadougou:'OUA', lome:'LFW', cotonou:'COO',
    douala:'DLA', nairobi:'NBO', johannesburg:'JNB', londres:'LHR', bruxelles:'BRU', madrid:'MAD', 'new york':'JFK', dubai:'DXB', istanbul:'IST', 'le caire':'CAI',
    'addis-abeba':'ADD', conakry:'CKY', libreville:'LBV', kinshasa:'FIH', marseille:'MRS', lyon:'LYS', geneve:'GVA', montreal:'YUL', niamey:'NIM', monrovia:'ROB', freetown:'FNA'};
  const iata = city => { const k = String(city).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim(); return IATA[k] || k.replace(/[^a-z]/g, '').slice(0, 3).toUpperCase(); };
  const PLANE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg>';
  function bars(cv, text){   // motif graphique dérivé du code (décoratif : le code reste lisible en clair)
    const dpr = Math.min(devicePixelRatio || 1, 2), w = cv.clientWidth || 180, h = cv.clientHeight || 64;
    cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.scale(dpr, dpr); g.fillStyle = '#0B2240';
    let x = 0, s = 7; const src = (text + '·baobab').split('').map(c => c.charCodeAt(0));
    for (let i = 0; x < w; i++){ s = (s * 31 + src[i % src.length]) % 997; const bw = 1 + s % 3; if (i % 2 === 0) g.fillRect(x, 0, bw, h); x += bw + (s >> 3) % 2 + .5; }
  }
  function pass(o){
    const [from, to] = String(o.route || '').split(' - ');
    const [d, t] = String(o.departure || '').split(/[ T]/);
    const dt = new Date(d + 'T' + (t || '00:00') + ':00');
    const board = isNaN(dt) ? '—' : new Date(dt.getTime() - 40*60000).toTimeString().slice(0, 5);
    const n = parseInt(o.seat, 10), rows = o.rows || 24, zone = n <= rows/3 ? 'Avant' : n > 2*rows/3 ? 'Arrière' : 'Milieu';
    const l = String(o.seat).slice(-1), pos = /[AF]/.test(l) ? 'Hublot' : /[CD]/.test(l) ? 'Couloir' : 'Milieu';
    const dl = document.createElement('dialog'); dl.className = 'bp'; dl.setAttribute('aria-label', 'Carte d’embarquement, place ' + o.seat);
    dl.innerHTML = '<div class="bp-card"><div class="bp-main">' +
      '<div class="bp-top"><b><i>' + PLANE_SVG + '</i>Baobab Voyages</b><span>Carte d’embarquement</span></div>' +
      '<div class="bp-route"><div><b>' + esc(iata(from)) + '</b><small>' + esc(from) + '</small></div><div class="bp-path">' + PLANE_SVG + '</div><div class="r"><b>' + esc(iata(to || '')) + '</b><small>' + esc(to || '') + '</small></div></div>' +
      '<div class="bp-grid">' +
        '<div><span>Passager</span><b>' + esc(o.name) + '</b></div>' +
        '<div><span>Vol</span><b>' + esc(o.id) + '</b></div>' +
        '<div><span>Date</span><b>' + esc(day(d)) + '</b></div>' +
        '<div><span>Départ</span><b>' + esc(t || '—') + '</b></div>' +
        '<div><span>Embarquement</span><b>' + esc(board) + '</b></div>' +
        '<div><span>Cabine</span><b>' + esc(zone + ' · ' + pos) + '</b></div>' +
      '</div></div>' +
      '<div class="bp-stub"><span>Siège</span><div class="bp-seat">' + esc(o.seat) + '</div><canvas aria-hidden="true"></canvas><span>Code de réservation</span><code>' + esc(o.code) + '</code></div></div>' +
      '<div class="bp-actions"><button class="btn" type="button" data-a="print">Imprimer</button><button class="btn g" type="button" data-a="close">Fermer</button></div>';
    document.body.appendChild(dl);
    dl.addEventListener('click', e => {
      const a = e.target.closest('[data-a]'); if (e.target === dl) dl.close();
      if (!a) return;
      if (a.dataset.a === 'close') dl.close();
      else { document.body.classList.add('print-bp'); window.print(); document.body.classList.remove('print-bp'); }
    });
    dl.addEventListener('close', () => dl.remove());
    dl.showModal();
    requestAnimationFrame(() => bars(dl.querySelector('canvas'), o.code || ''));
    dl.querySelector('[data-a="close"]').focus();
    return dl;
  }

  /* ---- Titres « décodés » : les lettres se fixent une à une quand le titre apparaît ----
     Les largeurs sont figées pendant l'effet pour que la mise en page ne bouge pas. */
  const GLYPHS = 'ABCDEFGHJKLMNPRSTUVXYZ0123456789#%+';
  const rnd = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];
  function decode(el){
    if (el.dataset.dc) return; el.dataset.dc = '1';
    const text = el.textContent.trim(), words = text.split(' '), chars = [];
    el.textContent = '';
    const sr = document.createElement('span'); sr.className = 'sr'; sr.textContent = text; el.appendChild(sr);
    const vis = document.createElement('span'); vis.setAttribute('aria-hidden', 'true');
    words.forEach((w, wi) => {
      const ws = document.createElement('span'); ws.className = 'dc-w';
      [...w].forEach(ch => { const c = document.createElement('span'); c.className = 'dc-c'; c.textContent = ch; ws.appendChild(c); chars.push({c, ch}); });
      vis.appendChild(ws);
      if (wi < words.length - 1) vis.appendChild(document.createTextNode(' '));
    });
    el.appendChild(vis);
    chars.forEach(o => { o.w = o.c.getBoundingClientRect().width; });
    chars.forEach(o => { o.c.style.width = o.w + 'px'; });
    el.classList.remove('dc-pre');
    const t0 = performance.now(), total = Math.min(1100, 380 + chars.length * 24);
    let last = 0;
    (function step(now){
      const t = now - t0; let done = true;
      if (now - last > 45 || t >= total){
        last = now;
        chars.forEach((o, i) => {
          const at = 220 + (i / chars.length) * (total - 220);
          if (t >= at || /[^A-Za-zÀ-ÿ0-9]/.test(o.ch)) o.c.textContent = o.ch; else { o.c.textContent = rnd(); done = false; }
        });
      } else done = false;
      if (done || t >= total + 60){ chars.forEach(o => { o.c.textContent = o.ch; o.c.style.width = ''; }); return; }
      requestAnimationFrame(step);
    })(t0);
  }
  function decodeHeadings(){
    const list = [...document.querySelectorAll('h1, main h2')].filter(h => !h.closest('.panel, dialog, .side'));
    if (still || !('IntersectionObserver' in window)) return;
    list.forEach(h => h.classList.add('dc-pre'));
    const io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting){ io.unobserve(e.target); (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => decode(e.target)); }
    }), {rootMargin: '0px 0px -8% 0px'});
    list.forEach(h => io.observe(h));
  }

  buildHeader();
  const main = document.querySelector('main');
  if (main) buildFooter();
  headerState(window.scrollY || 0);
  addEventListener('scroll', () => headerState(window.scrollY || 0), {passive: true});
  addEventListener('resize', () => headerState(window.scrollY || 0));
  decodeHeadings();
  spotlight();

  window.BV = {$, esc, call, session, mine, theme, headerState, toast, ask, busy, day, pass, iata, loadPhotos(){ /* plus de photo : le nouveau design est dessiné */ }};
})();
