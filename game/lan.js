// Drive with friends on the same Wi-Fi or hotspot: no server, no internet.
// Every phone broadcasts where its car is a dozen times a second (the Android side is in
// android-app/MainActivity.java, window.TkLan); the others draw it on their own road.
// Each player keeps their own traffic, and the friends' cars are not solid: you pass through them.
(() => {
  'use strict';
  const tk = window.__tekhyat;
  if (!tk?.ready) return;

  const RATE = 1 / 12, TIMEOUT = 3500, MAX_PEERS = 7, PALETTE = 2e6;
  const COLORS = ['#e9b44c', '#5fb3c4', '#e0605a', '#7be59a', '#b69cf0', '#f08ac0', '#f4f1e8'];
  const me = Math.random().toString(36).slice(2, 10);
  const peers = new Map();
  const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } };
  const clean = (name) => String(name ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 14);
  const number = (v, lo, hi) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : null);

  let on = false, name = clean(read('tekhyat.lanname', '')) || `لاعب ${1 + Math.floor(Math.random() * 99)}`;
  const link = () => window.TkLan;

  /** distance from my car to theirs along the road, which closes on itself */
  const ahead = (from, to) => {
    const loop = window.tkLoop || 1e9;
    return ((((to - from) % loop) + loop * 1.5) % loop) - loop / 2;
  };

  function receive(text, now) {
    let p;
    try { p = JSON.parse(text); } catch { return; }
    if (p?.g !== 'tekhyat1' || typeof p.id !== 'string' || p.id === me || p.id.length > 12) return;
    if (p.bye) { peers.delete(p.id); return; }
    const s = number(p.s, -1e7, 1e7), x = number(p.x, -40, 40), v = number(p.v, -10, 110), yaw = number(p.a, -1.5, 1.5);
    if (s === null || x === null || v === null || yaw === null) return;
    let peer = peers.get(p.id);
    if (!peer) {
      if (peers.size >= MAX_PEERS) return;
      const used = new Set([...peers.values()].map((o) => o.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      peer = { slot, x, spin: 0 };
      peers.set(p.id, peer);
    }
    Object.assign(peer, { name: clean(p.n) || '؟', map: String(p.m), car: String(p.c), s, tx: x, v, yaw, brake: !!p.b, at: now });
  }

  function label(el, text) { if (el.textContent !== text) el.textContent = text; }

  tk.ready.then(() => {
    const game = tk.game, traffic = game.traffic;
    const bar = document.querySelector('.tr');
    if (!traffic || !bar) return;

    // ---- button and panel
    const open = document.createElement('button');
    open.id = 'tklan';
    open.title = 'Jouer à plusieurs · لعب جماعي';
    open.textContent = '👥';
    bar.prepend(open);

    const box = document.createElement('div');
    box.className = 'tk-lan hide';
    box.innerHTML = `<b>لعب جماعي · نفس الويفي</b>
      <label>اسمك <input id="tklan-name" maxlength="14" autocomplete="off"></label>
      <button id="tklan-toggle"></button><p id="tklan-info"></p><div id="tklan-list"></div>`;
    bar.parentElement.append(box);
    const input = box.querySelector('#tklan-name'), toggle = box.querySelector('#tklan-toggle');
    const info = box.querySelector('#tklan-info'), list = box.querySelector('#tklan-list');
    input.value = name;
    for (const type of ['keydown', 'keyup']) input.addEventListener(type, (e) => e.stopPropagation());
    input.addEventListener('change', () => { name = clean(input.value) || name; input.value = name; write('tekhyat.lanname', name); });

    function set(value) {
      if (value && !link()) return;
      if (value && !link().start()) { info.textContent = 'ما قدرتش نفتح الشبكة. تأكد بلي الويفي شاعل.'; return; }
      if (!value && on) { link().send(JSON.stringify({ g: 'tekhyat1', id: me, bye: 1 })); link().stop(); peers.clear(); }
      on = value;
      write('tekhyat.lan', on ? 'on' : 'off');
      refresh();
    }
    toggle.onclick = () => { toggle.blur(); set(!on); };
    open.onclick = () => { open.blur(); box.classList.toggle('hide'); refresh(); };

    // ---- labels over the friends' cars and the list of players
    const tags = new Map();
    const layer = document.createElement('div');
    layer.className = 'tk-tags';
    bar.parentElement.append(layer);

    function rows() {
      return [...peers.entries()].map(([id, p]) => {
        const same = p.map === game.mapId;
        return { id, p, same, d: same ? ahead(game.phys.s, p.s) : null };
      });
    }

    /** go next to a friend who is too far to see */
    function join(id) {
      const p = peers.get(id);
      if (!p || game.state !== 'driving' || p.map !== game.mapId) return;
      const phys = game.phys;
      phys.s += ahead(phys.s, p.s) - 14;
      phys.x = p.x > 0 ? p.x - 3.6 : p.x + 3.6; // the lane beside theirs, towards the middle
      phys.psi = 0;
      phys.u = Math.max(0, Math.min(p.v, 22));
      box.classList.add('hide');
    }

    function refresh() {
      toggle.textContent = on ? 'حبّس' : 'شعّل';
      toggle.classList.toggle('on', on);
      toggle.disabled = !link();
      if (!link()) label(info, 'متوفر غير في تطبيق Android.');
      else if (!on) label(info, 'كامل لازم يكونو في نفس الويفي (ولا بارطاج تاع واحد فيكم).');
      else label(info, peers.size ? `${peers.size + 1} لاعبين` : 'راني نحوس على صحابك…');

      const found = on ? rows() : [];
      // rebuild only when the set of players changes, so a tap is not lost
      const key = found.map((r) => `${r.id}${r.same}`).join();
      if (list.dataset.key !== key) {
        list.dataset.key = key;
        list.replaceChildren(...found.map(({ id, p, same }) => {
          const row = document.createElement('button');
          row.dataset.id = id;
          row.style.borderColor = COLORS[p.slot];
          row.disabled = !same;
          row.onclick = () => join(id);
          return row;
        }));
      }
      found.forEach(({ p, same, d }, i) => {
        const where = !same ? 'في خريطة أخرى' : `${d >= 0 ? '▲' : '▼'} ${Math.round(Math.abs(d))} m · روح عندو`;
        label(list.children[i], `${p.name} — ${where}`);
      });
    }

    function drawTags() {
      const show = on && game.state === 'driving' && !game.freeCam;
      const camera = game.chase.cam, seen = new Set();
      if (show) {
        for (const { id, p, same, d } of rows()) {
          if (!same || d < -40 || d > 320) continue;
          const at = camera.position.clone().set(p.x, 2.1, d).project(camera);
          if (at.z > 1 || Math.abs(at.x) > 1 || Math.abs(at.y) > 1) continue;
          let tag = tags.get(id);
          if (!tag) { tag = document.createElement('span'); tags.set(id, tag); layer.append(tag); }
          label(tag, p.name);
          tag.style.borderColor = COLORS[p.slot];
          tag.style.transform = `translate(${((at.x + 1) / 2) * innerWidth}px, ${((1 - at.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
          seen.add(id);
        }
      }
      for (const [id, tag] of tags) if (!seen.has(id)) { tag.remove(); tags.delete(id); }
    }

    // ---- the friends' cars join the traffic that gets drawn (not the traffic that gets simulated)
    const kindOf = (car) => {
      const kinds = game.sim.kinds;
      for (const id of [car, 'golf7']) { const k = kinds.findIndex((kind) => kind.id === id); if (k >= 0) return k; }
      return 0;
    };
    const render = traffic.render;
    traffic.render = function (s, ...rest) {
      if (!on || !peers.size || this.ghosts) return render.call(this, s, ...rest);
      const extra = rows().filter((r) => r.same).map(({ p, d }) => ({
        id: -1 - p.slot, kind: kindOf(p.car), s: s + d, x: p.x, v: 0, yaw: p.yaw, spin: p.spin,
        color: PALETTE + p.slot, plate: p.slot, brake: p.brake, blink: 0, haz: 0, acc: 0, lean: 0,
      }));
      this.ghosts = this.sim.cars.concat(extra);
      try { return render.call(this, s, ...rest); } finally { this.ghosts = null; }
    };

    // ---- send, receive and smooth
    let sent = 0, listed = 0, last = performance.now();
    function frame(now) {
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
      last = now;
      if (!on) { if (tags.size) drawTags(); return; }
      let incoming = [];
      try { incoming = JSON.parse(link().poll()); } catch { /* nothing to read */ }
      for (const text of incoming) receive(text, now);
      for (const [id, p] of peers) {
        if (now - p.at > TIMEOUT) { peers.delete(id); continue; }
        // carry on at the last known speed until the next packet, and glide sideways
        const step = now - p.at < 500 ? p.v * dt : 0;
        p.s += step;
        p.spin += step / 0.32;
        p.x += (p.tx - p.x) * Math.min(1, dt * 12);
      }
      const phys = game.phys, driving = game.state === 'driving' || game.state === 'paused';
      sent += dt;
      if (sent >= RATE && phys && driving) {
        sent = 0;
        const moving = game.state === 'driving';
        const reversing = phys.tkRev ? -(phys.tkV || 0) : null;
        const round = (v) => Math.round(v * 100) / 100;
        link().send(JSON.stringify({
          g: 'tekhyat1', id: me, n: name, m: game.mapId, c: game.spec?.id ?? 'golf7',
          s: round(phys.s), x: round(phys.x), v: round(moving ? reversing ?? phys.u : 0), a: round(phys.psi),
          b: phys.brake > 0.1 ? 1 : 0,
        }));
      }
      drawTags();
      listed += dt;
      if (listed > 0.3) { listed = 0; if (!box.classList.contains('hide')) refresh(); }
    }
    requestAnimationFrame(frame);

    if (read('tekhyat.lan', 'off') === 'on') set(true);
  });
})();
