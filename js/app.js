// Demo app ("Keep the Lights On"): knobs -> scenario (two precomputed closed loops: OPAQUE-Nets with the chosen budget,
// and warm-started Gurobi), replayed hour by hour on the map, the scoreboard, the timeline and the ticker.
import { loadStatic, loadLoop, key } from './data.js';
import { createMap } from './map.js';
import { drawCharts, drawScrub, scrubHour, tickerMessages } from './charts.js';
import { createBulbs } from './bulbs.js';
import { createRadar } from './radar.js';
import { createInside } from './inside.js';
import { createStory } from './story.js';
import { FLAGS } from './flags.js';
import { utcMs, local, subsolar, elevation, fmtGW, fmtEnergy, fmtMEUR, setPalette } from './util.js';

const $ = s => document.querySelector(s);
const N_STATUS = 28896; // Status unit-hours of a window (602 units x 48 h): the share 4S revises.
const pct = k => `${Math.round((100 * k) / N_STATUS)}%`;

const DEFAULT_BUDGET = 14448, FALLBACK_BUDGET = 18000; // 50% (62% while the 50% loops are still being computed).
const state = { tl: 120, ev: 'none', err: 'e1s42', planner: 'opq', ov: '', gv: '', budget: DEFAULT_BUDGET, hf: 0, playing: false, speed: 2, animT: 0 };
let S, map, radar, bulbs, inside, story, opq = null, grb = null, msgs = [], lastHour = -1, loadSeq = 0;
const IDLE_S = 150; // Booth: the story starts looping after this many seconds without input (?attract=0 turns it off).

function fromURL() { // Deep links, e.g. ?tl=120&ev=inelfe&err=e3s42&planner=opq&budget=18000&h=56&play=1
  const q = new URLSearchParams(location.search);
  for (const k of ['tl', 'budget', 'speed']) if (q.has(k)) state[k] = Number(q.get(k));
  for (const k of ['ev', 'err', 'planner']) if (q.has(k)) state[k] = q.get(k);
  if (q.has('h')) state.hf = Number(q.get('h'));
  return q.get('play') === '1';
}

// Theme: dark control room or light (daytime viewing, paper figures). ?theme= overrides the remembered choice (per browser).
function applyTheme(name) {
  name = name === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = name;
  setPalette(name);
  const b = document.querySelector('#btn-theme');
  if (b) { b.querySelector('span').textContent = name === 'light' ? 'Dark' : 'Light'; b.title = `Switch to the ${name === 'light' ? 'dark' : 'light'} theme`; }
  lastHour = -1;
}
function initTheme() {
  const q = new URLSearchParams(location.search).get('theme');
  let saved = null;
  try { saved = localStorage.getItem('klo-theme'); } catch (e) { /* storage unavailable */ }
  applyTheme(q || saved || 'dark');
  document.querySelector('#btn-theme').addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    applyTheme(next);
    try { localStorage.setItem('klo-theme', next); } catch (e) { /* storage unavailable */ }
  });
}

async function main() {
  initTheme();
  if (FLAGS.reserve) { // Internal switch (flags.js): missing spinning reserve in the score, the timeline, the ticker and Look inside.
    document.querySelector('.metric[data-m="reserve"]').hidden = false;
  }
  const autoplay = fromURL();
  S = await loadStatic();
  if (!new URLSearchParams(location.search).has('budget') && (scen(`t${DEFAULT_BUDGET}`) || {}).status !== 'ok') state.budget = FALLBACK_BUDGET;
  map = createMap($('#map'), S.net, S.countries);
  radar = createRadar($('#radar'), $('#radar-note'), $('#radar-sub'), S.net);
  bulbs = createBulbs();
  inside = createInside($('#inside'), S.net);
  story = createStory(storyApi());
  bindKnobs();
  bindOverlays();
  bindTimeline();
  bindLegend();
  await loadScenario();
  if (autoplay) togglePlay();
  requestAnimationFrame(tick);
  window.__ready = true;
  const q = new URLSearchParams(location.search);
  if (q.has('story')) story.start(q.get('story') === 'loop' ? 'loop' : 'manual', (Number(q.get('storystep')) || 1) - 1); // ?storystep=N: start at card N.
  if (q.get('attract') !== '0') bindIdle();
  if (q.has('focus')) { // Hidden, for paper figures (demo/figures): ?focus=west,south,east,north flies the map there at once.
    const v = q.get('focus').split(',').map(Number);
    if (v.length === 4 && v.every(Number.isFinite)) map.focus([[v[0], v[1]], [v[2], v[3]]], 0);
  }
  window.addEventListener('resize', () => { lastHour = -1; });
}

