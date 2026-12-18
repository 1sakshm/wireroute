import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as W from '../src/core/index.js';

const triTorus = (nu, nv) => {
  const P = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = (i / nu) * 2 * Math.PI, v = (j / nv) * 2 * Math.PI;
    P.push([(1.5 + 0.6 * Math.cos(v)) * Math.cos(u), 0.6 * Math.sin(v), (1.5 + 0.6 * Math.cos(v)) * Math.sin(u)]);
  }
  const id = (i, j) => ((i + nu) % nu) * nv + ((j + nv) % nv);
  const F = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
    F.push([a, b, c], [a, c, d]);
  }
  return { positions: P, faces: F, lines: [] };
};

const expected = {
  tetrahedron: [4, 6, 4, 0], cube: [8, 12, 6, 0], octahedron: [6, 12, 8, 0], dodecahedron: [20, 30, 12, 0],
  icosahedron: [12, 30, 20, 0], cuboctahedron: [12, 24, 14, 0], torus: [72, 144, 72, 1], 'torus-tri': [45, 135, 90, 1], icosphere: [42, 120, 80, 0],
};

for (const s of W.SHAPES) {
  test(`${s.name}: counts, genus and embedding`, () => {
    const p = W.prepare({ ...s.make(), lines: [] });
    const [V, E, F, g] = expected[s.id];
    assert.equal(p.stats.V, V);
    assert.equal(p.stats.E, E);
    assert.equal(p.stats.F, F);
    assert.equal(p.stats.genus, g);
    assert.equal(p.stats.chi, 2 - 2 * g);
    assert.ok(p.stats.closed);
    assert.ok(p.rotInfo.ok, 'rotation system built');
  });

  test(`${s.name}: spanning-tree route covers every edge twice`, () => {
    const p = W.prepare({ ...s.make(), lines: [] });
    for (const tree of ['bfs', 'dfs', 'kruskal']) {
      const r = W.route(p, 'spanning', { tree });
      assert.ok(r.ok, r.reason);
      assert.ok(r.verify.ok, JSON.stringify(r.verify.checks));
      assert.equal(r.metrics.traversals, 2 * p.stats.E);
      assert.equal(r.metrics.strands, 1);
    }
  });

  test(`${s.name}: Euler circuit exists exactly when all degrees are even`, () => {
    const p = W.prepare({ ...s.make(), lines: [] });
    const r = W.route(p, 'euler');
    assert.equal(r.ok, p.stats.odd === 0);
    if (r.ok) { assert.ok(r.verify.ok); assert.equal(r.metrics.traversals, p.stats.E); }
  });
}

test('A-trails found on the even-degree solids and the tori', () => {
  for (const id of ['octahedron', 'cuboctahedron', 'torus', 'torus-tri']) {
    const p = W.prepare({ ...W.shapeById(id).make(), lines: [] });
    const r = W.route(p, 'atrail');
    assert.ok(r.ok, id + ': ' + r.reason);
    assert.ok(r.verify.ok, id + ': ' + JSON.stringify(r.verify.checks));
    assert.equal(r.metrics.nonAdjacentTurns, 0);
  }
});

test('Triangle torus 4x3 has no A-trail (exhaustive over all 2^12 corner choices)', () => {
  const p = W.prepare(triTorus(4, 3));
  const { graph, rotInfo } = p;
  let best = Infinity;
  for (let mask = 0; mask < 1 << graph.n; mask++) {
    const phase = Array.from({ length: graph.n }, (_, v) => (mask >> v) & 1);
    const partner = (v, e) => {
      const r = rotInfo.rot[v], d = r.length, q = rotInfo.posOf(v, e);
      return (q - phase[v] + 2) % 2 === 0 ? r[(q + 1) % d] : r[(q - 1 + d) % d];
    };
    const seen = new Uint8Array(graph.edges.length);
    let c = 0;
    for (let e0 = 0; e0 < graph.edges.length; e0++) {
      if (seen[e0]) continue;
      const v0 = graph.edges[e0].a;
      let v = v0, e = e0;
      do { seen[e] = 1; const w = graph.other(e, v); e = partner(w, e); v = w; } while (!(e === e0 && v === v0));
      c++;
    }
    best = Math.min(best, c);
  }
  assert.equal(best, 2);
  assert.equal(W.route(p, 'atrail', { timeLimit: 200 }).ok, false);
});

