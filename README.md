# WireRoute

**One strand. Every edge.** WireRoute takes a 3D mesh and finds a single continuous path that runs along every edge, checks the path with an independent verifier, and animates it in the browser.

**Live:** https://wireroute.pages.dev

This is the routing problem behind DNA wireframe nanostructures: one long scaffold strand has to visit every edge of a mesh in one unbroken path. WireRoute implements the graph side of that problem. It does not design sequences or helix geometry. For full designs, see [DNAforge](https://dnaforge.org).

## What it does

- **Reads** OBJ (faces and `l` line elements, negative indices, `v/vt/vn`) and PLY (ASCII and binary, either endianness). Welds duplicate vertices, drops degenerate faces and repairs inconsistent face winding.
- **Analyses** the mesh: corners, edges, faces, connected pieces, odd-degree corners, boundary and non-manifold edges, Euler characteristic and genus. It also builds the **rotation system**, the cyclic order of edges around each corner, from the faces.
- **Routes** with four methods:

| Method | Edge passes | Needs | Notes |
|---|---|---|---|
| **A-trail** | ×1 | every corner even, manifold surface | Never crosses itself at a corner: every turn goes to a neighbouring edge (Benson et al., *Nature* 2015). Found by local search over corner phases. |
| **Euler circuit** | ×1 | every corner even | Hierholzer's algorithm, linear time. May cross at corners. |
| **Spanning tree** | ×2 | one connected piece | Walks around a BFS, DFS or shortest-edge tree in rotation order. Tree edges are run in both directions, and other edges are reached from both ends (as in DAEDALUS, Veneziano et al., *Science* 2016). Always exists. |
| **Unmerged cycles** | ×1, several strands | every corner even | One fixed corner choice: where the A-trail search starts. |

  **Auto** tries an A-trail first, then falls back to a spanning-tree route.
- **Verifies** every route independently of the router. Each step must be a real edge, the strand must be continuous and closed, every edge must be covered the right number of times (twice from opposite sides for tree routes), the route must be one strand, and for A-trails every corner turn must go to a neighbouring edge.
- **Shows** the route as a glowing strand offset from the edges, with rounded corners and hairpins, playback and scrubbing. Exports the route as JSON, the cleaned mesh as OBJ, or a PNG.

Everything runs locally in a Web Worker. Uploaded files never leave the browser.

## How the A-trail search works

At a corner with an even number of edges *d* in rotation order `r[0..d-1]`, a non-crossing pass pairs each edge with a rotation neighbour. There are exactly two ways to do this: phase 0 pairs `(0,1),(2,3),…` and phase 1 pairs `(1,2),…,(d-1,0)`. Fixing a phase at every corner splits the edges into closed circuits that never cross. The search flips phases at corners where two different circuits meet. At a degree-4 corner, such a flip always merges two circuits into one. At higher degree a flip is tested and kept if the circuit count drops, with annealing to escape local minima. Deciding whether an A-trail exists is NP-complete in general, so the search has a time budget and reports the best it found.

## Results

`npm run bench` (Node 22, median of 9 runs):

| Mesh | V | E | F | genus | odd corners | A-trail | Euler circuit | Spanning tree |
|---|---:|---:|---:|---:|---:|---|---|---|
| Tetrahedron | 4 | 6 | 4 | 0 | 4 | — | — | 0.06 ms · 12 passes ✓ |
| Cube | 8 | 12 | 6 | 0 | 8 | — | — | 0.02 ms · 24 passes ✓ |
| Octahedron | 6 | 12 | 8 | 0 | 0 | 0.06 ms · 12 passes ✓ | 0.02 ms · 12 passes ✓ | 0.03 ms · 24 passes ✓ |
| Dodecahedron | 20 | 30 | 12 | 0 | 20 | — | — | 0.05 ms · 60 passes ✓ |
| Icosahedron | 12 | 30 | 20 | 0 | 12 | — | — | 0.05 ms · 60 passes ✓ |
| Cuboctahedron | 12 | 24 | 14 | 0 | 0 | 0.10 ms · 24 passes ✓ | 0.03 ms · 24 passes ✓ | 0.03 ms · 48 passes ✓ |
| Torus (12×6 quads) | 72 | 144 | 72 | 1 | 0 | 0.31 ms · 144 passes ✓ | 0.16 ms · 144 passes ✓ | 0.16 ms · 288 passes ✓ |
| Triangle torus (9×5) | 45 | 135 | 90 | 1 | 0 | 1.79 ms · 135 passes ✓ | 0.18 ms · 135 passes ✓ | 0.17 ms · 270 passes ✓ |
| Geodesic sphere | 42 | 120 | 80 | 0 | 12 | — | — | 0.15 ms · 240 passes ✓ |

"—" means the method is impossible for that mesh (odd corners). ✓ means the verifier passed.

**Scale.** A 705,000-edge triangulated torus takes about 4.5 s to prepare (weld, graph, orientation, rotation system) and about 1.2 s for a spanning-tree route, all verified. The browser accepts up to 1,000,000 edges, and routes over 60,000 steps are drawn in a lighter style.

**A-trail search on larger triangulated tori:** 15×7 (315 edges) takes about 30 ms, 21×9 (567 edges) about 20 ms, and 31×11 (1,023 edges) about 160 ms.

### A finding: some tori have no A-trail

On triangulated tori with an even number of rings (4×3, 4×4, 5×4, 6×4, 8×5, 10×5, 9×6), the search never gets below **2** circuits. For 4×3, an exhaustive check of all 2¹² corner choices confirms that the minimum really is 2, so no A-trail exists (this is in the test suite). Tori with odd ring counts in both directions (3×3, 5×3, 7×5, 9×5, 11×5, 15×7, 21×9, 31×11) all have A-trails.

## Run it

```bash
npm install
npm run dev     # local dev server
npm test        # 35 tests: counts, genus, every router on every mesh, parsers, verifier
npm run bench   # the table above
npm run build   # static site in dist/
```

## Layout

```
src/core/        routing library: no DOM, no dependencies (about 1,000 lines)
  mesh.js        OBJ/PLY parsing, welding, face orientation, OBJ export
  graph.js       edge graph, statistics, rotation system, normals
  routes.js      Euler circuit, A-trail search, spanning-tree route, metrics
  verify.js      independent route verifier
  shapes.js      exact Platonic solids, cuboctahedron, tori, geodesic sphere
src/worker.js    runs parsing and routing off the main thread
src/geometry.js  route to smooth offset polylines
src/viewer.js    Three.js renderer (fat lines, bloom, playback)
src/diagrams.js  the 2D explainer diagrams, computed by the same core
test/            node:test suite
```

## References

- Benson E. et al. *DNA rendering of polyhedral meshes at the nanoscale.* Nature 523, 441–444 (2015).
- Veneziano R. et al. *Designer nanoscale DNA assemblies programmed from the top down.* Science 352, 1534 (2016).
- Elonen A. et al. *DNAforge: a design tool for nucleic acid wireframe nanostructures.* Nucleic Acids Research (2024).
- Hierholzer C. *Über die Möglichkeit, einen Linienzug ohne Wiederholung und ohne Unterbrechung zu umfahren.* Math. Annalen 6 (1873).

## Licence

MIT
