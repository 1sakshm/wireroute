// Edge graph of a mesh, its statistics, and the rotation system (the cyclic order of
// edges around each vertex, read off the faces). Pure functions, no DOM.
// Built on flat arrays so that meshes with ~1M edges stay fast.

export function buildGraph(positions, faces, lines = []) {
  const n = positions.length;
  const edges = [];
  const adj = Array.from({ length: n }, () => []);
  const f0 = [], f1 = [], nf = [];
  const other = (e, v) => (edges[e].a === v ? edges[e].b : edges[e].a);
  const find = (a, b) => {
    const la = adj[a], lb = adj[b];
    const list = la.length <= lb.length ? la : lb, from = la.length <= lb.length ? a : b, to = from === a ? b : a;
    for (let i = 0; i < list.length; i++) if (other(list[i], from) === to) return list[i];
    return -1;
  };
  const edgeId = (a, b) => {
    let id = find(a, b);
    if (id < 0) {
      id = edges.length;
      edges.push({ a: Math.min(a, b), b: Math.max(a, b), nf: 0 });
      adj[a].push(id); adj[b].push(id);
      f0.push(-1); f1.push(-1); nf.push(0);
    }
    return id;
  };
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let i = 0; i < f.length; i++) {
      const e = edgeId(f[i], f[(i + 1) % f.length]);
      if (nf[e] === 0) f0[e] = fi; else if (nf[e] === 1) f1[e] = fi;
      nf[e]++;
      edges[e].nf = nf[e];
    }
  }
  for (const [a, b] of lines) if (a !== b) edgeId(a, b);
  const length = new Float64Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    const p = positions[edges[i].a], q = positions[edges[i].b];
    length[i] = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  }
  return {
    n, edges, adj, length,
    faceCount: faces.length,
    f0: Int32Array.from(f0), f1: Int32Array.from(f1), nf: Int32Array.from(nf),
    edgeId: (a, b) => { const e = find(a, b); return e < 0 ? undefined : e; },
    other,
  };
}

export function components(graph) {
  const parent = new Int32Array(graph.n).map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (const e of graph.edges) { const a = find(e.a), b = find(e.b); if (a !== b) parent[a] = b; }
  const roots = new Set();
  for (let v = 0; v < graph.n; v++) if (graph.adj[v].length) roots.add(find(v));
  return { count: roots.size, find };
}

export function graphStats(graph, extra = {}) {
  const { n, edges, adj } = graph;
  let V = 0, odd = 0, maxDeg = 0, minDeg = Infinity, boundary = 0, nonManifold = 0, wire = 0;
  const hist = {};
  const oddVertices = [];
  for (let v = 0; v < n; v++) {
    const d = adj[v].length;
    if (!d) continue;
    V++;
    hist[d] = (hist[d] || 0) + 1;
    if (d % 2) { odd++; oddVertices.push(v); }
    maxDeg = Math.max(maxDeg, d);
    minDeg = Math.min(minDeg, d);
  }
  for (const e of edges) {
    if (e.nf === 0) wire++;
    else if (e.nf === 1) boundary++;
    else if (e.nf > 2) nonManifold++;
  }
  const comps = components(graph).count;
  const F = graph.faceCount;
  const E = edges.length;
  const chi = V - E + F;
  const closed = boundary === 0 && nonManifold === 0 && wire === 0 && F > 0;
  const orientable = extra.orientable !== false;
  const genus = closed && orientable && comps === 1 && (2 - chi) % 2 === 0 ? (2 - chi) / 2 : null;
  let total = 0;
  for (const l of graph.length) total += l;
  return {
    V, E, F, chi, genus, components: comps, odd, oddVertices, minDeg: V ? minDeg : 0, maxDeg, hist,
    boundaryEdges: boundary, nonManifoldEdges: nonManifold, wireEdges: wire, closed, orientable,
    eulerian: comps === 1 && odd === 0 && E > 0,
    totalLength: total, meanLength: E ? total / E : 0,
  };
}

// Slot lookup: position of edge e in rot[v], stored per edge end.
export function makePosOf(graph, rot) {
  const E = graph.edges.length;
  const posA = new Int32Array(E), posB = new Int32Array(E);
  for (let v = 0; v < rot.length; v++) {
    const r = rot[v];
    for (let i = 0; i < r.length; i++) { if (graph.edges[r[i]].a === v) posA[r[i]] = i; else posB[r[i]] = i; }
  }
  return (v, e) => (graph.edges[e].a === v ? posA[e] : posB[e]);
}

