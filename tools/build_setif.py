#!/usr/bin/env python3
"""Builds the Setif map (Park Mall -> El Eulma) from an Overpass `out geom` export.

Usage: python3 -I tools/build_setif.py export.json buildings.json game

buildings.json: corridor export (`out body bb`) of buildings, mosques, fuel and places.

Road geometry: (c) OpenStreetMap contributors (ODbL).
Building positions come from the second export (generic game models); the relief profile is measured.
"""
import collections, heapq, json, math, random, struct, sys

src, extra, game = sys.argv[1:4]
data = json.load(open(src, encoding='utf-8'))
LAT0, LON0 = 36.17, 5.55
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110950


def xy(lat, lon):
    return ((lon - LON0) * KX, (lat - LAT0) * KY)


# ---------- road graph ----------
graph, P, ways = collections.defaultdict(list), {}, []
for w in data['elements']:
    if w['type'] != 'way':
        continue
    tags = w.get('tags', {})
    one = tags.get('oneway') == 'yes' or tags.get('highway') == 'motorway' or tags.get('junction') == 'roundabout'
    keys = [(round(p['lat'], 7), round(p['lon'], 7)) for p in w['geometry']]
    for k in keys:
        P[k] = xy(*k)
    ways.append((tags.get('highway'), [P[k] for k in keys]))
    fac = 0.8 if 'Voie Rapide' in tags.get('name', '') else 1.0
    for a, b in zip(keys, keys[1:]):
        length = math.dist(P[a], P[b])
        graph[a].append((b, length * fac))
        graph[b].append((a, length * fac * (3 if one else 1)))


def components():
    seen, out = set(), []
    for n in list(graph):
        if n in seen:
            continue
        stack, comp = [n], []
        seen.add(n)
        while stack:
            u = stack.pop()
            comp.append(u)
            for v, _ in graph[u]:
                if v not in seen:
                    seen.add(v)
                    stack.append(v)
        out.append(comp)
    return sorted(out, key=len, reverse=True)


