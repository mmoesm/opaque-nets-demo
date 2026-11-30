// "See it in 2D" (Look inside): one toy problem with two integer decisions, drawn the same way for each step of OPAQUE-Nets's query
// plan, so a visitor gets the idea of predict (the polytope projection), revise and radiate at a glance. Grid points = the integer
// plans, the shaded polygon = the constraints (feasible region of the relaxation), the arrow = cheaper. Not the real problem (28,896
// on/off decisions): two decisions only, and integer instead of on/off: two on/off decisions are only the 4 corners of a square, where
// revise would choose between 2 plans and the first shell would already hold 3 of the 4.
import { setupCanvas, css, P } from './util.js';

const POLY = [[6.4, 5.3], [1.6, 5.6], [0.6, 3.0], [2.7, 0.4], [6.1, 1.3]]; // Counterclockwise.
const COST = [0.55, 1]; // Minimize COST . x: cheaper towards the lower left (the origin), as one reads a Cartesian plot.
const GUESS = [-0.1, -0.1]; // The network's raw guess (outside the constraints).
const PREV = [5, 5]; // The previous plan, shifted by one hour (an integer plan that fits).
const X0 = -0.8, X1 = 7.6, Y0 = -0.6, Y1 = 6.6;

const cost = p => COST[0] * p[0] + COST[1] * p[1];
function inside([x, y]) {
  for (let i = 0; i < POLY.length; i++) {
    const [ax, ay] = POLY[i], [bx, by] = POLY[(i + 1) % POLY.length];
    if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) < -1e-9) return false;
  }
  return true;
}
function project(p) { // Closest point of the polygon (the projection; the network's last layer solves this as a quadratic program).
  if (inside(p)) return p;
  let best = null, bd = Infinity;
  for (let i = 0; i < POLY.length; i++) {
    const a = POLY[i], b = POLY[(i + 1) % POLY.length], d = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
    const q = [a[0] + t * d[0], a[1] + t * d[1]], dist = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
    if (dist < bd) { bd = dist; best = q; }
  }
  return best;
}
const LATTICE = [];
for (let x = 0; x <= 7; x++) for (let y = 0; y <= 6; y++) LATTICE.push([x, y]);
const FEAS = LATTICE.filter(inside);
const bestOf = pts => pts.reduce((a, b) => (cost(b) < cost(a) - 1e-9 ? b : a));
const L1 = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);

// The scripted runs (computed, not drawn by hand).
const PROJ = project(GUESS);
const FREE = Math.abs(PROJ[0] - PREV[0]) >= Math.abs(PROJ[1] - PREV[1]) ? 0 : 1; // The decision the model most wants to change.
const REVISED = bestOf(FEAS.filter(p => p[1 - FREE] === PREV[1 - FREE]));
const SHELLS = (() => { // Radiate around the revised plan: radius 1, 2, 4, ... until the shell holds every plan.
  const out = [], far = Math.max(...FEAS.map(p => L1(p, REVISED)));
  let inc = REVISED;
  for (let r = 1; ; r *= 2) {
    const b = bestOf(FEAS.filter(p => L1(p, REVISED) <= r));
    if (cost(b) < cost(inc) - 1e-9) inc = b;
    out.push({ r, inc, last: r >= far });
    if (r >= far) return out;
  }
})();
const OPT = bestOf(FEAS);

const ease = u => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3);
const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];

const SCRIPTS = {
  predict: { dur: 4.2, caption: t => (t < 1.4 ? 'The network predicts a schedule: close, but it breaks the constraints.' : t < 3.2 ? 'The projection moves it to the closest point that satisfies them.' : 'Valid for the constraints, but not yet integer.') },
  revise: { dur: 4.6, caption: t => (t < 1.3 ? 'Start: the previous schedule, shifted by one hour.' : t < 2.8 ? 'Free only the decision the prediction most wants to change, keep the other.' : 'The solver finds the best schedule on that line: a better one, fast.') },
  radiate: { dur: 2 + 1.3 * SHELLS.length, caption: t => { const i = Math.min(SHELLS.length - 1, Math.floor(Math.max(0, t - 1) / 1.3)), s = SHELLS[i]; return t < 1 ? 'Shells of growing radius around the revised schedule.' : s.last ? 'The last shell is the whole problem: the best schedule in it is the optimal solution.' : `Radius ${s.r}: the best schedule within ${s.r} step${s.r > 1 ? 's' : ''}.`; } },
};

