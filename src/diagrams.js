// 2D explainer diagrams. Every route drawn here is computed by the same core code the 3D tool uses.
import { buildGraph, graphStats, planarRotation, eulerCircuit, findATrail, spanningTreeRoute, cyclesForPhase, routeMetrics, eulerize, expandGraph } from './core/index.js';
import { strandPolylines, pointAt, strandHue, css } from './geometry.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}, parent) => {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
};
const reduce = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// ---------- planar graphs ----------
const ring = (n, r, cx, cy, rot = -90) => Array.from({ length: n }, (_, i) => {
  const a = ((rot + (360 / n) * i) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
});

export const PLANAR = {
  cube: () => {
    const nodes = [...ring(4, 150, 200, 200, -135), ...ring(4, 62, 200, 200, -135)];
    const edges = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    const faces = [[4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    return { nodes, edges, faces };
  },
  octahedron: () => {
    const nodes = [...ring(3, 178, 200, 222, -90), ...ring(3, 56, 200, 222, 90)];
    // outer 0,1,2 ; inner 3 (bottom), 4, 5
    const edges = [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3]];
    // each inner vertex joins the two outer vertices it faces
    const near = (p) => [0, 1, 2].map((i) => [i, Math.hypot(nodes[i][0] - p[0], nodes[i][1] - p[1])]).sort((a, b) => a[1] - b[1]).slice(0, 2).map((x) => x[0]);
    for (const v of [3, 4, 5]) for (const o of near(nodes[v])) edges.push([v, o]);
    return { nodes, edges, faces: [] };
  },
  tetra: () => {
    const nodes = [...ring(3, 178, 300, 212, -90), [300, 212]];
    return { nodes, edges: [[0, 1], [1, 2], [2, 0], [0, 3], [1, 3], [2, 3]], faces: [] };
  },
};

export function planarSolve(g, method, opts = {}) {
  const positions = g.nodes.map(([x, y]) => [x, y, 0]);
  const graph = buildGraph(positions, [], g.edges);
  const stats = graphStats(graph);
  const rotInfo = planarRotation(graph, positions);
  let res;
  if (method === 'euler') res = eulerCircuit(graph, stats, opts.start ?? 0);
  else if (method === 'atrail') res = findATrail(graph, stats, rotInfo, { timeLimit: 200 });
  else if (method === 'spanning') res = spanningTreeRoute(graph, stats, rotInfo, { tree: opts.tree || 'bfs' });
  else if (method === 'eulerized') {
    const eu = eulerize(graph, stats);
    const X = expandGraph(graph, rotInfo, eu.dup);
    const r = findATrail(X.graph, { ...stats, odd: 0, oddVertices: [], eulerian: true }, X.rotInfo, { timeLimit: 300 });
    res = r.ok ? {
      ok: true,
      inTree: eu.dup,
      circuits: r.circuits.map((st) => st.map((x) => {
        const e = X.origOf[x.e];
        const off = eu.dup[e] ? (X.isCopy[x.e] ? -1 : 1) * (x.from === graph.edges[e].a ? 1 : -1) : 0;
        return { type: 'edge', e, from: x.from, to: x.to, off };
      })),
    } : r;
  } else if (method === 'cycles') {
    // pick the corner choice that gives the most separate strands, to show the starting point
    let best = null;
    for (let m = 0; m < 1 << graph.n; m++) {
      const phase = Uint8Array.from({ length: graph.n }, (_, v) => (m >> v) & 1);
      const c = cyclesForPhase(graph, rotInfo, phase);
      if (!best || c.length > best.length) best = c;
    }
    res = { ok: true, circuits: best };
  }
  const normals = positions.map(() => [0, 0, 1]);
  const polys = res.ok ? strandPolylines(positions, normals, g.edges, res.circuits, { double: method === "spanning", gap: opts.gap ?? 0.2, offset: opts.offset ?? 0.085, lift: 0, cornerSamples: 10 }) : [];
  const metrics = res.ok ? routeMetrics(graph, rotInfo, res.circuits) : null;
  // corners where the route turns to a non-neighbouring edge (a crossing at degree 4)
  const crossings = [];
  if (res.ok) for (const steps of res.circuits) for (let k = 0; k < steps.length; k++) {
    const s = steps[k], t = steps[(k + 1) % steps.length];
    if (s.type !== 'edge' || t.type !== 'edge' || s.e === t.e) continue;
    const v = s.to, d = rotInfo.rot[v].length;
    const diff = (rotInfo.posOf(v, s.e) - rotInfo.posOf(v, t.e) + d) % d;
    if (d > 2 && diff !== 1 && diff !== d - 1) crossings.push(v);
  }
  return { graph, stats, res, polys, metrics, crossings, inTree: res.inTree };
}

const pathD = (pts) => 'M' + pts.map((p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L') + 'Z';

let gradId = 0;
function strandGradient(svg) {
  let defs = svg.querySelector('defs') || el('defs', {}, svg);
  const id = 'sg' + gradId++;
  const g = el('linearGradient', { id, x1: '0', y1: '0', x2: '1', y2: '1' }, defs);
  [['0', '#ff4d8d'], ['.35', '#ffb547'], ['.65', '#5ef0c8'], ['1', '#6c9bff']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, g));
  return `url(#${id})`;
}

// Draw a planar graph with an animated route. Returns { play() }.
export function drawGraph(svg, g, solved, opts = {}) {
  svg.innerHTML = '';
  svg.setAttribute('viewBox', opts.viewBox || '0 0 400 400');
  const layer = (cls) => el('g', { class: cls }, svg);
  const faceL = layer('d-faces'), edgeL = layer('d-edges'), routeL = layer('d-route'), nodeL = layer('d-nodes'), markL = layer('d-marks');
  for (const f of g.faces || []) el('polygon', { points: f.map((i) => g.nodes[i].join(',')).join(' '), class: 'd-face' }, faceL);
  g.edges.forEach(([a, b], i) => el('line', { x1: g.nodes[a][0], y1: g.nodes[a][1], x2: g.nodes[b][0], y2: g.nodes[b][1], class: 'd-edge' + (solved.inTree && solved.inTree[i] && opts.showTree ? ' tree' : '') }, edgeL));
  const multi = solved.polys.length > 1;
  const grad = strandGradient(svg);
  const paths = solved.polys.map((p, i) => el('path', { d: pathD(p.pts), class: 'd-strand', stroke: multi ? css(strandHue(i)) : grad }, routeL));
  const heads = solved.polys.map((p, i) => el('circle', { r: 6, class: 'd-head', fill: multi ? css(strandHue(i)) : '#fff' }, routeL));
  const deg = g.nodes.map((_, v) => solved.graph.adj[v].length);
  g.nodes.forEach(([x, y], v) => {
    const odd = deg[v] % 2 === 1;
    const n = el('g', { class: 'd-node' + (odd ? ' odd' : ' even'), transform: `translate(${x} ${y})` }, nodeL);
    el('circle', { r: opts.showDegree === false ? 7 : 14 }, n);
    if (opts.showDegree !== false) { const t = el('text', { 'text-anchor': 'middle', dy: '0.35em' }, n); t.textContent = deg[v]; }
  });
  if (opts.showCrossings) for (const v of new Set(solved.crossings)) {
    const [x, y] = g.nodes[v];
    el('circle', { cx: x, cy: y, r: 24, class: 'd-cross' }, markL);
  }
  const lens = paths.map((p) => p.getTotalLength());
  paths.forEach((p, i) => { p.style.strokeDasharray = lens[i]; p.style.strokeDashoffset = lens[i]; });
  let raf = 0;
  const set = (t) => {
    paths.forEach((p, i) => { p.style.strokeDashoffset = lens[i] * (1 - t); });
    heads.forEach((h, i) => {
      const q = pointAt(solved.polys[i], t);
      h.setAttribute('cx', q[0]); h.setAttribute('cy', q[1]);
      h.style.opacity = t > 0 && t < 1 ? 1 : 0;
    });
    opts.onProgress?.(t);
  };
  const play = (dur = opts.duration || 5200) => {
    cancelAnimationFrame(raf);
    if (reduce()) { set(1); return; }
    const t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      set(t);
      if (t < 1) raf = requestAnimationFrame(step);
      else opts.onDone?.();
    };
    raf = requestAnimationFrame(step);
  };
  set(0);
  return { play, set, svg };
}

export function onVisible(node, fn, threshold = 0.35) {
  const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); fn(); } }, { threshold });
  io.observe(node);
}

