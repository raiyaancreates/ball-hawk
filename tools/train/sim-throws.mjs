// Writes every throw the simulator makes across the library (air,pressured,complete,int), for scoring it
// against real data. Usage: node tools/train/sim-throws.mjs OUT.csv [--model data/model/completion.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { simulate, setCompletionModel } from '../../js/sim.js';
import { LIBRARY } from '../../js/data.js';

const [outFile, flag, modelFile] = process.argv.slice(2);
if (!outFile) { console.log('Usage: node tools/train/sim-throws.mjs OUT.csv [--model data/model/completion.json]'); process.exit(1); }
setCompletionModel(flag === '--model' ? JSON.parse(readFileSync(modelFile, 'utf8')) : null);
const out = ['air,pressured,complete,int'];
const sits = [{ down: 1, dist: 10, ytg: 75 }, { down: 2, dist: 7, ytg: 55 }, { down: 3, dist: 6, ytg: 38 }, { down: 3, dist: 3, ytg: 60 }];
for (const O of LIBRARY.filter(p => p.side === 'O' && p.kind !== 'run')) for (const D of LIBRARY.filter(p => p.side === 'D')) for (const sit of sits) for (let s = 1; s <= 30; s++) {
  const r = simulate(O, D, { seed: s * 7919 + 1, sit, tail: 0 });
  if (r.kind !== 'pass' || r.airYds == null) continue;
  out.push([r.airYds, r.pressuredAtThrow ? 1 : 0, r.outcome === 'complete' ? 1 : 0, r.outcome === 'int' ? 1 : 0].join(','));
}
writeFileSync(outFile, out.join('\n'));
console.log(out.length - 1, 'throws');
