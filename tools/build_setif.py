#!/usr/bin/env python3
"""Builds the Setif map (Park Mall -> El Eulma) from an Overpass `out geom` export.

Usage: python3 -I tools/build_setif.py export.json game

Road geometry: (c) OpenStreetMap contributors (ODbL).
The export only holds main roads, so buildings and relief are generated, not surveyed.
"""
import collections, heapq, json, math, random, struct, sys

src, game = sys.argv[1], sys.argv[2]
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


pts = resample(line, 10)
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
land = [round(100 * (5 * math.sin(2 * math.pi * 9 * i / N) + 2.5 * math.sin(2 * math.pi * 23 * i / N))) for i in range(N)]


def along(lat, lon):
    p = xy(lat, lon)
    return min(range(N), key=lambda i: math.dist(pts[i], p)) * 10


# ---------- places, zones, scenery ----------
place_names = [
    (0, 'سطيف · البارك مول', 'Sétif, Park Mall'),
    (500, 'شارع جيش التحرير', "Avenue de l'ALN"),
    (2200, 'التجنب الجنوبي', 'Évitement Sud'),
    (6700, 'طريق سطيف - العلمة', 'Voie rapide Sétif - El Eulma'),
    (along(36.162, 5.487), 'عين رمان', 'Aïn Roumane'),
    (along(36.170, 5.550), 'أولاد صابر', 'Ouled Saber'),
    (LENGTH - 2600, 'مدخل العلمة', 'El Eulma, entrée'),
    (LENGTH - 1100, 'العلمة · وسط المدينة', 'El Eulma, centre'),
]
places = []
for s, ar, fr in sorted(place_names):
    if not places or s - places[-1]['s'] >= 400:
        places.append({'s': s, 'ar': ar, 'fr': fr})

CITY_END, EULMA = 6400, LENGTH - 2800
zones = [{'to': 2200, 'zone': 'suburb'}, {'to': CITY_END, 'zone': 'inland'}, {'to': 12000, 'zone': 'fields'},
         {'to': 13000, 'zone': 'inland'}, {'to': 19000, 'zone': 'fields'}, {'to': 20000, 'zone': 'inland'},
         {'to': EULMA, 'zone': 'fields'}, {'to': LENGTH, 'zone': 'suburb'}]
stations = [4200, 10800, 17300, 23500]
overpasses = [3400, 6600, 12400, LENGTH - 1900]
footbridges = [1500, LENGTH - 1300]