// Legend: click an entry to hide/show that part of the map; "Reset map" restores the view and shows everything.
function bindLegend() {
  const sync = () => {
    const v = map.visible();
    document.querySelectorAll('#legend .tg').forEach(el => el.classList.toggle('off', !v[el.dataset.vis]));
    $('#legend .lg-row.plants').classList.toggle('off-all', !v.plants);
  };
  const fuels = [...document.querySelectorAll('#legend .tg[data-vis^="plant:"]')].map(el => el.dataset.vis);
  document.querySelectorAll('#legend .tg').forEach(el => el.addEventListener('click', () => {
    const k = el.dataset.vis, v = map.visible();
    if (k === 'plants') { // Plants on again: all fuels.
      map.setVisible('plants', !v.plants);
      if (!v.plants) fuels.forEach(f => map.setVisible(f, true));
    } else if (k.startsWith('plant:') && !v.plants) { // Plants off + a fuel: shortcut to show only that fuel.
      fuels.forEach(f => map.setVisible(f, f === k));
      map.setVisible('plants', true);
    } else map.setVisible(k, !v[k]);
    sync();
  }));
  $('#btn-reset-map').addEventListener('click', () => { map.reset(); sync(); });
  window.addEventListener('keydown', e => { if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT') { map.reset(); sync(); } });
  sync();
}

// Knobs.
function bindKnobs() {
  document.querySelectorAll('.knob').forEach(k => {
    const name = k.dataset.knob;
    k.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => setKnob(name, b.dataset.v)));
  });
  syncKnobs();
}
function setKnob(name, v) {
  if (story && story.running) story.stop(true);
  applySettings({ [name]: ['tl', 'budget'].includes(name) ? Number(v) : v });
}
async function applySettings(over) {
  Object.assign(state, over);
  syncKnobs();
  await loadScenario();
  if (inside && inside.isOpen) openInside(inside.hour, false);
}
// Planner keys of the scenario index: OPAQUE-Nets t<k>, Gurobi grb (other variants add @<variant>).
const okey = s => `t${s.budget}${s.ov ? '@' + s.ov : ''}`, gkey = s => `grb${s.gv ? '@' + s.gv : ''}`;
function scen(planner) { return S.scen.scenarios[key(state, planner)]; }
function syncKnobs() {
  document.querySelectorAll('.knob').forEach(k => {
    const name = k.dataset.knob;
    k.querySelectorAll('.seg button').forEach(b => {
      b.classList.toggle('on', String(state[name]) === b.dataset.v);
    });
  });
  $('.knob[data-knob="budget"]').classList.toggle('disabled', false);
  // Pending marks (combination still being computed) on the option buttons.
  const pend = (over) => { const s = { ...state, ...over }; return [gkey(s), okey(s)].some(p => (S.scen.scenarios[key(s, p)] || {}).status !== 'ok'); };
  document.querySelectorAll('.knob').forEach(k => {
    const name = k.dataset.knob;
    if (name === 'planner') return;
    k.querySelectorAll('.seg button').forEach(b => {
      const p = pend({ [name]: ['tl', 'budget'].includes(name) ? Number(b.dataset.v) : b.dataset.v });
      b.classList.toggle('pending', p);
      b.title = p ? (['ov', 'gv'].includes(name) ? 'Not run for this combination' : 'Still being computed for this combination') : '';
    });
  });
  $('#opq-cfg').textContent = `revises ${pct(state.budget)}` + `${state.ov ? ' (' + state.ov + ')' : ''}`;
}

