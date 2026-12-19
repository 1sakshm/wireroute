// Route DNAforge's example meshes with every applicable method and check them against the DNA
// rules. Prints a Markdown table. Run: npm run dnaforge
import { readFileSync } from 'node:fs';
import { prepare, parseOBJ, route, edgeGeometry, edgeMultiplicity, dnaPlan, DNA } from '../src/core/index.js';
import { DNAFORGE_EXAMPLES } from '../src/examples.js';

const fmt = (x, d = 0) => Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
console.log('| Mesh | E | odd | scale (nm/unit) | A-trail | A-trail + doubled edges | Spanning tree |');
console.log('|---|---:|---:|---:|---|---|---|');
for (const ex of DNAFORGE_EXAMPLES) {
  const p = prepare(parseOBJ(readFileSync(new URL(`../public/examples/dnaforge/${ex.id}.obj`, import.meta.url), 'utf8')));
  const geom = edgeGeometry(p.positions, p.graph);
  const params = { scale: (42 * DNA.rise) / p.stats.meanLength, minBp: 21, scaffold: 7249 };
  const cells = ['atrail', 'eulerized', 'spanning'].map((m) => {
    const r = route(p, m, { timeLimit: 3000 });
    if (!r.ok) return '—';
    const d = dnaPlan(geom, edgeMultiplicity(p.stats.E, r.circuits), params);
    const tag = m === 'eulerized' ? ` (${r.doubled} doubled${r.innerMethod === 'euler' ? ', Euler' : ''})` : '';
    return `${fmt(d.nt)} nt ${d.pass ? "✓" : "✗"}${tag}; ${d.buildable ? `buildable ${fmt(d.sMin, 1)}–${fmt(d.sMax, 1)}` : 'no scale works'}`;
  });
  console.log(`| ${ex.name} | ${p.stats.E} | ${p.stats.odd} | ${fmt(params.scale, 1)} | ${cells.join(' | ')} |`);
}
