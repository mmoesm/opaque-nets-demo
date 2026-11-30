// Shared helpers: time (data in UTC, shown in CEST), sun position (day/night), number formats, and the two color palettes (dark control
// room, light for daytime viewing and paper figures). P is the active palette (a live binding: setPalette switches it everywhere).

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const CEST = 2; // Hours ahead of UTC in April.

export function utcMs(iso) { return Date.parse(iso + ':00Z'); }

export function local(ms) {
  const d = new Date(ms + CEST * 3600e3);
  const hh = String(d.getUTCHours()).padStart(2, '0'), mm = String(d.getUTCMinutes()).padStart(2, '0');
  return { day: `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`, time: `${hh}:${mm}`, hour: d.getUTCHours(), dow: DAYS[d.getUTCDay()] };
}

// Sun: subsolar point (declination, longitude) for a UTC time; elevation at a place (degrees).
const RAD = Math.PI / 180;
export function subsolar(ms) {
  const d = (ms - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD / 15;
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  let lon = (ra - gmst) * 15;
  lon = ((lon + 540) % 360) - 180;
  return { dec, lon: lon * RAD };
}
export function elevation(sun, lat, lon) {
  const p = lat * RAD;
  return Math.asin(Math.sin(p) * Math.sin(sun.dec) + Math.cos(p) * Math.cos(sun.dec) * Math.cos(lon * RAD - sun.lon)) / RAD;
}

// Formats.
export function fmtGW(mw) { return mw >= 9950 ? `${(mw / 1e3).toFixed(0)} GW` : `${(mw / 1e3).toFixed(1)} GW`; }
export function fmtEnergy(mwh) {
  if (mwh < 0.5) return '0';
  if (mwh < 1000) return `${mwh.toFixed(0)} MWh`;
  return `${(mwh / 1e3).toFixed(mwh < 1e4 ? 1 : 0)} GWh`;
}
export function fmtMEUR(eur) { return `€${Math.round(eur / 1e6).toLocaleString('en')}M`; } // English style, as in the paper: €45M.

// Palettes. Colors as [r, g, b]; canvas colors as CSS strings.
export const PALETTES = {
  dark: {
    name: 'dark', glow: true,
    opq: [46, 230, 240], grb: [255, 159, 67], bad: [255, 77, 94], good: [62, 230, 155], reserve: [190, 150, 255],
    land: [16, 24, 40], landLine: [30, 42, 66], modeled: [27, 42, 70], modeledLine: [62, 92, 140],
    night: [1, 4, 16], nightMax: 0.5,
    ramp: [[0, [28, 64, 104]], [0.45, [34, 211, 238]], [0.8, [250, 204, 21]], [1.0, [239, 68, 68]]], lineAlpha: 190, idleLineAlpha: 70, dotBoost: 60, arcBoost: 70,
    halo2: [255, 170, 70], halo: [255, 184, 90], core: [255, 242, 205], haloAlpha: [0.03, 0.10, 0.06, 0.24], coreAlpha: [0.12, 0.55],
    shedFill: [255, 40, 60, 40], plantAlpha: 215, plantLine: null,
    groups: { nuclear: [178, 141, 255], coal: [161, 136, 127], gas: [255, 138, 101], hydro: [79, 179, 255], wind: [111, 224, 200], solar: [255, 213, 79] },
    label: [255, 170, 178], countryLabel: [150, 170, 210, 120], evLabel: [255, 120, 135], outline: [4, 7, 14, 255],
    grid: 'rgba(36,54,90,.55)', axis: '#56648a', muted: '#8191b5', strong: '#e8f6ff', past: 'rgba(46,230,240,.08)', warnText: '#ffd166',
    dayBand: [[10, 18, 40], [50, 88, 130]], radarRing: 'rgba(46,230,240,.14)', radarBg: ['rgba(46,230,240,.05)', 'rgba(46,230,240,.01)'],
    radarKept: ['rgba(46,230,240,.55)', 'rgba(129,145,181,.38)'],
  },
  light: {
    name: 'light', glow: false,
    opq: [8, 145, 178], grb: [217, 113, 26], bad: [214, 40, 57], good: [18, 149, 95], reserve: [124, 77, 214],
    land: [226, 231, 238], landLine: [196, 206, 219], modeled: [250, 251, 253], modeledLine: [143, 160, 186],
    night: [24, 36, 72], nightMax: 0.16,
    ramp: [[0, [160, 178, 200]], [0.45, [30, 136, 229]], [0.8, [232, 163, 23]], [1.0, [214, 40, 57]]], lineAlpha: 220, idleLineAlpha: 110, dotBoost: -40, arcBoost: -30,
    halo2: [245, 166, 35], halo: [245, 166, 35], core: [214, 120, 0], haloAlpha: [0.0, 0.0, 0.16, 0.10], coreAlpha: [0.25, 0.75],
    shedFill: [214, 40, 57, 50], plantAlpha: 235, plantLine: [255, 255, 255, 200],
    groups: { nuclear: [124, 77, 255], coal: [109, 76, 65], gas: [230, 81, 0], hydro: [25, 118, 210], wind: [0, 137, 123], solar: [240, 170, 0] },
    label: [176, 18, 38], countryLabel: [70, 90, 125, 140], evLabel: [196, 20, 44], outline: [255, 255, 255, 255],
    grid: 'rgba(120,140,170,.35)', axis: '#7a879f', muted: '#4a5875', strong: '#0f1b2d', past: 'rgba(8,145,178,.08)', warnText: '#9a6400',
    dayBand: [[176, 190, 212], [243, 246, 250]], radarRing: 'rgba(8,145,178,.22)', radarBg: ['rgba(8,145,178,.06)', 'rgba(8,145,178,.02)'],
    radarKept: ['rgba(8,145,178,.6)', 'rgba(74,88,117,.4)'],
  },
};
export let P = PALETTES.dark;
export function setPalette(name) { P = PALETTES[name] || PALETTES.dark; }

export function rampColor(u, alpha = 255) {
  const R = P.ramp;
  u = Math.max(0, Math.min(1, u));
  for (let i = 1; i < R.length; i++) {
    if (u <= R[i][0]) {
      const [a, ca] = R[i - 1], [b, cb] = R[i];
      const t = (u - a) / (b - a);
      return [0, 1, 2].map(k => Math.round(ca[k] + t * (cb[k] - ca[k]))).concat(alpha);
    }
  }
  return R[R.length - 1][1].concat(alpha);
}
export function shade(c, d) { return [0, 1, 2].map(i => Math.max(0, Math.min(255, c[i] + d))).concat(c.length > 3 ? [c[3]] : []); }
export function css(c, a = 1) { return `rgba(${c[0]},${c[1]},${c[2]},${a})`; }

export function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1, r = canvas.getBoundingClientRect();
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}
