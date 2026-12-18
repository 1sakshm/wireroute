// Routing algorithms. A route is a list of circuits; a circuit is a closed list of steps.
// Step types:
//   { type: 'edge', e, from, to }  the strand runs along edge e from vertex `from` to `to`
//   { type: 'stub', e, from, to }  the strand runs from `from` halfway along edge e and turns back
//                                  (spanning-tree routing: a non-tree edge is covered by two stubs,
//                                  one from each end, which meet in the middle)

// ---------- Euler circuit (Hierholzer) ----------
export function eulerCircuit(graph, stats, start) {
  if (!stats.eulerian) {
    return { ok: false, reason: stats.components !== 1 ? 'The mesh is in more than one piece.' : `${stats.odd} vertices have odd degree, so no closed path can use every edge exactly once.` };
  }
  const { adj, edges, other } = graph;
  if (start === undefined) start = adj.findIndex((l) => l.length > 0);
  const used = new Uint8Array(edges.length);
  const ptr = new Int32Array(graph.n);
  const stackV = [start], stackE = [-1];
  const outV = [], outE = [];
  while (stackV.length) {
    const v = stackV[stackV.length - 1];
    const list = adj[v];
    while (ptr[v] < list.length && used[list[ptr[v]]]) ptr[v]++;
    if (ptr[v] === list.length) {
      outV.push(stackV.pop());
      outE.push(stackE.pop());
    } else {
      const e = list[ptr[v]++];
      used[e] = 1;
      stackV.push(other(e, v));
      stackE.push(e);
    }
  }
  // popped order: outE[k] joins outV[k] and outV[k+1]
  const steps = [];
  for (let k = 0; k + 1 < outV.length; k++) steps.push({ type: 'edge', e: outE[k], from: outV[k], to: outV[k + 1] });
  return { ok: true, circuits: [steps] };
}

// ---------- Corner-turn ("A-trail") machinery ----------
// At an even-degree vertex with rotation r[0..d-1], an A-transition pairs each edge with a
// rotation neighbour. There are exactly two ways: phase 0 pairs (0,1),(2,3),... and phase 1
// pairs (1,2),(3,4),...,(d-1,0). Choosing a phase per vertex splits the edges into closed
// circuits that never cross at a corner. An A-trail is a choice that gives one circuit.
function partnerFn(rotInfo, phase) {
  const { rot, posOf } = rotInfo;
  return (v, e) => {
    const r = rot[v];
    const d = r.length;
    if (d === 2) return r[0] === e ? r[1] : r[0];
    const p = posOf(v, e);
    return ((p - phase[v]) % 2 + 2) % 2 === 0 ? r[(p + 1) % d] : r[(p - 1 + d) % d];
  };
}

function countCircuits(graph, partner, comp) {
  const { edges, other } = graph;
  comp.fill(-1);
  let c = 0;
  for (let e0 = 0; e0 < edges.length; e0++) {
    if (comp[e0] >= 0) continue;
    const v0 = edges[e0].a;
    let v = v0, e = e0;
    do {
      comp[e] = c;
      const w = other(e, v);
      e = partner(w, e);
      v = w;
    } while (!(e === e0 && v === v0));
    c++;
  }
  return c;
}

function traceCircuits(graph, partner) {
  const { edges, other } = graph;
  const seen = new Uint8Array(edges.length);
  const circuits = [];
  for (let e0 = 0; e0 < edges.length; e0++) {
    if (seen[e0]) continue;
    const v0 = edges[e0].a;
    let v = v0, e = e0;
    const steps = [];
    do {
      seen[e] = 1;
      const w = other(e, v);
      steps.push({ type: 'edge', e, from: v, to: w });
      e = partner(w, e);
      v = w;
    } while (!(e === e0 && v === v0));
    circuits.push(steps);
  }
  return circuits;
}

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The circuits you get from one fixed choice of corner turns, before any merging.
export function cornerCycles(graph, stats, rotInfo) {
  const why = aTrailBlocker(stats, rotInfo);
  if (why) return { ok: false, reason: why };
  const phase = new Uint8Array(graph.n);
  return { ok: true, circuits: traceCircuits(graph, partnerFn(rotInfo, phase)) };
}

