// Sétif map: on arrival, offer to drive the way back (and back again).
(() => {
  'use strict';
  const OTHER = { setif: 'eulma', eulma: 'setif' };
  const LENGTH = 29000, ARRIVE = LENGTH - 250;
  const TEXT = {
    setif: { done: 'وصلت للعلمة!', sub: 'Arrivé à El Eulma', back: 'طريق العودة لسطيف', fr: 'Retour vers Sétif' },
    eulma: { done: 'وصلت لسطيف!', sub: 'Arrivé à Sétif, Park Mall', back: 'ارجع للعلمة', fr: 'Repartir vers El Eulma' },
  };
  let lap = -1, box = null;

  const close = () => { box?.remove(); box = null; };

  function offer(game) {
    const t = TEXT[game.mapId];
    game.pause();
    box = document.createElement('div');
    box.className = 'tk-arrive';
    box.innerHTML = `<div role="dialog" aria-modal="true" dir="rtl">
      <h2>${t.done}</h2><p dir="ltr">${t.sub}</p>
      <button type="button" data-a="back"><b>${t.back}</b><small dir="ltr">${t.fr}</small></button>
      <button type="button" data-a="stay"><b>كمّل السوقة</b><small dir="ltr">Continuer</small></button></div>`;
    box.addEventListener('click', (e) => {
      const action = e.target.closest('button')?.dataset.a;
      if (!action) return;
      const next = OTHER[game.mapId];
      close();
      if (action === 'stay') { game.resume(); return; }
      game.garage();          // banks the money and score of this run
      game.chooseMap(next);
      lap = -1;
      game.drive();
    });
    document.body.append(box);
  }

  function tick() {
    const game = window.__tekhyat?.game;
    if (!game) return;
    if (box) {                // resumed or left some other way (keyboard, gamepad)
      if (game.state !== 'paused') close();
      return;
    }
    if (game.state === 'showroom') { lap = -1; return; }
    if (game.state !== 'driving' || !OTHER[game.mapId] || game.mode !== 'free' || window.tkRacing) return;
    const s = game.phys.s, now = Math.floor(s / LENGTH);
    if (s % LENGTH >= ARRIVE && now !== lap) {
      lap = now;
      offer(game);
    }
  }
  setInterval(tick, 250);
})();
