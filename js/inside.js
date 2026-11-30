// "Inside this hour": what each planner did within its deadline for one hour, like EXPLAIN ANALYZE for the hour's optimization query.
// OPAQUE-Nets runs its query plan, the demo's 4S (predict -> revise -> radiate, or the paper's repair -> refine -> radiate when the previous
// plan does not fit), Gurobi one branch and bound.
// Data: data/inside/<loop>.json (demo/app/build/build_inside.py), planner clock = the deadline budget (model compute + solver time).
import { setupCanvas, css, P, utcMs, local } from './util.js';
import { playToy, toyAvailable } from './toy.js';

const N_STATUS = 28896, N_BIN = 3 * N_STATUS, RADIUS = 0.24, DELTA = 2; // 4S settings of the demo runs (opqserve config).
const REPAIR = () => (P.name === 'light' ? [154, 100, 0] : [255, 209, 102]);
const COLORS = () => ({ predict: P.groups.nuclear, revise: P.opq, repair: REPAIR(), refine: REPAIR(), radiate: P.opq, search: P.grb });
const NAME = { predict: 'predict', revise: 'revise', repair: 'repair', refine: 'refine', radiate: 'radiate', search: 'solve' };
const PHASE = { start: 'revise', revise: 'revise', ratify: 'revise', flag: 'revise', repair: 'repair', refine: 'refine', radiate: 'radiate', widen: 'radiate', search: 'search' };

// The solves of one hour (build_inside.py stages) as the steps of 4S: the demo's revise (start from the previous plan, shifted by an hour,
// with retries that free its first hours, then re-plan the picked decisions), and the paper's repair, refine and radiate.
export function phases(d) {
  const out = d.C > 0 ? [{ kind: 'predict', t0: 0, t1: d.C }] : [];
  let cur = null;
  for (const [kind, t0, t1, status, obj, info] of d.st) {
    const k = PHASE[kind] || 'radiate';
    if (!cur || cur.kind !== k) { cur = { kind: k, t0, t1, solves: [] }; out.push(cur); }
    cur.t1 = t1;
    cur.solves.push({ kind, t0, t1, status, obj, info: info || {} });
  }
  return out;
}
const mmss = s => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const M = v => `€${(v / 1e6).toFixed(2)}M`; // Plan costs of one hour differ by fractions of a million.

