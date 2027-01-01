
// Biome = palette ramps (dark -> light, dusk: cool violet shadows, warm lit tops) + material knobs for the painter.
const hex = s => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const R = a => a.map(hex);

const base = {
  key: [-0.6, -0.75, 0.55], ambient: 0.3, rockScale: 1, tilt: 0.06, band: 7, strata: 1, drip: 1,
  topMin: 3, topVar: 3, fringe: 1, roots: 1, tufts: 1, flowers: 1, vine: 0, moss: 0.3, settle: 'moss', // settle: what lies on boulder tops
  // rocks: the kinds of deep rock (surface.mjs rockChoice: one per small mass, in beds in a big one); ledges: underside
  // shapes, one per region along an underside: drip (stalactites), chunky (broken blocks over a terraced underhang of back
  // rock), keel (a calm belly over cones of back rock), hung (a calm belly dressed with the biome's roots, icicles or crumbs)
  rocks: ['slabs', 'strata', 'rounded'], ledges: ['drip', 'chunky', 'hung'],
  // haze (per biome): the backdrop's mean colour mid-height; back walls fade toward it, so they sit in the distance
  ochre: R(['#4a1a14', '#7a2c1c', '#a8442a', '#c8663a', '#e08c52']), // the pigment rubbed into carved cave numbers
};

