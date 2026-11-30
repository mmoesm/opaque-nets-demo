// Scoreboard charts, the timeline scrubber and the event ticker (colors from the active palette P).
import { setupCanvas, css, P, subsolar, elevation, utcMs, local, fmtEnergy, fmtGW } from './util.js';
import { countryName } from './map.js';
import { FLAGS } from './flags.js';

// Cumulative cost race (only up to the current hour) and lights out per hour (OPAQUE up, Gurobi down).
export function drawCharts(cCost, cShed, opq, grb, hf, H) {
  const hi = Math.floor(hf);
  if (opq && grb) { // Both planners: the gap itself (two cumulative lines 5% apart would nearly overlap): what OPAQUE-Nets has saved so far.
    const { ctx, w, h } = setupCanvas(cCost);
    ctx.clearRect(0, 0, w, h);
    const gap = Array.from({ length: H }, (_, i) => (opq.cumCost[i] != null && grb.cumCost[i] != null ? (grb.cumCost[i] - opq.cumCost[i]) / 1e6 : null));
    let lo = 0, hi_ = 1;
    for (const v of gap) if (v != null) { lo = Math.min(lo, v); hi_ = Math.max(hi_, v); }
    hi_ *= 1.1; lo = lo < 0 ? lo * 1.15 : 0;
    const X = i => 34 + (w - 40) * (i / (H - 1)), Y = v => h - 16 - (h - 24) * ((v - lo) / (hi_ - lo));
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.fillStyle = P.axis; ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'right';
    const step = niceStep((hi_ - lo) / 3);
    for (let v = Math.ceil(lo / step) * step; v <= hi_; v += step) {
      const y = Y(v); ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w - 4, y); ctx.stroke(); ctx.fillText(`${v.toFixed(0)}`, 30, y + 3);
    }
    const last = Math.min(hi, H - 1);
    ctx.beginPath(); ctx.moveTo(X(0), Y(0));
    for (let i = 0; i <= last; i++) if (gap[i] != null) ctx.lineTo(X(i), Y(gap[i]));
    ctx.lineTo(X(last), Y(0)); ctx.closePath();
    ctx.fillStyle = css(gap[last] >= 0 ? P.opq : P.grb, 0.22); ctx.fill();
    ctx.strokeStyle = css(gap[last] >= 0 ? P.opq : P.grb); ctx.lineWidth = 2.2; ctx.beginPath();
    for (let i = 0; i <= last; i++) if (gap[i] != null) (i ? ctx.lineTo(X(i), Y(gap[i])) : ctx.moveTo(X(i), Y(gap[i])));
    ctx.stroke();
    ctx.strokeStyle = P.axis; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(34, Y(0)); ctx.lineTo(w - 4, Y(0)); ctx.stroke();
    if (gap[last] != null) {
      ctx.fillStyle = css(gap[last] >= 0 ? P.opq : P.grb); ctx.beginPath(); ctx.arc(X(last), Y(gap[last]), 3.5, 0, 7); ctx.fill();
      ctx.font = '600 11px Inter, sans-serif'; ctx.textAlign = last > H * 0.4 ? 'right' : 'left';
      ctx.fillText(`${gap[last] >= 0 ? 'OPAQUE-Nets saved' : 'Gurobi saved'} ${Math.abs(gap[last]).toFixed(0)}`, X(last) + (last > H * 0.4 ? -8 : 8), Y(gap[last]) - 8);
    }
  } else {
    const { ctx, w, h } = setupCanvas(cCost);
    ctx.clearRect(0, 0, w, h);
    const series = [opq, grb].filter(Boolean);
    let ymax = 1;
    for (const s of series) for (const v of s.cumCost) if (v != null) ymax = Math.max(ymax, v);
    ymax *= 1.08;
    const X = i => 34 + (w - 40) * (i / (H - 1)), Y = v => h - 16 - (h - 24) * (v / ymax);
    ctx.strokeStyle = P.grid; ctx.lineWidth = 1; ctx.fillStyle = P.axis; ctx.font = '10px JetBrains Mono, monospace'; ctx.textAlign = 'right';
    const step = niceStep(ymax / 1e6 / 3);
    for (let v = 0; v <= ymax / 1e6; v += step) {
      const y = Y(v * 1e6); ctx.beginPath(); ctx.moveTo(34, y); ctx.lineTo(w - 4, y); ctx.stroke(); ctx.fillText(`${v.toFixed(0)}`, 30, y + 3);
    }
    for (const [s, col] of [[grb, P.grb], [opq, P.opq]]) {
      if (!s) continue;
      ctx.strokeStyle = css(col); ctx.lineWidth = 2.2; ctx.beginPath();
      let started = false;
      for (let i = 0; i <= hi && i < H; i++) {
        const v = s.cumCost[i]; if (v == null) continue;
        if (!started) { ctx.moveTo(X(i), Y(v)); started = true; } else ctx.lineTo(X(i), Y(v));
      }
      ctx.stroke();
      for (let i = 0; i <= hi && i < H; i++) if (s.metrics.fail[i]) { ctx.fillStyle = css(P.bad, 0.9); ctx.fillRect(X(i) - 1, Y(s.cumCost[i]) - 4, 2, 8); }
      const v = s.cumCost[Math.min(hi, H - 1)];
      if (v != null) { ctx.fillStyle = css(col); ctx.beginPath(); ctx.arc(X(Math.min(hi, H - 1)), Y(v), 3.5, 0, 7); ctx.fill(); }
    }
  }
  {
    const { ctx, w, h } = setupCanvas(cShed);
    ctx.clearRect(0, 0, w, h);
    const mid = h / 2, X = i => 52 + (w - 58) * (i / (H - 1)), bw = Math.max(1.5, (w - 58) / H - 1);
    let ymax = 500;
    for (const s of [opq, grb]) if (s) for (const v of s.metrics.shed) if (v != null) ymax = Math.max(ymax, v);
    ctx.strokeStyle = P.grid; ctx.beginPath(); ctx.moveTo(52, mid); ctx.lineTo(w - 4, mid); ctx.stroke();
    ctx.fillStyle = P.axis; ctx.font = '10px Inter, sans-serif'; ctx.textAlign = 'right';
    ctx.fillText('OPAQUE', 48, mid - 5); ctx.fillText('Gurobi', 48, mid + 12);
    for (const [s, dir, col] of [[opq, -1, P.opq], [grb, 1, P.grb]]) {
      if (!s) continue;
      for (let i = 0; i <= hi && i < H; i++) {
        const v = s.metrics.shed[i]; if (!v || v < 0.5) continue;
        const bh = Math.max(2, (mid - 4) * Math.sqrt(v / ymax));
        ctx.fillStyle = css(P.bad, 0.85);
        ctx.fillRect(X(i) - bw / 2, dir < 0 ? mid - bh : mid, bw, bh);
      }
      ctx.fillStyle = css(col, 0.9); ctx.fillRect(52, dir < 0 ? mid - 1 : mid, Math.max(0, X(Math.min(hi, H - 1)) - 52), 1.5);
    }
  }
}

