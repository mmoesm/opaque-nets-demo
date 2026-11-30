// The radar: which on/off decisions of this hour's 48-hour schedule the model picked for revision, and what the solver changed.
// Center = the current schedule; angle = the hour of the schedule (now at the top, clockwise to +48 h); distance = the model's ranking (the
// decisions it most wants to change sit near the center; equal areas = equal numbers of decisions); inside the ring = picked for revision, outside =
// kept fixed. Dots: switched on (green) or off (red) by the solver. Data: data/radar/<loop>.{json,bin} (demo/app/build/build_radar.py).
import { setupCanvas, css, P } from './util.js';

export function createRadar(canvas, noteEl, subEl, net) {
  const cache = new Map();
  let last = null;
  const indexP = fetch('data/radar/index.json').then(r => (r.ok ? r.json() : {})).catch(() => ({}));

  function fetchRadar(id) {
    if (!cache.has(id)) {
      cache.set(id, indexP.then(ix => {
        if (!ix[id]) return null;
        return Promise.all([fetch(`data/radar/${id}.json`).then(r => r.json()), fetch(`data/radar/${id}.bin`).then(r => r.arrayBuffer())])
          .then(([meta, buf]) => ({ meta, pts: new Uint8Array(buf) }));
      }).catch(() => null));
    }
    return cache.get(id);
  }

  function draw(rd, h, sweep) {
    const { ctx, w, h: Hh } = setupCanvas(canvas);
    ctx.clearRect(0, 0, w, Hh);
    const cx = w / 2, cy = Hh / 2 + 4, R = Math.min(w / 2 - 38, Hh / 2 - 16);
    const st = rd && rd.meta.hours[h];
    const bg = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    bg.addColorStop(0, P.radarBg[0]); bg.addColorStop(1, P.radarBg[1]);
    ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
    ctx.strokeStyle = P.radarRing; ctx.lineWidth = 1;
    for (const f of [0.25, 0.5, 0.75, 1]) { ctx.beginPath(); ctx.arc(cx, cy, R * Math.sqrt(f), 0, 7); ctx.stroke(); }
    for (let k = 0; k < 8; k++) { const a = (k / 8) * 2 * Math.PI - Math.PI / 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R * Math.cos(a), cy + R * Math.sin(a)); ctx.stroke(); }
    ctx.fillStyle = P.muted; ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center'; ctx.fillText('now', cx, cy - R - 4); ctx.fillText('+24 h', cx, cy + R + 11);
    ctx.textAlign = 'left'; ctx.fillText('+12 h', cx + R + 3, cy + 3);
    ctx.textAlign = 'right'; ctx.fillText('+36 h', cx - R - 3, cy + 3);
    if (!st) return;
    // Picked area (inside the ring).
    const ringR = R * Math.sqrt(Math.min(1, st.free / st.N));
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, ringR);
    g.addColorStop(0, css(P.opq, 0.03)); g.addColorStop(1, css(P.opq, 0.16));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, 7); ctx.fill();
    ctx.strokeStyle = css(P.opq, 0.95); ctx.lineWidth = 1.8; ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, 7); ctx.stroke();
    // Points: unchanged first (faint), then the changes on top.
    const Pt = rd.pts, M = rd.meta.M, base = h * M * 4;
    for (const pass of [0, 1]) {
      for (let j = 0; j < M; j++) {
        const o = base + j * 4, t = Pt[o];
        if (t === 255) break;
        const c = Pt[o + 1] > 127 ? Pt[o + 1] - 256 : Pt[o + 1];
        if ((c !== 0) !== (pass === 1)) continue;
        const r = (Pt[o + 2] | (Pt[o + 3] << 8)) / 65535, rr = R * Math.sqrt(r), a = ((t + 0.5) / 48) * 2 * Math.PI - Math.PI / 2;
        const x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a);
        if (c === 0) { ctx.fillStyle = rr <= ringR ? P.radarKept[0] : P.radarKept[1]; ctx.beginPath(); ctx.arc(x, y, 1.25, 0, 7); ctx.fill(); }
        else { ctx.fillStyle = c > 0 ? css(P.good, 0.95) : css(P.bad, 0.95); ctx.beginPath(); ctx.arc(x, y, 2.1, 0, 7); ctx.fill(); }
      }
    }
    const sa = sweep * 2 * Math.PI - Math.PI / 2;
    const grd = ctx.createLinearGradient(cx, cy, cx + R * Math.cos(sa), cy + R * Math.sin(sa));
    grd.addColorStop(0, css(P.opq, 0)); grd.addColorStop(1, css(P.opq, 0.55));
    ctx.strokeStyle = grd; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R * Math.cos(sa), cy + R * Math.sin(sa)); ctx.stroke();
  }

  async function update({ loop, budget, h }) {
    last = { loop, h };
    if (!loop) { draw(null, h, 0); noteEl.textContent = ''; subEl.textContent = ''; return; }
    const rd = await fetchRadar(loop.id);
    if (last.loop !== loop || last.h !== h) return;
    draw(rd, h, ((h % 6) + 0.5) / 6);
    const st = rd && rd.meta.hours[h];
    if (!st) {
      subEl.textContent = '';
      noteEl.textContent = 'This view is still being prepared for this setting (it needs the model’s prediction for every hour).';
      return;
    }
    subEl.innerHTML = `solver: <span style="color:var(--good)">${st.on} on</span> · <span style="color:var(--bad)">${st.off} off</span>`;
    const share = Math.round((100 * st.free) / st.N);
    const ring = budget === 0 ? 'The model picks nothing here: 4S keeps the previous schedule and radiates out from it' : budget >= st.N ? 'Inside the ring: everything (the model narrows nothing down)' : `Inside the ring: the <b>${share}%</b> the model picked, which 4S revises first`;
    noteEl.innerHTML = `Each dot is one on/off decision, at its hour around the dial; the nearer the center, the more the model wants to change it. ${ring}. <span style="color:var(--good)">Green</span> / <span style="color:var(--bad)">red</span>: switched on / off by the solver (outside the ring: while radiating); small dots: unchanged (1 in 10 shown).`;
  }

  return { update };
}
