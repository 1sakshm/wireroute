// Turns a route (list of steps) into smooth polylines that sit just off the mesh edges.
// Works in 3D, and in 2D by passing z = 0 and normals (0,0,1). Pure, no Three.js.

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-12 ? mul(a, 1 / l) : [0, 0, 0]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function strandPolylines(positions, normals, edges, circuits, opts = {}) {
  const double = !!opts.double;
  let meanLen = opts.meanLen;
  if (!meanLen) {
    let t = 0;
    for (const e of edges) t += len(sub(positions[e[0] ?? e.a], positions[e[1] ?? e.b]));
    meanLen = t / (edges.length || 1);
  }
  const gap = (opts.gap ?? 0.17) * meanLen;
  const off = (opts.offset ?? 0.075) * meanLen;
  const lift = (opts.lift ?? 0.012) * meanLen;
  let steps = 0;
  for (const c of circuits) steps += c.length;
  const lite = steps > 60000;
  const cornerSamples = lite ? 2 : opts.cornerSamples ?? 6;
  const arcN = lite ? 2 : 8;

  const frame = (from, to) => {
    const u = positions[from], v = positions[to];
    const d = sub(v, u);
    const L = len(d);
    const dn = mul(d, 1 / (L || 1));
    let nrm = norm(add(normals[from], normals[to]));
    if (len(nrm) < 0.5) nrm = normals[from];
    let side = norm(cross(dn, nrm));
    if (len(side) < 0.5) side = norm(cross(dn, Math.abs(dn[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
    return { u, v, dn, L, nrm, side };
  };

  const segment = (s) => {
    const { u, v, dn, L, nrm, side } = frame(s.from, s.to);
    const g = Math.min(gap, 0.3 * L);
    const sign = s.off ?? (double ? 1 : 0);
    const o = sign * Math.min(off, 0.22 * L);
    const up = mul(nrm, lift);
    if (s.type === 'stub') {
      const tip = 0.5 * L - o * 1.05;
      const c = add(add(u, mul(dn, tip)), up);
      const pts = [add(add(add(u, mul(dn, g)), mul(side, o)), up)];
      for (let i = 0; i <= arcN; i++) {
        const th = (i / arcN) * Math.PI;
        pts.push(add(add(c, mul(side, o * Math.cos(th))), mul(dn, o * Math.sin(th))));
      }
      pts.push(add(add(add(u, mul(dn, g)), mul(side, -o)), up));
      return { pts, startV: s.from, endV: s.from };
    }
    return {
      pts: [add(add(add(u, mul(dn, g)), mul(side, o)), up), add(add(sub(v, mul(dn, g)), mul(side, o)), up)],
      startV: s.from,
      endV: s.to,
    };
  };

  return circuits.map((steps) => {
    const segs = steps.map(segment);
    const pts = [];
    for (let k = 0; k < segs.length; k++) {
      const a = segs[k];
      for (const p of a.pts) pts.push(p);
      const b = segs[(k + 1) % segs.length];
      // rounded corner around the shared vertex
      const X = a.pts[a.pts.length - 1], Y = b.pts[0];
      const w = positions[a.endV];
      const lifted = add(w, mul(normals[a.endV], lift));
      const C = add(lifted, mul(add(sub(X, lifted), sub(Y, lifted)), 0.22));
      for (let i = 1; i < cornerSamples; i++) {
        const t = i / cornerSamples, m = 1 - t;
        pts.push([m * m * X[0] + 2 * m * t * C[0] + t * t * Y[0], m * m * X[1] + 2 * m * t * C[1] + t * t * Y[1], m * m * X[2] + 2 * m * t * C[2] + t * t * Y[2]]);
      }
    }
    pts.push(pts[0]);
    // cumulative arc length, normalised to [0,1]
    const cum = new Float64Array(pts.length);
    for (let i = 1; i < pts.length; i++) cum[i] = cum[i - 1] + len(sub(pts[i], pts[i - 1]));
    const total = cum[pts.length - 1] || 1;
    for (let i = 0; i < cum.length; i++) cum[i] /= total;
    return { pts, t: cum };
  });
}

export function pointAt(poly, t) {
  const { pts, t: cum } = poly;
  if (t <= 0) return pts[0];
  if (t >= 1) return pts[pts.length - 1];
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] < t) lo = mid; else hi = mid; }
  const f = (t - cum[lo]) / ((cum[hi] - cum[lo]) || 1);
  const a = pts[lo], b = pts[hi];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

// Looping gradient for a single strand (start and end colours match, because the strand is closed).
const STOPS = [[255, 77, 141], [255, 181, 71], [94, 240, 200], [108, 155, 255], [199, 125, 255], [255, 77, 141]];
export function strandColor(t) {
  const x = Math.min(0.99999, Math.max(0, t)) * (STOPS.length - 1);
  const i = Math.floor(x), f = x - i;
  const a = STOPS[i], b = STOPS[i + 1];
  return [(a[0] + (b[0] - a[0]) * f) / 255, (a[1] + (b[1] - a[1]) * f) / 255, (a[2] + (b[2] - a[2]) * f) / 255];
}

export function strandHue(i) {
  const h = (i * 137.508 + 330) % 360;
  return hsl(h, 0.85, 0.62);
}

function hsl(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export const css = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;

// ---------- big routes ----------
// Packed step format: Int32Array of [kind, e, from, to, side] per step (kind 0 = edge, 1 = stub;
// side -1/0/1 = which side of a doubled edge this pass runs on).
export function packCircuits(circuits) {
  return circuits.map((steps) => {
    const a = new Int32Array(steps.length * 5);
    steps.forEach((s, i) => { a[i * 5] = s.type === 'stub' ? 1 : 0; a[i * 5 + 1] = s.e; a[i * 5 + 2] = s.from; a[i * 5 + 3] = s.to; a[i * 5 + 4] = s.off ?? 0; });
    return a;
  });
}
export function unpackCircuits(packed) {
  return packed.map((a) => {
    const out = new Array(a.length / 5);
    for (let i = 0; i < out.length; i++) {
      out[i] = { type: a[i * 5] ? 'stub' : 'edge', e: a[i * 5 + 1], from: a[i * 5 + 2], to: a[i * 5 + 3] };
      if (a[i * 5 + 4]) out[i].off = a[i * 5 + 4];
    }
    return out;
  });
}
export const packedSteps = (packed) => packed.reduce((n, a) => n + a.length / 5, 0);

// Two points per step, written straight into a Float32Array (for routes with 100k+ steps).
export function fastCenterline(positions, normals, packed, { double = false, meanLen = 1 } = {}) {
  const total = packedSteps(packed);
  const pts = new Float32Array(total * 2 * 3);
  const g0 = 0.17 * meanLen, o0 = 0.075 * meanLen;
  let k = 0;
  for (const a of packed) {
    for (let i = 0; i < a.length; i += 5) {
      const stub = a[i] === 1, from = a[i + 2], to = a[i + 3], side = a[i + 4] || (double ? 1 : 0);
      const u = positions[from], v = positions[to], nu = normals[from], nv = normals[to];
      let dx = v[0] - u[0], dy = v[1] - u[1], dz = v[2] - u[2];
      const L = Math.hypot(dx, dy, dz) || 1;
      dx /= L; dy /= L; dz /= L;
      let sx = 0, sy = 0, sz = 0;
      if (side) {
        const nx = nu[0] + nv[0], ny = nu[1] + nv[1], nz = nu[2] + nv[2];
        sx = dy * nz - dz * ny; sy = dz * nx - dx * nz; sz = dx * ny - dy * nx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const o = (side * Math.min(o0, 0.22 * L)) / sl;
        sx *= o; sy *= o; sz *= o;
      }
      const g = Math.min(g0, 0.3 * L);
      const far = stub ? 0.5 * L - Math.min(o0, 0.22 * L) : L - g;
      pts[k++] = u[0] + dx * g + sx; pts[k++] = u[1] + dy * g + sy; pts[k++] = u[2] + dz * g + sz;
      if (stub) { pts[k++] = u[0] + dx * far - sx; pts[k++] = u[1] + dy * far - sy; pts[k++] = u[2] + dz * far - sz; }
      else { pts[k++] = u[0] + dx * far + sx; pts[k++] = u[1] + dy * far + sy; pts[k++] = u[2] + dz * far + sz; }
    }
  }
  return pts;
}
