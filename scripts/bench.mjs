// Benchmark every router on the built-in meshes (Node). Prints a Markdown table.
import { SHAPES, prepare, route } from '../src/core/index.js';

const median = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
const rows = [];
for (const s of SHAPES) {
  const p = prepare({ ...s.make(), lines: [] });
  const cells = [];
  for (const m of ['atrail', 'eulerized', 'spanning']) {
    const times = [];
    let r;
    for (let i = 0; i < 9; i++) { r = route(p, m, { timeLimit: 2000 }); times.push(r.timeMs); if (!r.ok) break; }
    cells.push(r.ok ? `${median(times).toFixed(2)} ms · ${r.metrics.traversals} passes${r.verify.ok ? ' ✓' : ' ✗'}` : '—');
  }
  rows.push(`| ${s.name} | ${p.stats.V} | ${p.stats.E} | ${p.stats.F} | ${p.stats.genus} | ${p.stats.odd} | ${cells.join(' | ')} |`);
}
console.log('| Mesh | V | E | F | genus | odd corners | A-trail | A-trail + doubled edges | Spanning tree |');
console.log('|---|---:|---:|---:|---:|---:|---|---|---|');
console.log(rows.join('\n'));
