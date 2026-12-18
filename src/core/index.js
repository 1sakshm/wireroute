import { cleanMesh, orientFaces } from './mesh.js';
import { buildGraph, graphStats, rotationSystem, vertexNormals } from './graph.js';
import { eulerCircuit, findATrail, cornerCycles, spanningTreeRoute, routeMetrics } from './routes.js';
import { verifyRoute } from './verify.js';

export * from './mesh.js';
export * from './graph.js';
export * from './routes.js';
export * from './verify.js';
export * from './shapes.js';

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
  euler: 'Euler circuit',
  spanning: 'Spanning tree',
  cycles: 'Unmerged cycles',
};

export function route(prep, method = 'auto', opts = {}) {
  const { graph, stats, rotInfo } = prep;
  const t0 = clock();
  let used = method;
  let res;
  const notes = [];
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
    } else {
      res = spanningTreeRoute(graph, stats, rotInfo, opts);
      used = 'spanning';
      if (stats.components !== 1) notes.push('The mesh is in several pieces.');
      else notes.push(`${stats.odd} of ${stats.V} vertices have odd degree, so no path can use every edge exactly once (Euler, 1736). WireRoute routes around a spanning tree instead, covering every edge exactly twice.`);
    }
  } else if (method === 'atrail') res = findATrail(graph, stats, rotInfo, { timeLimit: opts.timeLimit ?? 2500, now: clock });
  else if (method === 'euler') res = eulerCircuit(graph, stats);
  else if (method === 'spanning') res = spanningTreeRoute(graph, stats, rotInfo, opts);
  else if (method === 'cycles') res = cornerCycles(graph, stats, rotInfo);
  else throw new Error('Unknown method ' + method);
  const timeMs = clock() - t0;
  if (method !== 'auto' && res.ok) {
    if (used === 'atrail') notes.push(`Merged ${res.startCircuits} corner-turn circuits into one strand in ${res.flips} flip${res.flips === 1 ? '' : 's'}${res.kicks ? ` and ${res.kicks} random restarts` : ''}.`);
    if (used === 'cycles') notes.push(`One fixed choice of corner turns splits the edges into ${res.circuits.length} closed strand${res.circuits.length === 1 ? '' : 's'}. The A-trail search starts here and merges them.`);
    if (used === 'spanning') notes.push(`Each of the ${stats.V - 1} tree edges is run along twice, once in each direction. Each of the other ${stats.E - stats.V + 1} edges is reached from both ends, and the two halves meet in the middle.`);
    if (used === 'euler') notes.push('Hierholzer\'s algorithm: walk until stuck, then splice in loops from vertices that still have unused edges. It does not care how the path turns at corners.');
  }
  if (!res.ok) return { ok: false, method, used, reason: res.reason, history: res.history, timeMs, circuits: res.bestCircuits || null };
  const metrics = routeMetrics(graph, rotInfo, res.circuits);
  const verify = verifyRoute(graph, rotInfo, res.circuits, used);
  return { ok: true, method, used, circuits: res.circuits, metrics, verify, timeMs, notes, history: res.history || null, inTree: res.inTree || null, embedded: res.embedded ?? rotInfo.ok };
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
