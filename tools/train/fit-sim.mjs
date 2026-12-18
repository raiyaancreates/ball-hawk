// Fits the simulator's catch offsets so its completion rates by depth and pressure match the trained model,
// then reports the before/after comparison. Usage: node tools/train/fit-sim.mjs [data/model/completion.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { simulate, setCompletionModel, depthBin, modelBase, CATCH } from '../../js/sim.js';
import { LIBRARY } from '../../js/data.js';

const file = process.argv[2] || new URL('../../data/model/completion.json', import.meta.url);
const M = JSON.parse(readFileSync(file, 'utf8'));
const NB = CATCH.BINS.length + 1, SITS = [{ down: 1, dist: 10, ytg: 75 }, { down: 2, dist: 7, ytg: 55 }, { down: 3, dist: 6, ytg: 38 }, { down: 3, dist: 3, ytg: 60 }];
const logit = p => Math.log(p / (1 - p)), clampP = p => Math.min(0.995, Math.max(0.005, p));

function run(model, reps = 30) {
  setCompletionModel(model);
  const cell = () => ({ n: 0, c: 0, target: 0, int: 0 }), T = [...Array(NB)].map(() => [cell(), cell()]);
  let att = 0, comp = 0, int = 0, sack = 0, drop = 0;
  for (const O of LIBRARY.filter(p => p.side === 'O' && p.kind !== 'run')) for (const D of LIBRARY.filter(p => p.side === 'D')) for (const sit of SITS) for (let s = 1; s <= reps; s++) {
    const r = simulate(O, D, { seed: s * 104729 + 3, sit, tail: 0 });
    if (r.kind !== 'pass') continue;
    drop++;
    if (r.outcome === 'sack') { sack++; continue; }
    att++; if (r.outcome === 'complete') comp++; if (r.outcome === 'int') int++;
    if (r.airYds == null) continue;
    const c = T[depthBin(r.airYds)][r.pressuredAtThrow ? 1 : 0];
    c.n++; c.c += r.outcome === 'complete'; c.int += r.outcome === 'int';
    c.target += modelBase(r.airYds, r.outside, r.pressuredAtThrow, M);
  }
  return { T, comp: comp / att, int: int / att, sack: sack / drop, att };
}

M.sim_offsets = [...Array(NB)].map(() => [-CATCH.SEP * 2, -CATCH.SEP * 2]);
const before = run(null);
let r;
for (let it = 0; it < 6; it++) {
  r = run(M);
  let worst = 0;
  r.T.forEach((row, b) => row.forEach((c, h) => {
    if (c.n < 30) return;
    const err = logit(clampP(c.target / c.n)) - logit(clampP(c.c / c.n));
    M.sim_offsets[b][h] = +(M.sim_offsets[b][h] + 0.7 * err).toFixed(3);
    worst = Math.max(worst, Math.abs(c.c / c.n - c.target / c.n));
  }));
  console.log(`round ${it + 1}: worst gap ${(worst * 100).toFixed(1)} pts, completion ${(r.comp * 100).toFixed(1)}%`);
}
r = run(M);
const labels = ['behind LOS', '0-4', '5-9', '10-14', '15-19', '20-29', '30+'];
M.sim_fit = { reps: r.att, rows: [] };
r.T.forEach((row, b) => row.forEach((c, h) => {
  const hb = before.T[b][h];
  if (!c.n) return;
  M.sim_fit.rows.push({ depth: labels[b], pressured: h, n: c.n, model: +(c.target / c.n).toFixed(3), calibrated: +(c.c / c.n).toFixed(3), handTuned: hb.n ? +(hb.c / hb.n).toFixed(3) : null });
}));
M.sim_fit.overall = { handTuned: { comp: +before.comp.toFixed(3), int: +before.int.toFixed(3), sack: +before.sack.toFixed(3) }, calibrated: { comp: +r.comp.toFixed(3), int: +r.int.toFixed(3), sack: +r.sack.toFixed(3) } };
writeFileSync(file, JSON.stringify(M, null, 1));
for (const x of M.sim_fit.rows) console.log(`${x.depth.padEnd(11)} ${x.pressured ? 'pressured' : 'clean    '} n=${String(x.n).padStart(5)}  model ${x.model}  calibrated ${x.calibrated}  hand-tuned ${x.handTuned}`);
console.log('overall', JSON.stringify(M.sim_fit.overall));