export function toyAvailable(kind) { return kind in SCRIPTS; }

export function playToy(canvas, capEl, kind, atEnd = false) { // atEnd: the last frame at once (the pane re-rendered for another hour).
  const S = SCRIPTS[kind];
  let raf = 0, t0 = performance.now() - (atEnd ? S.dur * 1000 : 0);
  const frame = now => {
    const t = (now - t0) / 1000;
    draw(canvas, kind, Math.min(t, S.dur));
    if (capEl) capEl.textContent = S.caption(Math.min(t, S.dur));
    if (t < S.dur && canvas.isConnected) raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return { stop() { cancelAnimationFrame(raf); }, replay() { cancelAnimationFrame(raf); t0 = performance.now(); raf = requestAnimationFrame(frame); } };
}

function draw(cv, kind, t) {
  const { ctx: c, w, h } = setupCanvas(cv);
  c.clearRect(0, 0, w, h);
  const pad = 6, sx = (w - 2 * pad) / (X1 - X0), sy = (h - 2 * pad) / (Y1 - Y0), s = Math.min(sx, sy);
  const ox = pad + ((w - 2 * pad) - s * (X1 - X0)) / 2, oy = pad + ((h - 2 * pad) - s * (Y1 - Y0)) / 2;
  const X = p => [ox + (p[0] - X0) * s, h - oy - (p[1] - Y0) * s];
  const dot = (p, r, fill, stroke) => { const [x, y] = X(p); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2; c.stroke(); } };
  const label = (p, text, col, dx = 8, dy = -8, align = 'left') => { // With a halo, so it reads over the grid.
    const [x, y] = X(p); c.font = '600 11px Inter, sans-serif'; c.textAlign = align; c.lineJoin = 'round';
    c.strokeStyle = light ? 'rgba(255, 255, 255, .9)' : 'rgba(6, 12, 24, .9)'; c.lineWidth = 3.5; c.strokeText(text, x + dx, y + dy);
    c.fillStyle = col; c.fillText(text, x + dx, y + dy); };
  const opq = P.opq, pred = P.groups.nuclear, light = P.name === 'light';
  // Constraints, grid of integer plans, the cost arrow.
  c.beginPath(); POLY.forEach((p, i) => { const [x, y] = X(p); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath();
  c.fillStyle = css(opq, light ? 0.09 : 0.08); c.fill(); c.strokeStyle = css(opq, 0.55); c.lineWidth = 1.5; c.stroke();
  LATTICE.forEach(p => dot(p, inside(p) ? 2.6 : 1.6, inside(p) ? (light ? 'rgba(15, 27, 45, .5)' : 'rgba(232, 246, 255, .55)') : P.grid));
  c.save(); c.beginPath(); c.rect(...X([X0, Y1]), (X1 - X0) * s, (Y1 - Y0) * s); c.clip(); // Shells stay inside the plot.

  if (kind === 'predict') {
    const u = ease((t - 1.4) / 1.4), q = lerp(GUESS, PROJ, u);
    if (t > 0.2) {
      c.setLineDash([4, 4]); c.strokeStyle = css(pred, 0.8); c.lineWidth = 1.5;
      const [ax, ay] = X(GUESS), [bx, by] = X(q); c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke(); c.setLineDash([]);
      dot(GUESS, 4, css(pred, 0.35)); label(GUESS, 'raw output', css(pred), 8, 12, 'left');
      dot(q, 5.5, css(pred), P.name === 'light' ? '#fff' : '#0a1120');
      if (t > 2.9) label(PROJ, 'projected', css(pred), 10, 4, 'left');
    }
  } else if (kind === 'revise') {
    const line = t > 1.3, u = ease((t - 2.8) / 1.2);
    if (line) { // The freed decision: every plan on the line through the previous plan.
      const a = FREE === 0 ? [X0, PREV[1]] : [PREV[0], Y0], b = FREE === 0 ? [X1, PREV[1]] : [PREV[0], Y1];
      c.strokeStyle = css(opq, Math.min(1, (t - 1.3) / 0.4) * 0.9); c.lineWidth = 3; c.beginPath(); c.moveTo(...X(a)); c.lineTo(...X(b)); c.stroke();
      FEAS.filter(p => p[1 - FREE] === PREV[1 - FREE]).forEach(p => dot(p, 3.4, css(opq, 0.9)));
    }
    if (t > 0.6) { dot(PROJ, 4, css(pred, 0.7)); label(PROJ, 'prediction', css(pred), 4, 16, 'center'); } // Its largest difference picks the decision.
    const q = lerp(PREV, REVISED, u);
    dot(PREV, 4, css(opq, 0.3)); label(PREV, 'previous schedule', P.muted, -10, -6, 'right');
    dot(q, 6, css(opq), P.name === 'light' ? '#fff' : '#0a1120');
    if (t > 3.9) label(REVISED, 'revised', css(opq), 10, 4, 'left');
  } else {
    const k = Math.max(0, Math.floor((t - 1) / 1.3)), done = Math.min(SHELLS.length, k + (t >= 1 ? 1 : 0));
    for (let i = 0; i < done; i++) { // Diamonds = all plans within r steps (Hamming/L1 distance) of the revised plan.
      const r = SHELLS[i].r, cur = i === done - 1, grow = cur ? ease(((t - 1) - 1.3 * i) / 0.6) : 1, rr = r * grow;
      c.beginPath(); [[rr, 0], [0, rr], [-rr, 0], [0, -rr]].forEach(([dx, dy], j) => { const [x, y] = X([REVISED[0] + dx, REVISED[1] + dy]); j ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath();
      c.setLineDash(cur ? [] : [3, 3]); c.strokeStyle = css(opq, cur ? 0.95 : 0.35); c.lineWidth = cur ? 2 : 1; c.stroke(); c.setLineDash([]);
      if (cur) { c.fillStyle = css(opq, SHELLS[i].last ? 0.035 : 0.07); c.fill(); }
    }
    const inc = done ? SHELLS[done - 1].inc : REVISED;
    dot(REVISED, 3.5, css(opq, 0.35));
    dot(inc, 6, css(opq), P.name === 'light' ? '#fff' : '#0a1120');
    if (done && SHELLS[done - 1].last && ((t - 1) - 1.3 * (done - 1)) > 0.6) label(OPT, '★ optimal', css(P.good), 0, 18, 'center');
  }
  // The cheaper direction (-COST), drawn last so that nothing covers it.
  {
    const n = Math.hypot(...COST), a = X([7.2, 6.3]), b = X([7.2 - 1.5 * COST[0] / n, 6.3 - 1.5 * COST[1] / n]);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), hd = 9;
    c.strokeStyle = P.muted; c.fillStyle = P.muted; c.lineWidth = 2;
    c.beginPath(); c.moveTo(...a); c.lineTo(b[0] - 0.7 * hd * Math.cos(ang), b[1] - 0.7 * hd * Math.sin(ang)); c.stroke();
    c.beginPath(); c.moveTo(...b);
    c.lineTo(b[0] - hd * Math.cos(ang - 0.45), b[1] - hd * Math.sin(ang - 0.45));
    c.lineTo(b[0] - hd * Math.cos(ang + 0.45), b[1] - hd * Math.sin(ang + 0.45));
    c.closePath(); c.fill();
  }
  label([7.2, 6.3], 'cheaper', P.muted, -8, 4, 'right');
  c.restore();
}
