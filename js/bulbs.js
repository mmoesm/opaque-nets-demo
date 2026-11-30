// Virtual bulbs (toggle: button, key B, ?bulbs=1): one bulb per planner, a stand-in for the two USB bulbs planned for the booth.
// Signal (kept simple, "how well is each planner doing overall"): the bulb glows at full brightness when the planner's plan this hour was the cheaper one
// (or equal), and dims in proportion to how much more it cost than the other planner (BULB_FULL_DIM = 12% more: dimmed by 60%). Cost includes the
// 10,000 EUR/MWh penalty for unserved demand, so a lights-out hour dims strongly by itself; on top, any lights-out hour (unserved demand) turns the
// bulb fully off (a caption says LIGHTS OUT, but the bulb itself needs nothing besides its brightness, as the hardware bulbs). Levels never rest between
// 0 and 40%: performance lives in 40-100%, an outage is exactly off, so the two cannot be confused. Epilepsy-safe by construction: no flicker, the level moves by exponential smoothing, fast to dim (0.15 s),
// slow to recover (1.8 s), so even at 8x playback it cannot change faster than about once per second and a lights-out hour stays visible for 2 s or more.
// The same bulbLevels() function is what the hardware bulbs would be driven by.
const BULB_FULL_DIM = 0.12, MIN_GLOW = 0.4, DARK = 0, HOLD_MS = 2000;

export function bulbLevels(opq, grb, h) {
  const cost = s => (s && s.cumCost[h] != null ? s.cumCost[h] - (h > 0 ? s.cumCost[h - 1] || 0 : 0) : null);
  const c = { opq: cost(opq), grb: cost(grb) }, best = c.opq != null && c.grb != null ? Math.min(c.opq, c.grb) : null;
  const level = (s, who) => {
    if (!s || c[who] == null) return { b: 1, out: false, none: true };
    const out = (s.metrics.shed[h] || 0) > 0.5;
    const rel = best != null && best > 0 ? c[who] / best - 1 : 0;
    return { b: out ? DARK : 1 - (1 - MIN_GLOW) * Math.min(1, Math.max(0, rel) / BULB_FULL_DIM), out, none: false };
  };
  return { opq: level(opq, 'opq'), grb: level(grb, 'grb') };
}

export function createBulbs() {
  const root = document.querySelector('#bulbs'), btn = document.querySelector('#btn-bulbs');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, k = reduce ? 3 : 1;
  const cur = { opq: 1, grb: 1 }, out = { opq: 0, grb: 0 };
  let on = false, t0 = performance.now();
  const set = v => { on = v; root.hidden = !v; btn.classList.toggle('on', v); };
  btn.addEventListener('click', () => set(!on));
  window.addEventListener('keydown', e => { if (e.code === 'KeyB' && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT') set(!on); });
  if (new URLSearchParams(location.search).get('bulbs') === '1') set(true);
  return {
    get on() { return on; },
    frame(opq, grb, h) {
      const now = performance.now(), dt = Math.min(0.25, (now - t0) / 1000);
      t0 = now;
      if (!on) return;
      const lv = bulbLevels(opq, grb, h);
      for (const who of ['opq', 'grb']) {
        const l = lv[who], el = root.querySelector(`.bulb.${who}`);
        if (l.out) out[who] = now + HOLD_MS;
        const tau = (l.b < cur[who] ? 0.15 : 1.8) * k;
        cur[who] += (l.b - cur[who]) * (1 - Math.exp(-dt / tau));
        el.style.setProperty('--b', cur[who].toFixed(3));
        el.classList.toggle('out', now < out[who]);
        el.classList.toggle('none', !!l.none);
      }
    },
  };
}
