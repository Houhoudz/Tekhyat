// Cockpit and picture upgrade. Works on the running game (window.__tekhyat): no new assets, offline.
//  - cabin materials: plastic grain, leather with stitching, brushed metal, headliner fabric, soft occlusion
//  - redrawn instrument cluster (1024 px) with live speed, revs, gear, fuel and lamp
//  - settings: camera (remembered), driver's hands, cockpit field of view, cinema look, brightness
(() => {
  'use strict';
  const tk = window.__tekhyat;
  if (!tk?.ready) return;

  const NOISE = `
    varying vec3 vTkP;
    float tkH(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float tkN(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(tkH(i), tkH(i + vec3(1,0,0)), f.x), mix(tkH(i + vec3(0,1,0)), tkH(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(tkH(i + vec3(0,0,1)), tkH(i + vec3(1,0,1)), f.x), mix(tkH(i + vec3(0,1,1)), tkH(i + vec3(1,1,1)), f.x), f.y), f.z); }
    float tkIs(vec3 c, vec3 ref){ return 1.0 - step(0.004, distance(c, ref)); }
    uniform float tkHands;
    uniform float tkStock;
    uniform float tkIn;
  `;
  // sRGB hex of the game's cabin colours, converted to the linear space the shader sees
  const lin = (hex) => `vec3(${[16, 8, 0].map((b) => ((hex >> b) & 255) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4).toFixed(5)).join(',')})`;
  const hands = { value: 0 };
  // set to 1 by interiors.js once a car's own wheel replaces the built-in rim
  const stockWheel = window.tkStockWheel = { value: 0 };
  // 1 while looking through the driver's eyes: his own body must not be in the way (drive-extra.js)
  const driverView = window.tkDriverView = { value: 0 };

  function upgrade(material, wheel) {
    const base = material.onBeforeCompile, key = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = function (shader, renderer) {
      base?.call(this, shader, renderer);
      shader.uniforms.tkHands = hands;
      shader.uniforms.tkStock = stockWheel;
      shader.uniforms.tkIn = driverView;
      shader.vertexShader = `varying vec3 vTkP;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTkP = position;');
      shader.fragmentShader = NOISE + shader.fragmentShader
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 tkC = vColor.rgb;
          float tkSkin = max(tkIs(tkC, ${lin(0xa9785a)}), tkIs(tkC, ${lin(2568252)}));
          ${wheel ? 'if ((tkHands < 0.5 && tkSkin > 0.5) || (tkStock > 0.5 && tkSkin < 0.5)) discard;' : 'if (tkIn > 0.5 && tkSkin > 0.5 && vTkP.x > 0.2) discard;'}
          float tkMetal = tkIs(tkC, ${lin(7172726)});
          float tkCloth = tkIs(tkC, ${lin(9407880)});
          // fine grain in the colour, and darker low down where light does not reach
          diffuseColor.rgb *= 0.95 + 0.1 * tkN(vTkP * 260.0);
          diffuseColor.rgb *= ${wheel ? '1.0' : 'mix(0.45, 1.0, smoothstep(0.42, 0.98, vTkP.y))'};
          if (tkCloth > 0.5) diffuseColor.rgb *= 0.55 + 0.15 * tkN(vTkP * 620.0);
          ${wheel ? `
          // stitching along the inner face of the rim
          float tkR = length(vTkP.xy);
          if (tkSkin < 0.5 && abs(tkR - 0.1705) < 0.0016 && fract(atan(vTkP.y, vTkP.x) * 26.0) < 0.62) diffuseColor.rgb = vec3(0.32, 0.2, 0.09);
          ` : ''}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(${wheel ? '0.46' : '0.62'}, 0.24, tkMetal);
          roughnessFactor = mix(roughnessFactor, 0.95, tkCloth);
          roughnessFactor = clamp(roughnessFactor + (tkN(vTkP * 90.0) - 0.5) * 0.16, 0.05, 1.0);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = mix(metalnessFactor, 0.85, tkMetal);
          ${wheel ? '' : `
          vec3 tkQ = vec3(abs(vTkP.x), vTkP.y, vTkP.z);
          float tkGlass = max(step(tkQ.x, 0.11) * step(tkQ.y, 1.33) * step(1.27, tkQ.y) * step(tkQ.z, 0.245) * step(0.2, tkQ.z),
            step(abs(tkQ.x - 0.98), 0.085) * step(abs(tkQ.y - 0.98), 0.048) * step(tkQ.z, 0.505) * step(0.49, tkQ.z));
          if (tkGlass > 0.5) { diffuseColor.rgb = vec3(0.55, 0.6, 0.65); metalnessFactor = 1.0; roughnessFactor = 0.06; }`}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          { float tkS = ${wheel ? '420.0' : '330.0'};
            vec3 tkG = vec3(tkN(vTkP * tkS), tkN(vTkP * tkS + 31.4), tkN(vTkP * tkS + 77.7)) - 0.5;
            normal = normalize(normal + tkG * (1.0 - tkMetal) * 0.11); }`);
    };
    material.customProgramCacheKey = () => `${key?.() ?? ''}|tk${wheel ? 'w' : 'c'}`;
    material.needsUpdate = true;
  }

  function cluster(cabin, game) {
    const ctx = cabin.dials, canvas = ctx.canvas;
    canvas.width = 1024; canvas.height = 470;
    cabin.dialTex.dispose();                       // new size: upload the texture again
    cabin.dialTex.anisotropy = 4;
    const face = document.createElement('canvas');
    face.width = 1024; face.height = 470;
    const PI = Math.PI, angle = (v) => PI * (0.75 + 1.5 * Math.min(1, Math.max(0, v)));
    const at = (cx, a, r) => [cx + Math.cos(a) * r, 250 + Math.sin(a) * r];

    // colours and layout come from the car's trim (interiors.js)
    let trim = {};
    const color = (key, fallback) => trim[key] ?? fallback;
    function dial(g, cx, max, step, label, red) {
      const bezel = g.createLinearGradient(cx - 200, 50, cx + 200, 450);
      bezel.addColorStop(0, '#dfe4e8'); bezel.addColorStop(0.5, '#4a5056'); bezel.addColorStop(1, '#b9bfc4');
      g.beginPath(); g.arc(cx, 250, 205, 0, 2 * PI); g.fillStyle = bezel; g.fill();
      const well = g.createRadialGradient(cx, 215, 30, cx, 250, 196);
      well.addColorStop(0, color('cluster', '') === 'classic' ? '#f4ecd6' : '#1b2026'); well.addColorStop(1, color('face', '#030405'));
      g.beginPath(); g.arc(cx, 250, 194, 0, 2 * PI); g.fillStyle = well; g.fill();
      if (red) { g.beginPath(); g.arc(cx, 250, 180, angle(red), angle(1)); g.strokeStyle = '#d8392f'; g.lineWidth = 12; g.stroke(); }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i <= (max / step) * 2; i++) {
        const v = (i * step) / 2, a = angle(v / max), major = i % 2 === 0;
        g.beginPath(); g.moveTo(...at(cx, a, 186)); g.lineTo(...at(cx, a, major ? 160 : 172));
        g.strokeStyle = color('tick', '#e9eef2'); g.lineWidth = major ? 5 : 2; g.stroke();
        if (major) { g.fillStyle = color('tick', '#e9eef2'); g.font = '700 28px Cairo'; g.fillText(String(v), ...at(cx, a, 132)); }
      }
      g.fillStyle = color('label', '#7f8a93'); g.font = '700 22px Cairo'; g.fillText(label, cx, 180);
      g.save(); g.shadowColor = color('needle', '#4aa3ff'); g.shadowBlur = 16; g.strokeStyle = color('needle', '#4aa3ff'); g.lineWidth = 4;
      g.beginPath(); g.arc(cx, 250, 92, angle(0), angle(1)); g.stroke(); g.restore();
    }
    const g = face.getContext('2d');
    let spec = null;
    const digital = () => trim.cluster === 'digital';
    const paint = (redline) => {
      g.fillStyle = digital() ? trim.face : '#05070a'; g.fillRect(0, 0, 1024, 470);
      if (digital()) {
        // flat screen: a rev bar across the top and two side panels
        g.strokeStyle = trim.needle; g.lineWidth = 4;
        for (const x of [40, 694]) g.strokeRect(x, 150, 290, 250);
        g.fillStyle = trim.label; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 30px Cairo';
        g.fillText('×1000 tr/min', 185, 190); g.fillText('km/h', 839, 190);
        return;
      }
      dial(g, 222, 8, 1, '×1000 tr/min', redline / 8000);
      dial(g, 802, 260, 20 * 2, 'km/h');
    };

    function needle(cx, value) {
      const a = angle(value);
      ctx.save();
      ctx.shadowColor = color('needle', '#ff4a30'); ctx.shadowBlur = 18;
      ctx.strokeStyle = color('needle', '#ff5a40'); ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(...at(cx, a + PI, 26)); ctx.lineTo(...at(cx, a, 170)); ctx.stroke();
      ctx.restore();
      ctx.beginPath(); ctx.arc(cx, 250, 24, 0, 2 * PI); ctx.fillStyle = '#23282e'; ctx.fill();
    }

    cabin.drawDials = (state, car) => {
      trim = window.tkTrim ?? {};
      const key = `${trim.id} ${car.redline}`;
      if (spec !== key) { spec = key; paint(car.redline); }
      ctx.drawImage(face, 0, 0);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (digital()) {
        for (let k = 0; k < 40; k++) {
          const on = k / 40 < state.rpm / 8000, red = (k / 40) * 8000 > car.redline;
          ctx.fillStyle = on ? (red ? '#ff453a' : trim.needle) : '#1a222c';
          ctx.fillRect(40 + k * 23.7, 90 - k * 1.2, 18, 30 + k * 1.2);
        }
        ctx.fillStyle = '#f2f7ff'; ctx.font = '900 96px Cairo';
        ctx.fillText((state.rpm / 1000).toFixed(1), 185, 300);
        ctx.fillText(String(Math.round(state.kmh)), 839, 300);
      } else {
        needle(222, state.rpm / 8000);
        needle(802, state.kmh / 260);
        ctx.fillStyle = trim.cluster === 'classic' ? trim.tick : '#eaf2ff'; ctx.font = '800 62px Cairo';
        ctx.fillText(String(Math.round(state.kmh)), 802, 372);
      }
      ctx.fillStyle = '#eaf2ff';
      ctx.fillText(String(state.gear), 512, 180);
      const time = new Date();
      ctx.font = '700 30px Cairo'; ctx.fillText(`${time.getHours()}:${String(time.getMinutes()).padStart(2, '0')}`, 512, 96);
      ctx.font = '800 62px Cairo';
      const fuel = Math.min(1, Math.max(0, game.phys?.fuel ?? 1));
      ctx.fillStyle = '#1c2228'; ctx.fillRect(452, 262, 120, 16);
      ctx.fillStyle = fuel < 0.15 ? '#ffb020' : '#8fd0ff'; ctx.fillRect(452, 262, 120 * fuel, 16);
      ctx.fillStyle = '#7f8a93'; ctx.font = '700 22px Cairo'; ctx.fillText('ESSENCE', 512, 304);
      ctx.fillStyle = game.lightsOn ? '#39e07a' : '#1d3a28'; ctx.font = '800 34px Cairo'; ctx.fillText('≡D', 512, 370);
      cabin.dialTex.needsUpdate = true;
    };
  }

  tk.ready.then(() => {
    const game = tk.game, cabin = game.cabin;
    const canvas = document.querySelector('canvas');
    const shade = document.createElement('div');
    shade.className = 'tk-look';
    canvas.after(shade);

    const opt = (id, ar, fr) => ({ id, ar, fr, tip: `${ar} · ${fr}` });
    const settings = game.hud.settings;
    const views = {
      chase: ['من اللور', 'Poursuite'], close: ['قريبة', 'Rapprochée'], hood: ['فوق الكابو', 'Capot'],
      cockpit: ['من الداخل', 'Cockpit'], phone: ['تيليفون الراكب', 'Téléphone'],
    };
    const modes = [...new Set([...game.cameraModes(), game.chase.mode])].filter((m) => views[m]);
    for (const def of [
      { id: 'camera', ar: 'الكاميرا', fr: 'Caméra', def: game.chase.mode, options: modes.map((m) => opt(m, ...views[m])) },
      { id: 'bright', ar: 'الضو تاع الشاشة', fr: 'Luminosité', def: '1', options: [opt('0.9', 'ناقص', 'Sombre'), opt('1', 'عادي', 'Normal'), opt('1.12', 'زايد', 'Clair')] },
      { id: 'hands', ar: 'اليدين في الداخل', fr: 'Mains au volant', def: 'off', options: [opt('off', 'مخفية', 'Cachées'), opt('on', 'تبان', 'Visibles')] },
      { id: 'cockfov', ar: 'رؤية السائق', fr: 'Champ de vision (cockpit)', def: '68', options: [opt('60', 'ضيقة', '60°'), opt('68', 'عادية', '68°'), opt('75', 'واسعة', '75°')] },
      { id: 'look', ar: 'ألوان سينمائية', fr: 'Rendu cinéma', def: 'on', options: [opt('on', 'إيه', 'Oui'), opt('off', 'لا', 'Non')] },
    ]) {
      let saved = null;
      try { saved = localStorage.getItem(`tekhyat.${def.id}`); } catch { /* storage blocked */ }
      settings.list.push(def);
      settings.values.set(def.id, def.options.some((o) => o.id === saved) ? saved : def.def);
      game.hud.sets.row(def);
    }
    settings.watch('hands', (v) => { hands.value = v === 'on' ? 1 : 0; });
    settings.watch('cockfov', (v) => { window.tkFov = Number(v) || 68; });
    const grade = () => {
      const cinema = settings.get('look') === 'on', light = Number(settings.get('bright')) || 1;
      shade.classList.toggle('on', cinema);
      // no filter at all when nothing changes: it costs a compositing pass on phones
      canvas.style.filter = [cinema ? 'contrast(1.07) saturate(1.08)' : '', light !== 1 ? `brightness(${light})` : ''].join(' ').trim();
    };
    settings.watch('look', grade);
    settings.watch('bright', grade);
    // the camera button and the C key are remembered too
    settings.watch('camera', (v) => { game.chase.mode = v; });
    const setCamera = game.setCamera;
    game.setCamera = function (mode) {
      setCamera.call(this, mode);
      if (modes.includes(mode)) settings.set('camera', mode);
    };

    // the first child is the dashboard shell; the steering wheel gets its own copy of the material
    const shell = cabin.root.children[0], rim = cabin.wheel.children[0];
    const wheelMaterial = shell.material.clone();
    wheelMaterial.onBeforeCompile = shell.material.onBeforeCompile;
    wheelMaterial.customProgramCacheKey = shell.material.customProgramCacheKey;
    upgrade(shell.material, false);
    upgrade(wheelMaterial, true);
    rim.material = wheelMaterial;
    cluster(cabin, game);
    const dials = cabin.root.children.find((mesh) => mesh.material?.map === cabin.dialTex);
    dials?.scale.setScalar(1.12);
    if (dials) dials.position.y += 0.012;
  });
})();
