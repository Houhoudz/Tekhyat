// A dashboard and steering wheel of its own for every car. Original designs (no maker's logo or
// factory part is copied), built from a few shapes at run time: no downloads, offline.
// cockpit-real.js draws the instruments from the colours published here in window.tkTrim.
(() => {
  'use strict';
  const tk = window.__tekhyat;
  if (!tk?.ready) return;

  // leather, stitch, accent, trim finish, wheel shape, spokes, vents, cluster, ambient light (rgb)
  const T = (leather, stitch, accent, finish, wheel, spokes, vents, cluster, glow) =>
    ({ leather, stitch, accent, finish, wheel, spokes, vents, cluster, glow });
  const TRIMS = {
    'golf85r': T(0x14161b, 0x2f7dff, 0x1f6bff, 'carbon', 'flat', 'y', 'rect', 'digital', [0.1, 0.5, 2.6]),
    'golf75r': T(0x17181c, 0x3d8bff, 0x9fb6d8, 'carbon', 'flat', 'three', 'rect', 'digital', [0.3, 0.9, 2.4]),
    'golf7': T(0x2a2b2f, 0xc9ccd2, 0xaab0b8, 'piano', 'round', 'three', 'rect', 'analog', [1.8, 1.8, 2.0]),
    'clio4-gtline': T(0x1b1a1c, 0xd8342c, 0xc9251f, 'piano', 'flat', 'three', 'round', 'digital', [2.4, 0.15, 0.1]),
    'ibiza-fr': T(0x1c1b1d, 0xe0402f, 0xd23a2a, 'alu', 'flat', 'y', 'round', 'analog', [2.4, 0.3, 0.1]),
    'peugeot-208-gtline': T(0x1a1d22, 0x9fe04a, 0xc8d0da, 'piano', 'square', 'three', 'rect', 'digital', [0.3, 2.0, 0.6]),
    'polo-mk6': T(0x2b2d33, 0xb8bec8, 0x8f969f, 'alu', 'round', 'three', 'rect', 'digital', [0.4, 1.2, 2.2]),
    'leon-fr': T(0x17171a, 0xd9372b, 0xb9bfc6, 'alu', 'flat', 'three', 'rect', 'digital', [2.2, 0.2, 0.2]),
    'cupra': T(0x121315, 0xc58a55, 0xb87444, 'carbon', 'flat', 'y', 'rect', 'digital', [2.2, 1.0, 0.35]),
    'audi-rs3': T(0x101113, 0xe0252a, 0xd1d5da, 'carbon', 'flat', 'y', 'round', 'digital', [2.6, 0.1, 0.1]),
    'audi-a3-8v': T(0x3a2a20, 0xe2cdae, 0xc4c9cf, 'alu', 'round', 'four', 'round', 'analog', [2.2, 1.6, 1.0]),
    'renault-symbol': T(0x8c7457, 0xf0e2c4, 0xbfc3c8, 'wood', 'round', 'four', 'rect', 'classic', [2.2, 1.4, 0.5]),
    'picanto-gtline': T(0x222428, 0xf05a28, 0xe85a24, 'piano', 'flat', 'two', 'round', 'analog', [2.4, 0.8, 0.1]),
    'doblo-2025': T(0x3b4047, 0x8fa3b8, 0x7f8c9a, 'plastic', 'round', 'four', 'round', 'analog', [0.6, 1.4, 1.8]),
    'renault-master': T(0x44464b, 0xd9a441, 0x9a9da3, 'plastic', 'truck', 'two', 'rect', 'classic', [2.0, 1.3, 0.2]),
    'geely-coolray': T(0x1d1b22, 0x39d5e6, 0x2fc4d8, 'carbon', 'square', 'y', 'rect', 'digital', [0.1, 2.0, 2.2]),
    'mg5': T(0x2a1618, 0xf0d9d0, 0xc9ced4, 'alu', 'flat', 'two', 'round', 'digital', [2.4, 0.5, 0.6]),
    'hatch-ace': T(0x34353a, 0xd8d2c0, 0xa4a8ae, 'plastic', 'round', 'two', 'round', 'classic', [2.0, 1.6, 0.8]),
    'hatch-milano': T(0x5a2f26, 0xf0dcb4, 0xc7b08a, 'wood', 'round', 'three', 'round', 'classic', [2.4, 1.2, 0.3]),
  };
  const DEFAULT = T(0x2a2c31, 0xc0c6ce, 0x9aa0a8, 'plastic', 'round', 'three', 'rect', 'analog', [1.2, 1.2, 1.6]);
  const DIALS = {
    digital: { face: '#05070c', tick: '#dbe7ff', label: '#8fb4ff' },
    analog: { face: '#07090c', tick: '#eef1f4', label: '#aeb7c0' },
    classic: { face: '#e9dfc4', tick: '#2a2418', label: '#6a5a38' },
  };
  const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;
  const themeFor = (id) => {
    const t = TRIMS[id] ?? DEFAULT;
    return { id, ...t, ...DIALS[t.cluster], needle: css(t.accent === 0xd1d5da ? t.stitch : t.accent) };
  };

  const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const rgb = (hex, k = 1) => [16, 8, 0].map((b) => toLinear(((hex >> b) & 255) / 255) * k);
  const PI = Math.PI, TAU = PI * 2;
  const FINISH = {
    leather: { roughness: 0.55, metalness: 0 },
    gloss: { roughness: 0.14, metalness: 0.2 },
    metal: { roughness: 0.26, metalness: 0.92 },
    matte: { roughness: 0.85, metalness: 0 },
  };

  /** Collects triangles per finish, then turns each finish into one mesh (one draw call). */
  function builder() {
    const bins = {};
    const bin = (finish) => (bins[finish] ??= { p: [], c: [], i: [] });
    const grid = (finish, color, nu, nv, at) => {
      const b = bin(finish), first = b.p.length / 3;
      for (let u = 0; u <= nu; u++) for (let v = 0; v <= nv; v++) { b.p.push(...at(u / nu, v / nv)); b.c.push(...color); }
      for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) {
        const a = first + u * (nv + 1) + v, d = a + nv + 1;
        b.i.push(a, d, a + 1, a + 1, d, d + 1);
      }
    };
    const signed = (value, e) => Math.sign(value) * Math.abs(value) ** e;
    return {
      /** rounded box (e near 0.2), pill (0.5) or ball (1), turned by `turn` around z */
      blob(finish, hex, [x, y, z], [w, h, d], turn = 0, e = 0.22, detail = 12) {
        const c = Math.cos(turn), s = Math.sin(turn);
        grid(finish, rgb(hex), detail, detail, (u, v) => {
          const lat = (u - 0.5) * PI, lon = (v - 0.5) * TAU;
          const px = signed(Math.cos(lat), e) * signed(Math.cos(lon), e) * w / 2;
          const py = signed(Math.sin(lat), e) * h / 2;
          const pz = signed(Math.cos(lat), e) * signed(Math.sin(lon), e) * d / 2;
          return [x + px * c - py * s, y + px * s + py * c, z + pz];
        });
      },
      /** round bar following a path: point(t) for t in 0..1 */
      tube(finish, hex, point, radius, segments = 48, sides = 8) {
        const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
        const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((n) => n / l); };
        const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        grid(finish, rgb(hex), segments, sides, (u, v) => {
          const at = point(u), along = unit(sub(point(u + 0.002), point(u - 0.002)));
          const side = unit(cross(along, Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0]));
          const up = cross(side, along), a = v * TAU;
          return [0, 1, 2].map((k) => at[k] + (side[k] * Math.cos(a) + up[k] * Math.sin(a)) * radius);
        });
      },
      meshes(template) {
        const Geometry = template.geometry.constructor, Attribute = template.geometry.attributes.position.constructor;
        const Mesh = template.constructor, Material = template.material.constructor;
        return Object.entries(bins).map(([finish, b]) => {
          const geometry = new Geometry();
          geometry.setAttribute('position', new Attribute(new Float32Array(b.p), 3));
          geometry.setAttribute('color', new Attribute(new Float32Array(b.c), 3));
          geometry.setIndex(b.i);
          geometry.computeVertexNormals();
          const mesh = new Mesh(geometry, new Material({ vertexColors: true, side: 2, envMapIntensity: 0.7, ...FINISH[finish] }));
          mesh.frustumCulled = false;
          return mesh;
        });
      },
    };
  }

  function steeringWheel(t) {
    const b = builder();
    const R = { truck: 0.192, square: 0.172 }[t.wheel] ?? 0.182;
    const thick = t.wheel === 'truck' ? 0.013 : t.wheel === 'flat' ? 0.019 : 0.017;
    const ring = (radius, z = 0) => (u) => {
      const a = u * TAU, c = Math.cos(a), s = Math.sin(a);
      const e = t.wheel === 'square' ? 0.72 : 1;
      const x = Math.sign(c) * Math.abs(c) ** e * radius;
      let y = Math.sign(s) * Math.abs(s) ** e * radius;
      if (t.wheel === 'flat') y = Math.max(y, -radius * 0.74);
      if (t.wheel === 'square') y = Math.max(-radius * 0.82, Math.min(radius * 0.86, y));
      return [x, y, z];
    };
    b.tube('leather', t.leather, ring(R), thick, 72, 10);
    // stitches along the inner edge, on the driver's side
    const stitch = ring(R - thick * 0.62, -thick * 0.8);
    for (let k = 0; k < 64; k++) b.tube('matte', t.stitch, (u) => stitch((k + u * 0.55) / 64), 0.0019, 2, 4);
    if (t.finish === 'carbon' || t.wheel === 'flat') {
      // marker at twelve o'clock
      b.tube('leather', t.accent, (u) => ring(R)(0.25 + (u - 0.5) * 0.035), thick * 1.06, 6, 10);
    }
    const spoke = (angle, width, finish = 'leather', color = t.leather, from = 0.045) => {
      const tip = ring(R)((((angle / TAU) % 1) + 1) % 1), length = Math.hypot(tip[0], tip[1]) - from;
      const a = Math.atan2(tip[1], tip[0]), mid = from + length / 2;
      b.blob(finish, color, [Math.cos(a) * mid, Math.sin(a) * mid, 0.004], [length, width, 0.016], a, 0.35);
    };
    const insert = t.finish === 'wood' ? ['gloss', 0x6b4423] : t.finish === 'plastic' ? ['matte', 0x2a2d31] : ['metal', t.accent];
    if (t.spokes === 'two') {
      for (const a of [-0.16, PI + 0.16]) { spoke(a, 0.052); spoke(a - Math.sign(Math.cos(a)) * 0.13, 0.008, ...insert); }
    } else if (t.spokes === 'three') {
      spoke(0.02, 0.042); spoke(PI - 0.02, 0.042); spoke(PI * 1.5, 0.028, ...insert);
    } else if (t.spokes === 'four') {
      for (const a of [0.22, PI - 0.22, -0.55, PI + 0.55]) spoke(a, 0.024);
    } else {
      spoke(0.08, 0.04); spoke(PI - 0.08, 0.04);
      spoke(PI * 1.5 - 0.3, 0.016, ...insert); spoke(PI * 1.5 + 0.3, 0.016, ...insert);
    }
    // hub: a padded centre with a plain ring, no badge
    b.blob('leather', t.leather, [0, -0.004, -0.004], [t.wheel === 'truck' ? 0.15 : 0.118, 0.082, 0.04], 0, 0.55, 18);
    b.tube('metal', t.accent, (u) => [Math.cos(u * TAU) * 0.021, Math.sin(u * TAU) * 0.021 - 0.004, -0.026], 0.0022, 32, 6);
    // thumb buttons
    if (t.wheel !== 'truck') {
      for (const side of [-1, 1]) {
        b.blob('gloss', 0x0b0d10, [side * 0.09, 0.001, -0.008], [0.046, 0.026, 0.008], 0, 0.3);
        for (let k = 0; k < 3; k++) {
          b.blob('metal', k === 1 ? t.accent : 0xcfd3d8, [side * (0.077 + k * 0.013), 0.001, -0.013], [0.008, 0.008, 0.005], 0, 1, 6);
        }
      }
    }
    return b;
  }

  function dashboard(t) {
    const b = builder();
    // stitched leather roll along the top edge of the dashboard
    // open in front of the instruments
    for (const [from, to] of [[-0.73, 0.19], [0.53, 0.73]]) b.tube('leather', t.leather, (u) => [from + u * (to - from), 0.905, 0.452], 0.024, 24, 12);
    for (let k = 0; k < 90; k++) {
      const x = -0.71 + (k * 1.42) / 90;
      if (x > 0.18 && x < 0.54) continue;
      b.tube('matte', t.stitch, (u) => [x + u * 0.009, 0.927, 0.44], 0.0017, 1, 4);
    }
    // decor band across the dashboard, broken where the wheel column and screen sit
    const band = (from, to) => {
      const mid = (from + to) / 2, width = to - from;
      const base = { carbon: ['gloss', 0x14161a], alu: ['metal', 0xaeb4bb], wood: ['gloss', 0x6b4423], piano: ['gloss', 0x07080a], plastic: ['matte', 0x565b62] }[t.finish];
      b.blob(base[0], base[1], [mid, 0.778, 0.388], [width, 0.042, 0.016], 0, 0.15);
      const cell = 0.011;
      if (t.finish === 'carbon') {
        for (let i = 0; i < width / cell - 1; i++) for (let j = 0; j < 3; j++) {
          if ((i + j) % 2) continue;
          b.blob('gloss', 0x4a5058, [from + cell + i * cell, 0.767 + j * cell, 0.379], [cell * 0.92, cell * 0.92, 0.003], 0, 0.15, 4);
        }
      } else if (t.finish === 'wood') {
        for (let k = 0; k < 4; k++) {
          b.tube('gloss', k % 2 ? 0x8a5a30 : 0x452a14, (u) => [from + 0.01 + u * (width - 0.02), 0.766 + k * 0.008 + Math.sin(u * 11 + k * 2) * 0.003, 0.379], 0.0022, 24, 4);
        }
      }
      b.tube('metal', t.accent, (u) => [from + u * width, 0.803, 0.384], 0.0035, 8, 6);
    };
    band(-0.72, -0.14);
    band(0.14, 0.72);
    // air vents
    for (const x of [-0.6, -0.17, 0.17, 0.62]) {
      if (t.vents === 'round') {
        b.blob('matte', 0x08090b, [x, 0.838, 0.384], [0.082, 0.082, 0.012], 0, 1);
        b.tube('metal', t.accent, (u) => [x + Math.cos(u * TAU) * 0.041, 0.838 + Math.sin(u * TAU) * 0.041, 0.376], 0.0055, 32, 8);
        for (const a of [0, PI / 3, -PI / 3]) b.blob('metal', 0xc3c8ce, [x, 0.838, 0.373], [0.07, 0.004, 0.004], a, 0.5, 6);
      } else {
        b.tube('metal', t.accent, (u) => {
          const a = u * TAU, c = Math.cos(a), s = Math.sin(a);
          return [x + Math.sign(c) * Math.abs(c) ** 0.3 * 0.078, 0.836 + Math.sign(s) * Math.abs(s) ** 0.3 * 0.041, 0.378];
        }, 0.0038, 48, 6);
      }
    }
    // rim of the instrument hood
    b.tube('metal', t.accent, (u) => [0.36 + Math.cos(u * PI) * 0.178, 0.885 + Math.sin(u * PI) * 0.134, 0.392], 0.0042, 32, 6);
    // screen frame
    b.tube('metal', t.accent, (u) => {
      const a = u * TAU, c = Math.cos(a), s = Math.sin(a);
      return [Math.sign(c) * Math.abs(c) ** 0.15 * 0.108, 0.745 + Math.sign(s) * Math.abs(s) ** 0.15 * 0.07, 0.352];
    }, 0.004, 48, 6);
    // door trims: a leather armrest and a thin accent line each side
    for (const side of [-1, 1]) {
      b.blob('leather', t.leather, [side * 0.728, 0.77, -0.15], [0.05, 0.1, 1.2], 0, 0.45);
      b.tube('metal', t.accent, (u) => [side * 0.72, 0.85, -0.75 + u * 1.15], 0.004, 8, 6);
    }
    return b;
  }

  function screen(cabin, game, theme) {
    const ctx = cabin.screen;
    cabin.drawScreen = (time) => {
      const back = ctx.createLinearGradient(0, 0, 0, 160);
      back.addColorStop(0, '#05070b'); back.addColorStop(1, '#152132');
      ctx.fillStyle = back; ctx.fillRect(0, 0, 256, 160);
      ctx.fillStyle = theme().needle; ctx.fillRect(0, 0, 256, 4);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#eef4ff'; ctx.font = '800 17px Cairo';
      ctx.fillText(game.carName ?? '', 128, 33, 240);
      ctx.fillStyle = '#e9b44c'; ctx.font = '800 24px Cairo';
      ctx.fillText(cabin.station, 128, 66, 240);
      ctx.fillStyle = '#9fb0ba'; ctx.font = '700 15px Cairo';
      ctx.fillText('FM 98.7', 128, 88);
      ctx.fillStyle = theme().needle;
      for (let n = 0; n < 22; n++) {
        const level = 6 + 42 * Math.abs(Math.sin(time * 3.1 + n * 1.7) * Math.sin(time * 1.3 + n * 0.6));
        ctx.fillRect(18 + n * 10, 148 - level, 7, level);
      }
      cabin.screenTex.needsUpdate = true;
    };
  }

  tk.ready.then(() => {
    const game = tk.game, cabin = game.cabin;
    const template = cabin.root.children[0];
    const stock = window.tkStockWheel;
    let built = null, parts = [];
    const theme = () => window.tkTrim;

    function fit(spec) {
      built = spec.id;
      window.tkTrim = themeFor(spec.id);
      game.carName = spec.name;
      for (const mesh of parts) {
        mesh.parent?.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      const t = window.tkTrim;
      const wheel = steeringWheel(t).meshes(template), dash = dashboard(t).meshes(template);
      cabin.wheel.add(...wheel);
      cabin.root.add(...dash);
      parts = [...wheel, ...dash];
      cabin.led.color.setRGB(...t.glow);
      if (stock) stock.value = 1; // keep only the driver's hands from the built-in wheel
    }

    screen(cabin, game, theme);
    // a slightly lower wheel and higher instruments, so the dials read above the rim
    cabin.wheel.position.y = 0.765;
    const dials = cabin.root.children.find((mesh) => mesh.material?.map === cabin.dialTex);
    if (dials) dials.position.y = 0.932;
    const radio = cabin.root.children.find((mesh) => mesh.material?.map === cabin.screenTex);
    if (radio) radio.position.z = 0.357; // clear of the centre console, which hid its top edge

    const update = cabin.update;
    cabin.update = function (show, car, phys, spec, ...rest) {
      if (show && spec?.id !== built) fit(spec);
      const result = update.call(this, show, car, phys, spec, ...rest);
      // Keep the cabin at the same height below the driver's eye in every vehicle. The eye stops
      // rising at 1.24 m, so in vans the dashboard used to climb up over the road.
      if (show) this.root.position.y = Math.min(1.24, spec.height * 0.81) - 1.183 + car.body.position.y;
      return result;
    };
  });
})();