# Minor link roads are not in the export: bridge gaps shorter than 40 m.
comps = components()
cid = {k: i for i, c in enumerate(comps) for k in c}
cells, best = collections.defaultdict(list), {}
for k in cid:
    cells[(int(P[k][0] // 40), int(P[k][1] // 40))].append(k)
for k in cid:
    cx, cy = int(P[k][0] // 40), int(P[k][1] // 40)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for m in cells.get((cx + i, cy + j), ()):
                if cid[m] != cid[k]:
                    d, key = math.dist(P[k], P[m]), (cid[k], cid[m])
                    if d < 40 and d < best.get(key, (1e9,))[0]:
                        best[key] = (d, k, m)
for d, a, b in best.values():
    graph[a].append((b, d * 1.2))
main = components()[0]


def near(lat, lon):
    p = xy(lat, lon)
    return min(main, key=lambda k: math.dist(P[k], p))


start, goal = near(36.1907, 5.4095), near(36.1530, 5.6900)
dist, prev, heap = {start: 0}, {}, [(0, start)]
while heap:
    c, u = heapq.heappop(heap)
    if u == goal:
        break
    if c > dist[u]:
        continue
    for v, length in graph[u]:
        if c + length < dist.get(v, 1e18):
            dist[v], prev[v] = c + length, u
            heapq.heappush(heap, (c + length, v))
path = [goal]
while path[-1] != start:
    path.append(prev[path[-1]])
line = [P[k] for k in path[::-1]]


# ---------- centre line every 10 m ----------
def resample(pts, step):
    out, left = [pts[0]], step
    for a, b in zip(pts, pts[1:]):
        seg, pos = math.dist(a, b), 0
        while seg - pos >= left:
            pos += left
            out.append((a[0] + (b[0] - a[0]) * pos / seg, a[1] + (b[1] - a[1]) * pos / seg))
            left = step
        left -= seg - pos
    return out


def smooth(pts, half):
    out = []
    for i in range(len(pts)):
        h = min(half, i, len(pts) - 1 - i)
        win = pts[i - h:i + h + 1]
        out.append((sum(p[0] for p in win) / len(win), sum(p[1] for p in win) / len(win)))
    return out


RELIEF = [1088, 1076, 1060, 1034, 1057, 1043, 1038, 1052, 1079, 1073, 1068, 1076, 1068, 1069, 1068, 1058, 1070, 1073, 1072, 1069, 1071, 1061, 1059, 1056, 1048, 1038, 1019, 990, 982, 969, 957, 950, 946, 944, 948, 955, 966, 970, 963, 960]


def build(back):
    """One direction of travel: back=False Setif -> El Eulma, True the return."""
    pts = resample(line[::-1] if back else line, 10)
    pts = resample(smooth(smooth(pts, 8), 5), 10)
    N = (len(pts) - 1) // 10 * 10          # whole hundreds of metres
    LENGTH = N * 10
    heading = [math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]) for i in range(N)]
    bend = [0.0]
    for a, b in zip(heading, heading[1:]):
        bend.append(((b - a + math.pi) % (2 * math.pi) - math.pi) / 10)   # positive = left turn
    for i in range(8):                     # ease both ends so the loop seam is straight
        bend[i] *= i / 8
        bend[-1 - i] *= i / 8
    bend = [round(v * 1e6) for v in bend]
    # Measured altitude (metres, 40 samples Setif -> El Eulma). The road is a loop for the game, so the
    # overall fall between the two towns is removed, otherwise there is a cliff where it wraps.
    profile = RELIEF[::-1] if back else RELIEF
    land = []
    for i in range(N):
        u = i / N
        x = u * (len(profile) - 1)
        k = min(len(profile) - 2, int(x))
        height = profile[k] + (profile[k + 1] - profile[k]) * (x - k)
        land.append(round(100 * (height - profile[0] - u * (profile[-1] - profile[0]))))


    def along(lat, lon):
        p = xy(lat, lon)
        return min(range(N), key=lambda i: math.dist(pts[i], p)) * 10


    # ---------- places, zones, scenery ----------
    def project(lat, lon):
        """Real position -> (metres along the route, metres to the right of it)."""
        p = xy(lat, lon)
        i = min(range(N), key=lambda i: math.dist(pts[i], p))
        h = heading[i]
        dx, dy = p[0] - pts[i][0], p[1] - pts[i][1]
        return i * 10 + dx * math.cos(h) + dy * math.sin(h), dx * math.sin(h) - dy * math.cos(h), h


    def at(s):
        return round(LENGTH - s) if back else s


    # (s, Arabic, French) seen from Setif; mirrored for the way back
    # names from OpenStreetMap, in driving order from Setif
    place_names = [
        (0, 'سطيف · البارك مول', 'Sétif, Park Mall'),
        (150, 'حي 8 ماي 1945', 'Cité 8 Mai 1945'),
        (300, 'مسجد أبا ذر الغفاري', 'Mosquée Abou Dhar El Ghifari'),
        (450, 'ملعب محمد قصاب', 'Stade Mohamed Guessab'),
        (600, 'مسجد ابن باديس', 'Mosquée Ben Badis'),
        (750, 'عين الفوارة', 'Aïn El Fouara'),
        (970, 'مسجد البشير الإبراهيمي', 'Mosquée El Bachir El Ibrahimi'),
        (1180, 'حي بوناشادة', 'Cité Bounachada'),
        (1380, 'محكمة سطيف', 'Tribunal de Sétif'),
        (1580, 'مسجد عمر بن الخطاب', 'Mosquée Omar Ibn El Khattab'),
        (2110, 'حي 20 أوت 1955', 'Cité 20 Août 1955'),
        (2330, 'التجنب الجنوبي', 'Évitement Sud'),
        (2550, 'حي بيزار', 'Cité Bizar'),
        (2750, 'حي سوناطراك', 'Cité Sonatrach'),
        (2950, 'الحظيرة المائية', 'Parc aquatique'),
        (3150, 'حي 400 مسكن ابن بقاق', 'Cité 400 Logements Ibn Bekak'),
        (3350, 'المنطقة الصناعية', 'Zone industrielle'),
        (3800, 'أقروفلم', 'Agrofilm'),
        (5680, 'محطة حافلات تبينت', 'Gare routière de Tbinet'),
        (5850, 'مقر الأمن', 'Hôtel de Police'),
        (6030, 'حي لي تور', 'Cité Les Tours'),
        (6200, 'مسجد الرحمة', 'Mosquée Er-Rahma'),
        (6350, 'حي النقل البري', 'Cité SNTR'),
        (6500, 'حي 168 مسكن', 'Cité 168 Logements'),
        (6680, 'مستودع الترامواي', 'Dépôt du tramway'),
        (7440, 'الحاسي', 'El Hassi'),
        (7730, 'مسجد إبراهيم الخليل', 'Mosquée Ibrahim El Khalil'),
        (10970, 'حي 204 مسكن', 'Cité 204 Logements'),
        (11200, 'عين الرمان', 'Aïn Roumane'),
        (11450, 'حي 50 مسكن', 'Cité 50 Logements'),
        (12780, 'المركب الأولمبي الجديد', 'Nouveau complexe olympique'),
        (15150, 'مشتة حوش السلطاني', 'Mechtat Haouch Soltani'),
        (26340, 'بازرة', 'Bazra'),
        (26690, 'المدرسة العليا للأساتذة', 'École Normale Supérieure'),
        (27140, 'مسجد الإمام الشافعي', 'Mosquée Chafiie'),
        (27560, 'مسجد النور', 'Mosquée En-Nour'),
        (28010, 'المحطة البرية', 'Gare routière d’El Eulma'),
        (28180, 'مسجد أسامة', 'Mosquée Oussama'),
        (28340, 'حي 400 مسكن', 'Cité 400 Logements'),
        (28500, 'مستشفى صروب الخثير', 'Hôpital Saroub El Khatir'),
        (28640, 'حي 19 جوان', 'Cité 19 Juin'),
        (28760, 'بلدية العلمة', 'Mairie d’El Eulma'),
        (28900, 'العلمة · وسط المدينة', 'El Eulma, centre'),
    ]
    places = sorted(({'s': min(LENGTH - 100, max(0, at(s))), 'ar': ar, 'fr': fr} for s, ar, fr in place_names),
                    key=lambda p: p['s'])
    places[0]['s'] = 0

    CITY_END, EULMA = 6400, LENGTH - 2800
    zones = [{'to': 2200, 'zone': 'suburb'}, {'to': CITY_END, 'zone': 'inland'}, {'to': 10500, 'zone': 'fields'},
             {'to': 12000, 'zone': 'inland'}, {'to': EULMA, 'zone': 'fields'}, {'to': LENGTH, 'zone': 'suburb'}]
    if back:
        ends = [0] + [z['to'] for z in zones]
        zones = [{'to': LENGTH - ends[i], 'zone': zones[i]['zone']} for i in reversed(range(len(zones)))]
        zones[-1]['to'] = LENGTH
    stations = [700, 6420, 17300, 27200]     # 17300 is added so the tank lasts; the others are real
    overpasses = [3400, 6700, 12400, 26700]
    footbridges = [1900, 27900]
    if back:
        stations, overpasses, footbridges = (sorted(at(s) for s in v) for v in (stations, overpasses, footbridges))

    # mosques: real positions, pulled within sight of the road
    mosques = []
    for s, off in ((614, 200), (1578, -100), (7725, 54), (11539, -168), (27561, -55), (28290, 198), (29175, 76)):
        if back:
            s, off = at(s), -off
        if 60 < s < LENGTH - 60:
            mosques.append([s, int(-math.copysign(min(max(abs(off), 45), 120), off))])

    # ---------- real buildings ----------
    export = json.load(open(extra, encoding='utf-8'))['elements']
    footprints = []
    for e in export:
        tags, bb = e.get('tags', {}), e.get('bounds')
        if 'building' not in tags or not bb:
            continue
        lat, lon = (bb['minlat'] + bb['maxlat']) / 2, (bb['minlon'] + bb['maxlon']) / 2
        w, d = (bb['maxlon'] - bb['minlon']) * KX, (bb['maxlat'] - bb['minlat']) * KY
        footprints.append((lat, lon, w, d, tags))

    rng = random.Random(19)
    candidates = []
    for lat, lon, w, d, tags in footprints:
        s, off, h = project(lat, lon)
        if tags.get('shop') == 'mall' or 'Park Mall' in tags.get('name', ''):
            continue                          # built by hand below
        length = abs(w * math.cos(h)) + abs(d * math.sin(h))
        depth = abs(w * math.sin(h)) + abs(d * math.cos(h))
        length, depth = min(60, max(7, length * 0.9)), min(34, max(7, depth * 0.9))
        try:
            levels = float(tags.get('building:levels', ''))
        except ValueError:
            levels = 0
        height = levels * 3.1 + 1 if levels else rng.choice((7.5, 9.3, 9.3))
        if tags.get('building') in ('industrial', 'retail', 'warehouse') or length * depth > 1100:
            kind = 3
        elif levels >= 8:
            kind = 4
        elif levels >= 5 or tags.get('building') == 'apartments':
            kind = 1
        elif levels >= 3 and s < 2200:
            kind = 6
        else:
            kind = 0
        if 20 < s < LENGTH - 30:
            candidates.append((abs(off), s - length / 2, off, length, depth, round(height, 1), kind))

    # Park Mall: left of the start line, on the right when arriving on the way back
    mall_side = -1 if back else 1
    mall = [(30, 34, 34, 30, 12, 5), (68, 34, 34, 30, 12, 5), (106, 34, 34, 30, 12, 5), (144, 36, 26, 22, 34, 4)]
    buildings = [[LENGTH - s - w if back else s, mall_side, near, w, d, h, kind] for s, near, w, d, h, kind in mall]
    taken = {-1: [], 1: []}
    taken[mall_side] = [(LENGTH - 172, LENGTH - 30, 34, 64) if back else (30, 172, 34, 64)]
    for dist_, s, off, length, depth, height, kind in sorted(candidates):
        side = -1 if off > 0 else 1           # game lateral: negative is the driver's right
        lo = 19 if side < 0 else 30           # clear of our shoulder / the opposite carriageway
        near = max(lo, dist_ - depth / 2)
        while True:
            hit = [r for r in taken[side] if r[0] < s + length and r[1] > s and r[2] < near + depth and r[3] > near]
            if not hit:
                break
            near = max(r[3] for r in hit) + 1.5
        if near > 130:
            continue
        taken[side].append((s, s + length, near, near + depth))
        buildings.append([round(s, 1), side, round(near, 1), round(length, 1), round(depth, 1), height, kind])
    buildings.sort()

    letters = {-1: ['F'] * (N // 10), 1: ['F'] * (N // 10)}
    count = collections.Counter((b[1], int(b[0] // 100)) for b in buildings)
    for (side, h), n in count.items():
        if n >= 2 and 0 <= h < N // 10:
            letters[side][h] = 'R'

    entry = {
        'id': 'eulma' if back else 'setif', 'city': 'setif',
        'ar': 'العلمة · طريق سطيف' if back else 'سطيف · طريق العلمة',
        'fr': 'El Eulma · Route de Sétif' if back else 'Sétif · Route d’El Eulma',
        'blurb': f'D’El Eulma au Park Mall : {round(LENGTH / 1000)} km, le retour.' if back else f'Du Park Mall à El Eulma : {round(LENGTH / 1000)} km sur les Hauts Plateaux.',
        'start': 60, 'limit': 100, 'zones': zones, 'footbridges': footbridges, 'bridges': [],
        'mosque': None, 'sea': False, 'cliffs': False, 'sablettes': False, 'humps': [], 'works': [[at(15440), at(15200)] if back else [15200, 15440]],
        'wide': [], 'tunnels': [], 'overpasses': overpasses,
        'mosques': mosques, 'stadiums': [], 'buildings': buildings,
        'left': ''.join(letters[-1]), 'right': ''.join(letters[1]), 'stations': stations,
        'marks': [['billboard0', 2700, -14.6], ['billboard2', 8200, -22], ['billboard1', 14300, -22],
                  ['billboard4', 18200, 32], ['billboard3', 22400, -22]],
        'tram': [], 'places': places,
    }
    if back:
        entry['marks'] = [[n, at(s), o] for n, s, o in entry['marks']]
    gantries = ([[180, 106], [2300, 107], [17500, 108], [at(11300), 109], [at(2300), 110], [LENGTH - 700, 111]] if back else
                [[180, 103], [2300, 100], [6000, 101], [10900, 104], [15000, 102], [27000, 105]])
    return dict(entry=entry, bend=bend, land=land, gantries=gantries, length=LENGTH,
                limits=[[0, 80], [LENGTH - EULMA if back else 6600, 100], [LENGTH - 6600 if back else LENGTH - 2800, 80]],
                pts=pts, n=N, footprints=footprints)


def js(v):
    return json.dumps(v, ensure_ascii=False, separators=(',', ':'))


boards = [
    [{'ar': 'العلمة\nقسنطينة', 'fr': 'EL EULMA\nCONSTANTINE', 'arrow': 'up', 'color': 'blue'},
     {'ar': 'بجاية', 'fr': 'BEJAIA', 'arrow': 'up', 'color': 'blue'},
     {'ar': 'وسط المدينة', 'fr': 'SETIF CENTRE', 'arrow': 'right'}],
    [{'ar': 'العلمة', 'fr': 'EL EULMA', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'قسنطينة', 'fr': 'CONSTANTINE', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'عين أرنات', 'fr': 'AIN ARNAT', 'arrow': 'right'}],
    [{'ar': 'العلمة', 'fr': 'EL EULMA', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'قسنطينة', 'fr': 'CONSTANTINE', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'جيجل', 'fr': 'JIJEL', 'arrow': 'right'}],
    [{'ar': 'البارك مول', 'fr': 'PARK MALL', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'العلمة', 'fr': 'EL EULMA', 'arrow': 'up', 'color': 'blue'}],
    [{'ar': 'عين الرمان', 'fr': 'AIN ROUMANE', 'arrow': 'right'},
     {'ar': 'العلمة', 'fr': 'EL EULMA', 'arrow': 'down', 'color': 'blue'}],
    [{'ar': 'العلمة\nوسط المدينة', 'fr': 'EL EULMA CENTRE', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'قسنطينة', 'fr': 'CONSTANTINE', 'arrow': 'up', 'color': 'blue'}],
    # way back
    [{'ar': 'سطيف', 'fr': 'SETIF', 'arrow': 'up', 'color': 'blue'},
     {'ar': 'الجزائر العاصمة', 'fr': 'ALGER', 'arrow': 'up', 'color': 'blue'}],
    [{'ar': 'سطيف', 'fr': 'SETIF', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'بجاية', 'fr': 'BEJAIA', 'arrow': 'down', 'color': 'blue'}],
    [{'ar': 'سطيف', 'fr': 'SETIF', 'arrow': 'down', 'color': 'blue'},
     {'ar': 'الجزائر العاصمة', 'fr': 'ALGER', 'arrow': 'down', 'color': 'blue'}],
    [{'ar': 'عين الرمان', 'fr': 'AIN ROUMANE', 'arrow': 'right'},
     {'ar': 'سطيف', 'fr': 'SETIF', 'arrow': 'down', 'color': 'blue'}],
    [{'ar': 'سطيف\nوسط المدينة', 'fr': 'SETIF CENTRE', 'arrow': 'right'},
     {'ar': 'البارك مول', 'fr': 'PARK MALL', 'arrow': 'down', 'color': 'blue'}],
    [{'ar': 'البارك مول', 'fr': 'PARK MALL', 'arrow': 'right'}],
]

there, home = build(False), build(True)
maps = []
for d in (there, home):
    n = d['length']
    maps.append(f"""    (() => {{
      var d = {js(d['entry'])};
      var bend = {js(d['bend'])}, land = {js(d['land'])};
      d.route = {{ bend: f9(bend.map((v) => v / 1e6), 800), land: land.map((v) => v / 100), hump: land.map(() => 0) }};
      var zone = (s) => d.zones.find((z) => s < z.to).zone;
      d.signs = T7({{
        from: 140, to: {n - 250}, limits: {js(d['limits'])}, boards: {js(d['gantries'])}, zone: zone,
        over: d.overpasses.concat(d.footbridges), stations: d.stations, tunnels: [],
      }});
      return d;
    }})(),
""")
with open(f'{game}/maps/setif-map.js', 'w', encoding='utf-8') as f:
    f.write(f"""// Generated by tools/build_setif.py - do not edit by hand.
// Road geometry and building positions (c) OpenStreetMap contributors (ODbL).
window.TEKHYAT_SETIF = {{
  boards: {js(boards)},
  maps({{ T7, f9 }}) {{
    return [
{''.join(maps)}    ];
  }},
}};
""")

# ---------- city overview (M key / map button) ----------
pts, N, footprints = there['pts'], there['n'], there['footprints']
xs, ys = [p[0] for p in pts[:N]], [p[1] for p in pts[:N]]
cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
hw, hh = (max(xs) - min(xs)) / 2 + 2000, max((max(ys) - min(ys)) / 2 + 2000, 7000)


def rel(p):
    return [round(p[0] - cx), round(p[1] - cy)]


def flat(points):
    return [c for p in points for c in rel(p)]


box = [round(-hw), round(-hh), round(hw), round(hh)]
nx, ny = 80, 48
heights = []
for j in range(ny):
    for i in range(nx):
        x, y = box[0] + (box[2] - box[0]) * i / (nx - 1), box[1] + (box[3] - box[1]) * j / (ny - 1)
        heights.append(round(40 + 22 * math.sin(x / 2900) * math.cos(y / 2300) + 12 * math.sin((x + y) / 1100)))

blocks = []
for lat, lon, w, d, tags in footprints:
    x, y = rel(xy(lat, lon))
    blocks.append(struct.pack('<hhBBBB', x, y, min(255, max(6, round(w))), min(255, max(6, round(d))), 8, 0))

roads = []
for kind, way in ways:
    seg = [p for p in way if abs(p[0] - cx) < hw and abs(p[1] - cy) < hh]
    if len(seg) > 1:
        roads.append([0 if kind in ('motorway', 'trunk') else 1, flat(seg)])

city = {
    'box': box, 'nx': nx, 'ny': ny, 'buildings': len(blocks),
    'coast': [[box[0] - 3000, box[3] + 3000, box[2] + 3000, box[3] + 3000]],
    'areas': [], 'river': [], 'runway': [], 'roads': roads,
    'places': [rel(xy(36.1900, 5.4130)) + ['city', 'سطيف', 'Sétif'], rel(xy(36.1530, 5.6900)) + ['city', 'العلمة', 'El Eulma']],
    'routes': {'setif': flat(pts[:N + 1:2]), 'eulma': flat(home['pts'][:home['n'] + 1:2])}, 'step': 20, 'marks': {},
}
with open(f'{game}/map/setif.json', 'w', encoding='utf-8') as f:
    f.write(js(city))
with open(f'{game}/map/setif.bin', 'wb') as f:
    # two int16 grids come before the buildings (the game reads the first one)
    f.write(struct.pack(f'<{nx * ny}h', *heights) + bytes(2 * nx * ny) + b''.join(blocks))
for d in (there, home):
    print(d['entry']['id'], 'length', d['length'], 'buildings', len(d['entry']['buildings']))