function aTrailBlocker(stats, rotInfo) {
  if (!rotInfo || !rotInfo.ok) return 'Corner order is unknown: the mesh needs faces and must be manifold (each edge shared by at most two faces).';
  if (stats.components !== 1) return 'The mesh is in more than one piece.';
  if (stats.odd) return `${stats.odd} vertices have odd degree. Corner-turn routes need every degree to be even.`;
  return null;
}

// Local search for an A-trail: start from one phase choice, then flip vertices whose
// transitions belong to different circuits. At a degree-4 vertex such a flip always merges
// the two circuits into one; at higher degree we test the flip and keep it if the circuit
// count drops. When stuck, random flips get us out. Deciding whether an A-trail exists is
// NP-complete in general, so the search has a time budget.
export function findATrail(graph, stats, rotInfo, { timeLimit = 2000, seed = 7, now = () => performance.now() } = {}) {
  const why = aTrailBlocker(stats, rotInfo);
  if (why) return { ok: false, reason: why };
  const { n, edges } = graph;
  const { rot } = rotInfo;
  const rand = mulberry32(seed);
  const phase = new Uint8Array(n);
  const partner = partnerFn(rotInfo, phase);
  const comp = new Int32Array(edges.length);
  let count = countCircuits(graph, partner, comp);
  const history = [count];
  const flippable = [];
  for (let v = 0; v < n; v++) if (rot[v].length >= 4) flippable.push(v);
  const t0 = now();
  let flips = 0, kicks = 0;
  let best = count, bestPhase = phase.slice();
  let T = 0.6;
  const cand = [];
  while (count > 1 && now() - t0 < timeLimit) {
    // vertices where two different circuits meet: only these can merge circuits
    cand.length = 0;
    for (const v of flippable) {
      const r = rot[v], c0 = comp[r[0]];
      for (let i = 1; i < r.length; i++) if (comp[r[i]] !== c0) { cand.push(v); break; }
    }
    if (!cand.length) break;
    // first try a greedy pass (always succeeds at degree-4 vertices)
    let improved = false;
    for (let tries = 0; tries < Math.min(cand.length, 24); tries++) {
      const v = cand[Math.floor(rand() * cand.length)];
      phase[v] ^= 1;
      const c = countCircuits(graph, partner, comp);
      if (c < count) { count = c; improved = true; flips++; break; }
      // annealing: sometimes keep a sideways or slightly worse move to escape local minima
      if (c === count ? rand() < 0.5 : rand() < Math.exp(-(c - count) / T)) { count = c; kicks++; break; }
      phase[v] ^= 1;
      countCircuits(graph, partner, comp);
    }
    if (improved) history.push(count);
    else T = Math.max(0.15, T * 0.999);
    if (count < best) { best = count; bestPhase = phase.slice(); }
    if (history.length > 4000) history.splice(1, history.length - 4000);
  }
  if (count < best) { best = count; bestPhase = phase.slice(); }
  if (best > 1) {
    phase.set(bestPhase);
    return { ok: false, reason: `No A-trail found within ${timeLimit} ms (best: ${best} separate circuits). A-trails don't always exist, and finding one is NP-complete in general.`, history, flips, kicks, bestCircuits: traceCircuits(graph, partner) };
  }
  phase.set(bestPhase);
  return { ok: true, circuits: traceCircuits(graph, partner), history, flips, kicks, startCircuits: history[0] };
}

