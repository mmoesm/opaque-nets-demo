// Data access: the static network/scenario files and the per-loop binaries built by demo/app/build/build_data.py (served at /data/).

const BASE = 'data/';

async function json(path) {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
}
async function bin(path) {
  const r = await fetch(BASE + path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.arrayBuffer();
}

export async function loadStatic() {
  const [net, scen, countries, load] = await Promise.all([json('network.json'), json('scenarios.json'), json('countries.json'), bin('load.bin')]);
  const nb = net.buses.length, H = net.layout.n_hours;
  net.load = new Float32Array(load); // [hour][bus]
  net.loadAt = h => net.load.subarray(h * nb, (h + 1) * nb);
  net.busIndex = Object.fromEntries(net.buses.map((b, i) => [b.id, i]));
  net.H = H;
  return { net, scen, countries };
}

const cache = new Map();
export function loadLoop(net, id) {
  if (!cache.has(id)) {
    cache.set(id, Promise.all([bin(`loops/${id}.bin`), json(`loops/${id}.json`)]).then(([buf, meta]) => {
      const L = net.layout, H = L.n_hours, F = L.floats_per_hour;
      const floats = new Float32Array(buf, 0, H * F);
      const status = new Uint8Array(buf, H * F * 4, H * L.status_per_hour);
      const loop = { id, floats, status, metrics: meta.metrics, summary: meta.summary };
      loop.block = (name, h) => { const [o, k] = L.blocks[name]; return floats.subarray(h * F + o, h * F + o + k); };
      loop.statusAt = h => status.subarray(h * L.status_per_hour, (h + 1) * L.status_per_hour);
      loop.has = h => !Number.isNaN(floats[h * F]);
      // Cumulative series for the scoreboard.
      const m = meta.metrics, cum = k => { let s = 0; return m[k].map(v => (v == null ? null : (s += v))); };
      loop.cumCost = cum('cost'); loop.cumShed = cum('shed'); loop.cumMissed = cum('fail');
      { let n = 0; loop.cumReserveHours = m.reserve.map(v => (v == null ? null : (n += v > 0.5 ? 1 : 0))); } // Hours short of spinning reserve.
      loop.cumReserve = cum('reserve');
      return loop;
    }).catch(e => { cache.delete(id); throw e; }));
  }
  return cache.get(id);
}

// Scenario key of a knob state; planner 'grb' or 't<k>'.
export function key(s, planner) { return `${s.tl}|${s.ev}|${s.err}|${planner}`; }
