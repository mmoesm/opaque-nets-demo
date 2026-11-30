// The live map (deck.gl, no basemap tiles): land, day/night, power lines with moving flow, HVDC arcs, plants, city lights (demand),
// lights-out rings and the event marker. update(frame) redraws for a fractional hour of the selected loop, in the active palette P.
import { rampColor, elevation, subsolar, utcMs, fmtGW, shade, P } from './util.js';

const { Deck, MapView, WebMercatorViewport, GeoJsonLayer, ScatterplotLayer, LineLayer, ArcLayer, TextLayer, BitmapLayer, IconLayer, LinearInterpolator, COORDINATE_SYSTEM } = deck;

const NAMES = { AL: 'Albania', AT: 'Austria', BA: 'Bosnia', BE: 'Belgium', BG: 'Bulgaria', CH: 'Switzerland', CZ: 'Czechia', DE: 'Germany', DK: 'Denmark',
  EE: 'Estonia', ES: 'Spain', FI: 'Finland', FR: 'France', GB: 'Great Britain', GR: 'Greece', HR: 'Croatia', HU: 'Hungary', IE: 'Ireland', IT: 'Italy',
  LT: 'Lithuania', LU: 'Luxembourg', LV: 'Latvia', ME: 'Montenegro', MK: 'North Macedonia', NL: 'Netherlands', NO: 'Norway', PL: 'Poland', PT: 'Portugal',
  RO: 'Romania', RS: 'Serbia', SE: 'Sweden', SI: 'Slovenia', SK: 'Slovakia', XK: 'Kosovo', MD: 'Moldova', UA: 'Ukraine' };
export const countryName = c => NAMES[c] || c;

const NIGHT = { lon0: -35, lat1: 78, step: 0.5, w: 180, h: 116 };
// Additive blending (dark palette): overlapping lights and flow dots glow instead of covering each other.
const GLOW = { blend: true, blendColorOperation: 'add', blendColorSrcFactor: 'src-alpha', blendColorDstFactor: 'one',
  blendAlphaOperation: 'add', blendAlphaSrcFactor: 'one', blendAlphaDstFactor: 'one-minus-src-alpha', depthWriteEnabled: false };
const NORMAL = { depthWriteEnabled: false };