// ---------- Spanning-tree routing (every edge covered twice) ----------
export function spanningTree(graph, rotInfo, kind = 'bfs', root) {
  const { n, edges, adj, other, length } = graph;
  const order = (v) => (rotInfo && rotInfo.rot ? rotInfo.rot[v] : adj[v]);
  if (root === undefined) root = adj.findIndex((l) => l.length > 0);
  const inTree = new Uint8Array(edges.length);
  if (kind === 'kruskal') {
    const parent = new Int32Array(n).map((_, i) => i);
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const ids = edges.map((_, i) => i).sort((x, y) => length[x] - length[y] || x - y);
    for (const e of ids) { const a = find(edges[e].a), b = find(edges[e].b); if (a !== b) { parent[a] = b; inTree[e] = 1; } }
  } else {
    const seen = new Uint8Array(n);
    seen[root] = 1;
    if (kind === 'dfs') {
      const stack = [[root, 0]];
      while (stack.length) {
        const top = stack[stack.length - 1];
        const [v, i] = top;
        const list = order(v);
        if (i >= list.length) { stack.pop(); continue; }
        top[1]++;
        const e = list[i], w = other(e, v);
        if (!seen[w]) { seen[w] = 1; inTree[e] = 1; stack.push([w, 0]); }
      }
    } else {
      const queue = [root];
      for (let h = 0; h < queue.length; h++) {
        const v = queue[h];
        for (const e of order(v)) { const w = other(e, v); if (!seen[w]) { seen[w] = 1; inTree[e] = 1; queue.push(w); } }
      }
    }
  }
  return { inTree, root };
}

export function spanningTreeRoute(graph, stats, rotInfo, { tree = 'bfs' } = {}) {
  if (stats.components !== 1) return { ok: false, reason: 'The mesh is in more than one piece, so one strand cannot reach every edge.' };
  if (!stats.E) return { ok: false, reason: 'The mesh has no edges.' };
  const useRot = rotInfo && rotInfo.ok;
  const { inTree, root } = spanningTree(graph, useRot ? rotInfo : null, tree);
  const { adj, other } = graph;
  const order = useRot ? rotInfo.rot : adj;
  const posOf = useRot
    ? (v, e) => rotInfo.posOf(v, e)
    : (v, e) => adj[v].indexOf(e);
  const i0 = order[root].findIndex((e) => inTree[e]);
  const steps = [];
  let v = root, i = i0;
  const limit = 4 * graph.edges.length + 8;
  do {
    const e = order[v][i];
    const w = other(e, v);
    if (inTree[e]) {
      steps.push({ type: 'edge', e, from: v, to: w });
      i = (posOf(w, e) + 1) % order[w].length;
      v = w;
    } else {
      steps.push({ type: 'stub', e, from: v, to: w });
      i = (i + 1) % order[v].length;
    }
    if (steps.length > limit) return { ok: false, reason: 'Internal error: tree walk did not close.' };
  } while (!(v === root && i === i0));
  return { ok: true, circuits: [steps], inTree, embedded: useRot };
}

// ---------- Measurements ----------
export function routeMetrics(graph, rotInfo, circuits) {
  let traversals = 0, length = 0, stubs = 0, nonAdjacentTurns = 0, turns = 0;
  const adjacent = (v, e1, e2) => {
    if (!rotInfo || !rotInfo.ok) return null;
    const d = rotInfo.rot[v].length;
    const p = rotInfo.posOf(v, e1), q = rotInfo.posOf(v, e2);
    const diff = (p - q + d) % d;
    return diff === 1 || diff === d - 1 || d <= 2;
  };
  for (const steps of circuits) {
    for (let k = 0; k < steps.length; k++) {
      const s = steps[k];
      traversals++;
      length += graph.length[s.e];
      if (s.type === 'stub') stubs++;
      const t = steps[(k + 1) % steps.length];
      if (s.type === 'edge' && t.type === 'edge' && s.e !== t.e) {
        turns++;
        const a = adjacent(s.to, s.e, t.e);
        if (a === false) nonAdjacentTurns++;
      }
    }
  }
  return { traversals, length, stubs, strands: circuits.length, turns, nonAdjacentTurns: rotInfo && rotInfo.ok ? nonAdjacentTurns : null };
}

// Circuits for an explicit per-vertex phase choice (used by the diagrams).
export function cyclesForPhase(graph, rotInfo, phase) {
  return traceCircuits(graph, partnerFn(rotInfo, phase));
}