let loading = Promise.resolve();
function loadScenario() { loading = loadScenarioNow(); return loading; }
async function loadScenarioNow() {
  const seq = ++loadSeq;
  const so = scen(okey(state)), sg = scen(gkey(state));
  const [o, g] = await Promise.all([so && so.status === 'ok' ? loadLoop(S.net, so.id) : null, sg && sg.status === 'ok' ? loadLoop(S.net, sg.id) : null]);
  if (seq !== loadSeq) return;
  opq = o; grb = g;
  syncKnobs();
  msgs = tickerMessages(S.net, opq, grb, state.ev === 'none' ? null : state.ev, state.tl);
  const missing = [];
  if (!opq) missing.push('OPAQUE-Nets');
  if (!grb) missing.push('Gurobi');
  $('#scen-note').textContent = missing.length ? `${missing.join(' and ')} for this combination ${missing.length > 1 ? 'are' : 'is'} still being computed on the cluster.` : '';
  lastHour = -1;
}

// Timeline and playback.
function bindTimeline() {
  const user = f => (...a) => { if (story && story.running) story.stop(true); return f(...a); };
  $('#btn-play').addEventListener('click', user(togglePlay));
  $('#btn-restart').addEventListener('click', user(() => { state.hf = 0; lastHour = -1; }));
  $('#btn-end').addEventListener('click', user(jumpToEnd));
  document.querySelectorAll('.speed button').forEach(b => {
    b.classList.toggle('on', Number(b.dataset.s) === state.speed);
    b.addEventListener('click', () => { state.speed = Number(b.dataset.s); document.querySelectorAll('.speed button').forEach(x => x.classList.toggle('on', x === b)); });
  });
  const cv = $('#scrub');
  let drag = false;
  const seek = e => { if (story && story.running) story.stop(true); if (state.playing && inside.isOpen) togglePlay(); state.hf = Math.round(scrubHour(cv, S.net, e.clientX)); lastHour = -1; };
  cv.addEventListener('pointerdown', e => { drag = true; cv.setPointerCapture(e.pointerId); seek(e); });
  cv.addEventListener('pointermove', e => { if (drag) seek(e); });
  cv.addEventListener('pointerup', () => { drag = false; });
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') return;
    if (story && story.running) { if (e.code === 'Escape') story.stop(true); return; } // The story's own buttons drive it.
    if (e.code === 'Escape') { closeOverlays(); return; }
    if (e.code === 'KeyI') { if (inside.isOpen) inside.close(); else openInside(Math.floor(state.hf)); return; }
    if (e.code === 'KeyQ') { if ($('#query').hidden) openQuery(); else $('#query').hidden = true; return; }
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    if (e.code === 'ArrowRight') { state.hf = Math.min(S.net.H - 1, Math.floor(state.hf) + 1); lastHour = -1; }
    if (e.code === 'ArrowLeft') { state.hf = Math.max(0, Math.ceil(state.hf) - 1); lastHour = -1; }
    if (e.code === 'Home') { state.hf = 0; lastHour = -1; }
    if (e.code === 'End') jumpToEnd();
  });
}