export function createMap(el, net, countries) {
  const pos = net.buses.map(b => [b.x, b.y]);
  const nb = pos.length;
  const lmax = Math.max(...net.buses.map((_, i) => { let m = 0; for (let h = 0; h < net.H; h++) m = Math.max(m, net.load[h * nb + i]); return m; }));
  const groups = net.groups;
  const cv = document.createElement('canvas');
  cv.width = NIGHT.w; cv.height = NIGHT.h;
  const cctx = cv.getContext('2d');
  let zoom = 4, lastFrame = null, nightKey = null, nightImg = null;
  // What the map shows (legend toggles): lights, shed, lines, flow, links, plants, and plant:<group> per fuel.
  const VIS0 = { lights: true, shed: true, lines: true, flow: true, links: true, plants: true, ...Object.fromEntries(net.groups.map(g => [`plant:${g}`, true])) };
  const vis = { ...VIS0 };
  // Plants are small squares (fuel colour), so they read differently from the round city lights.
  const sq = document.createElement('canvas');
  sq.width = sq.height = 32;
  { const c = sq.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(3, 3, 26, 26); }
  const SQUARE = { url: sq.toDataURL('image/png'), width: 32, height: 32, mask: true };
  // Faint country names (mean bus position per country), for orientation.
  const countryAt = {};
  net.buses.forEach((b, i) => { const a = (countryAt[b.c] ||= { x: 0, y: 0, n: 0 }); a.x += pos[i][0]; a.y += pos[i][1]; a.n++; });
  const countryLabels = Object.entries(countryAt).filter(([, a]) => a.n >= 2).map(([c, a]) => ({ p: [a.x / a.n, a.y / a.n], text: countryName(c).toUpperCase() }));

  // The map is full-bleed behind the floating panels: fit the modeled area into the free part between them.
  const EUROPE = [[-10.5, 35.8], [30.5, 64.5]];
  function fitView(bounds = EUROPE) {
    const R = el.getBoundingClientRect(), box = id => { const r = document.getElementById(id)?.getBoundingClientRect(); return r && r.width > 0 ? r : null; }; // Panels not shown (paper figures) leave no gap.
    const k = box('knobs'), s = box('score'), t = box('timeline');
    const pad = { top: 14, left: k ? k.right - R.left + 14 : 18, right: s ? R.right - s.left + 14 : 18, bottom: t ? R.bottom - t.top + 10 : 18 };
    const W = Math.max(400, R.width), H = Math.max(300, R.height);
    if (W - pad.left - pad.right < 200) pad.left = pad.right = 18;
    const f = new WebMercatorViewport({ width: W, height: H }).fitBounds(bounds, { padding: pad });
    return { longitude: f.longitude, latitude: f.latitude, zoom: f.zoom, minZoom: 2.8, maxZoom: 8, pitch: 0, bearing: 0 };
  }
  const fit = fitView();
  zoom = fit.zoom;

  function setView(v) {
    deckgl.setProps({ viewState: v });
    if (Math.abs(v.zoom - zoom) > 0.05) { zoom = v.zoom; if (lastFrame) update(lastFrame); }
  }
  const deckgl = new Deck({
    parent: el, views: new MapView({ repeat: false }), controller: { dragRotate: false, touchRotate: false, doubleClickZoom: true },
    // Controlled view state, so that "Reset map" always works (deck.gl ignores an initialViewState equal to the previous one).
    viewState: fit,
    onViewStateChange: ({ viewState }) => { setView(viewState); },
    getTooltip: info => tooltip(info), style: { background: 'transparent' }, useDevicePixels: true,
  });

  // Offsets (degrees) of the plant "flower" around each bus: 6 petals at a fixed pixel radius.
  function dash(l) { // Dash length as a fraction of the line (about 8 px on screen, at most 30% of the line).
    const pxPerDeg = 512 * Math.pow(2, zoom) / 360, lat = (l.a[1] + l.b[1]) / 2;
    const px = pxPerDeg * Math.hypot(l.b[0] - l.a[0], (l.b[1] - l.a[1]) / Math.cos(lat * Math.PI / 180));
    return Math.min(0.3, 8 / Math.max(px, 1));
  }
  function petal(gi, lat) {
    const pxPerDeg = 512 * Math.pow(2, zoom) / 360, r = 11 / pxPerDeg, a = (gi / groups.length) * 2 * Math.PI - Math.PI / 2;
    return [r * Math.cos(a), -r * Math.sin(a) * Math.cos(lat * Math.PI / 180)];
  }

  function nightImage(ms) {
    const k = `${P.name}|${Math.round(ms / 600e3)}`; // 10-minute resolution.
    if (k === nightKey) return nightImg;
    const sun = subsolar(ms), img = cctx.createImageData(NIGHT.w, NIGHT.h), d = img.data;
    for (let j = 0; j < NIGHT.h; j++) {
      const lat = NIGHT.lat1 - (j + 0.5) * NIGHT.step;
      for (let i = 0; i < NIGHT.w; i++) {
        const e = elevation(sun, lat, NIGHT.lon0 + (i + 0.5) * NIGHT.step);
        const a = Math.max(0, Math.min(1, (3 - e) / 15)) * P.nightMax, o = (j * NIGHT.w + i) * 4;
        d[o] = P.night[0]; d[o + 1] = P.night[1]; d[o + 2] = P.night[2]; d[o + 3] = Math.round(a * 255);
      }
    }
    nightKey = k; nightImg = img;
    return img;
  }

  function lerp(a, b, f) { const out = new Float32Array(a.length); for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * f; return out; }

  function tooltip(info) {
    if (!info.object || !lastFrame) return null;
    const o = info.object, dark = P.name === 'dark';
    const style = { background: dark ? 'rgba(6,10,20,.94)' : 'rgba(255,255,255,.97)', border: `1px solid ${dark ? '#24365a' : '#c1ccdb'}`, borderRadius: '8px',
      fontFamily: 'Inter, sans-serif', fontSize: '13px', color: dark ? '#dfe8fb' : '#0f1b2d', boxShadow: dark ? 'none' : '0 4px 14px rgba(15,27,45,.15)' };
    if (o.kind === 'bus') {
      const mix = groups.map(g => [g, o.gen[g]]).filter(x => x[1] > 20).sort((a, b) => b[1] - a[1]).map(([g, v]) => `${g} ${fmtGW(v)}`).join(', ');
      return { html: `<b>${countryName(net.buses[o.i].c)}</b> <span style="opacity:.6">(${net.buses[o.i].id})</span><br>Demand ${fmtGW(o.load)}`
        + (o.shed > 1 ? `<br><span style="color:rgb(${P.bad})">Lights out ${fmtGW(o.shed)}</span>` : '') + (mix ? `<br><span style="opacity:.7">${mix}</span>` : ''), style };
    }
    if (o.kind === 'link') return { html: `HVDC link${o.down ? ' <b style="color:rgb(' + P.bad + ')">out of service</b>' : ''}<br>${Math.abs(o.flow).toFixed(0)} of ${o.p} MW`, style };
    return null;
  }

  function update(frame) {
    lastFrame = frame;
    const { loop, hf, animT, event, eventH } = frame;
    const H = net.H, i0 = Math.max(0, Math.min(H - 1, Math.floor(hf))), i1 = Math.min(H - 1, i0 + 1), f = Math.max(0, Math.min(1, hf - i0));
    const ms = utcMs(net.hours[i0]) + f * 3600e3;
    const sun = subsolar(ms);
    const load = lerp(net.loadAt(i0), net.loadAt(i1), f);
    const ok = loop && loop.has(i0);
    const get = name => (ok ? (loop.has(i1) ? lerp(loop.block(name, i0), loop.block(name, i1), f) : loop.block(name, i0)) : null);
    const shed = get('shed'), lineF = get('line'), linkF = get('link');
    const gen = Object.fromEntries(groups.map(g => [g, get(`gen_${g}`)]));
    const evOn = event && hf >= eventH;
    const ev = event ? net.events[event] : null;
    const pulse = 0.5 + 0.5 * Math.sin(animT * 5);
    const theme = P.name, blend = P.glow ? GLOW : NORMAL;

    // City lights: brightness = share of demand served (and, in the dark palette, stronger at night).
    const lights = [], rings = [], plants = [], byCountry = {};
    for (let b = 0; b < nb; b++) {
      const L = load[b], S = shed ? Math.max(0, shed[b]) : 0, served = L > 1 ? Math.max(0, 1 - S / L) : 1;
      const e = elevation(sun, pos[b][1], pos[b][0]), night = Math.max(0, Math.min(1, (2 - e) / 10));
      const g = {};
      for (const k of groups) g[k] = gen[k] ? gen[k][b] : 0;
      lights.push({ kind: 'bus', i: b, p: pos[b], load: L, shed: S, gen: g, served, night, s: Math.sqrt(L / lmax) });
      if (S > 5) {
        rings.push({ p: pos[b], S });
        const c = net.buses[b].c, a = (byCountry[c] ||= { S: 0, x: 0, y: 0 });
        a.S += S; a.x += S * pos[b][0]; a.y += S * pos[b][1];
      }
      if (ok) {
        groups.forEach((k, gi) => {
          if (g[k] > 25 && vis.plants && vis[`plant:${k}`]) { const o = petal(gi, pos[b][1]); plants.push({ p: [pos[b][0] + o[0], pos[b][1] + o[1]], k, mw: g[k] }); }
        });
      }
    }
    const shedLabels = Object.entries(byCountry).filter(([, a]) => a.S > 30).map(([c, a]) => ({ p: [a.x / a.S, a.y / a.S], text: `${countryName(c)}: ${fmtGW(a.S)} out` }));

    // Lines and moving flow.
    const lines = net.lines.map((l, i) => ({ a: pos[l.b0], b: pos[l.b1], s: l.s, flow: lineF ? lineF[i] : 0 }));
    const dots = [];
    if (lineF && vis.flow) {
      for (const l of lines) {
        const u = Math.min(1, Math.abs(l.flow) / l.s);
        if (u < 0.03) continue;
        const n = 1 + Math.floor(u * 3), dir = l.flow >= 0 ? 1 : -1, speed = 0.12 + 0.5 * u;
        const off = (l.a[0] * 7.13 + l.b[1] * 3.71) % 1;
        for (let k = 0; k < n; k++) {
          let t = (animT * speed + off + k / n) % 1;
          if (dir < 0) t = 1 - t;
          const t0 = Math.max(0, Math.min(1, t - dir * dash(l)));
          const at = q => [l.a[0] + (l.b[0] - l.a[0]) * q, l.a[1] + (l.b[1] - l.a[1]) * q];
          dots.push({ p0: at(t0), p: at(t), u });
        }
      }
    }
    const down = new Set(evOn && ev.links ? ev.links : []);
    const links = net.links.map((l, i) => ({ kind: 'link', a: pos[l.b0], b: pos[l.b1], p: l.p, flow: linkF ? linkF[i] : 0, down: down.has(i) }));
    const evMarks = evOn ? ev.buses.map(b => ({ p: pos[b] })) : [];
    const evCenter = evMarks.length ? [evMarks.reduce((s, m) => s + m.p[0], 0) / evMarks.length, evMarks.reduce((s, m) => s + m.p[1], 0) / evMarks.length] : null;
    const linkColor = d => (d.down ? [...P.bad, 160 + 95 * pulse] : shade(rampColor(Math.abs(d.flow) / d.p, 235), P.arcBoost));
    const [h2a, h2b, ha, hb] = P.haloAlpha, [ca, cb] = P.coreAlpha;

    const layers = [
      new GeoJsonLayer({ id: 'land', data: countries.land, filled: true, stroked: true, getFillColor: P.land, getLineColor: P.landLine, lineWidthMinPixels: 0.6,
        updateTriggers: { getFillColor: theme, getLineColor: theme } }),
      new GeoJsonLayer({ id: 'modeled', data: countries.modeled, filled: true, stroked: true, getFillColor: P.modeled, getLineColor: P.modeledLine,
        lineWidthMinPixels: 0.9, updateTriggers: { getFillColor: theme, getLineColor: theme } }),
      new BitmapLayer({ id: 'night', image: nightImage(ms), bounds: [NIGHT.lon0, NIGHT.lat1 - NIGHT.h * NIGHT.step, NIGHT.lon0 + NIGHT.w * NIGHT.step, NIGHT.lat1],
        _imageCoordinateSystem: COORDINATE_SYSTEM.LNGLAT, textureParameters: { minFilter: 'linear', magFilter: 'linear' } }),
      new LineLayer({ id: 'lines', visible: vis.lines, data: lines, getSourcePosition: d => d.a, getTargetPosition: d => d.b, widthUnits: 'pixels',
        getWidth: d => 0.8 + 2.0 * Math.sqrt(d.s / 5000), getColor: d => rampColor(Math.abs(d.flow) / d.s, lineF ? P.lineAlpha : P.idleLineAlpha),
        updateTriggers: { getColor: [hf, !!lineF, theme] } }),
      new LineLayer({ id: 'flow', visible: vis.flow, data: dots, getSourcePosition: d => d.p0, getTargetPosition: d => d.p, widthUnits: 'pixels', getWidth: d => 1.6 + d.u * 1.2,
        getColor: d => shade(rampColor(Math.min(1, d.u + 0.15), 255), P.dotBoost), parameters: blend, updateTriggers: { getColor: theme } }),
      new ArcLayer({ id: 'links', visible: vis.links, data: links, getSourcePosition: d => d.a, getTargetPosition: d => d.b, getHeight: 0.35, widthUnits: 'pixels',
        getWidth: d => (d.down ? 2.5 + 2.5 * pulse : 2.2), pickable: true, getSourceColor: linkColor, getTargetColor: linkColor,
        updateTriggers: { getSourceColor: [hf, pulse, theme], getTargetColor: [hf, pulse, theme], getWidth: pulse } }),
      new TextLayer({ id: 'countries', data: countryLabels, getPosition: d => d.p, getText: d => d.text, getColor: P.countryLabel, getSize: 11,
        fontFamily: 'Inter, sans-serif', fontWeight: 600, characterSet: 'auto', getPixelOffset: [0, 18], updateTriggers: { getColor: theme } }),
      new IconLayer({ id: 'plants', data: plants, getPosition: d => d.p, getIcon: () => SQUARE, sizeUnits: 'pixels', getSize: d => 3 + 9 * Math.sqrt(d.mw / 5000),
        getColor: d => [...P.groups[d.k], P.plantAlpha], updateTriggers: { getColor: theme } }),
      new ScatterplotLayer({ id: 'halo2', data: lights, getPosition: d => d.p, radiusUnits: 'pixels', getRadius: d => 8 + 30 * d.s, visible: vis.lights && h2a + h2b > 0,
        getFillColor: d => [...P.halo2, Math.round(255 * d.served * (h2a + h2b * d.night))], updateTriggers: { getFillColor: [hf, theme] }, parameters: blend }),
      new ScatterplotLayer({ id: 'halo', visible: vis.lights, data: lights, getPosition: d => d.p, radiusUnits: 'pixels', getRadius: d => 4 + 15 * d.s,
        getFillColor: d => [...P.halo, Math.round(255 * d.served * (ha + hb * d.night))], updateTriggers: { getFillColor: [hf, theme] }, parameters: blend }),
      new ScatterplotLayer({ id: 'lights', visible: vis.lights, data: lights, getPosition: d => d.p, radiusUnits: 'pixels', getRadius: d => 1.3 + 3.4 * d.s, pickable: true,
        getFillColor: d => [...P.core, Math.round(255 * (ca + (1 - ca) * d.served) * (cb + (1 - cb) * (P.glow ? d.night : 1)))], updateTriggers: { getFillColor: [hf, theme] } }),
      new ScatterplotLayer({ id: 'shed', visible: vis.shed, data: rings, getPosition: d => d.p, radiusUnits: 'pixels', stroked: true, filled: true,
        getRadius: d => 7 + 16 * Math.sqrt(d.S / 2000) + 3 * pulse, getFillColor: P.shedFill, getLineColor: [...P.bad, 140 + 110 * pulse], lineWidthUnits: 'pixels',
        getLineWidth: 2, updateTriggers: { getRadius: pulse, getLineColor: [pulse, theme], getFillColor: theme } }),
      new ScatterplotLayer({ id: 'event', data: evMarks, getPosition: d => d.p, radiusUnits: 'pixels', stroked: true, filled: false,
        getRadius: 14 + 14 * pulse, getLineColor: [...P.bad, 255 * (1 - 0.6 * pulse)], lineWidthUnits: 'pixels', getLineWidth: 3,
        updateTriggers: { getRadius: pulse, getLineColor: [pulse, theme] } }),
      new TextLayer({ id: 'event-label', data: evCenter ? [{ p: evCenter, text: ev.short.toUpperCase() }] : [], getPosition: d => d.p, getText: d => d.text,
        getColor: P.evLabel, getSize: 14, fontFamily: 'Inter, sans-serif', fontWeight: 700, getPixelOffset: [0, -34], outlineWidth: 4, outlineColor: P.outline,
        fontSettings: { sdf: true }, updateTriggers: { getColor: theme } }),
      new TextLayer({ id: 'shed-label', visible: vis.shed, data: shedLabels, getPosition: d => d.p, getText: d => d.text, getColor: P.label, getSize: 13,
        fontFamily: 'Inter, sans-serif', fontWeight: 600, getPixelOffset: [0, 28], outlineWidth: 4, outlineColor: P.outline, fontSettings: { sdf: true },
        updateTriggers: { getColor: theme } }),
    ];
    deckgl.setProps({ layers });
    return { load, shed, gen, ok };
  }

  let resizeT = null;
  window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => { setView(fitView()); }, 150); });
  function setVisible(k, on) { if (k in vis) { vis[k] = on; if (lastFrame) update(lastFrame); } }
  function reset() { // Default view (fit to the free area) and everything visible again.
    Object.assign(vis, VIS0);
    focused = null;
    setView({ ...fitView(), transitionDuration: 450, transitionInterpolator: new LinearInterpolator(['longitude', 'latitude', 'zoom']) });
    if (lastFrame) update(lastFrame);
  }
  let focused = null;
  function focus(bounds, ms = 1400) { // Fly to a region (story), or back to Europe with null; the layers stay as they are.
    const key = JSON.stringify(bounds);
    if (key === focused) return;
    focused = key;
    setView({ ...fitView(bounds || EUROPE), transitionDuration: ms, transitionInterpolator: new LinearInterpolator(['longitude', 'latitude', 'zoom']) });
  }
  return { update, deck: deckgl, setVisible, reset, focus, visible: () => ({ ...vis }) };
}
