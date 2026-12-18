// Built-in test meshes, generated exactly (no files needed).

const PHI = (1 + Math.sqrt(5)) / 2;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// Order the vertices of a convex face counter-clockwise seen from outside (polyhedron centred at 0).
function convexFace(P, ids) {
  const c = [0, 0, 0];
  for (const i of ids) { c[0] += P[i][0]; c[1] += P[i][1]; c[2] += P[i][2]; }
  c[0] /= ids.length; c[1] /= ids.length; c[2] /= ids.length;
  const n = norm(c);
  const u = norm(sub(P[ids[0]], c));
  const w = cross(n, u);
  return ids.slice().sort((i, j) => {
    const a = sub(P[i], c), b = sub(P[j], c);
    return Math.atan2(dot(a, w), dot(a, u)) - Math.atan2(dot(b, w), dot(b, u));
  });
}

// All vertex triples / polygons at a given edge length, for regular solids.
function facesByEdgeLength(P, edgeLen, size) {
  const n = P.length;
  const near = (i, j) => Math.abs(Math.hypot(...sub(P[i], P[j])) - edgeLen) < 1e-6;
  const faces = [];
  if (size === 3) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (near(i, j)) for (let k = j + 1; k < n; k++) if (near(i, k) && near(j, k)) faces.push(convexFace(P, [i, j, k]));
  }
  return faces;
}

function tetrahedron() {
  const P = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]];
  return { positions: P, faces: facesByEdgeLength(P, Math.sqrt(8), 3) };
}
function cube() {
  const P = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) P.push([x, y, z]);
  const faces = [];
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) {
    faces.push(convexFace(P, P.map((p, i) => i).filter((i) => P[i][axis] === s)));
  }
  return { positions: P, faces };
}
function octahedron() {
  const P = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const faces = [];
  for (const x of [0, 1]) for (const y of [2, 3]) for (const z of [4, 5]) faces.push(convexFace(P, [x, y, z]));
  return { positions: P, faces };
}
function icosahedron() {
  const P = [];
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) { P.push([0, a, b]); P.push([a, b, 0]); P.push([b, 0, a]); }
  return { positions: P, faces: facesByEdgeLength(P, 2, 3) };
}
// Dual of the icosahedron: one vertex per icosahedron face, one pentagon per icosahedron vertex.
function dodecahedron() {
  const ico = icosahedron();
  const P = ico.faces.map((f) => {
    const c = [0, 0, 0];
    for (const i of f) { c[0] += ico.positions[i][0]; c[1] += ico.positions[i][1]; c[2] += ico.positions[i][2]; }
    return [c[0] / 3, c[1] / 3, c[2] / 3];
  });
  const faces = ico.positions.map((_, v) => convexFace(P, ico.faces.map((f, fi) => (f.includes(v) ? fi : -1)).filter((x) => x >= 0)));
  return { positions: P, faces };
}
// Rectified cube: a vertex at each cube edge midpoint.
function cuboctahedron() {
  const P = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) { P.push([a, b, 0]); P.push([a, 0, b]); P.push([0, a, b]); }
  const faces = [];
  for (let axis = 0; axis < 3; axis++) for (const s of [-1, 1]) faces.push(convexFace(P, P.map((_, i) => i).filter((i) => P[i][axis] === s)));
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const ids = P.map((_, i) => i).filter((i) => { const p = P[i]; let k = 0; if (p[0] === x) k++; if (p[1] === y) k++; if (p[2] === z) k++; return k === 2; });
    faces.push(convexFace(P, ids));
  }
  return { positions: P, faces };
}
function torus(nu = 12, nv = 6, R = 1.5, r = 0.6, triangulate = false) {
  const P = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const u = (i / nu) * Math.PI * 2, v = (j / nv) * Math.PI * 2;
    P.push([(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)]);
  }
  const id = (i, j) => ((i + nu) % nu) * nv + ((j + nv) % nv);
  const faces = [];
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = id(i, j), b = id(i + 1, j), c = id(i + 1, j + 1), d = id(i, j + 1);
    if (triangulate) { faces.push([a, b, c]); faces.push([a, c, d]); } else faces.push([a, b, c, d]);
  }
  return { positions: P, faces };
}
function icosphere(level = 1) {
  let { positions: P, faces } = icosahedron();
  P = P.map(norm);
  for (let l = 0; l < level; l++) {
    const mid = new Map();
    const m = (a, b) => {
      const k = a < b ? `${a},${b}` : `${b},${a}`;
      if (!mid.has(k)) { mid.set(k, P.length); P.push(norm([(P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[a][2] + P[b][2]) / 2])); }
      return mid.get(k);
    };
    const next = [];
    for (const [a, b, c] of faces) { const ab = m(a, b), bc = m(b, c), ca = m(c, a); next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    faces = next;
  }
  return { positions: P, faces };
}

export const SHAPES = [
  { id: 'tetrahedron', name: 'Tetrahedron', note: '4 corners, each meets 3 edges', make: tetrahedron },
  { id: 'cube', name: 'Cube', note: 'every corner has odd degree 3', make: cube },
  { id: 'octahedron', name: 'Octahedron', note: 'every corner has degree 4', make: octahedron },
  { id: 'dodecahedron', name: 'Dodecahedron', note: '12 pentagons, degree 3', make: dodecahedron },
  { id: 'icosahedron', name: 'Icosahedron', note: '20 triangles, degree 5', make: icosahedron },
  { id: 'cuboctahedron', name: 'Cuboctahedron', note: 'squares and triangles, degree 4', make: cuboctahedron },
  { id: 'torus', name: 'Torus', note: 'quad grid with a hole, degree 4', make: () => torus(12, 6) },
  { id: 'torus-tri', name: 'Triangle torus', note: 'triangulated, degree 6', make: () => torus(9, 5, 1.5, 0.6, true) },
  { id: 'icosphere', name: 'Geodesic sphere', note: 'degrees 5 and 6', make: () => icosphere(1) },
];

export const shapeById = (id) => SHAPES.find((s) => s.id === id);
