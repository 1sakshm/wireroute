import './styles.css';
import { Viewer } from './viewer.js';
import { SHAPES, shapeById, prepare, route, toOBJ, parseOBJ, SCAFFOLDS } from './core/index.js';
import { unpackCircuits, packedSteps } from './geometry.js';
import { DNAFORGE_EXAMPLES } from './examples.js';
import { initStepper, initDegreeDemo, initMethodCards, initScaffold, onVisible } from './diagrams.js';

const $ = (id) => document.getElementById(id);
const fmt = (n, d = 0) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const toast = (m) => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); };
const meshData = (prep) => ({ positions: prep.positions, faces: prep.faces, edges: prep.graph.edges.map((e) => [e.a, e.b]), normals: prep.normals, stats: prep.stats });

/* ---------- reveal on scroll + active nav ---------- */
const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.12 });
document.querySelectorAll('.reveal').forEach((n) => io.observe(n));
const navLinks = [...document.querySelectorAll('.links a')];
const navIO = new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) navLinks.forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + e.target.id));
}), { rootMargin: '-45% 0px -50% 0px' });
['idea', 'why', 'rule', 'methods', 'studio', 'how', 'bench', 'about'].forEach((id) => $(id) && navIO.observe($(id)));

/* ---------- hero ---------- */
function initHero() {
  const canvas = $('heroCanvas');
  let viewer;
  try { viewer = new Viewer(canvas, { zoom: false, autoRotateSpeed: 1.1, lineWidth: 3.6, fit: 1.02 }); } catch (e) { $('heroCaption').textContent = 'WebGL is not available in this browser.'; return; }
  const playlist = [
    ['torus', 'auto', 'Torus · every corner has 4 edges → one pass per edge (A-trail)'],
    ['icosahedron', 'spanning', 'Icosahedron · 12 odd corners → two passes per edge (spanning tree)'],
    ['icosahedron', 'eulerized', 'Icosahedron · or double just 6 edges, then an A-trail: 36 passes, not 60'],
    ['cuboctahedron', 'auto', 'Cuboctahedron · A-trail: never crosses itself at a corner'],
    ['dodecahedron', 'spanning', 'Dodecahedron · 30 edges, 60 passes, one strand'],
    ['torus-tri', 'cycles', 'Triangle torus · corner choices split the edges into separate strands…'],
    ['torus-tri', 'atrail', '…and the A-trail search merges them into one'],
  ];
  let i = 0, lastShape = null;
  const show = () => {
    const [id, method, caption] = playlist[i];
    const prep = cache(id);
    if (lastShape !== id) { viewer.setMesh(meshData(prep)); lastShape = id; }
    const res = route(prep, method);
    if (res.ok) viewer.setRoute(res);
    $('heroCaption').textContent = caption;
    i = (i + 1) % playlist.length;
  };
  viewer.onLoopEnd = show;
  viewer.duration = 6;
  show();
}
const prepCache = new Map();
const cache = (id) => { if (!prepCache.has(id)) prepCache.set(id, prepare({ ...shapeById(id).make(), lines: [] })); return prepCache.get(id); };

/* ---------- studio ---------- */
const METHOD_INFO = {
  auto: ['Auto', 'best', 'Picks for you: an A-trail if every corner is even; with odd corners, an A-trail after doubling a few edges; a spanning-tree route if neither works.'],
  atrail: ['A-trail', '×1', 'Every edge once, and at every corner the strand turns onto a neighbouring edge, so it never crosses itself. Needs all corners even.'],
  euler: ['Euler circuit', '×1', 'Hierholzer\'s algorithm: every edge exactly once, as fast as possible, but it may cross itself at corners. Needs all corners even.'],
  eulerized: ['A-trail + doubled edges', '×1–2', 'For meshes with odd corners: double the shortest set of edges that makes every corner even (as DNAforge does), then find an A-trail. Far less strand than a spanning tree.'],
  spanning: ['Spanning tree', '×2', 'Walk around a tree that reaches every corner. Every edge is covered twice, once from each side. Works on any connected mesh.'],
  cycles: ['Unmerged cycles', 'many', 'One fixed choice of corner turns, before any merging. Usually several separate strands: the A-trail search starts from here.'],
};

