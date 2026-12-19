// Making a mesh Eulerian by doubling as little edge length as possible (the Chinese postman
// step). Odd-degree vertices are paired by a minimum-weight perfect matching on shortest-path
// lengths, and every edge on a matched path is doubled. This is what DNAforge does before its
// A-trail search (makeEulerian in its graph model). Pure functions, no DOM.
import { makePosOf } from './graph.js';

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) {
    const k = this.k, v = this.v;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v;
    const top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0;
      const n = k.length;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
  get size() { return this.k.length; }
}

// Single-source shortest paths over edge lengths. Returns distances and the edge used to reach each vertex.
export function dijkstra(graph, src, length = graph.length) {
  const { n, adj, other } = graph;
  const dist = new Float64Array(n).fill(Infinity);
  const via = new Int32Array(n).fill(-1);
  dist[src] = 0;
  const h = new Heap();
  h.push(0, src);
  while (h.size) {
    const d0 = h.k[0];
    const v = h.pop();
    if (d0 > dist[v]) continue;
    for (const e of adj[v]) {
      const w = other(e, v), d = d0 + length[e];
      if (d < dist[w]) { dist[w] = d; via[w] = e; h.push(d, w); }
    }
  }
  return { dist, via };
}

// Minimum-weight perfect matching on a complete graph given by a k x k cost matrix.
// Exact by dynamic programming over subsets up to `exactLimit` vertices; above that, greedy
// pairing improved by 2-opt swaps (not guaranteed optimal, and labelled as such).
export function minMatching(k, cost, { exactLimit = 20, timeLimit = 400, now = () => Date.now() } = {}) {
  if (k === 0) return { pairs: [], exact: true };
  if (k <= exactLimit) {
    const full = (1 << k) - 1;
    const dp = new Float64Array(1 << k).fill(Infinity);
    const pick = new Int8Array(1 << k);
    dp[full] = 0;
    for (let mask = full - 1; mask >= 0; mask--) {
      // lowest unmatched vertex
      let i = 0;
      while (mask & (1 << i)) i++;
      if (i >= k) continue;
      let best = Infinity, bj = -1;
      for (let j = i + 1; j < k; j++) {
        if (mask & (1 << j)) continue;
        const nm = mask | (1 << i) | (1 << j);
        const c = cost[i * k + j] + dp[nm];
        if (c < best) { best = c; bj = j; }
      }
      dp[mask] = best;
      pick[mask] = bj;
    }
    const pairs = [];
    let mask = 0;
    while (mask !== full) {
      let i = 0;
      while (mask & (1 << i)) i++;
      const j = pick[mask];
      pairs.push([i, j]);
      mask |= (1 << i) | (1 << j);
    }
    return { pairs, exact: true };
  }
  // greedy
  const list = [];
  for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) list.push([cost[i * k + j], i, j]);
  list.sort((a, b) => a[0] - b[0]);
  const used = new Uint8Array(k);
  const pairs = [];
  for (const [, i, j] of list) if (!used[i] && !used[j]) { used[i] = used[j] = 1; pairs.push([i, j]); }
  // 2-opt improvement
  const t0 = now();
  const c = (a, b) => cost[a * k + b];
  let improved = true;
  while (improved && now() - t0 < timeLimit) {
    improved = false;
    for (let x = 0; x < pairs.length; x++) for (let y = x + 1; y < pairs.length; y++) {
      const [a, b] = pairs[x], [p, q] = pairs[y];
      const cur = c(a, b) + c(p, q);
      const alt1 = c(a, p) + c(b, q), alt2 = c(a, q) + c(b, p);
      if (alt1 < cur - 1e-12 && alt1 <= alt2) { pairs[x] = [a, p]; pairs[y] = [b, q]; improved = true; }
      else if (alt2 < cur - 1e-12) { pairs[x] = [a, q]; pairs[y] = [b, p]; improved = true; }
    }
  }
  return { pairs, exact: false };
}

// Which edges to double so that every vertex has even degree.
export function eulerize(graph, stats, opts = {}) {
  const E = graph.edges.length;
  const dup = new Uint8Array(E);
  const odd = stats.oddVertices;
  const k = odd.length;
  if (!k) return { dup, doubled: 0, extraLength: 0, exact: true, oddCount: 0 };
  if (k > (opts.maxOdd ?? 3000)) return null;
  // seed > 0: tiny random perturbation of edge lengths, to break ties differently (as DNAforge
  // does when its first matching gives no A-trail)
  let len = graph.length;
  if (opts.seed) {
    let a = opts.seed * 2654435761 >>> 0;
    const rand = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    len = graph.length.map((l) => l * (1 + 1e-3 * rand()));
  }
  const cost = new Float64Array(k * k);
  const runs = [];
  for (let i = 0; i < k; i++) {
    const r = dijkstra(graph, odd[i], len);
    runs.push(k <= 400 ? r : null);
    for (let j = 0; j < k; j++) cost[i * k + j] = r.dist[odd[j]];
  }
  if (cost.some((x) => !Number.isFinite(x))) return null; // disconnected
  const { pairs, exact } = minMatching(k, cost, opts);
  const uses = new Uint8Array(E);
  for (const [i, j] of pairs) {
    const r = runs[i] || dijkstra(graph, odd[i], len);
    let v = odd[j];
    while (v !== odd[i]) { const e = r.via[v]; uses[e] ^= 1; v = graph.other(e, v); }
  }
  let doubled = 0, extra = 0;
  for (let e = 0; e < E; e++) if (uses[e]) { dup[e] = 1; doubled++; extra += graph.length[e]; }
  return { dup, doubled, extraLength: extra, exact, oddCount: k, matchingCost: pairs.reduce((s, [i, j]) => s + cost[i * k + j], 0) };
}

// A multigraph where each doubled edge has a parallel copy. In the rotation at its first
// endpoint the copy sits just after the original; at the other endpoint just before, so the
// two copies bound a thin face and the embedding stays consistent.
export function expandGraph(graph, rotInfo, dup) {
  const E = graph.edges.length;
  const edges = graph.edges.map((e) => ({ a: e.a, b: e.b, nf: e.nf }));
  const origOf = Array.from({ length: E }, (_, i) => i);
  const isCopy = new Array(E).fill(0);
  const copyOf = new Int32Array(E).fill(-1);
  for (let e = 0; e < E; e++) if (dup[e]) {
    copyOf[e] = edges.length;
    edges.push({ a: graph.edges[e].a, b: graph.edges[e].b, nf: 0 });
    origOf.push(e);
    isCopy.push(1);
  }
  const length = new Float64Array(edges.length);
  for (let i = 0; i < edges.length; i++) length[i] = graph.length[origOf[i]];
  const adj = Array.from({ length: graph.n }, () => []);
  edges.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i); });
  const g2 = {
    n: graph.n, edges, adj, length, faceCount: graph.faceCount,
    other: (e, v) => (edges[e].a === v ? edges[e].b : edges[e].a),
    edgeId: () => undefined,
  };
  let rot2 = null;
  if (rotInfo && rotInfo.ok) {
    const rot = rotInfo.rot.map((r, v) => {
      const out = [];
      for (const e of r) {
        const c = copyOf[e];
        if (c < 0) out.push(e);
        else if (graph.edges[e].a === v) out.push(e, c);
        else out.push(c, e);
      }
      return out;
    });
    rot2 = { ok: true, rot, posOf: makePosOf(g2, rot), badVertices: [], conflict: false };
  }
  return { graph: g2, rotInfo: rot2, origOf, isCopy };
}
