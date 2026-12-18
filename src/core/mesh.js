// Mesh input: OBJ and PLY parsing, vertex welding, cleanup, face orientation.
// Pure functions, no DOM. A "raw mesh" is { positions: [[x,y,z]], faces: [[i,j,k,...]], lines: [[a,b]] }.

export function parseOBJ(text) {
  const positions = [];
  const faces = [];
  const lines = [];
  const rows = text.split(/\r?\n/);
  const index = (tok, ln) => {
    const i = parseInt(tok.split('/')[0], 10);
    if (!Number.isFinite(i) || i === 0) throw new Error(`OBJ line ${ln + 1}: bad vertex index "${tok}"`);
    return i < 0 ? positions.length + i : i - 1;
  };
  for (let ln = 0; ln < rows.length; ln++) {
    let line = rows[ln];
    const hash = line.indexOf('#');
    if (hash >= 0) line = line.slice(0, hash);
    line = line.trim();
    if (!line) continue;
    const p = line.split(/\s+/);
    if (p[0] === 'v') {
      const v = [+p[1], +p[2], +p[3]];
      if (v.some((x) => !Number.isFinite(x))) throw new Error(`OBJ line ${ln + 1}: bad vertex "${line}"`);
      positions.push(v);
    } else if (p[0] === 'f') {
      if (p.length >= 4) faces.push(p.slice(1).map((t) => index(t, ln)));
    } else if (p[0] === 'l') {
      const l = p.slice(1).map((t) => index(t, ln));
      for (let i = 0; i + 1 < l.length; i++) lines.push([l[i], l[i + 1]]);
    }
  }
  if (!positions.length) throw new Error('No vertices found. An OBJ file needs lines like "v 0 0 0".');
  checkIndices(positions.length, faces, lines);
  return { positions, faces, lines };
}

const PLY_TYPES = {
  char: ['getInt8', 1], int8: ['getInt8', 1], uchar: ['getUint8', 1], uint8: ['getUint8', 1],
  short: ['getInt16', 2], int16: ['getInt16', 2], ushort: ['getUint16', 2], uint16: ['getUint16', 2],
  int: ['getInt32', 4], int32: ['getInt32', 4], uint: ['getUint32', 4], uint32: ['getUint32', 4],
  float: ['getFloat32', 4], float32: ['getFloat32', 4], double: ['getFloat64', 8], float64: ['getFloat64', 8],
};

