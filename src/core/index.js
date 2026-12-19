import { cleanMesh, orientFaces } from './mesh.js';
import { buildGraph, graphStats, rotationSystem, vertexNormals } from './graph.js';
import { eulerCircuit, findATrail, cornerCycles, spanningTreeRoute, routeMetrics } from './routes.js';
import { verifyRoute } from './verify.js';
import { eulerize, expandGraph } from './eulerize.js';

export * from './mesh.js';
export * from './graph.js';
export * from './routes.js';
export * from './verify.js';
export * from './shapes.js';
export * from './eulerize.js';
export * from './dna.js';

const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export const MAX_EDGES = 1000000;

// Raw mesh -> everything the routers need.
export function prepare(raw) {
  const t0 = clock();
  const clean = cleanMesh(raw);
  const graph = buildGraph(clean.positions, clean.faces, clean.lines);
  const oriented = orientFaces(clean.positions, clean.faces, graph);
  if (graph.edges.length > MAX_EDGES) throw new Error(`This mesh has ${graph.edges.length.toLocaleString()} edges. WireRoute runs in your browser, so the limit is ${MAX_EDGES.toLocaleString()}.`);
  if (!graph.edges.length) throw new Error('The mesh has no edges (no faces or lines).');
  const stats = graphStats(graph, { orientable: oriented.orientable });
  const rotInfo = rotationSystem(graph, oriented.faces);
  const normals = vertexNormals(clean.positions, oriented.faces);
  stats.embedded = rotInfo.ok;
  stats.flippedFaces = oriented.flipped;
  stats.report = clean.report;
  return { positions: clean.positions, faces: oriented.faces, lines: clean.lines, graph, stats, rotInfo, normals, prepMs: clock() - t0 };
}

export const METHODS = {
  auto: 'Auto',
  atrail: 'A-trail',
  eulerized: 'A-trail + doubled edges',
  euler: 'Euler circuit',
  spanning: 'Spanning tree',
  cycles: 'Unmerged cycles',
};

// A-trail (or Euler circuit) after doubling a minimum-length set of edges so every degree is even.
// Steps refer to original edge ids; `off` says which side of a doubled edge each pass runs on.
function eulerizedRoute(prep, opts) {
  const { graph, stats, rotInfo } = prep;
  if (stats.components !== 1) return { ok: false, reason: 'The mesh is in more than one piece, so one strand cannot reach every edge.' };
  const xStats = { ...stats, odd: 0, oddVertices: [], eulerian: true };
  const budget = opts.timeLimit ?? 2000, tries = rotInfo.ok && stats.odd ? 4 : 1;
  let eu = null, X = null, res = null, kind = 'atrail';
  // like DNAforge: if one matching gives no A-trail, retry with differently broken ties
  for (let seed = 0; seed < tries; seed++) {
    eu = eulerize(graph, stats, { now: clock, seed });
    if (!eu) return { ok: false, reason: 'Too many odd-degree vertices to pair up in the browser.' };
    X = expandGraph(graph, rotInfo, eu.dup);
    if (!X.rotInfo) break;
    res = findATrail(X.graph, xStats, X.rotInfo, { timeLimit: budget / tries, now: clock });
    if (res.ok) break;
  }
  if (!res || !res.ok) {
    if (X.rotInfo && opts.requireATrail) return { ok: false, reason: (res && res.reason) || 'No A-trail found.' };
    res = eulerCircuit(X.graph, xStats);
    kind = 'euler';
  }
  if (!res.ok) return res;
  const verify = verifyRoute(X.graph, X.rotInfo, res.circuits, kind);
  const metrics = routeMetrics(X.graph, X.rotInfo, res.circuits);
  const circuits = res.circuits.map((steps) => steps.map((s) => {
    const e = X.origOf[s.e];
    let off = 0;
    if (eu.dup[e]) off = (X.isCopy[s.e] ? -1 : 1) * (s.from === graph.edges[e].a ? 1 : -1);
    return { type: 'edge', e, from: s.from, to: s.to, off };
  }));
  // check against the original mesh too: doubled edges twice, all others once
  const cnt = new Int32Array(graph.edges.length);
  for (const st of circuits) for (const s of st) cnt[s.e]++;
  let cover = true;
  for (let e = 0; e < cnt.length; e++) if (cnt[e] !== (eu.dup[e] ? 2 : 1)) cover = false;
  verify.checks.push({ label: 'On the original mesh: doubled edges used twice, every other edge once', pass: cover, detail: `${eu.doubled} of ${graph.edges.length} edges doubled` });
  verify.ok = verify.ok && cover;
  return { ok: true, circuits, verify, metrics, kind, eu, history: res.history, flips: res.flips, startCircuits: res.startCircuits };
}

