import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { strandPolylines, pointAt, strandColor, strandHue, fastCenterline } from './geometry.js';

const BG = 0x07090f;
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export class Viewer {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.opts = { bloom: true, zoom: true, autoRotate: true, lineWidth: 3.2, ...opts };
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.screenshots });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(BG, 1);
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BG);
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.01, 1000);
    this.camera.position.set(3, 2, 5);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.enableZoom = this.opts.zoom;
    this.controls.enablePan = !!opts.pan;
    this.controls.autoRotate = this.opts.autoRotate && !reduceMotion();
    this.controls.autoRotateSpeed = opts.autoRotateSpeed ?? 0.9;

    this.scene.add(new THREE.HemisphereLight(0x9fb3ff, 0x0b0f1a, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(4, 6, 5);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff5c9a, 0.9);
    rim.position.set(-5, -2, -4);
    this.scene.add(rim);

    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.meshGroup = new THREE.Group();
    this.routeGroup = new THREE.Group();
    this.root.add(this.meshGroup, this.routeGroup);

    if (this.opts.bloom) {
      this.composer = new EffectComposer(renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.4, 0.22);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.show = { faces: true, wire: true, odd: true, tree: false, heads: true };
    this.progress = 1;
    this.playing = false;
    this.speed = 1;
    this.loop = true;
    this.duration = 7;
    this.onProgress = null;
    this.onLoopEnd = null;
    this.visible = true;
    this._last = performance.now();

    this._resize = this._resize.bind(this);
    new ResizeObserver(this._resize).observe(canvas.parentElement);
    this._resize();
    new IntersectionObserver((es) => { this.visible = es[0].isIntersecting; }, { rootMargin: '100px' }).observe(canvas);
    const tick = () => { this._frame(); this._raf = requestAnimationFrame(tick); };
    this._raf = requestAnimationFrame(tick);
  }

  _resize() {
    const el = this.canvas.parentElement;
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) { this.composer.setSize(w, h); this.composer.setPixelRatio(Math.min(window.devicePixelRatio, 2)); }
    this._dirty = true;
  }

  _clear(group) {
    for (const c of [...group.children]) {
      group.remove(c);
      c.traverse?.((o) => { o.geometry?.dispose(); if (o.material) [].concat(o.material).forEach((m) => m.dispose()); });
    }
  }

  // data: { positions, faces, edges:[[a,b]], normals, stats }
  setMesh(data) {
    this.data = data;
    this._clear(this.meshGroup);
    this._clear(this.routeGroup);
    const { positions, faces, edges, stats } = data;
    // centre and scale to radius ~1.6
    const box = new THREE.Box3();
    for (const p of positions) box.expandByPoint(new THREE.Vector3(...p));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    this.scale = 1.6 / (sphere.radius || 1);
    this.root.scale.setScalar(this.scale);
    this.root.position.copy(sphere.center).multiplyScalar(-this.scale);
    this.meanLen = stats.meanLength || 1;

    if (faces.length) {
      const tri = [];
      for (const f of faces) for (let i = 1; i + 1 < f.length; i++) tri.push(...positions[f[0]], ...positions[f[i]], ...positions[f[i + 1]]);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
      g.computeVertexNormals();
      const m = new THREE.MeshStandardMaterial({ color: 0x1c2650, roughness: 0.55, metalness: 0.15, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      this.faceMesh = new THREE.Mesh(g, m);
      this.faceMesh.renderOrder = 2;
      this.meshGroup.add(this.faceMesh);
    } else this.faceMesh = null;

    const wp = new Float32Array(edges.length * 6);
    edges.forEach(([a, b], i) => { wp.set(positions[a], i * 6); wp.set(positions[b], i * 6 + 3); });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(wp, 3));
    this.wire = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x7d8fd0, transparent: true, opacity: 0.32 }));
    this.meshGroup.add(this.wire);

    // odd-degree corners
    const odd = (stats.oddVertices || []).slice(0, 20000);
    const r = this.meanLen * 0.04;
    const sg = new THREE.SphereGeometry(r, 16, 12);
    this.oddDots = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: 0xff4d8d }), Math.max(1, odd.length));
    const mtx = new THREE.Matrix4();
    odd.forEach((v, i) => { mtx.makeTranslation(...positions[v]); this.oddDots.setMatrixAt(i, mtx); });
    this.oddDots.count = odd.length;
    this.meshGroup.add(this.oddDots);

    this._applyShow();
    this.frameCamera();
  }

  frameCamera() {
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = (1.6 / Math.sin(fov / 2)) * (this.opts.fit ?? 1.08);
    const dir = new THREE.Vector3(0.55, 0.42, 1).normalize();
    this.camera.position.copy(dir.multiplyScalar(dist));
    this.camera.near = dist / 100;
    this.camera.far = dist * 10;
    this.camera.updateProjectionMatrix();
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = dist * 0.3;
    this.controls.maxDistance = dist * 3;
    this.controls.update();
  }

  // result: { circuits, used, inTree }
  setRoute(result, { animate = true } = {}) {
    this._clear(this.routeGroup);
    this.result = result;
    const { positions, normals, edges } = this.data;
    const double = result.used === 'spanning';
    this.fast = null;
    if (!result.circuits && result.packed) return this._setFastRoute(result, double, animate);
    const polys = strandPolylines(positions, normals, edges, result.circuits, { double, meanLen: this.meanLen });
    this.polys = polys;
    const multi = polys.length > 1;
    // collect segments, ordered by arc parameter so several strands grow together
    const segs = [];
    polys.forEach((p, ci) => { for (let i = 0; i + 1 < p.pts.length; i++) segs.push([p.t[i + 1], ci, i]); });
    if (multi) segs.sort((a, b) => a[0] - b[0]);
    const pos = new Float32Array(segs.length * 6);
    const col = new Float32Array(segs.length * 6);
    this.segT = new Float32Array(segs.length);
    segs.forEach(([t, ci, i], k) => {
      const p = polys[ci];
      pos.set(p.pts[i], k * 6);
      pos.set(p.pts[i + 1], k * 6 + 3);
      const c0 = multi ? strandHue(ci) : strandColor(p.t[i]);
      const c1 = multi ? c0 : strandColor(p.t[i + 1]);
      col.set(c0, k * 6);
      col.set(c1, k * 6 + 3);
      this.segT[k] = t;
    });
    const g = new LineSegmentsGeometry();
    g.setPositions(pos);
    g.setColors(col);
    const m = new LineMaterial({ vertexColors: true, linewidth: segs.length > 200000 ? 1.4 : segs.length > 40000 ? 2.2 : this.opts.lineWidth, worldUnits: false, alphaToCoverage: false });
    this.strand = new LineSegments2(g, m);
    this.strand.renderOrder = 1;
    this.strand.frustumCulled = false;
    this.routeGroup.add(this.strand);
    this.segCount = segs.length;

    // glowing heads, one per strand (up to 48)
    const nh = Math.min(polys.length, 48);
    const hg = new THREE.SphereGeometry(this.meanLen * 0.085, 20, 14);
    this.heads = new THREE.InstancedMesh(hg, new THREE.MeshBasicMaterial({ color: 0xffffff }), nh);
    for (let i = 0; i < nh; i++) {
      const c = multi ? strandHue(i) : [1, 1, 1];
      this.heads.setColorAt(i, new THREE.Color(c[0] * 1.4, c[1] * 1.4, c[2] * 1.4));
    }
    this.routeGroup.add(this.heads);

    // spanning tree overlay
    const overlay = result.inTree || result.doubledEdges;
    if (overlay) {
      const tp = [];
      edges.forEach(([a, b], i) => { if (overlay[i]) tp.push(...positions[a], ...positions[b]); });
      const tg = new LineSegmentsGeometry();
      tg.setPositions(tp);
      this.treeLines = new LineSegments2(tg, new LineMaterial({ color: 0xffd166, linewidth: 1.6, transparent: true, opacity: 0.85 }));
      this.routeGroup.add(this.treeLines);
    } else this.treeLines = null;

    this._applyShow();
    if (animate && !reduceMotion()) { this.progress = 0; this.playing = true; } else { this.progress = 1; this.playing = false; }
    this._applyProgress();
  }

  // Very large routes: one plain line strip, two vertices per step, no corner smoothing.
  _setFastRoute(result, double, animate) {
    const pts = fastCenterline(this.data.positions, this.data.normals, result.packed, { double, meanLen: this.meanLen });
    const n = pts.length / 3;
    const col = new Float32Array(pts.length);
    for (let i = 0; i < n; i++) col.set(strandColor(i / n), i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    line.frustumCulled = false;
    this.routeGroup.add(line);
    this.fast = { line, pts, n };
    this.strand = null;
    const hg = new THREE.SphereGeometry((1.6 / this.scale) * 0.025, 16, 12);
    this.heads = new THREE.InstancedMesh(hg, new THREE.MeshBasicMaterial({ color: 0xffffff }), 1);
    this.routeGroup.add(this.heads);
    const overlay = result.inTree || result.doubledEdges;
    if (overlay) {
      const tp = [];
      this.data.edges.forEach(([a, b], i) => { if (overlay[i]) tp.push(...this.data.positions[a], ...this.data.positions[b]); });
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
      this.treeLines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.8 }));
      this.routeGroup.add(this.treeLines);
    } else this.treeLines = null;
    this._applyShow();
    if (animate && !reduceMotion()) { this.progress = 0; this.playing = true; } else { this.progress = 1; this.playing = false; }
    this._applyProgress();
  }

  clearRoute() { this._clear(this.routeGroup); this.strand = null; this.fast = null; this.result = null; }

  setShow(k, v) { this.show[k] = v; this._applyShow(); }
  _applyShow() {
    if (this.faceMesh) this.faceMesh.visible = this.show.faces;
    if (this.wire) this.wire.visible = this.show.wire;
    if (this.oddDots) this.oddDots.visible = this.show.odd;
    if (this.treeLines) this.treeLines.visible = this.show.tree;
    if (this.heads) this.heads.visible = this.show.heads;
  }

  setProgress(p) { this.progress = Math.min(1, Math.max(0, p)); this._applyProgress(); }

  _applyProgress() {
    if (this.fast) {
      const { line, pts, n } = this.fast;
      const k = this.progress >= 1 ? n : Math.floor(this.progress * n);
      line.geometry.setDrawRange(0, k);
      const i = Math.min(n - 1, Math.max(0, k - 1));
      const s = this.progress >= 1 && !this.playing ? 0.0001 : 1;
      this.heads.setMatrixAt(0, new THREE.Matrix4().makeScale(s, s, s).setPosition(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]));
      this.heads.instanceMatrix.needsUpdate = true;
      this.onProgress?.(this.progress);
      return;
    }
    if (!this.strand) return;
    // number of segments whose end parameter is <= progress
    const T = this.segT;
    let lo = 0, hi = T.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (T[mid] <= this.progress + 1e-9) lo = mid + 1; else hi = mid; }
    this.strand.geometry.instanceCount = this.progress >= 1 ? this.segCount : lo;
    const mtx = new THREE.Matrix4();
    for (let i = 0; i < this.heads.count; i++) {
      const p = pointAt(this.polys[i], this.progress);
      const s = this.progress >= 1 && !this.playing ? 0.0001 : 1;
      mtx.makeScale(s, s, s).setPosition(p[0], p[1], p[2]);
      this.heads.setMatrixAt(i, mtx);
    }
    this.heads.instanceMatrix.needsUpdate = true;
    this.onProgress?.(this.progress);
  }

  _frame() {
    const now = performance.now();
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    if (!this.visible || document.hidden) return;
    if (this.playing && (this.strand || this.fast)) {
      const steps = this.result.metrics?.traversals || 50;
      const dur = this.duration * Math.min(2.2, Math.max(0.7, Math.sqrt(steps / 60)));
      this.progress += (dt * this.speed) / dur;
      if (this.progress >= 1) {
        if (this.loop) { this.progress = 1; this._applyProgress(); this.playing = false; this._holdUntil = now + 1600; }
        else { this.progress = 1; this.playing = false; }
      }
      this._applyProgress();
    } else if (this._holdUntil && now > this._holdUntil) {
      this._holdUntil = 0;
      if (this.onLoopEnd) this.onLoopEnd();
      else if (this.loop) { this.progress = 0; this.playing = true; }
    }
    this.controls.update();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  play() { if (this.progress >= 1) this.progress = 0; this.playing = true; this._holdUntil = 0; }
  pause() { this.playing = false; this._holdUntil = 0; }

  screenshot() {
    this._frame();
    return this.canvas.toDataURL('image/png');
  }
}