function niceStep(x) { const p = Math.pow(10, Math.floor(Math.log10(Math.max(x, 1e-9)))), m = x / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; }

// Timeline: day/night band, day labels, the event, missed plans and lights out of both planners, the playhead.
export function drawScrub(canvas, net, hf, opq, grb, eventH) {
  const { ctx, w, h } = setupCanvas(canvas);
  const H = net.H, L = 92, R = 8, X = i => L + (w - L - R) * (i / (H - 1));
  ctx.clearRect(0, 0, w, h);
  const bandTop = 18, bandH = 16, [n0, d0] = P.dayBand;
  for (let i = 0; i < H; i++) {
    const e = elevation(subsolar(utcMs(net.hours[i]) + 1800e3), 50, 10), d = Math.max(0, Math.min(1, (e + 6) / 30));
    ctx.fillStyle = `rgb(${[0, 1, 2].map(k => Math.round(n0[k] + (d0[k] - n0[k]) * d)).join(',')})`;
    ctx.fillRect(X(i) - (w - L - R) / (H - 1) / 2, bandTop, (w - L - R) / (H - 1) + 0.5, bandH);
  }
  ctx.font = '11px Inter, sans-serif'; ctx.textAlign = 'left';
  for (let i = 0; i < H; i++) {
    const t = local(utcMs(net.hours[i]));
    if (t.hour === 0 || (i === 0 && local(utcMs(net.hours[Math.min(H - 1, 24 - t.hour)])).hour === 0 && X(24 - t.hour) - X(0) > 80)) {
      ctx.fillStyle = P.muted; ctx.fillText(t.day, X(i) + 3, 12); ctx.fillStyle = P.axis; ctx.fillRect(X(i), 2, 1, bandTop + bandH - 2);
    }
  }
  const rows = [[opq, 'OPAQUE-Nets', P.opq, bandTop + bandH + 8], [grb, 'Gurobi', P.grb, bandTop + bandH + 30]];
  ctx.textAlign = 'right';
  for (const [s, label, col, y] of rows) {
    ctx.fillStyle = css(col); ctx.font = '600 11px Inter, sans-serif'; ctx.fillText(label, L - 8, y + 9);
    ctx.fillStyle = P.grid; ctx.fillRect(L, y + 5, w - L - R, 1);
    if (!s) { ctx.fillStyle = P.warnText; ctx.textAlign = 'left'; ctx.fillText('still being computed', L + 6, y + 9); ctx.textAlign = 'right'; continue; }
    for (let i = 0; i < H; i++) {
      const shed = s.metrics.shed[i], fail = s.metrics.fail[i];
      if (FLAGS.reserve && s.metrics.reserve[i] > 0.5 && !(shed > 0.5)) { ctx.fillStyle = css(P.reserve, 0.85); ctx.fillRect(X(i) - 2, y + 6, 4, 6); } // Reserve short: low violet bar.
      if (shed > 0.5) { ctx.fillStyle = css(P.bad, 0.35 + 0.65 * Math.min(1, Math.sqrt(shed / 3000))); ctx.fillRect(X(i) - 2, y - 1, 4, 13); }
      if (fail) { ctx.fillStyle = P.warnText; ctx.fillRect(X(i) - 1, y - 3, 2, 6); } // Late plan: short yellow tick above the row (lights out: red bar).
    }
  }
  if (eventH != null) {
    ctx.strokeStyle = css(P.bad); ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(X(eventH), 2); ctx.lineTo(X(eventH), h - 2); ctx.stroke(); ctx.setLineDash([]);
  }
  const x = X(Math.min(H - 1, hf));
  ctx.fillStyle = P.past; ctx.fillRect(L, 0, x - L, h);
  ctx.strokeStyle = P.strong; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  ctx.fillStyle = P.strong; ctx.beginPath(); ctx.moveTo(x - 6, 0); ctx.lineTo(x + 6, 0); ctx.lineTo(x, 7); ctx.fill();
  ctx.fillStyle = P.axis; ctx.font = '10px Inter, sans-serif'; ctx.textAlign = 'left';
  const yl = FLAGS.reserve ? 'yellow: late schedule' : 'yellow: schedule not ready in time'; // Shorter with the reserve entry, which must end before the event's bars.
  ctx.fillStyle = P.warnText; ctx.fillText(yl, L, h - 3);
  const wl = ctx.measureText(yl + '   ').width;
  ctx.fillStyle = css(P.bad); ctx.fillText('red: lights out', L + wl, h - 3);
  if (FLAGS.reserve) { const wr = ctx.measureText('red: lights out   ').width; ctx.fillStyle = css(P.reserve); ctx.fillText('violet: reserve short', L + wl + wr, h - 3); }
  return { X, L, R, w };
}

