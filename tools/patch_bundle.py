#!/usr/bin/env python3
"""Hooks the extra Setif map into the minified game bundle (safe to run twice)."""
import glob, sys

path = glob.glob(f'{sys.argv[1]}/assets/index-*.js')[0]
s = open(path, encoding='utf-8').read()
if 'TEKHYAT_SETIF' in s:
    sys.exit('already patched')

PATCHES = [
    ('s:27200,ar:`حي بن عربة`,fr:`Haï Ben Arba`}]}]',
     's:27200,ar:`حي بن عربة`,fr:`Haï Ben Arba`}]},...(window.TEKHYAT_SETIF?.maps({T7,f9})??[])]'),
    ('for(let[e,t]of l.entries())c(`board${e}`,gJ.gantry([...t]),14,3.5,1450),yield',
     'for(let[e,t]of l.entries())c(`board${e}`,gJ.gantry([...t]),14,3.5,1450),yield;'
     'for(let[e,t]of(window.TEKHYAT_SETIF?.boards??[]).entries())c(`board${100+e}`,gJ.gantry([...t]),14,3.5,1450),yield'),
    (',[`16`,4]]},vC=e=>e===`oran`?`oran`:`alger`',
     ',[`16`,4]],setif:[[`19`,60],[`16`,7],[`25`,7],[`34`,7],[`06`,7],[`28`,5],[`18`,4],[`43`,3]]},'
     'vC=e=>e===`oran`||e===`setif`?e:`alger`'),
    ('let t=e===`oran`;t!==this.dry', 'let t=e===`oran`||e===`setif`;t!==this.dry'),
    ('xI={n11:`16`,vallon:`16`,oran:`31`},SI={oran:{ar:`الباهية`,fr:`Oran, El Bahia`}}',
     'xI={n11:`16`,vallon:`16`,oran:`31`,setif:`19`,eulma:`19`},SI={oran:{ar:`الباهية`,fr:`Oran, El Bahia`},setif:{ar:`عين الفوارة`,fr:`Sétif, Aïn El Fouara`},eulma:{ar:`العلمة`,fr:`El Eulma`}}'),
    ('n===`oran`?`وهران`:`الجزائر العاصمة`', 'n===`oran`?`وهران`:n===`setif`?`سطيف`:`الجزائر العاصمة`'),
    ('this.terrain(c),this.sea(c),', 'this.terrain(c),Object.assign(this.sea(c),{visible:this.city!==`setif`}),'),  # no coast at Setif
    ('· SRTM</div>', '${n===`setif`?``:`· SRTM`}</div>'),
]
for old, new in PATCHES:
    if s.count(old) != 1:
        sys.exit(f'expected exactly one match ({s.count(old)}): {old[:60]}')
    s = s.replace(old, new)
open(path, 'w', encoding='utf-8').write(s)
print('patched', path)
