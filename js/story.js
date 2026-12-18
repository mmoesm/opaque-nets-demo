// Guided story ("Watch the story"): a scripted replay with captions that explains the problem and OPAQUE-Nets in about 4 minutes (card time follows its text),
// on one scenario (3x worse forecasts, 2 minutes, the France-Spain link fails). Every number in the captions is read from the loaded
// runs, so the text stays right when the data changes. Loops when started by the idle timer (booth); the same script is the video.
// Presentation mode (toggle next to "Watch the story", body.present; Martin, 2026-12-18, for the narrated video): the cards show short
// cues (`cue`, the body where a card has none) at the full text's timing, the story holds on its last card instead of closing, and the
// idle loop is off (app.js). Cards fit their content (a fixed height covered the map on short cards, e.g. the INELFE link).
import { utcMs, local, fmtEnergy, fmtMEUR, fmtGW } from './util.js';

const STORY = { err: 'e3s42', tl: 120, ev: 'inelfe', planner: 'opq' }; // + the default share to revise (from the app).
const IBERIA = [[-9.8, 35.9], [3.4, 43.9]];
const PYRENEES = [[-3.5, 40.2], [6.5, 46.2]]; // The France-Spain HVDC link (INELFE) and its two ends.
const N_STATUS = 28896;
const TEST = new URLSearchParams(location.search).get('storytest') === '1'; // Headless checks: no playback, 2 s per step.
// Card time follows its text (Martin, 2026-11-19): BASE s to take in the card, plus the words at WPS words per second, plus `look` s
// where the screen itself has something to show (a deep dive, the map, the cost table).
const BASE = 2.5, WPS = 4;
const O = 'OPAQUE-Nets', G = 'Gurobi';
const opq = s => `<b class="c-opq">${s}</b>`, grb = s => `<b class="c-grb">${s}</b>`;
const present = () => document.body.classList.contains('present');
const cues = lines => `<ul class="st-cues">${lines.filter(Boolean).map(l => `<li>${l}</li>`).join('')}</ul>`;