// ---------- 1. Mesh -> graph -> strand stepper ----------
export function initStepper() {
  const svg = document.getElementById('stepSvg');
  if (!svg) return;
  const g = PLANAR.cube();
  const solved = planarSolve(g, 'eulerized');
  const counter = document.getElementById('stepCount');
  const total = solved.metrics.traversals;
  const d = drawGraph(svg, g, solved, {
    showTree: true,
    duration: 6500,
    onProgress: (t) => { if (counter) counter.textContent = `${Math.round(t * total)} / ${total} edge passes`; },
  });
  const tabs = [...document.querySelectorAll('[data-step]')];
  const root = svg.closest('.stepper');
  let cur = -1, timer = 0;
  const go = (i, auto) => {
    cur = i;
    tabs.forEach((t, k) => { t.classList.toggle('on', k === i); t.setAttribute('aria-selected', k === i); });
    root.dataset.stage = i;
    clearTimeout(timer);
    if (i === 2) d.play(); else d.set(0);
    if (auto) timer = setTimeout(() => go((i + 1) % 3, true), i === 2 ? 8500 : 3200);
  };
  tabs.forEach((t, k) => t.addEventListener('click', () => go(k, false)));
  onVisible(svg, () => go(0, true));
}

// ---------- 2. degree rule: octahedron vs cube ----------
export function initDegreeDemo() {
  const pairs = [
    ['degOcta', PLANAR.octahedron(), 'atrail', 'degOctaCount'],
    ['degCube', PLANAR.cube(), 'eulerized', 'degCubeCount'],
  ];
  const players = pairs.map(([id, g, m, cid]) => {
    const svg = document.getElementById(id);
    if (!svg) return null;
    const s = planarSolve(g, m);
    const c = document.getElementById(cid);
    const E = s.stats.E;
    return drawGraph(svg, g, s, { showTree: m === 'eulerized', duration: m === 'eulerized' ? 5600 : 4600, onProgress: (t) => { if (c) c.textContent = `${Math.round(t * s.metrics.traversals)} passes · ${E} edges`; } });
  });
  const replay = () => players.forEach((p) => p && p.play());
  document.getElementById('degReplay')?.addEventListener('click', replay);
  const first = document.getElementById('degOcta');
  if (first) onVisible(first, replay);
}

