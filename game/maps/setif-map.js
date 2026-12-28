// Real landmarks (OpenStreetMap) and relief for the Setif map. Load after setif-map.js.
(() => {
  const M=[[620, 199], [7720, 55], [11540, -169], [28280, 198], [27560, -54]], F=[760, 720, 660, 28600, 27200, 27180], P=[{"s": 620, "ar": "مسجد ابن باديس", "fr": "Mosquée Ben Badis"}, {"s": 7720, "ar": "مسجد ابراهيم الخليل", "fr": "Mosquée Ibrahim El Kallil"}, {"s": 10980, "ar": "حي 204 مسكن", "fr": "Cité 204 Logements"}, {"s": 28280, "ar": "مسجد أسامة", "fr": "Mosquée Oussama"}, {"s": 27560, "ar": "Mosquée El-Nour", "fr": "Mosquée El-Nour"}, {"s": 29000, "ar": "العلمة", "fr": "El Eulma"}];
  const E=[1088, 1076, 1060, 1034, 1057, 1043, 1038, 1052, 1079, 1073, 1068, 1076, 1068, 1069, 1068, 1058, 1070, 1073, 1072, 1069, 1071, 1061, 1059, 1056, 1048, 1038, 1019, 990, 982, 969, 957, 950, 946, 944, 948, 955, 966, 970, 963, 960];
  const RELIEF = true; // false = original relief
  const base = window.TEKHYAT_SETIF, build = base.map;
  base.map = (kit) => {
    const d = build(kit), far = (list, s, gap) => list.every((v) => Math.abs((v.s ?? v[0] ?? v) - s) > gap);
    for (const m of M) if (far(d.mosques, m[0], 150)) d.mosques.push(m);
    for (const s of F) if (far(d.stations, s, 800)) d.stations.push(s);
    for (const p of P) if (far(d.places, p.s, 100)) d.places.push(p);
    d.stations.sort((a, b) => a - b); d.places.sort((a, b) => a.s - b.s);
    if (RELIEF) {
      const n = d.route.land.length;
      d.route.land = Array.from(d.route.land, (_, i) => {
        const t = i / (n - 1) * (E.length - 1), k = Math.min(E.length - 2, Math.floor(t));
        return E[k] + (E[k + 1] - E[k]) * (t - k) - E[0];
      });
    }
    return d;
  };
})();