export function createStory(api) {
  const $ = s => document.querySelector(s);
  const card = $('#story');
  let run = 0, mode = null, idx = 0, jump = null, paused = false, skip = false, F = null, prevSpeed = 2;

  const when = h => { const t = local(utcMs(api.net.hours[h])); return `${t.day.slice(0, 3)} ${t.time}`; };
  const shedIn = (loop, h, cs) => { if (!loop || !loop.has(h)) return 0; const s = loop.block('shed', h); let v = 0; s.forEach((x, i) => { if (!cs || cs.includes(api.net.buses[i].c)) v += Math.max(0, x); }); return v; };

  async function facts() {
    const { opq: o, grb: g } = api.loops(), net = api.net, H = net.H;
    const f = { H, budget: api.state.budget, eventH: net.hours.indexOf(net.events[STORY.ev].at), mw: net.events[STORY.ev].mw };
    // An ordinary hour a day before the event (both planners on time), and what OPAQUE-Nets has saved by then.
    f.normal = Math.max(1, f.eventH - 22);
    const pre = h => (o && g && o.cumCost[h] != null && g.cumCost[h] != null ? [g.cumCost[h] - o.cumCost[h], g.cumCost[h]] : [0, 1]);
    [f.gapPre, f.costPre] = pre(f.eventH - 1);
    // Lights out: the hour of Gurobi's peak shortfall in Spain and Portugal after the event (the card plays up to it, so that the red
    // lights pile up on the way).
    const ib = ['ES', 'PT'], after = [];
    for (let h = f.eventH; h < H; h++) after.push([h, shedIn(g, h, ib)]);
    const peak = Math.max(0, ...after.map(x => x[1]));
    f.shed = peak > 100 ? after.find(x => x[1] >= peak - 1e-6)[0] : Math.min(H - 1, f.eventH + 10);
    f.shedGW = shedIn(g, f.shed, ib);
    f.shedOpq = shedIn(o, f.shed);
    // Why Gurobi falls short in that hour: its plan in use is the previous one (the simulator's source column) or a shift of it.
    const src = g ? String(g.metrics.source[f.shed] || '') : '', age = /previous_plan-(\d+)h/.exec(src);
    f.age = age ? Number(age[1]) : null;
    const ins = await api.insideHours(f.normal);
    f.C = ins.o ? ins.o.C : null;
    f.first = ins.o && ins.o.inc.length ? ins.o.inc[0][0] : null;
    f.end = { o: o && o.summary, g: g && g.summary };
    f.sweep = api.sweep();
    return f;
  }

  const share = () => `${Math.round((100 * api.state.budget) / N_STATUS)}%`;
  // "How much should 4S revise?": which ends of the share sweep are clearly worse than its best (only those get a sentence/cue).
  const sweepEnds = f => {
    const sw = f.sweep.opq, best = sw.length ? Math.min(...sw.map(x => x.cost)) : null, lo = sw[0], hi = sw[sw.length - 1];
    return { few: !!(lo && best != null && lo.cost > best + 5e6), all: !!(hi && best != null && hi.k >= N_STATUS && hi.cost > best + 5e6) };
  };
  const STEPS = [
    { title: 'Keep the lights on', at: () => 0, play: () => 8, look: 2,
      body: () => 'Imagine running Europe\'s power grid: every hour, you schedule the next 48 hours of 602 power plants (which run, and how much each one produces) and of the flows over 384 lines. This is unit commitment: 28,896 on/off decisions, NP-hard, and with Europe\'s markets now trading in 15-minute slots, schedules are refreshed ever more often. Real grid, real demand, wind and sun from April 2023.',
      cue: () => cues(['Europe\'s power grid, April 2023: 602 power plants, 384 lines', 'Every hour: schedule the next 48 hours', 'Unit commitment: 28,896 on/off decisions, NP-hard']) },
    { title: 'One query, every hour: parametric query optimization', at: () => 8, query: true, look: 4, hl: ['#query .q-bind', '#query .q-size', '#query .q-pqo'],
      body: () => 'Each hour runs the same optimization query: one MILP template (about 257,000 variables and 309,000 constraints) whose parameters change: the forecasts, the grid\'s current state, any surprise. Optimizing a recurring query template for its changing parameter bindings is parametric query optimization, and OPAQUE-Nets learns it from the workload.',
      cue: () => cues(['One MILP template: about 257,000 variables, 309,000 constraints', 'New parameters every hour: forecasts, grid state, surprises', 'Parametric query optimization, learned from the workload']) },
    { title: 'Two methods, one deadline', at: () => 8, play: () => 18, look: 2, hl: ['#score .race'],
      body: () => `${opq(O)}: a constrained neural network, trained on past instances, gives each new instance a query plan for the solver. The query plan only affects speed, never optimality. ${grb(G)}: the state-of-the-art solver on its own, warm-started from its previous schedule, just like 4S. Both get 2 minutes per hour.`,
      cue: () => cues([`${opq(O)}: constrained neural network → query plan for the solver`, 'The query plan affects speed, never optimality', `${grb(G)}: the solver alone, warm-started from its previous schedule`, '2 minutes per hour for both']) },
    { title: 'An ordinary hour', at: f => f.normal, inside: true, look: 6, hl: ['#in-lanes'],
      body: f => `${opq(O)}'s model predicts a schedule${f.C ? ` in ${Math.round(f.C)} s` : ''}, the center of its query plan. That plan, Sequential Spherical Shell Search (4S, pronounced "force"), then revises the previous schedule, changing only the ${share()} of on/off decisions the model picks: a valid schedule${f.first ? ` after ${Math.round(f.first)} s` : ' early'}, improving until the deadline. ${grb(G)} searches all 28,896 decisions at once. Both hand over a schedule on time.`,
      cue: f => cues([`The model predicts a schedule${f.C ? ` in ${Math.round(f.C)} s` : ''}: the center of the query plan`, `4S ("force") revises only the ${share()} of on/off decisions the model picks`,
        `A valid schedule ${f.first ? `after ${Math.round(f.first)} s` : 'early'}, improving until the deadline`, `${grb(G)}: all 28,896 decisions at once`]) },
    { title: 'Hour after hour', at: () => 20, play: f => f.eventH - 1, look: 3, hl: ['#chart-cost', '#verdict'],
      body: f => `Every schedule is on time, and the small differences add up: before anything goes wrong, ${opq(O)} is already ${fmtMEUR(f.gapPre)} (${(100 * f.gapPre / f.costPre).toFixed(1)}%) cheaper. On a grid this size, a few percent is millions of euros.`,
      cue: f => cues(['Every schedule on time', `Before anything goes wrong: ${opq(O)} ${fmtMEUR(f.gapPre)} (${(100 * f.gapPre / f.costPre).toFixed(1)}%) cheaper`]) },
    { title: 'Something unexpected', at: f => f.eventH - 1, play: f => f.eventH, then: { after: 3, focus: PYRENEES }, look: 4, hl: ['#event-banner'], map: true,
      body: f => `${when(f.eventH)}: the power link between France and Spain fails without warning. ${(f.mw / 1e3).toFixed(1)} GW of imports are gone, and the next schedule has to deal with it.`,
      cue: f => cues([`${when(f.eventH)}: the France–Spain power link fails`, `${(f.mw / 1e3).toFixed(1)} GW of imports gone`]) },
    { title: 'Lights out', planner: 'grb', at: f => f.eventH, play: f => f.shed, look: 5, focus: IBERIA, hl: ['#map-tag', '#v-grb-shed'], map: true,
      body: f => `${when(f.shed)}: ${grb(G)} starts from the schedule it made before the link failed${f.age ? ` (${f.age} hour${f.age > 1 ? 's' : ''} old)` : ''}, and two minutes do not get it far enough away from that schedule. Spain and Portugal are short of running power plants: ${fmtGW(f.shedGW)} of demand go unserved.`,
      cue: f => cues([`${grb(G)} starts from its schedule from before the failure${f.age ? ` (${f.age} h old)` : ''}`, `Spain and Portugal: ${fmtGW(f.shedGW)} of demand unserved`]) },
    { title: `The same hour with ${O}`, planner: 'opq', at: f => f.shed, look: 3, focus: IBERIA, hl: ['#map-tag', '#v-opq-shed', '#v-opq-missed', '#v-opq-now'], map: true,
      body: f => (f.shedOpq < 1 ? 'All lights on: zero unserved demand on the right.' : 'Far less unserved demand.') },
    { title: 'The model knows where to look', at: f => f.shed, look: 6, hl: ['#radar'],
      body: f => `The model sees the new grid state, not only the old schedule. Of the 28,896 on/off decisions, the ${share()} it picks for revision (inside the ring) are the ones where it disagrees most with the old schedule. 4S revises exactly those first, and radiates out to the rest while time is left: the schedule changes where it has to.`,
      cue: () => cues(['The model sees the new grid state', `It picks the ${share()} of decisions it disagrees with most (inside the ring)`, '4S revises those first, then radiates out']) },
    { title: 'How much should 4S revise?', at: f => f.shed, look: 4, hl: ['.knob[data-knob="budget"]'],
      body: f => {
        const e = sweepEnds(f), notes = [];
        if (e.few) notes.push('Too few, and the solver is boxed in.');
        if (e.all) notes.push('All of them, and the model no longer narrows the search.');
        return `The model decides nothing itself: it only picks which decisions are worth revising first. ${notes.join(' ')} Final cost of this scenario by share:`;
      },
      cue: f => { const e = sweepEnds(f); return cues(['The model only picks what to revise first', e.few && 'Too few: solver boxed in', e.all && 'All: no narrowing', 'Final cost of this scenario by share:']); },
      extra: f => `<div class="st-sweep">${f.sweep.opq.map(x => `<span class="${x.k === api.state.budget ? 'on' : ''}"><i>${x.pct}</i>${fmtMEUR(x.cost)}</span>`).join('')}${f.sweep.grb ? `<span class="grb"><i>${G}</i>${fmtMEUR(f.sweep.grb)}</span>` : ''}</div>` },
    { title: 'After 100 hours', at: f => f.H - 1, look: 2, hl: ['#score .race', '#verdict'],
      body: f => {
        const line = (who, s) => `${who}: ${s.missed ? `${s.missed} late schedule${s.missed > 1 ? 's' : ''}` : 'every schedule on time'}, ${s.shed < 0.5 ? 'all lights on' : `${fmtEnergy(s.shed)} unserved`}, ${fmtMEUR(s.cost)}.`;
        if (!f.end.o || !f.end.g) return '';
        const d = f.end.g.cost - f.end.o.cost;
        return `${line(opq(O), f.end.o)}<br>${line(grb(G), f.end.g)}${d > 0.5e6 ? `<br>${opq(O)} is <b>${fmtMEUR(d)}</b> (${(100 * d / f.end.g.cost).toFixed(1)}%) cheaper.` : ''}`;
      } },
    { title: 'Your turn: be the query optimizer', at: f => f.H - 1, look: 2, hl: ['.knob[data-knob="budget"]'],
      body: () => `Tune 4S's one knob, the share of decisions to revise: too few and the solver is boxed in, too many and it cannot finish in time. Pick a forecast, a deadline and a surprise, then find the share with the cheapest 100 hours and every light on. ${opq('Final score')} jumps to the result, ${opq('Look inside')} opens any hour.`,
      cue: () => cues(['Tune 4S\'s one knob: the share of decisions to revise', 'Pick a forecast, a deadline and a surprise', `${opq('Final score')} · ${opq('Look inside')}`]) },
  ];

  // One progress bar per card: playback fills [p0, p1) of it, the hold the rest.
  function wait(sec, token, p0 = 0, p1 = 1) {
    if (TEST) sec = 2;
    return new Promise(res => {
      let left = sec * 1000, t = performance.now();
      const iv = setInterval(() => {
        const now = performance.now();
        if (!paused) left -= now - t;
        t = now;
        $('#st-prog').style.width = `${100 * (p0 + (p1 - p0) * Math.max(0, Math.min(1, 1 - left / (sec * 1000))))}%`;
        if (token !== run || skip || left <= 0) { clearInterval(iv); res(); }
      }, 50);
    });
  }
  // Plays to hour h1 over `sec` seconds and holds there until the card's `sec` are up: short replays (one hour) hit the minimum speed
  // and arrive early, but the card still gets its full reading time.
  function playTo(h1, sec, token, p0 = 0, p1 = 1) {
    if (TEST) { api.seek(h1); return Promise.resolve(); }
    return new Promise(res => {
      const h0 = api.state.hf, speed = Math.max(0.2, (h1 - h0) / sec);
      let left = sec * 1000, t = performance.now(), arrived = false;
      const iv = setInterval(() => {
        const now = performance.now();
        if (!paused) left -= now - t;
        t = now;
        if (token !== run) { clearInterval(iv); api.pause(); return res(); }
        if (!arrived && (skip || api.state.hf >= h1 - 1e-6)) { arrived = true; api.pause(); api.seek(h1); }
        if (skip || left <= 0) { clearInterval(iv); if (!arrived) { api.pause(); api.seek(h1); } return res(); } // On a slow machine, jump to h1 on time.
        if (!arrived) {
          if (paused && api.state.playing) api.pause();
          if (!paused && !api.state.playing) api.play(speed);
        }
        $('#st-prog').style.width = `${100 * (p0 + (p1 - p0) * Math.max(0, Math.min(1, 1 - left / (sec * 1000))))}%`;
      }, 50);
    });
  }
  // Where to look: the highlighted parts stay bright and pulse, everything else dims (a spotlight, one hole per part). Steps about the
  // map (map: true) keep the map bright and only ring their parts.
  const NS = 'http://www.w3.org/2000/svg', app = $('#app');
  const spot = document.createElementNS(NS, 'svg');
  spot.id = 'spot';
  spot.innerHTML = '<defs><mask id="spot-mask"><rect width="100%" height="100%" fill="white"/><g id="spot-holes"></g></mask></defs><rect id="spot-dim" width="100%" height="100%" mask="url(#spot-mask)"/><g id="spot-rings"></g>';
  app.appendChild(spot);
  let targets = [], dim = false, raf = 0, drawn = null;
  function drawSpot() {
    const a = app.getBoundingClientRect(), pad = 6;
    const clip = e => { // The visible part only: a part inside a scrolling overlay ends at the overlay's edge.
      const r = e.getBoundingClientRect(), o = e.closest('.overlay'), c = o ? o.getBoundingClientRect() : r;
      const x0 = Math.max(r.left, c.left), y0 = Math.max(r.top, c.top), x1 = Math.min(r.right, c.right), y1 = Math.min(r.bottom, c.bottom);
      return { left: x0, top: y0, width: x1 - x0, height: y1 - y0 };
    };
    const rects = targets.map(clip).filter(r => r.width > 0 && r.height > 0)
      .map(r => [r.left - a.left - pad, r.top - a.top - pad, r.width + 2 * pad, r.height + 2 * pad]);
    const key = rects.map(r => r.map(Math.round).join(',')).join(';');
    if (key !== drawn) { // Redraw only when a part moved (rewriting the SVG every frame starves the page's own animations).
      drawn = key;
      const rect = ([x, y, w, h], extra) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" ${extra}/>`;
      spot.querySelector('#spot-holes').innerHTML = rects.map(r => rect(r, 'fill="black"')).join('');
      spot.querySelector('#spot-rings').innerHTML = rects.map(r => rect(r, 'class="ring"')).join('');
      spot.classList.toggle('dim', dim && rects.length > 0);
    }
    raf = setTimeout(drawSpot, 150); // Follows layout changes (overlays opening, panels resizing).
  }
  function highlight(sel, keepMap = false) {
    document.querySelectorAll('.story-hl').forEach(e => e.classList.remove('story-hl'));
    targets = [];
    (sel || []).forEach(q => document.querySelectorAll(q).forEach(e => { e.classList.add('story-hl'); targets.push(e); }));
    dim = !keepMap;
    clearTimeout(raf); drawn = null;
    spot.classList.toggle('on', targets.length > 0);
    if (targets.length) drawSpot();
  }

  // Fills the card with step st and returns its word count. The count is always that of the full text, so that a card in presentation
  // mode (cues instead of the body) takes exactly as long as without it.
  function render(st) {
    $('#st-title').textContent = st.title;
    $('#st-body').innerHTML = st.body(F);
    $('#st-extra').innerHTML = st.extra ? st.extra(F) : '';
    const words = `${$('#st-title').textContent} ${$('#st-body').innerText} ${$('#st-extra').innerText}`.split(/\s+/).filter(Boolean).length;
    if (present() && st.cue) $('#st-body').innerHTML = st.cue(F);
    return words;
  }
  async function runStep(st, token) {
    skip = false;
    $('#st-step').textContent = `${idx + 1} / ${STEPS.length}`;
    const words = render(st);
    $('#st-prog').style.width = '0%';
    card.classList.remove('fresh'); void card.offsetWidth; card.classList.add('fresh');
    const planner = st.planner || 'opq';
    if (api.state.planner !== planner) await api.set({ planner });
    if (token !== run) return;
    if (st.at) api.seek(st.at(F));
    if (st.inside) { if (!api.insideOpen() || api.insideHour() !== api.hour()) await api.openInside(api.hour()); } else api.closeInside();
    if (st.query) api.openQuery(); else api.closeQuery();
    if (token !== run) return;
    api.focus(st.focus || null);
    highlight(st.hl, st.map);
    // One pace per card: the playback (if any) runs through the whole card, so it never stops and then just waits. With `then`, the
    // playback takes `after` s, then the map moves to `then.focus` for the rest of the card (something new to see there).
    const total = BASE + words / WPS + (st.look || 0);
    if (st.play && st.then) {
      const a = Math.min(st.then.after, total - 1);
      await playTo(st.play(F), a, token, 0, a / total);
      if (token !== run) return;
      api.focus(st.then.focus || null);
      await wait(total - a, token, a / total, 1);
    } else if (st.play) await playTo(st.play(F), total, token);
    else await wait(total, token);
  }

  async function start(m = 'manual', first = 0) {
    stop(false);
    const token = ++run;
    mode = m; idx = Math.max(0, Math.min(STEPS.length - 1, first)); paused = new URLSearchParams(location.search).has('storypause'); // ?storypause: hold the first card (reviews, screenshots).
    prevSpeed = api.state.speed;
    document.body.classList.add('story-on');
    card.hidden = false;
    card.classList.toggle('attract', m === 'loop');
    $('#st-pause').textContent = paused ? '▶' : '❚❚';
    $('#st-title').textContent = 'Getting the story ready…'; $('#st-body').textContent = ''; $('#st-extra').innerHTML = '';
    await api.set({ ...STORY, budget: api.defaultBudget() });
    if (token !== run) return;
    F = await facts();
    while (token === run) {
      await runStep(STEPS[idx], token);
      if (token !== run) return;
      if (jump != null) { idx = jump; jump = null; continue; }
      if (idx < STEPS.length - 1) { idx++; continue; }
      if (mode === 'loop') { idx = 0; continue; }
      if (present()) return; // Presentation mode: hold on the last card, app state untouched (for the video's outro); › or ✕ closes it.
      stop(true);
      return;
    }
  }

  function stop(keepState = true) {
    if (!mode) return;
    run++;
    mode = null; paused = false; skip = false;
    highlight(null);
    card.hidden = true;
    document.body.classList.remove('story-on');
    api.closeInside();
    api.closeQuery();
    api.pause();
    if (!keepState) return;
    api.focus(null);
    api.restoreSpeed(prevSpeed);
    api.set({ ev: 'none', planner: 'opq' });
  }

  // A visitor touching the story's own controls takes over: the story stops looping and follows them.
  const takeOver = () => { mode = 'manual'; card.classList.remove('attract'); };
  $('#st-next').addEventListener('click', () => {
    if (!mode) return;
    takeOver();
    if (idx >= STEPS.length - 1) { stop(true); return; }
    jump = idx + 1; skip = true;
  });
  $('#st-prev').addEventListener('click', () => { if (mode) { takeOver(); jump = Math.max(0, idx - 1); skip = true; } });
  $('#st-pause').addEventListener('click', () => { if (!mode) return; takeOver(); paused = !paused; $('#st-pause').textContent = paused ? '▶' : '❚❚'; });
  $('#st-exit').addEventListener('click', () => stop(true));

  // Presentation mode switched during the story: show the current card in the new mode (its timer runs on unchanged).
  const refresh = () => { if (mode && F) render(STEPS[idx]); };

  return { start, stop, refresh, get running() { return mode != null; }, get mode() { return mode; } };
}