const BIOMES = {
  plains: {
    ...base, haze: hex('#a89572'),
    rock: R(['#231c2c', '#352a3c', '#4a3b4c', '#62505c', '#7e6868', '#9c8576', '#bda487', '#d9c29c']),
    soil: R(['#21161e', '#352228', '#4c3130', '#66443a', '#835b46', '#a27755']),
    top: R(['#1c2c2a', '#26422e', '#365c32', '#4c7834', '#6c943a', '#95ae48', '#c4c866']),
    moss_: R(['#1f2b2a', '#2a3c30', '#3a5234', '#516a3a', '#6e8444']),
    pebble: R(['#2a2630', '#403a46', '#5a525c', '#787076', '#9a9090', '#beb4a8']),
    flag: R(['#2e2834', '#4a4250', '#6c6270', '#90848a', '#b4a69e', '#d6c8b2', '#efe2c6']),
    cave: R(['#09070d', '#120d18', '#1d1524', '#2c2032']),
    water: R(['#0c1424', '#122038', '#1a2e4c', '#243f60', '#305474', '#456e88', '#6a8e9c']),
    waterHi: hex('#f2c48a'), flower: R(['#f4ecd6', '#f0c85a', '#e08a9c']),
  },
  jungle: {
    ...base, haze: hex('#586b59'), ambient: 0.26, tufts: 1.6, flowers: 0.6, vine: 1, moss: 0.6, roots: 1.6, strata: 0.5, fringe: 1.6, topMin: 4,
    rocks: ['slabs', 'rounded', 'blocky'], ledges: ['hung', 'drip', 'chunky'],
    rock: R(['#141c1e', '#1e2a2a', '#2c3a36', '#3e4e44', '#566452', '#727c62', '#929a76']),
    soil: R(['#1a120e', '#2a1c14', '#3e2a1c', '#563a24', '#704e30']),
    top: R(['#0e2218', '#14341e', '#1c4a22', '#286428', '#3a802c', '#589c34', '#86b844']),
    moss_: R(['#12241a', '#1a3420', '#244826', '#305e2a', '#44782e']),
    pebble: R(['#20261e', '#323a2e', '#485040', '#626a56', '#82886e']),
    flag: R(['#262c24', '#3e4636', '#5a624c', '#7a8064', '#9ca07e', '#bebe9a']),
    cave: R(['#060a08', '#0c120e', '#141c16', '#1e2a20']),
    water: R(['#08181a', '#0e2626', '#163632', '#20483e', '#2e5c4a', '#467458', '#6a8e6a']),
    waterHi: hex('#e8d890'), flower: R(['#f06a5a', '#f4b440', '#e46ac0']),
  },
  desert: {
    ...base, haze: hex('#b48b6f'), ambient: 0.36, tufts: 0.15, flowers: 0, moss: 0, roots: 0.2, strata: 2, band: 5, settle: 'dust', tilt: 0.1, topMin: 4, topVar: 4, fringe: 0.3,
    rocks: ['slabs', 'blocky', 'rounded'], ledges: ['chunky', 'keel', 'drip'],
    rock: R(['#2c1a20', '#46242a', '#64322e', '#844634', '#a45e3c', '#c27c4a', '#dca064', '#f0c48a']),
    soil: R(['#3a2424', '#583430', '#7a4a3a', '#9c6646', '#bc8654']),
    top: R(['#4a3030', '#6e4a3c', '#946a4a', '#b88c5c', '#d4ac72', '#e8c88c', '#f6e0aa']),
    moss_: R(['#3a3424', '#52482e', '#6a6038', '#847a46', '#a09456']),
    pebble: R(['#3a2a2a', '#5a4038', '#7c5a48', '#9e7a5c', '#c09c74']),
    flag: R(['#3e2c2c', '#5e4440', '#826256', '#a6846e', '#c8a888', '#e6caa4']),
    cave: R(['#0e0808', '#1a0e0e', '#281616', '#382020']),
    water: R(['#102028', '#18323a', '#22484c', '#2e605c', '#3e786a', '#5a9078']),
    waterHi: hex('#ffe0a0'), flower: R(['#f4e0a0']),
  },
  winter: {
    ...base, haze: hex('#6a839c'), ambient: 0.4, tufts: 0, flowers: 0, moss: 0.1, roots: 0, strata: 0.6, drip: 0.6, settle: 'snow', topMin: 6, topVar: 5, fringe: 2,
    rocks: ['slabs', 'ice', 'blocky'], ledges: ['hung', 'drip', 'chunky'],
    rock: R(['#1a1c2c', '#262a3e', '#363c52', '#4a5268', '#626c80', '#808a9a', '#a2aab4']),
    soil: R(['#1e1e2a', '#2c2c3a', '#3e3e4c', '#525260', '#6a6a76']),
    top: R(['#3a4466', '#56648a', '#7484aa', '#96a6c6', '#b8c6dc', '#d8e2ee', '#f4f6fa']),
    moss_: R(['#2a3448', '#36445a', '#46566c', '#5a6a80', '#728296']),
    pebble: R(['#262a38', '#3a4050', '#525a6a', '#6e7686', '#9098a4']),
    flag: R(['#2e3242', '#464c5e', '#646a7e', '#868c9e', '#aab0be', '#ced2dc']),
    cave: R(['#06080e', '#0c1018', '#141a24', '#1e2632']),
    water: R(['#101c30', '#18304a', '#244664', '#346080', '#4c7c9c', '#74a0ba', '#a8c8d8']),
    waterHi: hex('#f4f8ff'), flower: R(['#ffffff']),
  },
  volcano: {
    ...base, haze: hex('#462f35'), ambient: 0.22, tufts: 0.1, flowers: 0, moss: 0, roots: 0, strata: 0.4, settle: '', rockScale: 0.7, band: 11, topMin: 3, topVar: 2, fringe: 0.4,
    rocks: ['slabs', 'basalt', 'veins'], ledges: ['chunky', 'drip', 'keel'],
    rock: R(['#0e0a10', '#18121a', '#241a24', '#32242e', '#44303a', '#5a3e46', '#764e52']),
    soil: R(['#140c0c', '#221412', '#341c18', '#48261e', '#5e3224']),
    top: R(['#1a1418', '#2a2026', '#3c2e32', '#52403e', '#6a544c', '#86705e', '#a08a72']),
    moss_: R(['#3a1208', '#6a1e0a', '#a8340c', '#e05a14', '#ff9a30']), // glowing cracks take the moss slot
    pebble: R(['#16121a', '#241e26', '#362c34', '#4a3c44', '#604e54']),
    flag: R(['#221c22', '#382e34', '#504248', '#6a585c', '#867074', '#a08a8a']),
    cave: R(['#1a0604', '#2e0c06', '#4a1608', '#6e240a']), // the mouth glows instead of falling to black
    water: R(['#0c1a1c', '#12282a', '#1a3a38', '#245048', '#346656', '#4e8068', '#78a088']), // hot springs: murky mineral green
    waterHi: hex('#e8e4c8'), flower: R(['#ff9a30']),
    lava: R(['#3a0a04', '#6a1606', '#a02a08', '#d0460c', '#f27418', '#ffa630', '#ffd870']), // kept for a later hazard; not for water
  },
  // the glowing caves: violet shadows, teal mids, a wet pale highlight; dripping ledges, no plants (light: caveLight.ts)
  caves: {
    ...base, haze: hex('#38736f'), ambient: 0.32, tufts: 0, flowers: 0, roots: 0, vine: 0, moss: 0.25, strata: 0.5, drip: 1.4, settle: '', topMin: 3, topVar: 3, fringe: 0.3,
    rocks: ['slabs', 'rounded', 'blocky'], ledges: ['drip', 'drip', 'chunky'],
    rock: R(['#0c0c1c', '#121a2a', '#172634', '#1c343c', '#264846', '#346052', '#4c7c6a', '#86b4a4']),
    soil: R(['#0c1012', '#141c1e', '#1e2a2a', '#2a3a38', '#3a4e4a']),
    top: R(['#162626', '#203834', '#2c4c44', '#3c6656', '#548870', '#78ac8c', '#a8d4b4']),
    moss_: R(['#0e2a26', '#12423a', '#1a6450', '#288e70', '#4ac49a']),
    pebble: R(['#10181a', '#1a2628', '#283a3a', '#3a5050', '#52706a']),
    flag: R(['#2a3a3c', '#3e5456', '#5a7472', '#7a9690', '#a0b8b0', '#c8dcd2', '#e4f2ea']), // the stop signs: pale slabs, so the dark numerals read in the cave's gloom
    cave: R(['#040808', '#081010', '#0e1818', '#162222']),
    water: R(['#061418', '#0a2226', '#0e3438', '#124c4c', '#24806e', '#48b494', '#6ed0ac']), // the top three a step up: the surface line reads in the gloom
    waterHi: hex('#c4ffe6'), flower: R(['#ffffff']),
  },
};
export { BIOMES };