// Overlays: "inside this hour" (deep dive) and "about this demo".
function openInside(h, animate = true, pause = true) {
  if (pause && state.playing) togglePlay();
  const so = scen(okey(state)), sg = scen(gkey(state));
  if (FLAGS.reserve) insideRealized(h);
  return inside.open({ h, tl: state.tl, budget: state.budget, animate, opqId: so && so.status !== 'missing' ? so.id : null, grbId: sg && sg.status !== 'missing' ? sg.id : null });
}
// Look inside, flag "reserve": what the hour actually cost once the real demand was known (the realized hour of each loop), split into
// running the plants (fuel, start-ups, storage), missing reserve (€2,000/MWh) and lights out (€10,000/MWh), as in the query's objective.
function insideRealized(h) {
  const el = $('#in-real'), eur = v => (v < 0.5e5 ? `€${Math.round(v / 1e3)}k` : `€${(v / 1e6).toFixed(2)}M`);
  const line = (s, who, name) => {
    if (!s || s.metrics.cost[h] == null) return `<div class="rr"><b class="c-${who}">${name}</b><span class="tot">-</span><span>no data for this hour</span></div>`;
    const c = s.metrics.cost[h], r = s.metrics.reserve[h] || 0, x = s.metrics.shed[h] || 0, parts = [`${eur(c - 2000 * r - 1e4 * x)} running the plants`];
    if (r > 0.5) parts.push(`<span class="rv">${eur(2000 * r)} reserve short (${fmtEnergy(r)})</span>`);
    if (x > 0.5) parts.push(`<span class="rs">${eur(1e4 * x)} lights out (${fmtEnergy(x)})</span>`);
    return `<div class="rr"><b class="c-${who}">${name}</b><span class="tot">${eur(c)}</span><span>${parts.length > 1 ? parts.join(' + ') : 'all for running the plants'}</span></div>`;
  };
  el.innerHTML = `<div>What this hour actually cost, once the real demand was known:</div>${line(opq, 'opq', 'OPAQUE-Nets')}${line(grb, 'grb', 'Gurobi')}`;
  el.hidden = false;
}
function closeOverlays() { inside.close(); $('#about').hidden = true; $('#query').hidden = true; }
// The optimization query (MILP template): its parameter bindings follow the hour shown.
function queryBindings() {
  if ($('#query').hidden) return;
  $('#qb-load').textContent = $('#tot-load').textContent; $('#qb-ren').textContent = $('#tot-ren').textContent; $('#qb-units').textContent = $('#tot-units').textContent;
  const ev = state.ev === 'none' ? null : S.net.events[state.ev], h = Math.floor(state.hf);
  const on = ev && h > S.net.hours.indexOf(ev.at); // From the window after the outage on, the instance has it (simulate_event.py).
  $('#qb-event').innerHTML = !ev ? 'nothing unexpected' : on ? `${ev.label}: its capacity (<i class="pm">${state.ev === 'inelfe' ? 'F' : 'P̄'}</i>) is 0 from this instance on` : `${ev.label} at ${local(utcMs(ev.at)).time} (not yet known to this instance)`;
}
function openQuery() { inside.close(); $('#about').hidden = true; $('#query').hidden = false; queryBindings(); }
function bindOverlays() {
  $('#btn-inside').addEventListener('click', () => { if (story.running) story.stop(true); openInside(Math.floor(state.hf)); });
  $('#in-close').addEventListener('click', () => inside.close());
  const step = d => { state.hf = Math.max(0, Math.min(S.net.H - 1, Math.floor(state.hf) + d)); lastHour = -1; openInside(Math.floor(state.hf), false); };
  $('#in-prev').addEventListener('click', () => step(-1));
  $('#in-next').addEventListener('click', () => step(1));
  $('#btn-about').addEventListener('click', () => { if (story.running) story.stop(true); inside.close(); $('#query').hidden = true; $('#about').hidden = !$('#about').hidden; });
  $('#btn-query').addEventListener('click', () => { if (story.running) story.stop(true); if ($('#query').hidden) openQuery(); else $('#query').hidden = true; });
  document.querySelectorAll('.q-open').forEach(b => b.addEventListener('click', () => { if (story.running) story.stop(true); openQuery(); }));
  $('#q-close').addEventListener('click', () => { $('#query').hidden = true; });
  $('#ab-close').addEventListener('click', () => { $('#about').hidden = true; });
  $('#btn-story').addEventListener('click', () => { closeOverlays(); $('#hint').classList.add('gone'); story.start('manual'); });
  // Presentation mode (story.js: cue cards, hold on the last card; bindIdle: no idle loop). Remembered like the theme; ?present=1/0 wins.
  const setPresent = on => { document.body.classList.toggle('present', on); $('#present').checked = on; };
  let savedPresent = null;
  try { savedPresent = localStorage.getItem('klo-present'); } catch (e) { /* storage unavailable */ }
  const qPresent = new URLSearchParams(location.search).get('present');
  setPresent(qPresent != null ? qPresent !== '0' : savedPresent === '1');
  $('#present').addEventListener('change', e => {
    setPresent(e.target.checked);
    try { localStorage.setItem('klo-present', e.target.checked ? '1' : '0'); } catch (err) { /* storage unavailable */ }
    story.refresh();
  });
  // About: how much was computed (every loop the app can show, 100 hours each).
  const runs = Object.values(S.scen.scenarios).filter(x => x.status === 'ok' || x.status === 'partial');
  // Solver time as in the paper: the solvers' actual runtime summed over the public runs (975 h; the deadlines alone would add up to 1,120 h).
  $('#ab-runs').textContent = `${runs.length} replays of 100 hours each (${(runs.length * 100).toLocaleString('en')} scheduled hours, nearly 1,000 hours of solver time)`;
}