// ---------- 3. method cards ----------
export function initMethodCards() {
  const cfg = [
    ['mAtrail', PLANAR.octahedron(), 'atrail', {}],
    ['mEuler', PLANAR.octahedron(), 'euler', { showCrossings: true }],
    ['mSpan', PLANAR.cube(), 'spanning', { showTree: true }],
    ['mCycles', PLANAR.octahedron(), 'cycles', {}],
    ['mDouble', PLANAR.cube(), 'eulerized', { showTree: true }],
  ];
  for (const [id, g, m, o] of cfg) {
    const svg = document.getElementById(id);
    if (!svg) continue;
    let s = planarSolve(g, m);
    if (m === 'euler') {
      // show a Hierholzer run that crosses, to make the point
      for (let st = 0; st < g.nodes.length && !s.crossings.length; st++) s = planarSolve(g, m, { start: st });
    }
    const p = drawGraph(svg, g, s, { ...o, showDegree: false, duration: 4200 });
    const card = svg.closest('.mcard');
    const stat = card?.querySelector('[data-stat]');
    if (stat) {
      const strands = s.polys.length;
      stat.textContent = m === 'euler' ? `${s.crossings.length} corner crossing${s.crossings.length === 1 ? '' : 's'} in this run` : m === 'cycles' ? `${strands} separate strands` : m === 'spanning' || m === 'eulerized' ? `${s.metrics.traversals} passes for ${s.stats.E} edges` : `${s.metrics.traversals} passes, 0 crossings`;
    }
    onVisible(svg, () => p.play());
    card?.addEventListener('mouseenter', () => p.play());
  }
}

