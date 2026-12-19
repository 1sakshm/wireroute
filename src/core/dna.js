// A simple physical model of a route as DNA, to check whether it could actually be built.
//
// Each pass of the strand along an edge becomes one double helix (a "cylinder"). Following the
// cylinder model in DNAforge (Elonen et al. 2024):
//   - rise 0.332 nm per base pair, helix radius 1 nm;
//   - at each end the cylinder stops short of the vertex so that neighbouring helices do not
//     collide: the clearance is r / tan(theta / 2), where theta is the smallest angle between this
//     edge and another edge at that vertex;
//   - a cylinder of usable length x nm holds floor(x / rise) + 1 base pairs.
// Two design rules are then checked: every cylinder must be at least `minBp` base pairs long
// (WireRoute's default is 21 bp, two helical turns), and the whole route must fit in one
// scaffold strand (M13mp18: 7,249 nt). The scale is nanometres per mesh unit, as in DNAforge.
// This ignores sequence design, staples, corner linkers and relaxation: it is a feasibility check,
// not a design.

export const DNA = { rise: 0.332, radius: 1.0, bpPerTurn: 10.5 };
export const SCAFFOLDS = { 'M13mp18 (7,249 nt)': 7249, 'p8064 (8,064 nt)': 8064, 'p7560 (7,560 nt)': 7560 };

// Smallest angle between edge e and any other edge at each endpoint (radians). Infinity-safe:
// a vertex with only this edge gets angle PI (no clearance needed).
export function cornerAngles(positions, graph) {
  const { n, adj, edges } = graph;
  const E = edges.length;
  const angA = new Float64Array(E).fill(Math.PI), angB = new Float64Array(E).fill(Math.PI);
  for (let v = 0; v < n; v++) {
    const list = adj[v];
    const d = list.length;
    if (d < 2) continue;
    const p = positions[v];
    const dirs = list.map((e) => {
      const q = positions[graph.other(e, v)];
      const x = q[0] - p[0], y = q[1] - p[1], z = q[2] - p[2];
      const l = Math.hypot(x, y, z) || 1;
      return [x / l, y / l, z / l];
    });
    for (let i = 0; i < d; i++) {
      let m = Math.PI;
      for (let j = 0; j < d; j++) {
        if (i === j) continue;
        const c = dirs[i][0] * dirs[j][0] + dirs[i][1] * dirs[j][1] + dirs[i][2] * dirs[j][2];
        const a = Math.acos(Math.max(-1, Math.min(1, c)));
        if (a < m) m = a;
      }
      const e = list[i];
      if (edges[e].a === v) angA[e] = Math.min(angA[e], m); else angB[e] = Math.min(angB[e], m);
    }
  }
  return { angA, angB };
}

// Per-edge: clearance (nm, independent of scale) and length (mesh units).
export function edgeGeometry(positions, graph) {
  const { angA, angB } = cornerAngles(positions, graph);
  const E = graph.edges.length;
  const clear = new Float64Array(E);
  for (let e = 0; e < E; e++) {
    const ca = angA[e] > 1e-9 ? DNA.radius / Math.tan(angA[e] / 2) : Infinity;
    const cb = angB[e] > 1e-9 ? DNA.radius / Math.tan(angB[e] / 2) : Infinity;
    clear[e] = ca + cb;
  }
  return { clear, length: graph.length };
}

export const cylinderBp = (L, scale, clear) => {
  const x = L * scale - clear;
  return x < 0 ? 0 : Math.floor(x / DNA.rise) + 1;
};

// How many times the scaffold runs along each edge (a stub counts as one full pass: out to the
// middle and back).
export function edgeMultiplicity(E, circuits) {
  const m = new Int32Array(E);
  for (const steps of circuits) for (const s of steps) m[s.e]++;
  return m;
}
export function edgeMultiplicityPacked(E, packed, stride = 5) {
  const m = new Int32Array(E);
  for (const a of packed) for (let i = 0; i < a.length; i += stride) m[a[i + 1]]++;
  return m;
}

// Feasibility of one route under the rules. geom from edgeGeometry, mult from edgeMultiplicity.
export function dnaPlan(geom, mult, { scale, minBp = 21, scaffold = 7249 }) {
  const { clear, length } = geom;
  const E = length.length;
  const total = (s) => { let t = 0; for (let e = 0; e < E; e++) if (mult[e]) t += mult[e] * cylinderBp(length[e], s, clear[e]); return t; };
  let shortest = Infinity, shortestEdge = -1;
  let sMin = 0;
  for (let e = 0; e < E; e++) {
    if (!mult[e]) continue;
    const bp = cylinderBp(length[e], scale, clear[e]);
    if (bp < shortest) { shortest = bp; shortestEdge = e; }
    // smallest scale at which this edge reaches minBp: L*s - clear >= (minBp - 1) * rise
    const need = ((minBp - 1) * DNA.rise + clear[e]) / length[e];
    if (need > sMin) sMin = need;
  }
  const nt = total(scale);
  // largest scale at which the scaffold still suffices (total is non-decreasing in scale)
  let lo = 0, hi = 1;
  while (total(hi) <= scaffold && hi < 1e7) { lo = hi; hi *= 2; }
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (total(mid) <= scaffold) lo = mid; else hi = mid; }
  const sMax = lo;
  return {
    scale, nt, scaffold, fitsScaffold: nt <= scaffold,
    shortestBp: shortest === Infinity ? 0 : shortest, shortestEdge, meetsMin: shortest >= minBp, minBp,
    sMin, sMax, buildable: sMin <= sMax, pass: nt <= scaffold && shortest >= minBp,
  };
}