// The story's handle on the app (it sets knobs and the clock directly, never through the visitor's controls).
function storyApi() {
  return {
    get net() { return S.net; },
    state,
    set: over => applySettings(over),
    seek: h => { state.hf = h; lastHour = -1; render(); },
    play: speed => { state.speed = speed; document.querySelectorAll('.speed button').forEach(x => x.classList.toggle('on', Number(x.dataset.s) === speed)); if (!state.playing) togglePlay(); },
    pause: () => { if (state.playing) togglePlay(); },
    hour: () => Math.floor(state.hf),
    loops: () => ({ opq, grb }),
    defaultBudget: () => ((S.scen.scenarios[key({ ...state, tl: 120, ev: 'inelfe', err: 'e1s42' }, `t${DEFAULT_BUDGET}`)] || {}).status === 'ok' ? DEFAULT_BUDGET : FALLBACK_BUDGET),
    openInside: h => openInside(h),
    openQuery: () => openQuery(),
    closeQuery: () => { $('#query').hidden = true; },
    closeInside: () => inside.close(),
    insideOpen: () => inside.isOpen,
    insideHour: () => inside.hour,
    insideHours: async h => {
      const so = scen(okey(state)), sg = scen(gkey(state));
      const get = id => (id ? fetch(`data/inside/${id}.json`).then(r => (r.ok ? r.json() : null)).catch(() => null) : null);
      const [O, G] = await Promise.all([get(so && so.id), get(sg && sg.id)]);
      return { o: O && O.hours[h], g: G && G.hours[h], gNext: G && G.hours[h + 1] };
    },
    focus: b => map.focus(b),
    restoreSpeed: sp => { state.speed = sp; document.querySelectorAll('.speed button').forEach(x => x.classList.toggle('on', Number(x.dataset.s) === sp)); },
    sweep: () => {
      const out = [];
      for (const k of S.scen.stops) {
        const x = scen(`t${k}`);
        if (x && x.status === 'ok') out.push({ k, pct: `${Math.round((100 * k) / N_STATUS)}%`, cost: x.summary.cost });
      }
      const g = scen(gkey(state));
      return { opq: out, grb: g && g.status === 'ok' ? g.summary.cost : null };
    },
  };
}

// Booth: after a while without input, the story starts looping; any input ends it (the visitor takes over where it is). Never in
// presentation mode (a presenter is in control, e.g. recording the video).
function bindIdle() {
  let last = performance.now();
  const idle = Number(new URLSearchParams(location.search).get('idle')) || IDLE_S;
  const touch = e => {
    last = performance.now();
    if (story.running && story.mode === 'loop' && !(e.target && e.target.closest && e.target.closest('#story'))) story.stop(true);
  };
  for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, touch, { capture: true });
  setInterval(() => {
    if (!story.running && !document.body.classList.contains('present') && !inside.isOpen && $('#about').hidden && $('#query').hidden && performance.now() - last > idle * 1000) { closeOverlays(); story.start('loop'); }
  }, 1000);
}
async function jumpToEnd() { // Straight to the final score (handy when comparing settings); stops the replay there. One click, any time:
  if (state.playing) togglePlay(); // also right after loading or a knob change (waits for the scenario's data, then redraws at once).
  state.hf = S.net.H - 1; lastHour = -1;
  $('#hint').classList.add('gone');
  await loading;
  state.hf = S.net.H - 1; lastHour = -1;
  render();
}
function togglePlay() {
  if (!state.playing && state.hf >= S.net.H - 1) state.hf = 0;
  state.playing = !state.playing;
  $('#ico-play').style.display = state.playing ? 'none' : ''; $('#ico-pause').style.display = state.playing ? '' : 'none';
  $('#btn-play span').textContent = state.playing ? 'Pause' : 'Play';
  $('#hint').classList.add('gone');
}

