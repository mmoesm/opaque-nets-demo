// Internal feature switches, deliberately without any control in the app. Flip a default here, or override it per page load with the
// URL, e.g. ?reserve=0 or ?reserve=1 (the URL wins).
//   reserve: missing spinning reserve in the score, the timeline, the ticker and "Look inside" (experimental, 2026-11-26).
const DEFAULTS = { reserve: false }; // reserve: off by Martin's call (2026-11-26), kept for later; ?reserve=1 shows it.

const q = new URLSearchParams(location.search);
export const FLAGS = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, q.has(k) ? q.get(k) !== '0' : v]));