export function route(prep, method = 'auto', opts = {}) {
  const { graph, stats, rotInfo } = prep;
  const t0 = clock();
  let used = method;
  let res;
  const notes = [];
  const eulerizedNotes = (r) => {
    const pct = ((r.eu.extraLength / stats.totalLength) * 100).toFixed(0);
    notes.push(`${stats.odd} vertices have odd degree. WireRoute paired them up along shortest paths (a ${r.eu.exact ? 'minimum' : 'near-minimum, greedy plus 2-opt,'} matching) and doubled the ${r.eu.doubled} edges on those paths, adding ${pct}% to the strand. DNAforge does the same before its A-trail search.`);
    notes.push(r.kind === 'atrail'
      ? `Then it found an A-trail on the doubled mesh, so the strand never crosses itself: ${r.metrics.traversals} edge passes instead of ${2 * stats.E} for a spanning tree.`
      : `No corner order is known for this mesh, so it used an Euler circuit on the doubled mesh: ${r.metrics.traversals} edge passes instead of ${2 * stats.E}. Crossings at corners are not controlled.`);
  };
  if (method === 'auto') {
    if (stats.eulerian && rotInfo.ok) {
      res = findATrail(graph, stats, rotInfo, { timeLimit: opts.timeLimit ?? 1500, now: clock });
      used = 'atrail';
      notes.push(`All ${stats.V} vertices have even degree, so a closed path through every edge exists. WireRoute looked for one that never crosses itself at a corner (an A-trail).`);
      if (!res.ok) {
        notes.push(res.reason + ' Falling back to a spanning-tree route, which always exists.');
        res = spanningTreeRoute(graph, stats, rotInfo, opts);
        used = 'spanning';
      } else {
        notes.push(`Started from ${res.startCircuits} separate corner-turn circuits and merged them into one in ${res.flips} flip${res.flips === 1 ? '' : 's'}.`);
      }
    } else if (stats.eulerian) {
      res = eulerCircuit(graph, stats);
      used = 'euler';
      notes.push('Every vertex has even degree, so an Euler circuit exists. Corner order is unknown for this mesh, so crossings at corners are not controlled.');
    } else if (stats.components === 1 && rotInfo.ok) {
      res = eulerizedRoute(prep, { ...opts, requireATrail: true, timeLimit: opts.timeLimit ?? 1500 });
      used = 'eulerized';
      if (res.ok) eulerizedNotes(res);
      else {
        notes.push(`${stats.odd} vertices have odd degree. Doubling edges did not lead to an A-trail (${res.reason}), so WireRoute routes around a spanning tree, covering every edge twice.`);
        res = spanningTreeRoute(graph, stats, rotInfo, opts);
        used = 'spanning';
      }
    } else {
      res = spanningTreeRoute(graph, stats, rotInfo, opts);
      used = 'spanning';
      if (stats.components !== 1) notes.push('The mesh is in several pieces.');
      else notes.push(`${stats.odd} of ${stats.V} vertices have odd degree, so no path can use every edge exactly once (Euler, 1736). Corner order is unknown for this mesh, so WireRoute routes around a spanning tree, covering every edge exactly twice.`);
    }
  } else if (method === 'atrail') res = findATrail(graph, stats, rotInfo, { timeLimit: opts.timeLimit ?? 2500, now: clock });
  else if (method === 'eulerized') res = eulerizedRoute(prep, opts);
  else if (method === 'euler') res = eulerCircuit(graph, stats);
  else if (method === 'spanning') res = spanningTreeRoute(graph, stats, rotInfo, opts);
  else if (method === 'cycles') res = cornerCycles(graph, stats, rotInfo);
  else throw new Error('Unknown method ' + method);
  const timeMs = clock() - t0;
  if (method !== 'auto' && res.ok) {
    if (used === 'atrail') notes.push(`Merged ${res.startCircuits} corner-turn circuits into one strand in ${res.flips} flip${res.flips === 1 ? '' : 's'}${res.kicks ? ` and ${res.kicks} random restarts` : ''}.`);
    if (used === 'eulerized') eulerizedNotes(res);
    if (used === 'cycles') notes.push(`One fixed choice of corner turns splits the edges into ${res.circuits.length} closed strand${res.circuits.length === 1 ? '' : 's'}. The A-trail search starts here and merges them.`);
    if (used === 'spanning') notes.push(`Each of the ${stats.V - 1} tree edges is run along twice, once in each direction. Each of the other ${stats.E - stats.V + 1} edges is reached from both ends, and the two halves meet in the middle.`);
    if (used === 'euler') notes.push('Hierholzer\'s algorithm: walk until stuck, then splice in loops from vertices that still have unused edges. It does not care how the path turns at corners.');
  }
  if (!res.ok) return { ok: false, method, used, reason: res.reason, history: res.history, timeMs, circuits: res.bestCircuits || null };
  const metrics = res.metrics || routeMetrics(graph, rotInfo, res.circuits);
  const verify = res.verify || verifyRoute(graph, rotInfo, res.circuits, used);
  const extra = res.eu ? { doubled: res.eu.doubled, exactMatching: res.eu.exact, innerMethod: res.kind, doubledEdges: res.eu.dup } : {};
  return { ok: true, method, used, circuits: res.circuits, metrics, verify, timeMs, notes, history: res.history || null, inTree: res.inTree || null, embedded: res.embedded ?? rotInfo.ok, ...extra };
}

// Compact export of a finished route.
export function routeJSON(prep, result, meta = {}) {
  return {
    generator: 'WireRoute',
    version: 1,
    mesh: { name: meta.name || 'mesh', vertices: prep.positions.length, edges: prep.stats.E, faces: prep.stats.F, genus: prep.stats.genus, oddVertices: prep.stats.odd },
    method: result.used,
    verified: result.verify.ok,
    checks: result.verify.checks,
    metrics: result.metrics,
    positions: prep.positions,
    edges: prep.graph.edges.map((e) => [e.a, e.b]),
    strands: result.circuits.map((steps) => steps.map((s) => (s.type === 'stub' ? { stub: s.e, at: s.from } : { edge: s.e, from: s.from, to: s.to }))),
  };
}