// Accepts an ArrayBuffer (ascii or binary PLY) or a string (ascii PLY).
export function parsePLY(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : new Uint8Array(input);
  // find end_header
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 65536)));
  const m = head.match(/end_header\r?\n/);
  if (!head.startsWith('ply') || !m) throw new Error('Not a PLY file (missing "ply" or "end_header").');
  const headerText = head.slice(0, m.index + m[0].length);
  const bodyStart = new TextEncoder().encode(headerText).length;
  let format = 'ascii';
  const elements = [];
  for (const raw of headerText.split(/\r?\n/)) {
    const p = raw.trim().split(/\s+/);
    if (p[0] === 'format') format = p[1];
    else if (p[0] === 'element') elements.push({ name: p[1], count: +p[2], props: [] });
    else if (p[0] === 'property') {
      const el = elements[elements.length - 1];
      if (!el) continue;
      if (p[1] === 'list') el.props.push({ list: true, countType: p[2], type: p[3], name: p[4] });
      else el.props.push({ list: false, type: p[1], name: p[2] });
    }
  }
  const positions = [];
  const faces = [];
  const lines = [];
  const take = (el, rec) => {
    if (el.name === 'vertex') positions.push([+rec.x, +rec.y, +rec.z]);
    else if (el.name === 'face') {
      const f = rec.vertex_indices || rec.vertex_index;
      if (f && f.length >= 3) faces.push(Array.from(f, Number));
    } else if (el.name === 'edge') {
      if (rec.vertex1 !== undefined) lines.push([+rec.vertex1, +rec.vertex2]);
    }
  };
  if (format === 'ascii') {
    const body = new TextDecoder().decode(bytes.subarray(bodyStart));
    const tok = body.split(/\s+/).filter(Boolean);
    let k = 0;
    for (const el of elements) {
      for (let i = 0; i < el.count; i++) {
        const rec = {};
        for (const pr of el.props) {
          if (pr.list) {
            const n = +tok[k++];
            const arr = new Array(n);
            for (let j = 0; j < n; j++) arr[j] = +tok[k++];
            rec[pr.name] = arr;
          } else rec[pr.name] = +tok[k++];
        }
        take(el, rec);
      }
    }
  } else if (format === 'binary_little_endian' || format === 'binary_big_endian') {
    const le = format === 'binary_little_endian';
    const dv = new DataView(bytes.buffer, bytes.byteOffset + bodyStart, bytes.length - bodyStart);
    let off = 0;
    const read = (type) => {
      const t = PLY_TYPES[type];
      if (!t) throw new Error(`PLY: unsupported property type "${type}"`);
      const v = dv[t[0]](off, le);
      off += t[1];
      return v;
    };
    for (const el of elements) {
      for (let i = 0; i < el.count; i++) {
        const rec = {};
        for (const pr of el.props) {
          if (pr.list) {
            const n = read(pr.countType);
            const arr = new Array(n);
            for (let j = 0; j < n; j++) arr[j] = read(pr.type);
            rec[pr.name] = arr;
          } else rec[pr.name] = read(pr.type);
        }
        take(el, rec);
      }
    }
  } else throw new Error(`PLY: unknown format "${format}"`);
  if (!positions.length) throw new Error('PLY file has no vertices.');
  checkIndices(positions.length, faces, lines);
  return { positions, faces, lines };
}

function checkIndices(n, faces, lines) {
  for (const f of faces) for (const i of f) if (!(i >= 0 && i < n)) throw new Error(`Face refers to vertex ${i + 1}, but there are only ${n} vertices.`);
  for (const l of lines) for (const i of l) if (!(i >= 0 && i < n)) throw new Error(`Line refers to vertex ${i + 1}, but there are only ${n} vertices.`);
}

export function parseMeshFile(name, data) {
  const lower = name.toLowerCase();
  if (lower.endsWith('.ply')) return parsePLY(data);
  if (lower.endsWith('.obj')) return parseOBJ(typeof data === 'string' ? data : new TextDecoder().decode(data));
  throw new Error('Unsupported file type. Use .obj or .ply.');
}