export function scrubHour(canvas, net, clientX) {
  const r = canvas.getBoundingClientRect(), L = 92, R = 8;
  return Math.max(0, Math.min(net.H - 1, ((clientX - r.left - L) / (r.width - L - R)) * (net.H - 1)));
}

// Ticker messages of a scenario (both planners), computed once per loop pair.
export function tickerMessages(net, opq, grb, event, tl) {
  const msgs = [], H = net.H;
  msgs.push({ h: 0, cls: '', who: '', text: `Replay starts: ${local(utcMs(net.hours[0])).day}, ${fmtGW(net.load_total[0])} of demand across Europe` });
  if (event) {
    const ev = net.events[event], h = net.hours.indexOf(ev.at);
    msgs.push({ h, cls: 'event', who: '', text: `${ev.label}: ${(ev.mw / 1e3).toFixed(1)} GW gone without warning` });
  }
  const mins = tl / 60;
  for (const [s, who] of [[opq, 'OPAQUE-Nets'], [grb, 'Gurobi']]) {
    if (!s) continue;
    let streak = 0, shedOn = false, resOn = false;
    for (let h = 0; h < H; h++) {
      const fail = s.metrics.fail[h], shed = s.metrics.shed[h] || 0;
      if (fail && !streak) msgs.push({ h, cls: 'late', who, text: `schedule not ready within ${mins} min. The grid runs on an older schedule` });
      if (!fail && streak >= 2) msgs.push({ h, cls: 'good', who, text: `back on time after ${streak} late schedules` });
      streak = fail ? streak + 1 : 0;
      if (shed > 0.5 && !shedOn) {
        const blk = s.has(h) ? s.block('shed', h) : null, byC = {};
        if (blk) net.buses.forEach((b, i) => { if (blk[i] > 1) byC[b.c] = (byC[b.c] || 0) + blk[i]; });
        const top = Object.entries(byC).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([c]) => countryName(c)).join(' and ');
        msgs.push({ h, cls: 'bad', who, text: `lights going out${top ? ' in ' + top : ''}` });
      }
      if (shed <= 0.5 && shedOn) msgs.push({ h, cls: 'good', who, text: 'all lights back on' });
      shedOn = shed > 0.5;
      const res = FLAGS.reserve && (s.metrics.reserve[h] || 0) > 0.5 && !shedOn; // Reserve short (lights out has its own message).
      if (res && !resOn) msgs.push({ h, cls: 'reserve', who, text: `short of spinning reserve (${fmtEnergy(s.metrics.reserve[h])} missing)` });
      resOn = res;
    }
    const nRes = FLAGS.reserve ? s.metrics.reserve.filter(v => v > 0.5).length : 0;
    msgs.push({ h: H - 1, cls: '', who, text: `final: ${fmtEnergy(s.summary.shed)} unserved, ${s.summary.missed} late schedules${FLAGS.reserve ? `, ${nRes} hours short of reserve` : ''}` });
  }
  return msgs.sort((a, b) => a.h - b.h);
}