function shapeIcon(prep) {
  // project the real mesh edges with a fixed tilt
  const a = 0.6, b = 0.45;
  const P = prep.positions.map(([x, y, z]) => {
    const x1 = x * Math.cos(a) + z * Math.sin(a), z1 = -x * Math.sin(a) + z * Math.cos(a);
    const y1 = y * Math.cos(b) - z1 * Math.sin(b);
    return [x1, y1];
  });
  let r = 0;
  for (const p of P) r = Math.max(r, Math.hypot(p[0], p[1]));
  const s = 15 / (r || 1);
  const d = prep.graph.edges.map((e) => `M${(17 + P[e.a][0] * s).toFixed(1)} ${(17 - P[e.a][1] * s).toFixed(1)}L${(17 + P[e.b][0] * s).toFixed(1)} ${(17 - P[e.b][1] * s).toFixed(1)}`).join('');
  return `<svg viewBox="0 0 34 34" aria-hidden="true"><path d="${d}" stroke-width="1.1"/></svg>`;
}

function initStudio() {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  let reqId = 0;
  const pending = new Map();
  worker.onmessage = (ev) => { const p = pending.get(ev.data.id); if (p) { pending.delete(ev.data.id); p(ev.data); } };
  const ask = (msg, transfer = []) => new Promise((res) => { const id = ++reqId; pending.set(id, res); worker.postMessage({ ...msg, id }, transfer); });

  let viewer;
  try { viewer = new Viewer($('studioCanvas'), { pan: true, screenshots: true, autoRotateSpeed: 0.6, fit: 0.95 }); } catch (e) { $('err').hidden = false; $('err').textContent = 'WebGL is not available in this browser, so the 3D view cannot start.'; return; }

  const state = { shapeId: 'torus', exampleId: null, file: null, method: 'auto', tree: 'bfs', mesh: null, result: null, name: 'Torus', scale: null };
  let latest = 0;

  // shape buttons
  $('shapes').innerHTML = SHAPES.map((s) => {
    const p = cache(s.id);
    const even = p.stats.odd === 0;
    return `<button class="shape" role="radio" data-shape="${s.id}" title="${esc(s.name)}: ${esc(s.note)}">${shapeIcon(p)}<span>${esc(s.name)}</span><span class="eo ${even ? 'e' : 'o'}">${even ? 'even' : 'odd'}</span></button>`;
  }).join('');
  $('shapes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-shape]');
    if (!b) return;
    state.shapeId = b.dataset.shape; state.exampleId = null; state.file = null; state.name = shapeById(state.shapeId).name;
    $('drop').classList.remove('file');
    $('drop').querySelector('b').textContent = 'Upload OBJ or PLY';
    run(true);
  });

  // DNAforge example meshes (fetched once; icons drawn from the real edges)
  $('examples').innerHTML = DNAFORGE_EXAMPLES.map((x) => `<button class="shape" role="radio" data-example="${x.id}" title="DNAforge example: ${esc(x.name)}"><svg viewBox="0 0 34 34" aria-hidden="true"></svg><span>${esc(x.name)}</span><span class="eo">…</span></button>`).join('');
  Promise.all(DNAFORGE_EXAMPLES.map(async (x) => {
    try {
      const p = prepare(parseOBJ(await (await fetch(`/examples/dnaforge/${x.id}.obj`)).text()));
      const b = document.querySelector(`[data-example="${x.id}"]`);
      b.querySelector('svg').outerHTML = shapeIcon(p);
      const eo = b.querySelector('.eo');
      eo.className = 'eo ' + (p.stats.odd ? 'o' : 'e');
      eo.textContent = p.stats.odd ? 'odd' : 'even';
    } catch (e) { /* icon stays blank */ }
  }));
  $('examples').addEventListener('click', (e) => {
    const b = e.target.closest('[data-example]');
    if (!b) return;
    state.exampleId = b.dataset.example; state.shapeId = null; state.file = null;
    state.name = 'DNAforge ' + DNAFORGE_EXAMPLES.find((x) => x.id === state.exampleId).name.toLowerCase();
    $('drop').classList.remove('file');
    $('drop').querySelector('b').textContent = 'Upload OBJ or PLY';
    run(true);
  });

  // methods
  $('methods-seg').innerHTML = Object.entries(METHOD_INFO).map(([k, [name, tag]]) => `<button class="mbtn" role="radio" data-method="${k}"><span>${name}</span><small>${tag}</small></button>`).join('');
  $('methods-seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-method]');
    if (!b || b.disabled) return;
    state.method = b.dataset.method;
    run(false);
  });
  $('treeSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tree]');
    if (!b) return;
    state.tree = b.dataset.tree;
    [...$('treeSeg').children].forEach((x) => x.classList.toggle('on', x === b));
    run(false);
  });

  // display toggles
  document.querySelectorAll('[data-show]').forEach((cb) => cb.addEventListener('change', () => viewer.setShow(cb.dataset.show, cb.checked)));
  $('autorot').addEventListener('change', (e) => { viewer.controls.autoRotate = e.target.checked; });

  // player
  const playIcon = $('playIcon');
  const setIcon = () => { playIcon.setAttribute('d', viewer.playing ? 'M7 5h3v14H7zM14 5h3v14h-3z' : 'M8 5v14l11-7z'); $('playBtn').setAttribute('aria-label', viewer.playing ? 'Pause' : 'Play'); };
  $('playBtn').addEventListener('click', () => { viewer.playing ? viewer.pause() : viewer.play(); setIcon(); });
  $('scrub').addEventListener('input', (e) => { viewer.pause(); viewer.setProgress(e.target.value / 1000); setIcon(); });
  $('speedSeg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-speed]');
    if (!b) return;
    viewer.speed = +b.dataset.speed;
    [...$('speedSeg').children].forEach((x) => x.classList.toggle('on', x === b));
  });
  viewer.loop = false;
  viewer.onProgress = (p) => {
    $('scrub').value = Math.round(p * 1000);
    $('scrub').style.setProperty('--p', p * 100 + '%');
    const N = state.result?.metrics?.traversals || 0;
    $('ptime').textContent = `${fmt(Math.round(p * N))} / ${fmt(N)} passes`;
    if (p >= 1) setIcon();
  };

  // file input + drag and drop
  const loadFile = async (file) => {
    if (!file) return;
    if (file.size > 150e6) { showErr('That file is over 150 MB. Try a smaller mesh.'); return; }
    $('busy').hidden = false; $('busyText').textContent = `Reading ${file.name}…`;
    await new Promise((r) => setTimeout(r, 30));
    try {
      const buf = await file.arrayBuffer();
      state.file = { buf, fileName: file.name, key: file.name + ':' + file.size + ':' + Date.now() };
      state.shapeId = null; state.exampleId = null;
      state.name = file.name.replace(/\.(obj|ply)$/i, '');
      state.method = 'auto';
      $('drop').classList.add('file');
      $('drop').querySelector('b').textContent = file.name;
      run(true);
    } catch (err) { showErr(`Couldn't read ${file.name}: ${err.message}`); }
  };
  $('file').addEventListener('change', (e) => loadFile(e.target.files[0]));
  const stage = $('stage');
  let depth = 0;
  stage.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; stage.classList.add('dragging'); });
  stage.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; stage.classList.remove('dragging'); } });
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', (e) => { e.preventDefault(); depth = 0; stage.classList.remove('dragging'); loadFile(e.dataTransfer.files[0]); });
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('on'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('on')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); loadFile(e.dataTransfer.files[0]); });

  const showErr = (m) => { $('err').hidden = !m; $('err').textContent = m || ''; };

  function syncControls() {
    document.querySelectorAll('.shape').forEach((b) => { const on = !!((b.dataset.shape && b.dataset.shape === state.shapeId) || (b.dataset.example && b.dataset.example === state.exampleId)); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    const st = state.mesh?.stats;
    document.querySelectorAll('.mbtn').forEach((b) => {
      const m = b.dataset.method;
      const needsEven = m === 'atrail' || m === 'euler' || m === 'cycles';
      if (m === 'eulerized' && st && st.components !== 1) { b.disabled = true; b.title = 'Needs one connected piece'; b.classList.toggle('on', m === state.method); return; }
      const needsRot = m === 'atrail' || m === 'cycles';
      b.disabled = !!st && ((needsEven && (st.odd > 0 || st.components !== 1)) || (needsRot && !st.embedded));
      b.title = b.disabled ? (st.odd ? `Needs every corner even, but this mesh has ${st.odd} odd corners` : 'Needs a manifold surface with faces') : '';
      b.classList.toggle('on', m === state.method);
      b.setAttribute('aria-checked', m === state.method);
    });
    $('mdesc').textContent = METHOD_INFO[state.method][2];
    $('treeOpt').hidden = !(state.method === 'spanning' || (state.method === 'auto' && state.result?.used === 'spanning'));
    const used = state.result?.used;
    $('overlayLabel').textContent = used === 'eulerized' ? 'Doubled edges' : 'Spanning tree';
  }

  async function run(newMesh) {
    const my = ++latest;
    showErr('');
    $('busy').hidden = false;
    $('busyText').textContent = state.method === 'atrail' || state.method === 'auto' ? 'Searching for a route…' : 'Routing…';
    syncControls();
    const msg = { type: 'route', method: state.method, opts: { tree: state.tree }, wantMesh: newMesh };
    const transfer = [];
    if (state.file) {
      msg.fileKey = state.file.key;
      if (newMesh && state.file.buf) { msg.fileBuf = state.file.buf; msg.fileName = state.file.fileName; transfer.push(state.file.buf); state.file.buf = null; $('busyText').textContent = `Reading ${state.file.fileName}…`; }
    } else if (state.exampleId) msg.exampleId = state.exampleId;
    else msg.shapeId = state.shapeId;
    const t0 = performance.now();
    const out = await ask(msg, transfer);
    if (my !== latest) return;
    $('busy').hidden = true;
    if (!out.ok) { showErr((state.file ? `Couldn't route ${state.name}: ` : '') + out.error); return; }
    if (out.mesh) {
      state.mesh = out.mesh;
      viewer.setMesh(out.mesh);
      // if the new mesh can't do the chosen method, fall back to auto
      const st = out.mesh.stats;
      state.scale = +out.defaultScale.toPrecision(2);
      $('scale').value = state.scale;
      if (['atrail', 'euler', 'cycles'].includes(state.method) && (st.odd || !st.embedded)) { state.method = 'auto'; return run(false); }
    }
    const r = out.result;
    if (r.packed) { r.steps = packedSteps(r.packed); if (r.steps <= 150000) r.circuits = unpackCircuits(r.packed); }
    state.result = r.ok ? r : null;
    renderMesh();
    if (r.ok) {
      viewer.setRoute(r);
      setIcon();
      renderRoute(r, performance.now() - t0);
    } else {
      viewer.clearRoute();
      state.result = null;
      showErr(r.reason);
      renderRoute(null);
    }
    syncControls();
  }

  const stat = (v, label, cls = '') => `<div class="stat ${cls}"><b class="flash">${v}</b><span>${label}</span></div>`;

  function renderMesh() {
    const s = state.mesh.stats;
    $('mname').textContent = state.name;
    const badges = [];
    badges.push(s.closed ? '<span class="g">closed surface</span>' : s.F ? '<span>open surface</span>' : '<span>wireframe only</span>');
    if (s.genus !== null) badges.push(`<span>genus ${s.genus}${s.genus === 1 ? ' · 1 hole' : s.genus > 1 ? ` · ${s.genus} holes` : ''}</span>`);
    badges.push(s.odd ? `<span class="b">${fmt(s.odd)} odd corners</span>` : '<span class="g">all corners even</span>');
    if (s.components > 1) badges.push(`<span class="b">${s.components} pieces</span>`);
    if (s.report?.welded) badges.push(`<span>${fmt(s.report.welded)} duplicate vertices welded</span>`);
    if (s.flippedFaces) badges.push(`<span>${fmt(s.flippedFaces)} faces re-oriented</span>`);
    $('badges').innerHTML = badges.join('');
    $('meshStats').innerHTML = stat(fmt(s.V), 'corners (V)') + stat(fmt(s.E), 'edges (E)') + stat(fmt(s.F), 'faces (F)') +
      stat(s.genus ?? '—', 'genus (holes)') + stat(fmt(s.odd), 'odd corners', s.odd ? 'b' : 'g') + stat(s.components, s.components === 1 ? 'piece' : 'pieces', s.components === 1 ? '' : 'b');
    const entries = Object.entries(s.hist).map(([d, c]) => [+d, c]).sort((a, b) => a[0] - b[0]);
    const shown = entries.length > 10 ? entries.slice(0, 10) : entries;
    const max = Math.max(...shown.map((x) => x[1]));
    $('hist').innerHTML = shown.map(([d, c], i) => `<div title="${c} corners with degree ${d}"><span>${fmt(c)}</span><i class="${d % 2 ? 'o' : 'e'}" style="height:${Math.max(6, (c / max) * 46)}px;animation-delay:${i * 60}ms"></i><span>${d}</span></div>`).join('');
  }

  function renderRoute(r, wall) {
    if (!r) {
      $('routeStats').innerHTML = '';
      $('notes').innerHTML = '';
      $('checks').innerHTML = '';
      $('verified').hidden = true;
      $('search').hidden = true;
      updateDNA();
      return;
    }
    const m = r.metrics, s = state.mesh.stats;
    const per = m.traversals / s.E;
    $('routeStats').innerHTML = stat(METHOD_INFO[r.used][0], 'method used', 'name') + stat(fmt(m.traversals), 'edge passes') + stat(`×${fmt(per, per % 1 ? 1 : 0)}`, 'passes per edge') +
      stat(fmt(m.strands), m.strands === 1 ? 'strand' : 'strands', m.strands === 1 ? 'g' : '') +
      stat(m.nonAdjacentTurns === null ? '—' : fmt(m.nonAdjacentTurns), 'corner crossings', m.nonAdjacentTurns ? 'b' : m.nonAdjacentTurns === 0 ? 'g' : '') +
      stat(r.timeMs < 0.1 ? '<0.1 ms' : r.timeMs < 10 ? fmt(r.timeMs, 2) + ' ms' : fmt(r.timeMs) + ' ms', 'compute time');
    $('notes').innerHTML = (r.notes || []).map((n) => `<p>${esc(n)}</p>`).join('');
    $('checks').innerHTML = r.verify.checks.map((c, i) => `<li class="${c.pass ? '' : 'x'}" style="--i:${i}"><span>${esc(c.label)}${c.detail ? `<small>${esc(c.detail)}</small>` : ''}</span></li>`).join('');
    const v = $('verified');
    v.hidden = false;
    v.classList.toggle('fail', !r.verify.ok);
    v.textContent = r.verify.ok ? `✓ Verified · ${r.verify.checks.length} checks` : '✕ Verification failed';
    // A-trail search sparkline
    const h = r.history;
    if (h && h.length > 1) {
      $('search').hidden = false;
      const max = Math.max(...h), n = h.length;
      const pts = h.map((c, i) => `${((i / (n - 1)) * 300).toFixed(1)},${(66 - ((c - 1) / Math.max(1, max - 1)) * 60).toFixed(1)}`);
      $('spark').innerHTML = `<path class="a" d="M0,70L${pts.join('L')}L300,70Z"/><path class="l" d="M${pts.join('L')}"/>`;
    } else $('search').hidden = true;
    updateDNA();
  }

  // DNA feasibility: the worker applies the cylinder model to the current route and to the other methods
  let dnaSeq = 0;
  async function updateDNA() {
    const r = state.result;
    if (!r) { $('dnatext').textContent = ''; $('dnafill').style.width = '0'; $('dnacmp').innerHTML = ''; return; }
    const params = { scale: Math.max(0.01, +$('scale').value || state.scale || 5), minBp: Math.max(1, Math.round(+$('minbp').value || 21)), scaffold: +$('scaffold').value };
    const my = ++dnaSeq;
    const out = await ask({ type: 'dna', params });
    if (my !== dnaSeq || !out.ok) return;
    const { plan, compare } = out;
    const max = Math.max(plan.nt, plan.scaffold) * 1.15;
    $('dnafill').style.width = (plan.nt / max) * 100 + '%';
    $('dnafill').classList.toggle('over', !plan.fitsScaffold);
    const mk = $('dnafill').parentElement.querySelector('.m13');
    mk.style.left = (plan.scaffold / max) * 100 + '%';
    mk.textContent = `scaffold · ${fmt(plan.scaffold)} nt`;
    const tick = (ok) => (ok ? '<span class="ok">✓</span>' : '<span class="no">✕</span>');
    const win = plan.buildable
      ? `Under these rules this route can be built at any scale from <b>${fmt(plan.sMin, 1)}</b> to <b>${fmt(plan.sMax, 1)} nm</b> per mesh unit.`
      : `<b>No scale works for this route:</b> its shortest edge needs at least ${fmt(plan.sMin, 1)} nm per unit, but above ${fmt(plan.sMax, 1)} nm per unit the scaffold runs out.`;
    $('dnatext').innerHTML = `${tick(plan.fitsScaffold)} Scaffold needed: <b>${fmt(plan.nt)} nt</b> of ${fmt(plan.scaffold)}<br>${tick(plan.meetsMin)} Shortest edge: <b>${fmt(plan.shortestBp)} bp</b> (rule: at least ${plan.minBp})<br>${win}`;
    const name = (m) => METHOD_INFO[m][0];
    $('dnacmp').innerHTML = `<table><thead><tr><th>Method</th><th>Scaffold</th><th>Buildable at</th></tr></thead><tbody>` + compare.map((c) => c.ok
      ? `<tr class="${c.method === r.used ? 'cur' : ''}"><td>${name(c.method)}</td><td>${tick(c.fitsScaffold)} ${fmt(c.nt)} nt</td><td>${c.buildable ? `${fmt(c.sMin, 1)}–${fmt(c.sMax, 1)} nm` : '<span class="no">no scale</span>'}</td></tr>`
      : `<tr class="na"><td>${name(c.method)}</td><td colspan="2">${esc(c.reason)}</td></tr>`).join('') + '</tbody></table>';
  }
  ['scale', 'minbp', 'scaffold'].forEach((id) => $(id).addEventListener('input', () => { clearTimeout(updateDNA.t); updateDNA.t = setTimeout(updateDNA, 150); }));
  $('scaffold').innerHTML = Object.entries(SCAFFOLDS).map(([k, v]) => `<option value="${v}">${k}</option>`).join('');

  // exports
  const download = (name, data, type) => {
    const url = typeof data === 'string' && data.startsWith('data:') ? data : URL.createObjectURL(new Blob([data], { type }));
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    if (!url.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  const base = () => (state.name || 'mesh').replace(/[^\w-]+/g, '_').toLowerCase();
  $('exJson').addEventListener('click', () => {
    const r = state.result;
    if (!r) return toast('No route to export yet');
    const m = state.mesh;
    const json = {
      generator: 'WireRoute', version: 1, url: location.origin,
      mesh: { name: state.name, vertices: m.stats.V, edges: m.stats.E, faces: m.stats.F, genus: m.stats.genus, oddVertices: m.stats.odd },
      method: r.used, verified: r.verify.ok, checks: r.verify.checks, metrics: r.metrics,
      positions: m.positions, edges: m.edges,
      strands: (r.circuits || unpackCircuits(r.packed)).map((steps) => steps.map((s) => (s.type === 'stub' ? { stub: s.e, at: s.from } : { edge: s.e, from: s.from, to: s.to }))),
    };
    download(`${base()}-${r.used}-route.json`, JSON.stringify(json), 'application/json');
    toast('Route saved as JSON');
  });
  $('exObj').addEventListener('click', () => { if (!state.mesh) return; download(`${base()}.obj`, toOBJ(state.mesh.positions, state.mesh.faces, state.mesh.faces.length ? [] : state.mesh.edges), 'text/plain'); toast('Mesh saved as OBJ'); });
  $('exPng').addEventListener('click', () => { download(`${base()}-wireroute.png`, viewer.screenshot()); toast('Image saved'); });

  onVisible($('studio'), () => run(true), 0.05);
}

/* ---------- pipeline ---------- */
const PIPE = [
  ['Read the file', 'WireRoute reads Wavefront OBJ (faces and line elements) and PLY in ASCII or binary, little- or big-endian. Negative OBJ indices, texture and normal slots (f 1/2/3) and polygon faces of any size all work.', `<span class="k">const</span> raw = parseMeshFile(name, bytes)
<span class="c">// { positions: [[x,y,z]…], faces: [[i,j,k…]…], lines }</span>`],
  ['Clean it up', 'Duplicate vertices are welded at a tolerance relative to the model size. Degenerate faces are dropped. Face windings are made consistent by a breadth-first walk across shared edges, and the whole mesh is flipped if its signed volume is negative, so normals point outwards.', `cleanMesh(raw)    <span class="c">// weld, drop degenerate faces</span>
orientFaces(P, F) <span class="c">// BFS over shared edges</span>
<span class="c">// → flipped, orientable</span>`],
  ['Build the graph', 'Every face edge becomes a graph edge, shared edges counted once. WireRoute then counts corners (V), edges (E), faces (F), odd-degree corners and connected pieces, and computes the Euler characteristic V − E + F, which gives the genus: the number of holes.', `V − E + F = 2 − 2g
<span class="c">// torus: 72 − 144 + 72 = 0  →  g = 1</span>`],
  ['Order the corners', 'For each corner, WireRoute reads the faces around it to recover the cyclic order of its edges: the rotation system. That is what makes "turn to the neighbouring edge" well defined, and it is what A-trails and the tree walk use. Boundary corners and non-manifold corners are detected.', `face (p, v, q)  ⇒  next_v(v→q) = v→p
<span class="c">// chain these around v: one cycle = a clean corner</span>`],
  ['Route', 'Five routers. Hierholzer\'s Euler circuit runs in linear time. The A-trail search picks one of two "phases" at every even corner and flips phases to merge circuits; at a 4-edge corner a flip always merges two circuits. With odd corners, WireRoute first pairs them by a minimum matching on shortest paths and doubles those edges, as DNAforge does, then searches. The spanning-tree router walks around a BFS, DFS or shortest-edge tree using the rotation order.', `<span class="k">if</span> (allEven)       findATrail()             <span class="c">// ×1, no crossings</span>
<span class="k">else if</span> (embedded) eulerize(); findATrail() <span class="c">// ×1, a few ×2</span>
<span class="k">else</span>                spanningTreeRoute()      <span class="c">// ×2, always</span>`],
  ['Verify', 'A separate verifier that does not trust the router re-checks every route: every step is a real edge, the strand is continuous and closes, every edge is covered the right number of times (twice from opposite sides for tree routes), there is one strand, and for A-trails every turn goes to a neighbouring edge.', `<span class="s">✓</span> every step is a real mesh edge
<span class="s">✓</span> continuous and closed
<span class="s">✓</span> every edge used exactly once
<span class="s">✓</span> no crossings at corners`],
  ['Show and export', 'The route becomes a smooth polyline offset from the edges, with rounded corners and hairpins where tree routes turn back, drawn as glowing lines in Three.js. You can scrub through it, and export the route as JSON (vertex positions, edges and each strand step) or the cleaned mesh as OBJ.', `{ <span class="s">"method"</span>: <span class="s">"atrail"</span>, <span class="s">"verified"</span>: true,
  <span class="s">"strands"</span>: [[{ <span class="s">"edge"</span>: 0, <span class="s">"from"</span>: 0, <span class="s">"to"</span>: 1 }, …]] }`],
];
function initPipeline() {
  const show = (i) => {
    document.querySelectorAll('#pipe li').forEach((li) => li.classList.toggle('on', +li.dataset.i === i));
    const [t, p, code] = PIPE[i];
    $('pipeDetail').innerHTML = `<div><h3>${t}</h3><p>${p}</p></div><pre>${code}</pre>`;
  };
  let cur = 0, auto = true;
  $('pipe').addEventListener('click', (e) => { const li = e.target.closest('li'); if (!li) return; auto = false; cur = +li.dataset.i; show(cur); });
  show(0);
  onVisible($('pipe'), () => {
    const timer = setInterval(() => { if (!auto) return clearInterval(timer); cur = (cur + 1) % PIPE.length; show(cur); }, 4200);
  });
}

/* ---------- benchmarks ---------- */
function initBench() {
  onVisible($('bench'), () => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const rows = [];
    const body = $('benchTable').querySelector('tbody');
    body.innerHTML = '';
    const cell = (m) => m.ok ? `<td class="cell"><b>${m.ms < 0.1 ? "<0.1" : m.ms < 1 ? fmt(m.ms, 2) : fmt(m.ms, 1)} ms</b><small>${fmt(m.traversals)} passes · length ${fmt(m.length, 1)}${m.verified ? ' · ✓' : ' · ✕'}</small></td>` : `<td class="cell no">not possible</td>`;
    w.onmessage = (ev) => {
      const d = ev.data;
      if (d.partial) {
        const r = d.partial;
        rows.push(r);
        body.insertAdjacentHTML('beforeend', `<tr><td><b>${esc(r.name)}</b></td><td class="num">${r.V}</td><td class="num">${r.E}</td><td class="num ${r.odd ? 'odd' : 'even'}">${r.odd}</td>${cell(r.methods.atrail)}${cell(r.methods.eulerized)}${cell(r.methods.spanning)}</tr>`);
      } else if (d.rows) {
        const best = rows.map((r) => ({ name: r.name, m: r.methods.atrail.ok ? r.methods.atrail : r.methods.eulerized.ok ? r.methods.eulerized : r.methods.spanning, x1: r.methods.atrail.ok, mid: !r.methods.atrail.ok && r.methods.eulerized.ok }));
        const max = Math.max(...best.map((b) => b.m.length));
        $('benchBars').innerHTML = `<h4>How much strand each mesh needs</h4><p class="mute">Best route found, as total length in average edges.</p>` +
          best.map((b, i) => `<div class="brow"><span>${esc(b.name)}</span><span class="bt"><i class="${b.x1 ? 'x1' : b.mid ? 'xm' : 'x2'}" style="width:${(b.m.length / max) * 100}%;animation-delay:${i * 70}ms"></i></span><span>${fmt(b.m.length)}</span></div>`).join('') +
          `<div class="legend2"><span><i style="background:var(--mint)"></i>A-trail, each edge once</span><span><i style="background:var(--blue)"></i>A-trail with some edges doubled</span></div>`;
        w.terminate();
        benchDNAforge();
      }
    };
    w.postMessage({ type: 'bench', id: 1 });
  }, 0.1);
}

function benchDNAforge() {
  const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  const body = $('dfTable').querySelector('tbody');
  body.innerHTML = '';
  const name = (m) => ({ atrail: 'A-trail', eulerized: 'A-trail + doubled', spanning: 'Spanning tree' })[m];
  const cell = (m) => !m.ok ? '<td class="cell no">not possible</td>' :
    `<td class="cell"><b>${fmt(m.nt)} nt ${m.fitsScaffold && m.meetsMin ? '<span class="ok">✓</span>' : '<span class="no">✕</span>'}</b><small>${m.traversals} passes · ${m.buildable ? `buildable ${fmt(m.sMin, 1)}–${fmt(m.sMax, 1)} nm` : 'no scale works'}</small></td>`;
  w.onmessage = (ev) => {
    const d = ev.data;
    if (d.partial) {
      const r = d.partial;
      body.insertAdjacentHTML('beforeend', `<tr><td><b>${esc(r.name)}</b><small class="mute"> ${fmt(r.scale, 1)} nm/unit</small></td><td class="num">${r.E}</td><td class="num ${r.odd ? 'odd' : 'even'}">${r.odd}</td>${cell(r.methods.atrail)}${cell(r.methods.eulerized)}${cell(r.methods.spanning)}</tr>`);
    } else if (d.rows) w.terminate();
    void name;
  };
  w.postMessage({ type: 'bench-dnaforge', id: 2 });
}

/* ---------- boot ---------- */
initHero();
initStepper();
initScaffold();
initDegreeDemo();
initMethodCards();
initStudio();
initPipeline();
initBench();
