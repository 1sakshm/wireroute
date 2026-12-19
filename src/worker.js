import { prepare, route, shapeById, SHAPES, parseMeshFile, parseOBJ, edgeGeometry, edgeMultiplicity, dnaPlan, DNA } from './core/index.js';
import { packCircuits } from './geometry.js';
import { DNAFORGE_EXAMPLES } from './examples.js';

let cache = { key: null, prep: null, geom: null, routes: new Map() };

const keyOf = (msg) => (msg.shapeId ? 'shape:' + msg.shapeId : msg.exampleId ? 'example:' + msg.exampleId : 'file:' + msg.fileKey);

const fetchExample = async (id) => {
  const r = await fetch(new URL(`/examples/dnaforge/${id}.obj`, self.location.origin));
  if (!r.ok) throw new Error(`Could not load the ${id} example (${r.status}).`);
  return parseOBJ(await r.text());
};

async function getPrep(msg) {
  const key = keyOf(msg);
  if (cache.key === key && !msg.fileBuf) return cache.prep;
  let raw;
  if (msg.shapeId) raw = { ...shapeById(msg.shapeId).make(), lines: [] };
  else if (msg.exampleId) raw = await fetchExample(msg.exampleId);
  else if (msg.fileBuf) raw = parseMeshFile(msg.fileName, msg.fileName.toLowerCase().endsWith('.ply') ? msg.fileBuf : new TextDecoder().decode(msg.fileBuf));
  else throw new Error('Please upload the file again.');
  const prep = prepare(raw);
  cache = { key, prep, geom: null, routes: new Map() };
  return prep;
}

const geomOf = () => (cache.geom ||= edgeGeometry(cache.prep.positions, cache.prep.graph));

const meshPayload = (prep) => ({
  positions: prep.positions,
  faces: prep.faces,
  edges: prep.graph.edges.map((e) => [e.a, e.b]),
  normals: prep.normals,
  stats: prep.stats,
  prepMs: prep.prepMs,
});

const median = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
const defaultScale = (stats) => (42 * DNA.rise) / stats.meanLength; // average edge about 42 bp

// Compare methods under the DNA rules, on the cached mesh.
function compareMethods(prep, params, cur) {
  const { stats } = prep;
  const rows = [];
  const methods = ['atrail', 'eulerized', 'spanning'];
  for (const m of methods) {
    if (m === 'atrail' && (stats.odd || !stats.embedded)) { rows.push({ method: m, ok: false, reason: stats.odd ? 'odd corners' : 'no corner order' }); continue; }
    if (stats.E > 60000 && m !== cur) { rows.push({ method: m, ok: false, reason: 'skipped (large mesh)' }); continue; }
    let r = cache.routes.get(m);
    if (!r) { r = route(prep, m, { timeLimit: 800 }); cache.routes.set(m, r); }
    if (!r.ok) { rows.push({ method: m, ok: false, reason: 'not found' }); continue; }
    const plan = dnaPlan(geomOf(), edgeMultiplicity(stats.E, r.circuits), params);
    rows.push({ method: m, ok: true, inner: r.innerMethod, traversals: r.metrics.traversals, ...plan });
  }
  return rows;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'route') {
      const fresh = cache.key !== keyOf(msg) || !!msg.fileBuf;
      const prep = await getPrep(msg);
      const res = route(prep, msg.method, msg.opts || {});
      if (res.ok) cache.routes.set('current', { ...res });
      const transfer = [];
      if (res.circuits) {
        res.packed = packCircuits(res.circuits);
        res.circuits = null;
        for (const a of res.packed) transfer.push(a.buffer);
      }
      if (res.doubledEdges) res.doubledEdges = res.doubledEdges.slice();
      if (res.history && res.history.length > 600) res.history = res.history.filter((_, i, h) => i % Math.ceil(h.length / 600) === 0 || i === h.length - 1);
      self.postMessage({ id: msg.id, ok: true, mesh: fresh || msg.wantMesh ? meshPayload(prep) : null, result: res, defaultScale: defaultScale(prep.stats) }, transfer);
    } else if (msg.type === 'dna') {
      const prep = cache.prep;
      const cur = cache.routes.get('current');
      if (!prep || !cur) return self.postMessage({ id: msg.id, ok: false, error: 'No route yet.' });
      const plan = dnaPlan(geomOf(), edgeMultiplicity(prep.stats.E, cur.circuits), msg.params);
      const compare = compareMethods(prep, msg.params, cur.used);
      self.postMessage({ id: msg.id, ok: true, plan, compare });
    } else if (msg.type === 'bench') {
      const rows = [];
      for (const s of SHAPES) {
        const prep = prepare({ ...s.make(), lines: [] });
        const row = { id: s.id, name: s.name, V: prep.stats.V, E: prep.stats.E, F: prep.stats.F, odd: prep.stats.odd, genus: prep.stats.genus, methods: {} };
        for (const m of ['atrail', 'eulerized', 'spanning']) {
          const times = [];
          let r;
          for (let i = 0; i < 5; i++) { r = route(prep, m, { timeLimit: 1500 }); times.push(r.timeMs); if (!r.ok) break; }
          row.methods[m] = r.ok ? { ok: true, ms: median(times), traversals: r.metrics.traversals, length: r.metrics.length / prep.stats.meanLength, verified: r.verify.ok, inner: r.innerMethod } : { ok: false, reason: r.reason };
        }
        rows.push(row);
        self.postMessage({ id: msg.id, partial: row });
      }
      self.postMessage({ id: msg.id, ok: true, rows });
    } else if (msg.type === 'bench-dnaforge') {
      const rows = [];
      for (const ex of DNAFORGE_EXAMPLES) {
        const prep = prepare(await fetchExample(ex.id));
        const geom = edgeGeometry(prep.positions, prep.graph);
        const params = { scale: defaultScale(prep.stats), minBp: 21, scaffold: 7249 };
        const row = { id: ex.id, name: ex.name, V: prep.stats.V, E: prep.stats.E, odd: prep.stats.odd, embedded: prep.stats.embedded, scale: params.scale, methods: {} };
        for (const m of ['atrail', 'eulerized', 'spanning']) {
          const r = route(prep, m, { timeLimit: 1500 });
          row.methods[m] = r.ok ? { ok: true, inner: r.innerMethod, traversals: r.metrics.traversals, verified: r.verify.ok, ...dnaPlan(geom, edgeMultiplicity(prep.stats.E, r.circuits), params) } : { ok: false };
        }
        rows.push(row);
        self.postMessage({ id: msg.id, partial: row });
      }
      self.postMessage({ id: msg.id, ok: true, rows });
    }
  } catch (err) {
    self.postMessage({ id: msg.id, ok: false, error: err.message || String(err) });
  }
};
