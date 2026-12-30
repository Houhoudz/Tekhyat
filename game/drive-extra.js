// Reverse gear, look around with a finger, and an adjustable camera.
// Works on the running game (window.__tekhyat): the physics and camera methods are wrapped, offline.
(() => {
  const tk = window.__tekhyat;
  if (!tk) return;

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---- reverse: stop, keep holding the brake, the car backs up; gas goes forward again
  function reverse(game) {
    const proto = Object.getPrototypeOf(game.phys);
    const step = proto.step, reset = proto.reset;
    const HOLD = 1.1, TOP = 2.8; // seconds of braking at a standstill, m/s

    proto.reset = function (...args) {
      this.tkHold = 0; this.tkRev = false; this.tkV = 0;
      return reset.apply(this, args);
    };

    proto.step = function (input, dt, curve = 0, slope = 0) {
      const allowed = game.hud.settings.get('reverse') !== 'off' && !window.tkGrid; // not on a race start line
      const braking = input.brake > 0.5 && input.throttle < 0.1;
      if (!this.tkRev) {
        this.tkHold = allowed && braking && this.u < 0.3 ? (this.tkHold || 0) + dt : 0;
        if (this.tkHold < HOLD) return step.call(this, input, dt, curve, slope);
        this.tkRev = true; this.tkV = 0;
        game.hud.toast('ماشاريار · Marche arrière', 1200);
      }
      if (input.throttle > 0.1 || !allowed) {
        this.tkRev = false; this.tkHold = 0; this.tkV = 0; this.gear = 1;
        return step.call(this, input, dt, curve, slope);
      }
      const target = input.brake > 0.5 ? TOP : 0;
      this.tkV += clamp(target - this.tkV, -5 * dt, 1.8 * dt);
      const v = this.tkV, length = this.spec.wheelbase;
      this.gear = 'R';
      this.u = this.vy = this.ax = this.ay = this.sway = this.surge = this.slip = this.brake = this.throttle = 0;
      this.rpm += (this.spec.idle + v * 420 - this.rpm) * Math.min(1, dt * 8);
      this.steer += clamp(clamp(input.steer, -1, 1) - this.steer, -3 * dt, 3 * dt);
      this.delta = this.steer * this.maxSteer(3);
      this.r = -v * Math.tan(this.delta) / length;
      this.psi = clamp(this.psi + (this.r + curve * v * Math.cos(this.psi) / (1 - curve * this.x)) * dt, -1.4, 1.4);
      this.s = Math.max(0, this.s - v * Math.cos(this.psi) * dt);
      this.x -= v * Math.sin(this.psi) * dt;
      // let the body settle on its springs
      const settle = Math.exp(-6 * dt);
      this.roll *= settle; this.pitch *= settle; this.heave *= settle;
      this.rollV = this.pitchV = this.heaveV = 0;
      this.wheelSpin -= (v / 0.315) * dt;
      this.rearSpin = this.wheelSpin;
    };
  }

  // ---- camera: per-view height / distance / tilt, plus looking around by dragging
  const INSIDE = ['cockpit', 'hood', 'phone'];
  const STORE = 'tekhyat.camadj';
  let adjust = {};
  try { adjust = JSON.parse(localStorage.getItem(STORE)) || {}; } catch { /* keep defaults */ }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(adjust)); } catch { /* storage blocked */ } };
  // the cockpit starts pulled back and looking a little down, so the dashboard is in the picture
  const BASE = { cockpit: { d: -0.06, t: -0.07 } };
  const current = (mode) => ({ h: 0, d: 0, t: 0, ...BASE[mode], ...adjust[mode] });
  const LIMITS = {
    inside: { h: [0.04, -0.2, 0.36], d: [0.05, -0.2, 0.35], t: [0.035, -0.28, 0.28] },
    outside: { h: [0.25, -0.75, 3], d: [0.6, -2.4, 6], t: [0.035, -0.28, 0.28] },
  };

  const look = { yaw: 0, pitch: 0, pointer: null, x: 0, y: 0 };

  function camera(game) {
    const chase = game.chase, update = chase.update;
    chase.update = function (dt, x, ...rest) {
      update.call(this, dt, x, ...rest);
      const cam = this.cam, inside = INSIDE.includes(this.mode), a = current(this.mode);
      if (look.pointer === null) {
        const back = Math.exp(-5 * dt);
        look.yaw *= back; look.pitch *= back;
      }
      if (!a.h && !a.d && !a.t && Math.abs(look.yaw) < 1e-3 && Math.abs(look.pitch) < 1e-3) return;

      // forward direction on the ground, before any turning of the head
      const forward = cam.getWorldDirection(cam.position.clone());
      forward.y = 0; forward.normalize();
      cam.position.y += a.h;
      cam.position.addScaledVector(forward, -a.d * (inside ? -1 : 1));
      // outside: tip down as the camera rises so the car stays in the picture
      const tip = inside ? 0 : -Math.atan(a.h / (7 + a.d)) * 0.7;

      const up = cam.position.clone().set(0, 1, 0);
      if (!inside) {
        // swing round the car
        const px = cam.position.x - x, pz = cam.position.z;
        const c = Math.cos(look.yaw), s = Math.sin(look.yaw);
        cam.position.x = x + px * c + pz * s;
        cam.position.z = -px * s + pz * c;
      }
      cam.rotateOnWorldAxis(up, look.yaw);
      cam.rotateX(a.t + tip + look.pitch);
    };

    const canvas = document.querySelector('canvas');
    const active = () => game.state === 'driving' && !game.freeCam;
    canvas.addEventListener('pointerdown', (e) => {
      if (look.pointer !== null || !active()) return;
      look.pointer = e.pointerId; look.x = e.clientX; look.y = e.clientY;
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== look.pointer) return;
      const limit = INSIDE.includes(game.chase.mode) ? 1.75 : 3.1;
      look.yaw = clamp(look.yaw - ((e.clientX - look.x) / innerWidth) * 3.4, -limit, limit);
      look.pitch = clamp(look.pitch - ((e.clientY - look.y) / innerHeight) * 0.9, -0.35, 0.35);
      look.x = e.clientX; look.y = e.clientY;
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (e) => { if (e.pointerId === look.pointer) look.pointer = null; });
    }
    addEventListener('blur', () => { look.pointer = null; });
  }

  // ---- on-screen camera adjustment panel
  function panel(game) {
    const bar = document.querySelector('.tr');
    if (!bar) return;
    const open = document.createElement('button');
    open.id = 'tkcam';
    open.title = 'Régler la caméra · عدل الكاميرا';
    open.textContent = '🎥';
    bar.prepend(open);

    const box = document.createElement('div');
    box.className = 'tk-cam hide';
    const buttons = [
      ['h', 1, '⬆ طلّع'], ['h', -1, '⬇ هبّط'], ['d', 1, '➖ بعّد'], ['d', -1, '➕ قرّب'],
      ['t', 1, '↗ ميّل لفوق'], ['t', -1, '↘ ميّل لتحت'], [null, 0, '↺ كيما كانت'], [null, 1, '✔ خلاص'],
    ];
    for (const [key, dir, label] of buttons) {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.a = key ? `${key}${dir > 0 ? '+' : '-'}` : dir ? 'done' : 'reset';
      b.onclick = () => {
        b.blur();
        const mode = game.chase.mode;
        if (!key) {
          if (dir) box.classList.add('hide');
          else { delete adjust[mode]; save(); }
          return;
        }
        const [stepSize, lo, hi] = LIMITS[INSIDE.includes(mode) ? 'inside' : 'outside'][key];
        const a = current(mode);
        // "farther" moves the eye back: inside views count d forward, outside views count it backward
        const sign = key === 'd' && INSIDE.includes(mode) ? -dir : dir;
        a[key] = Math.round(clamp(a[key] + sign * stepSize, lo, hi) * 1000) / 1000;
        adjust[mode] = a;
        save();
      };
      box.append(b);
    }
    open.onclick = () => { open.blur(); box.classList.toggle('hide'); };
    bar.parentElement.append(box);
  }

  tk.ready.then(() => {
    const game = tk.game, settings = game.hud.settings;
    const def = { id: 'reverse', ar: 'ماشاريار', fr: 'Marche arrière', def: 'on', options: [
      { id: 'on', ar: 'إيه', fr: 'Oui', tip: 'Arrêté, garde le frein · احبس وخلي رجلك على الفران' },
      { id: 'off', ar: 'لا', fr: 'Non', tip: 'بلا ماشاريار' },
    ] };
    let saved = null;
    try { saved = localStorage.getItem('tekhyat.reverse'); } catch { /* storage blocked */ }
    settings.list.push(def);
    settings.values.set(def.id, saved === 'off' ? 'off' : 'on');
    game.hud.sets.row(def);
    reverse(game);
    // inside the car the touch controls turn see-through, so they do not hide the dashboard
    setInterval(() => {
      document.body.classList.toggle('tk-incar', game.chase.mode === 'cockpit' && game.state === 'driving');
      if (window.tkDriverView) window.tkDriverView.value = game.chase.mode === 'cockpit' ? 1 : 0;
    }, 400);
    // Scraping a barrier while stopped pushes the speed just below zero, which breaks the engine sound.
    const barriers = game.barriers;
    game.barriers = function (dt) {
      barriers.call(this, dt);
      if (this.phys.u < 0) this.phys.u = 0;
    };
    camera(game);
    panel(game);
  });
})();