let tPrev = null;
function tick(t) {
  const dt = tPrev == null ? 0 : Math.min(0.1, (t - tPrev) / 1000);
  tPrev = t;
  state.animT += dt;
  if (state.playing) {
    state.hf += dt * state.speed;
    if (state.hf >= S.net.H - 1) { state.hf = S.net.H - 1; togglePlay(); }
  }
  render();
  requestAnimationFrame(tick);
}

function render() {
  const net = S.net, H = net.H, hf = state.hf, h = Math.min(H - 1, Math.floor(hf));
  const loop = state.planner === 'grb' ? grb : opq;
  const event = state.ev === 'none' ? null : state.ev, eventH = event ? net.hours.indexOf(net.events[event].at) : null;
  const res = map.update({ loop, hf: state.playing ? hf : h, animT: state.animT, event, eventH });
  $('#missing').hidden = !!loop;
  if (!loop) $('#missing').innerHTML = `This combination is still being computed on the cluster<br><small style="color:#8191b5">(${state.planner === 'grb' ? 'Gurobi' : 'OPAQUE-Nets'}, ${state.tl / 60}-minute deadline${event ? ', ' + net.events[event].short : ''}). Pick another setting meanwhile.</small>`;
  // Clock and header totals.
  const ms = utcMs(net.hours[h]) + (state.playing ? (hf - h) * 3600e3 : 0), lt = local(ms);
  $('#clockday').textContent = lt.day; $('#clocktime').textContent = lt.time;
  const e = elevation(subsolar(ms), 50, 10), day = Math.max(0, Math.min(1, (e + 4) / 12));
  $('#sunicon').style.background = day > 0.05 ? `radial-gradient(circle, #fff3c4 0 35%, rgba(255,209,102,${0.5 + 0.5 * day}) 55%, transparent 72%)` : 'radial-gradient(circle at 62% 38%, transparent 0 34%, #c9d6ff 36% 52%, transparent 54%)';
  $('#sunicon').style.boxShadow = day > 0.05 ? `0 0 ${10 + 14 * day}px rgba(255,209,102,${0.4 + 0.4 * day})` : 'none';
  let ldT = 0; for (const v of res.load) ldT += v;
  $('#tot-load').textContent = fmtGW(ldT);
  let ren = 0; if (res.gen.wind) for (let i = 0; i < res.gen.wind.length; i++) ren += res.gen.wind[i] + res.gen.solar[i];
  $('#tot-ren').textContent = res.ok ? fmtGW(ren) : '-';
  // Event banner.
  const evOn = event && hf >= eventH;
  $('#event-banner').hidden = !evOn;
  if (evOn) { $('#ev-title').textContent = net.events[event].label; $('#ev-sub').textContent = `${local(utcMs(net.events[event].at)).day}, ${local(utcMs(net.events[event].at)).time}: ${(net.events[event].mw / 1e3).toFixed(1)} GW lost without warning`; }
  // Scrubber every frame (smooth playhead); the rest once per hour.
  drawScrub($('#scrub'), net, hf, opq, grb, eventH);
  bulbs.frame(opq, grb, h);
  if (h !== lastHour) {
    lastHour = h;
    if (loop && loop.has(h)) { let u = 0; for (const s of loop.statusAt(h)) u += s; $('#tot-units').textContent = `${u}`; } else $('#tot-units').textContent = '-';
    score(h);
    drawCharts($('#chart-cost'), $('#chart-shed'), opq, grb, h, H);
    ticker(h);
    radar.update({ loop: opq, budget: state.budget, h, scenKey: key(state, okey(state)) });
    // The open deep dive follows the hour (timeline drag, keys, buttons); the story moves it itself.
    if (inside.isOpen && inside.hour !== h && !(story && story.running)) openInside(h, false, false);
    queryBindings();
  }
}

