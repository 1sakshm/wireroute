# WireRoute

**One strand. Every edge.** WireRoute takes a 3D mesh and finds a single continuous path that runs along every edge, checks the path with an independent verifier, and animates it in the browser.

**Live:** https://wireroute.pages.dev

This is the routing problem behind DNA wireframe nanostructures: one long scaffold strand has to visit every edge of a mesh in one unbroken path. WireRoute implements the graph side of that problem. It does not design sequences or helix geometry. For full designs, see [DNAforge](https://dnaforge.org).

## What it does

- **Reads** OBJ (faces and `l` line elements, negative indices, `v/vt/vn`) and PLY (ASCII and binary, either endianness). Welds duplicate vertices, drops degenerate faces and repairs inconsistent face winding.
- **Analyses** the mesh: corners, edges, faces, connected pieces, odd-degree corners, boundary and non-manifold edges, Euler characteristic and genus. It also builds the **rotation system**, the cyclic order of edges around each corner, from the faces.
- **Routes** with five methods:

| Method | Edge passes | Needs | Notes |
|---|---|---|---|
| **A-trail** | ×1 | every corner even, manifold surface | Never crosses itself at a corner: every turn goes to a neighbouring edge (Benson et al., *Nature* 2015). Found by local search over corner phases. |
| **A-trail + doubled edges** | ×1, a few ×2 | one connected piece | For odd corners: pair them by a minimum-weight matching on shortest paths, double the edges on those paths so every degree is even, then search for an A-trail (DNAforge's approach; an Euler circuit if the mesh has no faces). |
| **Euler circuit** | ×1 | every corner even | Hierholzer's algorithm, linear time. May cross at corners. |
| **Spanning tree** | ×2 | one connected piece | Walks around a BFS, DFS or shortest-edge tree in rotation order. Tree edges are run in both directions, and other edges are reached from both ends (as in DAEDALUS, Veneziano et al., *Science* 2016). Always exists. |
| **Unmerged cycles** | ×1, several strands | every corner even | One fixed corner choice: where the A-trail search starts. |

  **Auto** uses an A-trail when every corner is even, an A-trail with doubled edges when some are odd, and a spanning-tree route if neither is found.
- **Verifies** every route independently of the router. Each step must be a real edge, the strand must be continuous and closed, every edge must be covered the right number of times (twice from opposite sides for tree routes), the route must be one strand, and for A-trails every corner turn must go to a neighbouring edge.
- **Checks it as DNA:** turns each pass along an edge into a double helix and checks two design rules, a minimum edge length in base pairs and one scaffold strand, and reports the range of sizes at which the route can be built (see below).
- **Shows** the route as a glowing strand offset from the edges, with rounded corners and hairpins, playback and scrubbing. Exports the route as JSON, the cleaned mesh as OBJ, or a PNG.

Everything runs locally in a Web Worker. Uploaded files never leave the browser.

## How the A-trail search works

At a corner with an even number of edges *d* in rotation order `r[0..d-1]`, a non-crossing pass pairs each edge with a rotation neighbour. There are exactly two ways to do this: phase 0 pairs `(0,1),(2,3),…` and phase 1 pairs `(1,2),…,(d-1,0)`. Fixing a phase at every corner splits the edges into closed circuits that never cross. The search flips phases at corners where two different circuits meet. At a degree-4 corner, such a flip always merges two circuits into one. At higher degree a flip is tested and kept if the circuit count drops, with annealing to escape local minima. Deciding whether an A-trail exists is NP-complete in general, so the search has a time budget and reports the best it found.

## Results

`npm run bench` (Node 22, median of 9 runs):

| Mesh | V | E | F | genus | odd corners | A-trail | A-trail + doubled edges | Spanning tree |
|---|---:|---:|---:|---:|---:|---|---|---|
| Tetrahedron | 4 | 6 | 4 | 0 | 4 | — | 0.35 ms · 8 passes ✓ | 0.01 ms · 12 passes ✓ |
| Cube | 8 | 12 | 6 | 0 | 8 | — | 0.43 ms · 16 passes ✓ | 0.02 ms · 24 passes ✓ |
| Octahedron | 6 | 12 | 8 | 0 | 0 | 0.01 ms · 12 passes ✓ | 0.07 ms · 12 passes ✓ | 0.01 ms · 24 passes ✓ |
| Dodecahedron | 20 | 30 | 12 | 0 | 20 | — | 151.10 ms · 40 passes ✓ | 0.02 ms · 60 passes ✓ |
| Icosahedron | 12 | 30 | 20 | 0 | 12 | — | 1.02 ms · 36 passes ✓ | 0.02 ms · 60 passes ✓ |
| Cuboctahedron | 12 | 24 | 14 | 0 | 0 | 0.03 ms · 24 passes ✓ | 0.10 ms · 24 passes ✓ | 0.02 ms · 48 passes ✓ |
| Torus | 72 | 144 | 72 | 1 | 0 | 0.08 ms · 144 passes ✓ | 0.46 ms · 144 passes ✓ | 0.09 ms · 288 passes ✓ |
| Triangle torus | 45 | 135 | 90 | 1 | 0 | 1.11 ms · 135 passes ✓ | 1.32 ms · 135 passes ✓ | 0.11 ms · 270 passes ✓ |
| Geodesic sphere | 42 | 120 | 80 | 0 | 12 | — | 2.46 ms · 132 passes ✓ | 0.09 ms · 240 passes ✓ |

"—" means the method is impossible for that mesh (odd corners). ✓ means the verifier passed.

**Scale.** A 705,000-edge triangulated torus takes about 4.5 s to prepare (weld, graph, orientation, rotation system) and about 1.2 s for a spanning-tree route, all verified. The browser accepts up to 1,000,000 edges, and routes over 60,000 steps are drawn in a lighter style.

**A-trail search on larger triangulated tori:** 15×7 (315 edges) takes about 30 ms, 21×9 (567 edges) about 20 ms, and 31×11 (1,023 edges) about 160 ms.

### A finding: some tori have no A-trail

On triangulated tori with an even number of rings (4×3, 4×4, 5×4, 6×4, 8×5, 10×5, 9×6), the search never gets below **2** circuits. For 4×3, an exhaustive check of all 2¹² corner choices confirms that the minimum really is 2, so no A-trail exists (this is in the test suite). Tori with odd ring counts in both directions (3×3, 5×3, 7×5, 9×5, 11×5, 15×7, 21×9, 31×11) all have A-trails.

## How WireRoute relates to DNAforge

[DNAforge](https://dnaforge.org) (Elonen et al., *Nucleic Acids Research* 2024; [source](https://github.com/dnaforge/dnaforge), MIT) is Aalto's design tool for nucleic-acid wireframes. It turns a mesh into a full design: route, helix cylinders, nucleotides, sequences and simulation files. WireRoute covers only the first step, the route, and adds a verifier. This comparison comes from reading DNAforge's source (`src/scripts/modules/` and `models/graph_model.ts`, December 2026).

| DNAforge method | What it does | In WireRoute |
|---|---|---|
| **AT-DNA** (Benson et al. 2015) | Makes the graph Eulerian with a minimum-weight perfect matching between odd vertices on Dijkstra shortest paths (blossom algorithm), doubles those edges, then searches for an A-trail by backtracking over left/right choices at vertices of degree > 4 with a connectivity check, and removes crossings at degree-4 vertices afterwards. Retries with up to 4 differently broken ties. | **A-trail + doubled edges.** Same Eulerization; exact matching by dynamic programming up to 20 odd vertices, greedy plus 2-opt above that (reported as near-minimum). The A-trail search is different: a local search that flips a vertex's phase where two circuits meet, with annealing. Also retries up to 4 tie-breaks. |
| **ST-DNA** (Veneziano et al. 2016) | Prim spanning tree; the route walks around it in rotation order, with a crossover midway along each non-tree edge. | **Spanning tree** (BFS, DFS or Kruskal), the same walk; non-tree edges are reached from both ends and meet in the middle. |
| **CC-DNA** | A cycle cover from a chosen rotation system: several strands. | Not implemented. WireRoute's *unmerged cycles* are a different thing: the circuits of one fixed choice of A-trail phases. |
| **ST-RNA, XT-RNA, XT-DNA** | Routings with kissing loops and RNA geometry. | Not implemented. |
| Cylinder model | Rise 0.332 nm/bp (DNA), radius 1 nm, cylinders pulled back from each vertex by r / tan(θ/2), length floor(d / rise) + 1. | Used for the DNA check below (WireRoute takes θ over all neighbouring edges, DNAforge's default only over shorter ones). |

What WireRoute adds: an independent verifier for every route, the even-ring torus finding, and the DNA feasibility window below.

## DNA design rules

Each pass of the strand along an edge is modelled as one double helix: 0.332 nm per base pair, stopped short of each corner by 1 nm / tan(θ/2) so neighbouring helices don't collide, holding floor(length / 0.332) + 1 base pairs. Two rules are checked:

1. **Every helix is at least 21 bp** (two turns; adjustable). Below that, a short helix holds little to bind to.
2. **The whole route fits one scaffold strand** (M13mp18, 7,249 nt; p7560 and p8064 also selectable).

The scale is nanometres per mesh unit, as in DNAforge. Rule 1 sets a smallest scale, rule 2 a largest one; WireRoute reports that window, or says that no scale works. This ignores sequences, staples, corner linkers and relaxation: it is a feasibility check, not a design.

### DNAforge's example meshes

`npm run dnaforge` routes the 10 meshes that ship with DNAforge (copied unchanged into `public/examples/dnaforge/`, MIT licence included), each scaled so its average edge is about 42 bp, against M13mp18 with a 21 bp minimum:

| Mesh | E | odd | scale (nm/unit) | A-trail | A-trail + doubled edges | Spanning tree |
|---|---:|---:|---:|---|---|---|
| Tetrahedron | 6 | 4 | 13.9 | — | 256 nt ✓ (2 doubled); buildable 10.1–304.3 | 384 nt ✓; buildable 10.1–204.0 |
| Cube | 12 | 8 | 7.0 | — | 576 nt ✓ (4 doubled); buildable 4.3–76.2 | 864 nt ✓; buildable 4.3–51.1 |
| Octahedron | 12 | 0 | 9.9 | 384 nt ✓; buildable 7.1–144.1 | 384 nt ✓ (0 doubled); buildable 7.1–144.1 | 768 nt ✓; buildable 7.1–73.3 |
| Bipyramid | 9 | 2 | 8.1 | — | 352 nt ✓ (2 doubled); buildable 5.8–128.3 | 576 nt ✓; buildable 5.8–79.1 |
| Icosahedron | 30 | 12 | 13.3 | — | 1,152 nt ✓ (6 doubled); buildable 9.6–66.8 | 1,920 nt ✓; buildable 9.6–41.2 |
| Dodecahedron | 30 | 20 | 19.5 | — | 1,520 nt ✓ (10 doubled); buildable 11.3–86.2 | 2,280 nt ✓; buildable 11.3–57.9 |
| 5×5 torus | 50 | 0 | 19.0 | 1,735 nt ✗; buildable 31.5–68.8 | 1,735 nt ✗ (0 doubled); buildable 31.5–68.8 | 3,470 nt ✗; buildable 31.5–36.0 |
| 3×3×3 lattice | 54 | 14 | 13.9 | — | 2,448 nt ✓ (14 doubled, Euler); buildable 8.6–37.2 | 3,888 nt ✓; buildable 8.6–24.2 |
| 4×4×4 lattice | 144 | 32 | 20.1 | — | 6,120 nt ✓ (24 doubled, Euler); buildable 13.0–23.4 | 10,560 nt ✗; buildable 13.0–14.6 |
| Bunny | 192 | 36 | 26.9 | — | 5,491 nt ✗ (21 doubled); no scale works | 10,118 nt ✗; no scale works |

✓ means both rules hold at that scale; "buildable" is the range of scales (nm per mesh unit) where they do.

- **Doubling edges instead of the whole tree saves 33–46% of the scaffold** on every mesh with odd corners, and widens the range of sizes that can be built: for the cube, up to 76 nm per unit instead of 51.
- **The rules change which route wins.** On the 4×4×4 lattice, a spanning-tree route needs 10,560 nt and does not fit in M13; doubling 24 edges needs 6,120 nt and fits. (The lattices have no faces, so there is no corner order and the doubled route is an Euler circuit, not an A-trail.)
- **Some meshes fail at the default size but work larger.** The 5×5 torus fails at 19 nm per unit because its shortest edges are too short, but every method works from 31.5 nm.
- **Some meshes can't be built under these rules at all.** On the bunny, short edges and sharp corners need more than 50 nm per unit to reach 21 bp, while the scaffold runs out above 32 nm per unit even with doubled edges.

These are WireRoute's numbers under its own simplified model, not outputs of DNAforge.

## Run it

```bash
npm install
npm run dev     # local dev server
npm test        # 42 tests: counts, genus, every router on every mesh, matching, DNA rules, DNAforge meshes
npm run dnaforge # the DNAforge table above
npm run bench   # the table above
npm run build   # static site in dist/
```

## Layout

```
src/core/        routing library: no DOM, no dependencies (about 1,000 lines)
  mesh.js        OBJ/PLY parsing, welding, face orientation, OBJ export
  graph.js       edge graph, statistics, rotation system, normals
  routes.js      Euler circuit, A-trail search, spanning-tree route, metrics
  eulerize.js    minimum matching of odd vertices, doubled edges, expanded graph
  dna.js         helix cylinder model and the DNA design rules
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
- Elonen A. et al. *DNAforge: a design tool for nucleic acid wireframe nanostructures.* Nucleic Acids Research (2024). Example meshes used under the MIT licence.
- Hierholzer C. *Über die Möglichkeit, einen Linienzug ohne Wiederholung und ohne Unterbrechung zu umfahren.* Math. Annalen 6 (1873).

## Licence

MIT
