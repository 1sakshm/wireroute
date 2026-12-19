import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from '../src/core/index.js';
import { DNAFORGE_EXAMPLES } from '../src/examples.js';

const example = (id) => W.prepare(W.parseOBJ(readFileSync(new URL(`../public/examples/dnaforge/${id}.obj`, import.meta.url), 'utf8')));

test('Exact matching agrees with brute force on random cost matrices', () => {
  let seed = 3;
  const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let trial = 0; trial < 20; trial++) {
    const k = 2 * (1 + (trial % 4));
    const c = new Float64Array(k * k);
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) c[i * k + j] = c[j * k + i] = rand();
    const brute = (left) => {
      if (!left.length) return 0;
      const [a, ...rest] = left;
      let best = Infinity;
      rest.forEach((b, i) => { best = Math.min(best, c[a * k + b] + brute(rest.filter((_, j) => j !== i))); });
      return best;
    };
    const { pairs, exact } = W.minMatching(k, c);
    assert.ok(exact);
    const got = pairs.reduce((s, [i, j]) => s + c[i * k + j], 0);
    assert.ok(Math.abs(got - brute([...Array(k).keys()])) < 1e-12);
  }
});

test('Doubled-edge A-trail on every built-in mesh with odd corners', () => {
  for (const s of W.SHAPES) {
    const p = W.prepare({ ...s.make(), lines: [] });
    const r = W.route(p, 'eulerized');
    assert.ok(r.ok, s.id + ': ' + r.reason);
    assert.ok(r.verify.ok, s.id + ': ' + JSON.stringify(r.verify.checks.filter((c) => !c.pass)));
    assert.equal(r.metrics.traversals, p.stats.E + r.doubled);
    assert.equal(r.metrics.strands, 1);
    if (p.stats.odd === 0) assert.equal(r.doubled, 0);
    else assert.ok(r.doubled >= p.stats.odd / 2, 'needs at least one doubled edge per odd pair');
    assert.equal(r.innerMethod, 'atrail', s.id);
    assert.equal(r.metrics.nonAdjacentTurns, 0, s.id);
  }
});

test('Cube: the minimum is 4 doubled edges (one per pair of odd corners), 16 passes', () => {
  const r = W.route(W.prepare({ ...W.shapeById('cube').make(), lines: [] }), 'eulerized');
  assert.equal(r.doubled, 4);
  assert.equal(r.metrics.traversals, 16);
});

test('Auto prefers doubled edges over a spanning tree when corners are odd', () => {
  const r = W.route(W.prepare({ ...W.shapeById('icosahedron').make(), lines: [] }), 'auto');
  assert.equal(r.used, 'eulerized');
  assert.ok(r.metrics.traversals < 60);
});

test('Every DNAforge example mesh routes and verifies with every applicable method', () => {
  assert.equal(DNAFORGE_EXAMPLES.length, 10);
  for (const ex of DNAFORGE_EXAMPLES) {
    const p = example(ex.id);
    for (const m of ['auto', 'eulerized', 'spanning']) {
      const r = W.route(p, m, { timeLimit: 3000 });
      assert.ok(r.ok, `${ex.id} ${m}: ${r.reason}`);
      assert.ok(r.verify.ok, `${ex.id} ${m}: ` + JSON.stringify(r.verify.checks.filter((c) => !c.pass)));
    }
    const sp = W.route(p, 'spanning'), eu = W.route(p, 'eulerized', { timeLimit: 3000 });
    assert.ok(eu.metrics.traversals <= sp.metrics.traversals, ex.id);
  }
});

test('DNA model: cylinder lengths, clearance and the feasibility window', () => {
  // a single straight edge of 10 nm with free ends: floor(10 / 0.332) + 1 = 31 bp
  assert.equal(W.cylinderBp(10, 1, 0), 31);
  assert.equal(W.cylinderBp(1, 1, 2), 0);
  // a cube corner has 90 degree angles: clearance 1 nm / tan(45 deg) = 1 nm at each end
  const p = W.prepare({ ...W.shapeById('cube').make(), lines: [] });
  const g = W.edgeGeometry(p.positions, p.graph);
  for (const c of g.clear) assert.ok(Math.abs(c - 2) < 1e-9);
  const r = W.route(p, 'eulerized');
  const mult = W.edgeMultiplicity(p.stats.E, r.circuits);
  const plan = W.dnaPlan(g, mult, { scale: 7, minBp: 21, scaffold: 7249 });
  // each edge: 2 units * 7 nm - 2 nm = 12 nm -> floor(12 / 0.332) + 1 = 37 bp; 16 passes
  assert.equal(plan.shortestBp, 37);
  assert.equal(plan.nt, 16 * 37);
  assert.ok(plan.pass && plan.buildable);
  // at the edge of the window the rules flip
  assert.ok(W.dnaPlan(g, mult, { scale: plan.sMax * 1.01, minBp: 21, scaffold: 7249 }).nt > 7249);
  assert.ok(W.dnaPlan(g, mult, { scale: plan.sMin * 0.99, minBp: 21, scaffold: 7249 }).shortestBp < 21);
});

test('DNA rules change the outcome: 4x4x4 lattice fits M13 only with doubled edges', () => {
  const p = example('4x4x4_lattice');
  const g = W.edgeGeometry(p.positions, p.graph);
  const params = { scale: (42 * W.DNA.rise) / p.stats.meanLength, minBp: 21, scaffold: 7249 };
  const sp = W.dnaPlan(g, W.edgeMultiplicity(p.stats.E, W.route(p, 'spanning').circuits), params);
  const eu = W.dnaPlan(g, W.edgeMultiplicity(p.stats.E, W.route(p, 'eulerized').circuits), params);
  assert.equal(sp.fitsScaffold, false);
  assert.equal(eu.pass, true);
});
