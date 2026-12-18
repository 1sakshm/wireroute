// Independent checks on a finished route. Nothing here trusts the router: it only looks at
// the steps and the graph.

export function verifyRoute(graph, rotInfo, circuits, method) {
  const checks = [];
  const add = (label, pass, detail = '') => checks.push({ label, pass, detail });
  const E = graph.edges.length;

  // 1. every step follows a real edge of the mesh
  let realEdges = true;
  for (const steps of circuits) for (const s of steps) {
    const e = graph.edges[s.e];
    if (!e || !((e.a === s.from && e.b === s.to) || (e.b === s.from && e.a === s.to))) realEdges = false;
  }
  add('Every step follows a real mesh edge', realEdges);

  // 2. continuity and closure
  let continuous = true;
  for (const steps of circuits) {
    if (!steps.length) { continuous = false; continue; }
    const at = (s) => (s.type === 'stub' ? s.from : s.to);
    for (let k = 0; k < steps.length; k++) {
      const s = steps[k], t = steps[(k + 1) % steps.length];
      if (at(s) !== t.from) continuous = false;
    }
  }
  add(circuits.length === 1 ? 'The strand is continuous and closes on itself' : 'Each strand is continuous and closed', continuous);

  // 3. coverage (flat arrays: fast on very large meshes)
  const full = new Int32Array(E), stub = new Int32Array(E);
  const firstFull = new Int32Array(E).fill(-1), firstStub = new Int32Array(E).fill(-1);
  let ok = true;
  for (const steps of circuits) for (const s of steps) {
    if (s.type === 'stub') {
      if (stub[s.e] === 1 && firstStub[s.e] === s.from) ok = false; // both stubs from the same end
      if (stub[s.e] === 0) firstStub[s.e] = s.from;
      stub[s.e]++;
    } else {
      if (full[s.e] === 1 && firstFull[s.e] === s.from) ok = false; // same direction twice
      if (full[s.e] === 0) firstFull[s.e] = s.from;
      full[s.e]++;
    }
  }
  if (method === 'spanning') {
    for (let e = 0; e < E && ok; e++) if (!((full[e] === 2 && stub[e] === 0) || (full[e] === 0 && stub[e] === 2))) ok = false;
    add('Every edge is covered exactly twice, once from each side', ok, `${E.toLocaleString('en-US')} edges`);
  } else {
    ok = true;
    for (let e = 0; e < E && ok; e++) if (full[e] !== 1 || stub[e] !== 0) ok = false;
    add('Every edge is used exactly once', ok, `${E.toLocaleString('en-US')} edges`);
  }

  // 4. single strand
  if (method !== 'cycles') add('One single strand', circuits.length === 1, `${circuits.length} strand${circuits.length === 1 ? '' : 's'}`);

  // 5. corner rule for corner-turn methods
  if ((method === 'atrail' || method === 'cycles') && rotInfo && rotInfo.ok) {
    let ok = true;
    for (const steps of circuits) for (let k = 0; k < steps.length; k++) {
      const s = steps[k], t = steps[(k + 1) % steps.length];
      const v = s.to, d = rotInfo.rot[v].length;
      if (d <= 2) continue;
      const diff = (rotInfo.posOf(v, s.e) - rotInfo.posOf(v, t.e) + d) % d;
      if (diff !== 1 && diff !== d - 1) ok = false;
    }
    add('Every corner turn goes to a neighbouring edge (no crossings)', ok);
  }
  return { ok: checks.every((c) => c.pass), checks };
}