test('OBJ parsing: negative indices, slashes, lines, welding', () => {
  const obj = `# square split into two triangles, with duplicated vertices
v 0 0 0
v 1 0 0
v 1 1 0
v 0 0 0
v 1 1 0
v 0 1 0
f 1/1/1 2/2/2 3/3/3
f -3 -2 -1
l 1 6
`;
  const raw = W.parseOBJ(obj);
  assert.equal(raw.positions.length, 6);
  const p = W.prepare(raw);
  assert.equal(p.stats.V, 4);
  assert.equal(p.stats.E, 5);
  assert.equal(p.stats.report.welded, 2);
  assert.equal(p.stats.boundaryEdges, 4);
});

test('PLY parsing: ascii and binary give the same mesh', () => {
  const ascii = `ply
format ascii 1.0
element vertex 4
property float x
property float y
property float z
element face 4
property list uchar int vertex_indices
end_header
1 1 1
1 -1 -1
-1 1 -1
-1 -1 1
3 0 1 2
3 0 3 1
3 0 2 3
3 1 3 2
`;
  const a = W.prepare(W.parsePLY(ascii));
  const header = 'ply\nformat binary_little_endian 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 4\nproperty list uchar int vertex_indices\nend_header\n';
  const hb = new TextEncoder().encode(header);
  const buf = new ArrayBuffer(hb.length + 4 * 12 + 4 * 13);
  new Uint8Array(buf).set(hb);
  const dv = new DataView(buf);
  let o = hb.length;
  for (const v of [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]) for (const x of v) { dv.setFloat32(o, x, true); o += 4; }
  for (const f of [[0, 1, 2], [0, 3, 1], [0, 2, 3], [1, 3, 2]]) { dv.setUint8(o, 3); o += 1; for (const i of f) { dv.setInt32(o, i, true); o += 4; } }
  const b = W.prepare(W.parsePLY(buf));
  assert.deepEqual([a.stats.V, a.stats.E, a.stats.F], [4, 6, 4]);
  assert.deepEqual([b.stats.V, b.stats.E, b.stats.F], [4, 6, 4]);
});

test('Inconsistent face winding is repaired', () => {
  const s = W.shapeById('cube').make();
  s.faces[0].reverse(); s.faces[3].reverse();
  const p = W.prepare({ ...s, lines: [] });
  assert.ok([2, 4].includes(p.stats.flippedFaces)); // BFS starts from face 0, which was itself reversed
  assert.ok(p.stats.orientable);
  assert.ok(p.rotInfo.ok);
});

test('Disconnected meshes are rejected with a reason', () => {
  const a = W.shapeById('tetrahedron').make();
  const P = [...a.positions, ...a.positions.map((p) => [p[0] + 5, p[1], p[2]])];
  const F = [...a.faces, ...a.faces.map((f) => f.map((i) => i + 4))];
  const p = W.prepare({ positions: P, faces: F, lines: [] });
  assert.equal(p.stats.components, 2);
  const r = W.route(p, 'auto');
  assert.equal(r.ok, false);
  assert.match(r.reason, /more than one piece/);
});

test('Wire-only OBJ (lines, no faces) still routes by spanning tree', () => {
  const r = W.route(W.prepare(W.parseOBJ('v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nl 1 2 3 4 1\nl 1 3\n')), 'auto');
  assert.ok(r.ok);
  assert.equal(r.used, 'spanning');
  assert.ok(r.verify.ok);
});

test('Verifier rejects a broken route', () => {
  const p = W.prepare({ ...W.shapeById('octahedron').make(), lines: [] });
  const r = W.route(p, 'euler');
  const broken = [r.circuits[0].slice(1)];
  assert.equal(W.verifyRoute(p.graph, p.rotInfo, broken, 'euler').ok, false);
});