export function createInside(root, net) {
  const cache = new Map();
  const $ = s => root.querySelector(s);
  let ctx = null, anim = null, raf = null;

  const fetchInside = id => {
    if (!id) return Promise.resolve(null);
    if (!cache.has(id)) cache.set(id, fetch(`data/inside/${id}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null));
    return cache.get(id);
  };

  // Lanes: OPAQUE-Nets (model, then the 4S solves) and Gurobi (one search) on the deadline clock; dots = a better plan found.
  function drawLanes(o, g, tl, upTo) {
    const cv = $('#in-lanes'), { ctx: c, w, h } = setupCanvas(cv);
    c.clearRect(0, 0, w, h);
    const L = 128, R = 64, tMax = tl * 1.06, X = t => L + (Math.min(t, tMax) / tMax) * (w - L - R), lane = [26, 92], lh = 36, col = COLORS();
    c.font = '600 13px Inter, sans-serif'; c.textBaseline = 'middle';
    // Grid and axis.
    const step = tl <= 120 ? 20 : 60;
    c.strokeStyle = P.grid; c.lineWidth = 1; c.fillStyle = P.muted; c.font = '11px Inter, sans-serif'; c.textAlign = 'center';
    for (let t = 0; t <= tl; t += step) { c.beginPath(); c.moveTo(X(t), 8); c.lineTo(X(t), h - 20); c.stroke(); c.fillText(mmss(t), X(t), h - 8); }
    // Deadline.
    c.strokeStyle = css(P.bad, 0.9); c.lineWidth = 2; c.setLineDash([5, 4]); c.beginPath(); c.moveTo(X(tl), 4); c.lineTo(X(tl), h - 20); c.stroke(); c.setLineDash([]);
    c.fillStyle = css(P.bad); c.textAlign = 'left'; c.font = '600 11px Inter, sans-serif'; c.fillText('deadline', X(tl) + 5, 10);
    const who = [['OPAQUE-Nets', 'model + solver', P.opq, o], ['Gurobi', 'solver only', P.grb, g]];
    who.forEach(([name, sub, rgb, d], i) => {
      const y = lane[i];
      c.textAlign = 'left'; c.fillStyle = css(rgb); c.font = '700 14px Inter, sans-serif'; c.fillText(name, 8, y + lh / 2 - 7);
      c.fillStyle = P.muted; c.font = '11px Inter, sans-serif'; c.fillText(sub, 8, y + lh / 2 + 9);
      if (!d) { c.fillStyle = P.muted; c.fillText('no data for this hour', L + 8, y + lh / 2); return; }
      phases(d).forEach(ph => {
        if (ph.t0 >= upTo) return;
        const k = ph.kind, x0 = X(ph.t0), x1 = X(Math.min(ph.t1, upTo)), rgbK = col[k];
        c.fillStyle = css(rgbK, k === 'radiate' ? 0.32 : k === 'search' ? 0.38 : 0.62);
        c.beginPath(); c.roundRect(x0 + 1, y, Math.max(2, x1 - x0 - 2), lh, 5); c.fill();
        if (k === 'radiate') { c.strokeStyle = css(rgbK, 0.8); c.lineWidth = 1; c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]); }
        // Inside revise: the start(s) from the previous plan in a lighter shade; inside radiate: a tick between shells.
        const starts = (ph.solves || []).filter(sv => sv.kind === 'start');
        if (k === 'revise' && starts.length && starts.length < ph.solves.length) {
          const xs = X(Math.min(starts[starts.length - 1].t1, upTo));
          c.fillStyle = css(P.name === 'light' ? [255, 255, 255] : [10, 17, 32], 0.35); c.beginPath(); c.roundRect(x0 + 1, y, Math.max(2, xs - x0 - 1), lh, [5, 0, 0, 5]); c.fill();
        }
        if (k === 'radiate') ph.solves.slice(1).forEach(sv => { if (sv.t0 < upTo) { c.strokeStyle = css(rgbK, 0.9); c.beginPath(); c.moveTo(X(sv.t0), y + 4); c.lineTo(X(sv.t0), y + lh - 4); c.stroke(); } });
        const label = NAME[k] + (k === 'radiate' && ph.solves.length > 1 ? ` (${ph.solves.length} shells)` : '');
        c.font = '600 12px Inter, sans-serif';
        if (x1 - x0 > c.measureText(label).width + 12) { c.fillStyle = P.name !== 'light' && (k === 'revise' || k === 'search') ? '#03121c' : P.strong; c.textAlign = 'left'; c.fillText(label, x0 + 7, y + lh / 2); }
      });
      // Better plans found (dots), and the outcome at the deadline.
      d.inc.forEach(([t], j) => {
        if (t > upTo) return;
        c.fillStyle = css(rgb); c.strokeStyle = P.name === 'light' ? '#ffffff' : '#0a1120'; c.lineWidth = 2;
        c.beginPath(); c.arc(X(t), y + lh + 7, j === 0 ? 5 : 4, 0, 7); c.fill(); c.stroke();
        if (j === 0) { c.fillStyle = P.muted; c.font = '11px Inter, sans-serif'; c.textAlign = 'left'; c.fillText(`first schedule ${mmss(t)}`, X(t) + 9, y + lh + 8); }
      });
      if (upTo >= tl) {
        c.textAlign = 'left'; c.font = '700 13px Inter, sans-serif';
        c.fillStyle = d.ok ? css(P.good) : css(P.bad);
        c.fillText(d.ok ? '✓ schedule' : '✕ none', X(tl) + 5, y + lh / 2 + 2);
      }
    });
    // Replay cursor.
    if (upTo < tl) { c.strokeStyle = P.strong; c.lineWidth = 1.5; c.beginPath(); c.moveTo(X(upTo), 14); c.lineTo(X(upTo), h - 20); c.stroke(); }
  }

  // "See it in 2D" under predict, revise and radiate (toy.js): one open at a time, kept open across hours.
  const toy = kind => (toyAvailable(kind) ? `<button class="toy-btn" data-toy="${kind}">▸ See it in 2D</button><div class="toy-box" data-toy="${kind}" hidden><canvas class="toy"></canvas><div class="toy-cap"></div><div class="toy-note">Toy problem: two general integer variables.</div></div>` : '');
  let openToy = null, toyAnim = null;
  function showToy(kind, atEnd = false) {
    if (toyAnim) toyAnim.stop();
    toyAnim = null;
    root.querySelectorAll('.toy-box').forEach(b => { b.hidden = b.dataset.toy !== kind; });
    root.querySelectorAll('.toy-btn').forEach(b => { b.textContent = b.dataset.toy === kind ? '▾ Hide the 2D picture' : '▸ See it in 2D'; });
    openToy = kind;
    const box = kind && root.querySelector(`.toy-box[data-toy="${kind}"]`);
    if (box) { toyAnim = playToy(box.querySelector('canvas'), box.querySelector('.toy-cap'), kind, atEnd); if (!atEnd) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  }
  root.addEventListener('click', e => {
    const b = e.target.closest('.toy-btn');
    if (b) { showToy(openToy === b.dataset.toy ? null : b.dataset.toy); return; }
    if (e.target.closest('.toy-box canvas') && toyAnim) toyAnim.replay();
  });

  function stepsOPQ(d, budget, tl) {
    if (!d) return { rows: '<li class="none">No data for this hour.</li>', res: '' };
    const share = Math.round((100 * budget) / N_STATUS), k = Math.min(budget, N_STATUS), N = n => n.toLocaleString('en');
    const row = (n, t0, t1, what, res) => `<li data-t0="${t0}" data-t1="${t1}"><span class="sn">${n}</span><div>${what}</div><span class="tm">${(t1 - t0).toFixed(1)}&nbsp;s</span><span class="rs">${res}</span></li>`;
    const rows = [];
    let best = null, n = 0;
    for (const ph of phases(d)) {
      n++;
      if (ph.kind === 'predict') {
        rows.push(row(n, ph.t0, ph.t1, '<b>Predict</b><span class="sd">A constrained neural network predicts the 48-hour schedule, which becomes the center of the query plan. Its last step projects the prediction onto the problem\'s constraints (the polytope projection, a quadratic program), which takes most of this time. The prediction satisfies the constraints but is not yet integer, so it is not a valid schedule yet.</span>' + toy('predict'), 'a prediction'));
      } else if (ph.kind === 'revise') {
        const starts = ph.solves.filter(x => x.kind === 'start'), fl = ph.solves.find(x => x.kind !== 'start');
        const ok = starts.find(x => x.obj != null && !x.info.shed);
        const why = x => (x.info.shed ? `it would need ${N(x.info.shed)} MWh more load shedding than the previous schedule` : x.status === 'INFEASIBLE' ? 'it conflicts with how the last hour actually ran (for example, a unit cannot ramp down in time)' : 'no valid schedule in time');
        const tries = starts.map((x, j) => (j === 0 ? `Start from the previous schedule, shifted by one hour: the solver fills in the new last hour.` : `Try again with its first ${x.info.free} hours re-solved as well.`)
          + (x === ok ? ` <i>Fits: first valid schedule after ${Math.round(x.t1)} s.</i>` : ` <i>Does not fit: ${why(x)}.</i>`)).join(' ');
        const pick = k >= N_STATUS ? 'Then the solver may change every on/off decision (everything is picked, so the model narrows nothing down)'
          : k <= 0 ? 'Then nothing is picked, so every on/off decision stays as scheduled'
            : `Then the solver re-solves only the ${share}% of on/off decisions (${N(k)} of ${N(N_STATUS)}) the model would most like to change, and keeps the rest`;
        let res;
        if (ok) {
          const first = ok.obj;
          res = `first schedule ${M(first)}<small>after ${Math.round(ok.t1)} s</small>`;
          if (fl && fl.obj != null) res = `${M(fl.obj)}${fl.obj < first - 1 ? ` (−${M(first - fl.obj)})` : ''}<small>${fl.status === 'OPTIMAL' ? 'best possible with these' : fl.status === 'TIME_LIMIT' ? 'stopped at the deadline' : ''}</small>`;
          best = fl && fl.obj != null ? Math.min(first, fl.obj) : first;
        } else res = 'the previous schedule does not fit';
        rows.push(row(n, ph.t0, ph.t1, `<b>Revise</b><span class="sd">${tries}${ok && fl ? ` ${pick}.` : ''}</span>${toy('revise')}`, res));
      } else if (ph.kind === 'radiate') {
        const r1 = Math.ceil(RADIUS * N_BIN), shells = ph.solves.length, last = ph.solves[shells - 1];
        const better = ph.solves.map(x => x.obj).filter(x => x != null && best != null && x < best - 1);
        const res = better.length ? `${M(Math.min(...better))} (−${M(best - Math.min(...better))})` : last.status === 'TIME_LIMIT' ? 'no better schedule before the deadline' : 'no better schedule nearby';
        if (better.length) best = Math.min(...better);
        rows.push(row(n, ph.t0, ph.t1, `<b>Radiate</b><span class="sd">With the time left, 4S searches shells of growing radius around the best schedule: first schedules that differ in at most ${N(r1)} of the ${N(N_BIN)} on/off, start-up and shut-down choices, then twice as many, up to the whole problem. That last shell is what guarantees the optimal solution, given enough time.${shells > 1 ? ` This hour: ${shells} shells.` : ''}</span>${toy('radiate')}`, res));
      }
    }
    const first = d.inc.length ? d.inc[0][0] : null;
    const res = d.ok ? `<span class="ok">✓ Schedule handed over at the deadline: ${M(d.obj)}</span>${first != null ? ` · first schedule ready after ${Math.round(first)} s` : ''}`
      : '<span class="bad">✕ No schedule in time: the grid keeps running on an older schedule</span>';
    return { rows: rows.join(''), res };
  }

  function stepsGRB(d, tl) {
    if (!d) return { rows: '<li class="none">No data for this hour.</li>', res: '' };
    const s = d.st[0], first = d.inc.length ? d.inc[0] : null;
    const start = d.warm ? 'warm-started from its own schedule of the previous hour' : 'from scratch, because it had no schedule from the previous hour';
    const res1 = first ? `first schedule after ${Math.round(first[0])} s` + (d.obj != null && d.obj < first[1] - 1 ? `, ${M(d.obj)} at the end` : `: ${M(first[1])}`) : `no schedule within ${mmss(tl)}`;
    const rows = `<li data-t0="0" data-t1="${s[2]}"><span class="sn">1</span><div><b>Solve</b><span class="sd">Gurobi solves the whole problem, all ${N_STATUS.toLocaleString('en')} on/off decisions at once, ${start}. It runs branch and bound: it splits the problem on one on/off decision after another and prunes the branches that provably cannot beat its best schedule.</span></div><span class="tm">${(s[2] - s[1]).toFixed(1)} s</span><span class="rs">${res1}</span></li>`;
    const res = d.ok ? `<span class="ok">✓ Schedule handed over at the deadline: ${M(d.obj)}</span>` : '<span class="bad">✕ No schedule in time: the grid keeps running on an older schedule</span>';
    return { rows, res };
  }

  function render(o, g, upTo) {
    const tl = ctx.tl;
    drawLanes(o, g, tl, upTo);
    root.querySelectorAll('.in-plan li[data-t0]').forEach(li => li.classList.toggle('active', upTo < tl && +li.dataset.t0 <= upTo && upTo < +li.dataset.t1));
  }

  async function show(c) {
    ctx = c;
    const lt = local(utcMs(net.hours[c.h]));
    $('#in-title').textContent = `${lt.day}, ${lt.time}`;
    $('#in-sub').innerHTML = `Both methods get <b>${c.tl / 60} minutes</b> to schedule the next 48 hours. Here is how each one used them.`;
    const [O, G] = await Promise.all([fetchInside(c.opqId), fetchInside(c.grbId)]);
    if (ctx !== c) return;
    const o = O && O.hours[c.h], g = G && G.hours[c.h];
    const so = stepsOPQ(o, c.budget, c.tl), sg = stepsGRB(g, c.tl);
    $('#in-opq').innerHTML = so.rows; $('#in-opq-res').innerHTML = so.res;
    if (openToy) showToy(openToy, true);
    $('#in-grb').innerHTML = sg.rows; $('#in-grb-res').innerHTML = sg.res;
    $('#in-cmp').innerHTML = o && g && o.ok && g.ok ? (Math.abs(g.obj - o.obj) < 0.5e6 ? 'Both schedules cost about the same.' : o.obj < g.obj
      ? `OPAQUE-Nets's schedule is <b>${M(g.obj - o.obj)}</b> cheaper (estimated cost of the 48-hour schedule).` : `Gurobi's schedule is <b>${M(o.obj - g.obj)}</b> cheaper (estimated cost of the 48-hour schedule).`) : '';
    ctx.o = o; ctx.g = g;
    replay(c.animate !== false);
  }

  function replay(animate = true) {
    cancelAnimationFrame(raf);
    const c = ctx, tl = c.tl, dur = 450, t0 = performance.now(); // As quick as a slide transition.
    if (!animate) { render(c.o, c.g, tl); return; }
    const frame = now => {
      if (ctx !== c) return;
      const u = Math.min(1, (now - t0) / dur), e = 1 - (1 - u) ** 3; // Ease out.
      render(c.o, c.g, u < 1 ? e * tl : tl * 1.06);
      if (u < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => { if (ctx && !root.hidden) render(ctx.o, ctx.g, ctx.tl); });
  return {
    open(c) { root.hidden = false; return show(c); },
    close() { root.hidden = true; ctx = null; cancelAnimationFrame(raf); },
    get isOpen() { return !root.hidden; },
    get hour() { return ctx ? ctx.h : null; },
    redraw() { if (ctx && !root.hidden && ctx.o !== undefined) render(ctx.o, ctx.g, ctx.tl); },
  };
}