// ---------- 4. scaffold folding, driven by scroll ----------
export function initScaffold() {
  const svg = document.getElementById('scaffoldSvg');
  if (!svg) return;
  const g = PLANAR.tetra();
  const s = planarSolve(g, 'spanning', { gap: 0.09, offset: 0.045 });
  const N = 420;
  const target = Array.from({ length: N }, (_, i) => pointAt(s.polys[0], i / (N - 1)));
  const loose = Array.from({ length: N }, (_, i) => {
    const u = i / (N - 1);
    return [30 + u * 540, 190 + Math.sin(u * 19) * 34 + Math.sin(u * 7.3 + 1) * 46 + Math.sin(u * 41) * 6, 0];
  });
  svg.setAttribute('viewBox', '0 0 600 380');
  svg.innerHTML = '';
  const grad = strandGradient(svg);
  const ghost = el('g', { class: 'sc-ghost' }, svg);
  g.edges.forEach(([a, b]) => el('line', { x1: g.nodes[a][0], y1: g.nodes[a][1], x2: g.nodes[b][0], y2: g.nodes[b][1] }, ghost));
  const path = el('path', { class: 'sc-strand', stroke: grad }, svg);
  // staples: short bars bridging the two scaffold passes along each edge
  const staples = el('g', { class: 'sc-staples' }, svg);
  const colors = ['#5ef0c8', '#ffb547', '#6c9bff', '#c77dff', '#ff8a5c', '#9cf06a'];
  let k = 0;
  g.edges.forEach(([a, b]) => {
    const A = g.nodes[a], B = g.nodes[b];
    const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    const nx = -dy / L, ny = dx / L, o = 19;
    for (const f of [0.34, 0.66]) {
      const x = A[0] + dx * f, y = A[1] + dy * f;
      el('line', { x1: x + nx * o - (dx / L) * 9, y1: y + ny * o - (dy / L) * 9, x2: x - nx * o + (dx / L) * 9, y2: y - ny * o + (dy / L) * 9, stroke: colors[k++ % colors.length], style: `--d:${k * 40}ms` }, staples);
    }
  });
  const lab = document.querySelector('.sc-labels');
  const update = () => {
    const r = svg.getBoundingClientRect();
    const vh = window.innerHeight;
    let p = (vh * 0.95 - r.top) / (vh * 0.45 + r.height * 0.5);
    p = Math.min(1, Math.max(0, p));
    if (reduce()) p = 1;
    const e = ease(p);
    const pts = loose.map((q, i) => [q[0] + (target[i][0] - q[0]) * e, q[1] + (target[i][1] - q[1]) * e]);
    path.setAttribute('d', 'M' + pts.map((q) => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('L'));
    const st = Math.min(1, Math.max(0, (p - 0.7) / 0.25));
    staples.style.opacity = st;
    staples.classList.toggle('on', st > 0.05);
    ghost.style.opacity = 0.15 + 0.5 * e;
    if (lab) lab.dataset.p = p > 0.92 ? 'done' : p > 0.35 ? 'mid' : 'start';
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
}