function verdict(h) { // One fixed line under the score: who is cheaper so far (all 100 hours at the end); never moves the cards below.
  const el = $('#verdict');
  const o = opq && opq.cumCost[h], g = grb && grb.cumCost[h];
  if (o == null || g == null) { el.innerHTML = '&nbsp;'; return; }
  const d = g - o, end = h >= S.net.H - 1, when = end ? 'over all 100 hours' : 'so far';
  el.classList.toggle('final', end);
  el.innerHTML = Math.abs(d) < 0.5e6 ? `Both cost the same ${when}.`
    : d > 0 ? `<b class="c-opq">OPAQUE-Nets</b> is <b>${fmtMEUR(d)}</b> (${(100 * d / g).toFixed(1)}%) cheaper ${when}.`
      : `<b class="c-grb">Gurobi</b> is <b>${fmtMEUR(-d)}</b> cheaper ${when}.`;
}

function score(h) {
  verdict(h);
  $('#score-sub').textContent = `after ${h + 1} of ${S.net.H} hours`;
  const val = (s, k) => (s && s[k][h] != null ? s[k][h] : null);
  const rows = [['shed', 'cumShed', fmtEnergy], ['missed', 'cumMissed', v => `${v}`], ['cost', 'cumCost', fmtMEUR]];
  if (FLAGS.reserve) rows.push(['reserve', 'cumReserveHours', v => `${v} h`]);
  for (const [m, k, fmt] of rows) {
    const a = val(opq, k), b = val(grb, k), eo = $(`#v-opq-${m}`), eg = $(`#v-grb-${m}`);
    eo.textContent = a == null ? '-' : fmt(a); eg.textContent = b == null ? '-' : fmt(b);
    const tol = m === 'cost' ? 0.5e6 : 0.5;
    eo.className = `v opq ${a != null && b != null && a < b - tol ? 'win' : ''}`;
    eg.className = `v grb ${a != null && b != null && b < a - tol ? 'win' : ''}`;
    if (m === 'reserve') for (const [s, el] of [[opq, eo], [grb, eg]]) el.title = s && s.cumReserve[h] != null ? `${fmtEnergy(s.cumReserve[h])} of reserve missing so far` : '';
  }
  for (const [s, who] of [[opq, 'opq'], [grb, 'grb']]) {
    const el = $(`#v-${who}-now`);
    if (!s || s.metrics.fail[h] == null) { el.textContent = '-'; el.className = `v ${who} small`; continue; }
    const late = !!s.metrics.fail[h];
    el.textContent = late ? 'late ✕' : 'on time ✓';
    el.className = `v ${who} small ${late ? 'miss' : 'ok'}`;
  }
}

let tickerShown = [];
function ticker(h) { // Re-rendered only when the messages change; only new ones fade in.
  const shown = msgs.filter(m => m.h <= h).slice(-4);
  if (shown.length === tickerShown.length && shown.every((m, i) => m === tickerShown[i])) return;
  const old = new Set(tickerShown);
  tickerShown = shown;
  $('#ticker').innerHTML = shown.map(m => `<div class="msg ${m.cls}${old.has(m) ? ' seen' : ''}"><span class="t">${local(utcMs(S.net.hours[m.h])).day.slice(0, 3)} ${local(utcMs(S.net.hours[m.h])).time}</span>`
    + `<span class="w">${m.who ? `<b style="color:${m.who === 'Gurobi' ? 'var(--grb)' : 'var(--opq)'}">${m.who}</b> ` : ''}${m.text}</span></div>`).join('');
}

main().catch(err => { document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:auto 10px 10px 10px;color:#ff4d5e;background:#000;padding:10px;z-index:9">${err.stack || err}</pre>`); console.error(err); });