rng = random.Random(19)
buildings, letters = [], {-1: ['F'] * (N // 10), 1: ['F'] * (N // 10)}


def blocked(s, side):
    return side > 0 and any(st - 120 < s < st + 200 for st in stations)


def district(a, b, density, types, letter):
    for side in (-1, 1):
        for h in range(a // 100, b // 100):
            letters[side][h] = letter
        s = a + rng.uniform(5, 25)
        while s < b - 30:
            length = rng.uniform(12, 30)
            if rng.random() < density and not blocked(s, side):
                height, kind = rng.choice(types)
                depth = rng.uniform(10, 22)
                offset = (32 if side > 0 else 30) + rng.choice((0, 0, 12, 35, 70)) + depth / 2
                buildings.append([round(s, 1), side, round(offset, 1), round(length, 1), round(depth, 1), height, kind])
            s += length + rng.uniform(4, 14)


HOUSE, BLOCK, SHED = (9.3, 0), (15.5, 1), (8.5, 3)
district(0, 2200, 0.85, [BLOCK, BLOCK, HOUSE], 'R')
district(2200, CITY_END, 0.55, [HOUSE, HOUSE, BLOCK], 'R')
district(12100, 13000, 0.4, [HOUSE], 'R')
district(19000, 20000, 0.4, [HOUSE], 'R')
district(EULMA - 1800, EULMA, 0.4, [SHED, SHED, HOUSE], 'I')
district(EULMA, LENGTH // 100 * 100, 0.85, [HOUSE, BLOCK, SHED], 'R')
buildings.sort()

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
]

entry = {
    'id': 'setif', 'city': 'setif', 'ar': 'سطيف · طريق العلمة', 'fr': 'Sétif · Route d’El Eulma',
    'blurb': f'Du Park Mall à El Eulma : {round(LENGTH / 1000)} km sur les Hauts Plateaux.',
    'start': 300, 'limit': 100, 'zones': zones, 'footbridges': footbridges, 'bridges': [],
    'mosque': None, 'sea': False, 'cliffs': False, 'sablettes': False, 'humps': [], 'works': [[15200, 15440]],
    'wide': [], 'tunnels': [], 'overpasses': overpasses,
    'mosques': [[900, -240], [LENGTH - 700, 260]], 'stadiums': [], 'buildings': buildings,
    'left': ''.join(letters[-1]), 'right': ''.join(letters[1]), 'stations': stations,
    'marks': [['billboard0', 2700, -14.6], ['billboard2', 8200, -22], ['billboard1', 14300, -22],
              ['billboard4', 18200, 32], ['billboard3', 22400, -22]],
    'tram': [], 'places': places,
}


def js(v):
    return json.dumps(v, ensure_ascii=False, separators=(',', ':'))


with open(f'{game}/maps/setif-map.js', 'w', encoding='utf-8') as f:
    f.write(f"""// Generated by tools/build_setif.py - do not edit by hand.
// Road geometry (c) OpenStreetMap contributors (ODbL). Buildings are generated.
window.TEKHYAT_SETIF = {{
  boards: {js(boards)},
  map({{ T7, f9 }}) {{
    var d = {js(entry)};
    var route = {{ bend: {js(bend)}, land: {js(land)} }};
    d.route = {{
      bend: f9(route.bend.map((v) => v / 1e6), 800),
      land: route.land.map((v) => v / 100),
      hump: route.land.map(() => 0),
    }};
    var zone = (s) => d.zones.find((z) => s < z.to).zone;
    d.signs = T7({{
      from: 140,
      to: {LENGTH - 250},
      limits: [[0, 80], [6600, 100], [{LENGTH - 2800}, 80]],
      boards: [[0, 100], [6000, 101], [15000, 102]],
      zone: zone,
      over: d.overpasses.concat(d.footbridges),
      stations: d.stations,
      tunnels: [],
    }});
    return d;
  }},
}};
""")

# ---------- city overview (M key / map button) ----------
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
for s, side, off, length, depth, height, _ in buildings:
    i = min(N - 1, int(s / 10))
    h = heading[i]
    p = (pts[i][0] + math.sin(h) * off * side, pts[i][1] - math.cos(h) * off * side)
    x, y = rel(p)
    blocks.append(struct.pack('<hhBBBB', x, y, round(length), round(depth), round(height), round((h % math.pi) / math.pi * 255)))
# town blocks away from the road so both cities read as cities from above
for lat, lon, radius, count in ((36.1900, 5.4130, 2200, 2600), (36.1530, 5.6900, 1600, 1500)):
    c = xy(lat, lon)
    for _ in range(count):
        r, a = radius * rng.random() ** 0.6, rng.uniform(0, 2 * math.pi)
        p = (c[0] + r * math.cos(a), c[1] + r * math.sin(a))
        if min(math.dist(p, q) for q in pts[0:N:8]) < 70:
            continue
        x, y = rel(p)
        if abs(x) < hw - 60 and abs(y) < hh - 60:
            blocks.append(struct.pack('<hhBBBB', x, y, rng.randint(14, 34), rng.randint(12, 26), rng.randint(6, 18), rng.randint(0, 255)))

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
    'routes': {'setif': flat(pts[:N + 1:2])}, 'step': 20, 'marks': {},
}
with open(f'{game}/map/setif.json', 'w', encoding='utf-8') as f:
    f.write(js(city))
with open(f'{game}/map/setif.bin', 'wb') as f:
    # two int16 grids come before the buildings (the game reads the first one)
    f.write(struct.pack(f'<{nx * ny}h', *heights) + bytes(2 * nx * ny) + b''.join(blocks))
print('length', LENGTH, 'buildings', len(buildings), 'city blocks', len(blocks), 'roads', len(roads))
print([(p['s'], p['fr']) for p in places])
