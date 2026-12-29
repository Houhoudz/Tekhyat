/*
 * Tekhyat enhancements: rear-view mirror, arrow (D-Pad) driving, Android / phone hardening.
 *
 * The game bundle is minified and has no sources, so nothing in it is edited. This script runs
 * right after it (deferred, same origin, works offline, no Electron IPC) and uses the handle the
 * bundle already exposes: window.__tekhyat = { game, ready }.
 * If the bundle is rebuilt, check the members listed in attach().
 */
(() => {
  'use strict';

  const params = new URLSearchParams(location.search);
  const NATIVE = !!window.Capacitor?.isNativePlatform?.() || params.has('phone');   // same test as the game
  const TOUCH = NATIVE || matchMedia('(pointer: coarse)').matches;
  const ui = document.getElementById('ui');
  const view = document.getElementById('view');

  /* ---------- 1. No WebGL: say so instead of a frozen loading screen ---------- */
  const hasWebGL2 = () => {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return !!gl;
    } catch { return false; }
  };
  const tk = window.__tekhyat;
  if (!tk?.game) {
    if (!hasWebGL2()) {
      const box = document.createElement('div');
      box.className = 'tk-nogl';
      box.innerHTML = '<b>TEKHYAT N11</b><p dir="rtl" lang="ar">جهازك ما يدعمش WebGL 2. حدّث «Android System WebView» أو المتصفح، وعاود افتح اللعبة.</p><p>WebGL 2 indisponible : mettez à jour Android System WebView ou votre navigateur.</p>';
      document.body.append(box);
    }
    return;
  }
  const game = tk.game;

  /* ---------- 2. Page hardening (touch devices only: the desktop stays as it was) ---------- */
  if (TOUCH) {
    document.documentElement.classList.add('tk-touch');
    const editable = (t) => t instanceof Element && !!t.closest('input, textarea');
    for (const type of ['contextmenu', 'selectstart', 'dragstart', 'dblclick']) {
      document.addEventListener(type, (e) => { if (!editable(e.target)) e.preventDefault(); });
    }
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    // two-finger pinch zoom; one-finger scrolling of panels keeps working
    document.addEventListener('touchmove', (e) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  }

  // Android WebView only counts the *end* of a touch as a user gesture for audio.
  for (const type of ['pointerup', 'touchend', 'click']) {
    window.addEventListener(type, () => { if (!document.hidden) game.sound.start(); }, { capture: true, passive: true });
  }

  /* ---------- 3. Pause drawing and sound in the background (phones) ---------- */
  let asleep = false;
  const sleep = () => {
    if (asleep || !game.live0) return;
    asleep = true;
    game.pause();
    game.sound.sleep(true);
    game.renderer.setAnimationLoop(null);
  };
  const wake = () => {
    if (!asleep || document.hidden) return;
    asleep = false;
    game.last = performance.now();                 // no giant time step on the first frame back
    game.sound.sleep(false);
    game.renderer.setAnimationLoop((t) => game.tick(t));
  };
  if (TOUCH) {
    document.addEventListener('visibilitychange', () => (document.hidden ? sleep() : wake()));
    window.addEventListener('blur', sleep);
    window.addEventListener('focus', wake);
    window.addEventListener('pageshow', wake);
    window.addEventListener('pointerdown', wake, true);   // some WebViews never send "focus"
    window.visualViewport?.addEventListener('resize', () => game.resize());
  }

  /* ---------- 4. Phone pixel ratio ceiling (the game's own quality tiers stay) ---------- */
  if (NATIVE) {
    const grade = game.grade.bind(game);
    game.grade = (name) => {
      grade(name);
      if (game.dprCap > 2) { game.dprCap = 2; game.applySize(); }
    };
  }

  /* ---------- 5. Settings (same panel and storage as the game: localStorage "tekhyat.<id>") ---------- */
  const onOff = (onTip, offTip) => [
    { id: 'on', ar: 'نعم', fr: 'Oui', tip: onTip },
    { id: 'off', ar: 'لا', fr: 'Non', tip: offTip },
  ];
  const SETTINGS = [
    { id: 'controls', ar: 'نظام التحكم', fr: 'Contrôles', def: 'wheel', options: [
      { id: 'wheel', ar: 'المقود', fr: 'Volant', tip: 'المقود العادي · Le volant tactile d’origine' },
      { id: 'arrows', ar: 'الأسهم', fr: 'Flèches', tip: 'أزرار في الشاشة اللمسية. في البيسي: الأسهم أو WASD و Space · Flèches à l’écran tactile ; au clavier : flèches ou WASD, Espace' },
    ] },
    { id: 'vibrate', ar: 'الاهتزاز', fr: 'Vibration', def: 'on', options: onOff('هزة خفيفة مع كل ضغطة · Petite vibration à chaque flèche', 'بلا اهتزاز · Sans vibration') },
    { id: 'mirror', ar: 'المرآة الخلفية', fr: 'Rétroviseur', def: 'on', options: onOff('تشوف اللي موراك · Voir derrière vous', 'بلا مرآة، أخف على التيليفون · Plus léger') },
    { id: 'mirrorq', ar: 'جودة المرآة', fr: 'Qualité rétro', def: TOUCH ? 'low' : 'high', options: [
      { id: 'low', ar: 'منخفضة', fr: 'Basse', tip: '10 صور في الثانية، دقة أقل · 10 images/s, moins net' },
      { id: 'high', ar: 'عالية', fr: 'Haute', tip: 'أوضح (15 صورة في الثانية على التيليفون) · Plus nette (15 images/s sur téléphone)' },
    ] },
  ];
  SETTINGS.push({ id: 'camdist', ar: 'قرب الكاميرا', fr: 'Zoom caméra', def: '1', options: [
    ['1', 'بعيدة', 'Loin'], ['0.85', 'متوسطة', 'Moyenne'], ['0.72', 'قريبة', 'Proche'], ['0.6', 'قريبة بزاف', 'Très proche'],
  ].map(([id, ar, fr]) => ({ id, ar, fr, tip: `${ar} · ${fr}` })) });
  SETTINGS.push({ id: 'goon', ar: 'كمّل بعد الخبطة', fr: 'Continuer après un choc', def: 'off', options: onOff('تخبط وتكمّل طريقك · On continue après un choc', 'الخبطة توقف اللعبة · Le choc arrête la partie') });
  const settings = game.hud.settings;
  for (const def of SETTINGS) {
    let saved = null;
    try { saved = localStorage.getItem(`tekhyat.${def.id}`); } catch { /* private mode */ }
    const known = def.options.some((o) => o.id === saved);
    settings.list.push(def);
    settings.values.set(def.id, known ? saved : def.def);
    if (known) settings.chosen.add(def.id);
    game.hud.sets.row(def);
  }

  /* ---------- 6. Arrow / D-Pad driving (keyboard arrows, WASD and Space are already in the game) ---------- */
  const input = game.input;
  const touchLayer = ui.querySelector('#touch');
  const ICON = { left: 'M30 8 12 24l18 16z', right: 'M18 8l18 16-18 16z', up: 'M8 32l16-20 16 20z', down: 'M8 16l16 20 16-20z' };
  const LABEL = { left: 'Gauche', right: 'Droite', up: 'Accélérer', down: 'Freiner / reculer' };
  const pad = document.createElement('div');
  pad.className = 'tk-pad';
  pad.innerHTML = [['steerpad', ['left', 'right']]].map(([group, keys]) =>
    `<div class="tk-${group}">${keys.map((k) => `<button type="button" tabindex="-1" data-k="${k}" aria-label="${LABEL[k]}"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="${ICON[k]}"/></svg></button>`).join('')}</div>`).join('');
  touchLayer.append(pad);

  const fingers = new Map();                       // pointerId -> { group, key }
  const held = new Set();
  const apply = () => {
    const now = new Set([...fingers.values()].map((f) => f.key).filter(Boolean));
    for (const k of ['left', 'right']) {
      const on = now.has(k);
      if (on === held.has(k)) continue;
      on ? held.add(k) : held.delete(k);
      pad.querySelector(`[data-k="${k}"]`).classList.toggle('in', on);
      if (on && settings.get('vibrate') === 'on') { try { navigator.vibrate?.(12); } catch { /* not allowed */ } }
      input.touch.steer = +held.has('left') - +held.has('right');   // the game counts left as positive
    }
  };
  // the arrow of one cluster under the finger: sliding from ◀ to ▶ works without lifting
  const keyAt = (group, x, y) => {
    for (const b of group.children) {
      const r = b.getBoundingClientRect();
      if (x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8) return b.dataset.k;
    }
    return null;
  };
  for (const group of pad.children) {
    group.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      input.touchUsed = true;
      try { group.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
      fingers.set(e.pointerId, { group, key: keyAt(group, e.clientX, e.clientY) });
      apply();
    });
    group.addEventListener('pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      f.key = keyAt(group, e.clientX, e.clientY);
      apply();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      group.addEventListener(type, (e) => { if (fingers.delete(e.pointerId)) apply(); });
    }
  }
  // the game drops all touch input on pause / crash / blur: forget our fingers at the same time
  const release = input.releaseTouch.bind(input);
  input.releaseTouch = () => { fingers.clear(); apply(); release(); };

  settings.watch('goon', (v) => { window.tkGoOn = v === 'on'; });
  settings.watch('camdist', (v) => { window.tkCamK = Number(v) || 1; });
  settings.watch('controls', (mode) => {
    input.releaseTouch();
    ui.classList.toggle('tk-arrows', mode === 'arrows');
  });

  /* ---------- Continue from the crash screen ---------- */
  const go = document.createElement('button');
  go.type = 'button';
  go.className = 'primary';
  go.textContent = 'كمّل الطريق · Continuer';
  ui.querySelector('#crash .row').prepend(go);
  go.addEventListener('click', () => {
    if (game.state !== 'crashed' || game.mode === 'duel') return;
    const p = game.phys;
    const cars = game.sim.cars;                     // clear the road around us, or we crash again at once
    for (let i = cars.length - 1; i >= 0; i--) if (cars[i] !== game.player && Math.abs(cars[i].s - p.s) < 40) cars.splice(i, 1);
    p.u = 8; p.psi = p.r = p.vy = 0; p.x *= 0.85;
    game.scrape = game.crashYaw = game.crashVx = 0;
    game.slowmo = 1;
    game.tkSafe = performance.now() + 3000;
    game.settled = false;                           // so the rest of the run is saved too
    game.hud.hideCrash();
    game.go('driving');
    game.prev = game.cur = game.snap();
    game.chase.reset(p);
  });

  /* ---------- 7. Rear-view mirror, top centre ---------- */
  // The game already renders a real 3D mirror (second camera, scissored viewport) but switches it
  // off in the Android app. We turn it on there, and on phones we limit its frame rate: each update
  // is copied to a small 2D canvas laid over the same spot, which stays up between updates.
  tk.ready.then(() => {
    const mirror = game.mirror;
    const frame = game.hud.mirrorEl;
    const still = document.createElement('canvas');
    still.className = 'tk-still';
    frame.prepend(still);
    const ctx = still.getContext('2d', { alpha: false });
    const draw = mirror.render.bind(mirror);
    let last = 0, fresh = false, step = 0, slowSince = 0, prev = 0;
    const SCALES = [1, 0.75, 0.55];                // steps down on weak phones

    Object.defineProperty(game, 'glass', {
      configurable: true,
      get() { return settings.get('mirror') === 'on' && (this.state === 'driving' || this.state === 'paused') && !this.freeCam; },
    });

    mirror.render = (renderer, ...rest) => {
      const high = settings.get('mirrorq') === 'high';
      if (high && !TOUCH) { still.hidden = true; return draw(renderer, ...rest); }   // desktop: as before
      still.hidden = false;
      const now = performance.now();
      // frames keep arriving late for 4 s while driving: give the mirror less work
      if (game.state === 'driving' && now - prev > 36 && now - prev < 500) {
        slowSince ||= now;
        if (now - slowSince > 4000 && step < SCALES.length - 1) { step++; slowSince = 0; }
      } else if (now - prev < 25) slowSince = 0;
      prev = now;
      if (fresh && now - last < 1000 / (high && step === 0 ? 15 : 10) - 4) return;
      if (mirror.box.w < 20) mirror.measure();
      const box = mirror.box;
      if (box.w < 20) return;
      last = now;
      const scale = (high ? 1 : 0.75) * SCALES[step];
      const small = { x: box.x, y: box.y, w: Math.floor(box.w * scale), h: Math.floor(box.h * scale) };
      mirror.box = small;
      try { draw(renderer, ...rest); } finally { mirror.box = box; }
      const src = renderer.domElement;
      const k = src.width / window.innerWidth;     // CSS px -> drawing buffer px
      const sw = Math.max(1, Math.floor(small.w * k)), sh = Math.max(1, Math.floor(small.h * k));
      if (still.width !== sw || still.height !== sh) { still.width = sw; still.height = sh; }
      ctx.drawImage(src, Math.round(small.x * k), Math.round(src.height - (small.y + small.h) * k), sw, sh, 0, 0, sw, sh);
      fresh = true;
    };

    const relayout = () => {
      const on = settings.get('mirror') === 'on';
      ui.classList.toggle('tk-mirror-on', on);
      ui.classList.toggle('tk-mirror-off', !on);
      fresh = false;
      step = 0;
      requestAnimationFrame(() => mirror.measure());
    };
    settings.watch('mirror', relayout);
    settings.watch('mirrorq', relayout);
    const resize = game.resize.bind(game);
    game.resize = () => { fresh = false; resize(); };
  }).catch(() => { /* the game shows its own start-up error */ });

  view.addEventListener('webglcontextrestored', () => game.mirror?.measure());
})();
