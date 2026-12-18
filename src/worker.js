import { prepare, route, shapeById, SHAPES, parseMeshFile } from './core/index.js';
import { packCircuits } from './geometry.js';

let cache = { key: null, prep: null };

function getPrep(msg) {
  const key = msg.shapeId ? 'shape:' + msg.shapeId : 'file:' + msg.fileKey;
  if (cache.key === key && !msg.fileBuf) return cache.prep;
  let raw;
  if (msg.shapeId) raw = { ...shapeById(msg.shapeId).make(), lines: [] };
  else if (msg.fileBuf) raw = parseMeshFile(msg.fileName, msg.fileName.toLowerCase().endsWith('.ply') ? msg.fileBuf : new TextDecoder().decode(msg.fileBuf));
  else throw new Error('Please upload the file again.');
  const prep = prepare(raw);
  cache = { key, prep };
  return prep;
}

const meshPayload = (prep) => ({
  positions: prep.positions,
  faces: prep.faces,
  edges: prep.graph.edges.map((e) => [e.a, e.b]),
  normals: prep.normals,
  stats: prep.stats,
  prepMs: prep.prepMs,
});

const median = (xs) => xs.slice().sort((a, b) => a - b)[xs.length >> 1];

self.onmessage = (ev) => {
  const msg = ev.data;
  try {
    if (msg.type === 'route') {
      const fresh = cache.key !== (msg.shapeId ? 'shape:' + msg.shapeId : 'file:' + msg.fileKey) || !!msg.fileBuf;
      const prep = getPrep(msg);
      const res = route(prep, msg.method, msg.opts || {});
      const transfer = [];
      if (res.circuits) {
        res.packed = packCircuits(res.circuits);
        res.circuits = null;
        for (const a of res.packed) transfer.push(a.buffer);
      }
      if (res.history && res.history.length > 600) res.history = res.history.filter((_, i, h) => i % Math.ceil(h.length / 600) === 0 || i === h.length - 1);
      self.postMessage({ id: msg.id, ok: true, mesh: fresh || msg.wantMesh ? meshPayload(prep) : null, result: res }, transfer);
    } else if (msg.type === 'bench') {
      const rows = [];
      for (const s of SHAPES) {
        const prep = prepare({ ...s.make(), lines: [] });
        const row = { id: s.id, name: s.name, V: prep.stats.V, E: prep.stats.E, F: prep.stats.F, odd: prep.stats.odd, genus: prep.stats.genus, methods: {} };
        for (const m of ['atrail', 'euler', 'spanning']) {
          const times = [];
          let r;
          for (let i = 0; i < 5; i++) { r = route(prep, m, { timeLimit: 1500 }); times.push(r.timeMs); if (!r.ok) break; }
          row.methods[m] = r.ok ? { ok: true, ms: median(times), traversals: r.metrics.traversals, length: r.metrics.length / prep.stats.meanLength, verified: r.verify.ok, crossings: r.metrics.nonAdjacentTurns } : { ok: false, reason: r.reason };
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