// Rotation system from oriented faces. For a face (..., p, v, q, ...) the face sits between
// edge v->q and edge v->p; going counter-clockwise around v we step from (v,q) to (v,p).
// Interior vertices give one cycle; boundary vertices give one chain, which we close up
// (the gap is the outside of the mesh). Any other pattern means the vertex is non-manifold.
export function rotationSystem(graph, faces) {
  const { n, adj, edges } = graph;
  const E = edges.length;
  // slot of edge e in adj[v]
  const slotA = new Int32Array(E), slotB = new Int32Array(E);
  for (let v = 0; v < n; v++) adj[v].forEach((e, i) => { if (edges[e].a === v) slotA[e] = i; else slotB[e] = i; });
  const slot = (v, e) => (edges[e].a === v ? slotA[e] : slotB[e]);
  const off = new Int32Array(n + 1);
  for (let v = 0; v < n; v++) off[v + 1] = off[v] + adj[v].length;
  const next = new Int32Array(off[n]).fill(-1);
  const hasPrev = new Uint8Array(off[n]);
  let conflict = false;
  for (const f of faces) {
    const L = f.length;
    for (let i = 0; i < L; i++) {
      const p = f[(i - 1 + L) % L], v = f[i], q = f[(i + 1) % L];
      const so = slot(v, graph.edgeId(v, q)), si = slot(v, graph.edgeId(v, p));
      const k = off[v] + so;
      if (next[k] !== -1) conflict = true;
      next[k] = si;
      hasPrev[off[v] + si] = 1;
    }
  }
  const rot = new Array(n);
  const bad = [];
  for (let v = 0; v < n; v++) {
    const d = adj[v].length, o = off[v];
    if (!d) { rot[v] = []; continue; }
    let defined = 0;
    for (let i = 0; i < d; i++) if (next[o + i] !== -1) defined++;
    let start = -1;
    if (defined === d) start = 0;
    else if (defined === d - 1) {
      let heads = 0;
      for (let i = 0; i < d; i++) if (next[o + i] !== -1 && !hasPrev[o + i]) { start = i; heads++; }
      if (heads !== 1) start = -1;
    }
    let order = null;
    if (start >= 0) {
      const seen = new Uint8Array(d);
      const ord = [];
      let s = start;
      while (s !== -1 && !seen[s] && ord.length < d) { seen[s] = 1; ord.push(adj[v][s]); s = next[o + s]; }
      const closedOk = defined === d ? s === start : s === -1;
      if (ord.length === d && closedOk) order = ord;
    }
    if (!order) { bad.push(v); order = adj[v].slice(); }
    rot[v] = order;
  }
  return { ok: !conflict && bad.length === 0 && faces.length > 0, rot, posOf: makePosOf(graph, rot), badVertices: bad, conflict };
}

// Rotation for a straight-line drawing in the plane (used by the 2D diagrams).
export function planarRotation(graph, positions) {
  const rot = new Array(graph.n);
  for (let v = 0; v < graph.n; v++) {
    const pv = positions[v];
    rot[v] = graph.adj[v].slice().sort((e1, e2) => {
      const a = positions[graph.other(e1, v)], b = positions[graph.other(e2, v)];
      return Math.atan2(a[1] - pv[1], a[0] - pv[0]) - Math.atan2(b[1] - pv[1], b[0] - pv[0]);
    });
  }
  return { ok: true, rot, posOf: makePosOf(graph, rot), badVertices: [], conflict: false };
}

// Vertex normals from face windings (Newell), falling back to the direction from the centroid.
export function vertexNormals(positions, faces) {
  const N = new Float64Array(positions.length * 3);
  for (const f of faces) {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < f.length; i++) {
      const a = positions[f[i]], b = positions[f[(i + 1) % f.length]];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    for (const i of f) { N[i * 3] += nx; N[i * 3 + 1] += ny; N[i * 3 + 2] += nz; }
  }
  const c = [0, 0, 0];
  for (const p of positions) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
  const m = positions.length || 1;
  c[0] /= m; c[1] /= m; c[2] /= m;
  return positions.map((p, i) => {
    let nv = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
    let l = Math.hypot(nv[0], nv[1], nv[2]);
    if (l < 1e-12) {
      nv = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      l = Math.hypot(nv[0], nv[1], nv[2]);
      if (l < 1e-12) return [0, 0, 1];
    }
    return [nv[0] / l, nv[1] / l, nv[2] / l];
  });
}