// Weld duplicate positions, drop degenerate faces, drop unused vertices.
export function cleanMesh(raw) {
  const { positions } = raw;
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const p of positions) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], p[k]); max[k] = Math.max(max[k], p[k]); }
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const q = diag * 1e-7;
  // weld by sorting quantised coordinates (much faster than string keys on big meshes)
  const N = positions.length;
  const qx = new Float64Array(N), qy = new Float64Array(N), qz = new Float64Array(N);
  for (let i = 0; i < N; i++) { const p = positions[i]; qx[i] = Math.round(p[0] / q); qy[i] = Math.round(p[1] / q); qz[i] = Math.round(p[2] / q); }
  const order = new Int32Array(N).map((_, i) => i);
  order.sort((i, j) => qx[i] - qx[j] || qy[i] - qy[j] || qz[i] - qz[j] || i - j);
  // rep[i] = smallest original index with the same quantised position
  const rep = new Int32Array(N);
  for (let k = 0; k < N; k++) {
    const i = order[k], j = k > 0 ? order[k - 1] : -1;
    rep[i] = j >= 0 && qx[i] === qx[j] && qy[i] === qy[j] && qz[i] === qz[j] ? rep[j] : i;
  }
  const weldMap = new Int32Array(N);
  const welded = [];
  for (let i = 0; i < N; i++) {
    if (rep[i] === i) { weldMap[i] = welded.length; welded.push(positions[i]); } else weldMap[i] = weldMap[rep[i]];
  }
  let dropped = 0;
  const faces = [];
  for (const f of raw.faces) {
    const g = [];
    for (const i of f) { const w = weldMap[i]; if (g[g.length - 1] !== w) g.push(w); }
    while (g.length > 1 && g[0] === g[g.length - 1]) g.pop();
    let dup = g.length < 3;
    if (!dup) {
      if (g.length <= 12) { for (let x = 0; x < g.length && !dup; x++) for (let y = x + 1; y < g.length; y++) if (g[x] === g[y]) { dup = true; break; } }
      else dup = new Set(g).size !== g.length;
    }
    if (dup) { dropped++; continue; }
    faces.push(g);
  }
  const lines = [];
  for (const [a, b] of raw.lines || []) { const x = weldMap[a], y = weldMap[b]; if (x !== y) lines.push([x, y]); }
  // compact: keep only vertices used by a face or line
  const used = new Int32Array(welded.length).fill(-1);
  const out = [];
  const use = (i) => { if (used[i] < 0) { used[i] = out.length; out.push(welded[i].slice()); } return used[i]; };
  const facesC = faces.map((f) => f.map(use));
  const linesC = lines.map(([a, b]) => [use(a), use(b)]);
  return {
    positions: out,
    faces: facesC,
    lines: linesC,
    report: { inputVertices: positions.length, welded: positions.length - welded.length, droppedFaces: dropped, unused: welded.length - out.length },
  };
}

// Make face windings consistent across shared edges (BFS), then flip everything if the
// signed volume is negative so normals point outwards. Returns new faces plus info.
export function orientFaces(positions, faces, graph) {
  const F = faces.map((f) => f.slice());
  const goesAB = (f, a, b) => {
    for (let i = 0; i < f.length; i++) if (f[i] === a && f[(i + 1) % f.length] === b) return true;
    return false;
  };
  const seen = new Uint8Array(F.length);
  let flipped = 0;
  let orientable = true;
  const queue = [];
  for (let s = 0; s < F.length; s++) {
    if (seen[s]) continue;
    seen[s] = 1;
    queue.push(s);
    while (queue.length) {
      const fi = queue.pop();
      const f = F[fi];
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length];
        const e = graph.edgeId(a, b);
        if (graph.nf[e] !== 2) continue;
        const gi = graph.f0[e] === fi ? graph.f1[e] : graph.f0[e];
        const g = F[gi];
        const same = goesAB(g, a, b);
        if (!seen[gi]) {
          if (same) { g.reverse(); flipped++; }
          seen[gi] = 1;
          queue.push(gi);
        } else if (same) orientable = false;
      }
    }
  }
  // signed volume (only meaningful for closed meshes, harmless otherwise)
  let vol = 0;
  for (const f of F) {
    const p0 = positions[f[0]];
    for (let i = 1; i + 1 < f.length; i++) {
      const p1 = positions[f[i]], p2 = positions[f[i + 1]];
      vol += p0[0] * (p1[1] * p2[2] - p1[2] * p2[1]) - p0[1] * (p1[0] * p2[2] - p1[2] * p2[0]) + p0[2] * (p1[0] * p2[1] - p1[1] * p2[0]);
    }
  }
  if (vol < 0) for (const f of F) f.reverse();
  return { faces: F, flipped, orientable };
}

export function toOBJ(positions, faces, lines = [], comment = 'WireRoute export') {
  const out = [`# ${comment}`];
  for (const p of positions) out.push(`v ${+p[0].toFixed(6)} ${+p[1].toFixed(6)} ${+p[2].toFixed(6)}`);
  for (const f of faces) out.push('f ' + f.map((i) => i + 1).join(' '));
  for (const [a, b] of lines) out.push(`l ${a + 1} ${b + 1}`);
  return out.join('\n') + '\n';
}
