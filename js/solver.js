function endpointToBase(ep) { return ep.startsWith("S:") ? "B:" + ep.split(":")[1] : ep; }

  function rebuildTopologyAndAnalyze() {
    const parent = {};
    BASE_NODES.forEach(n => { parent[n] = n; });
    function find(x) { return parent[x] === x ? x : (parent[x] = find(parent[x])); }
    function union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent[rb] = ra; }
    state.cables.forEach(c => union(endpointToBase(c.from), endpointToBase(c.to)));

    const gndRoot = find("J:PSU-");
    const nodeIndex = {};
    let numNodes = 0;
    BASE_NODES.forEach(bn => {
      const r = find(bn);
      if (r === gndRoot) nodeIndex[r] = -1;
      else if (nodeIndex[r] === undefined) nodeIndex[r] = numNodes++;
    });
    const getIdx = (ep) => nodeIndex[find(endpointToBase(ep))];

    const wParent = {};
    BASE_NODES.forEach(n => { wParent[n] = n; });
    function wireFind(x) { return wParent[x] === x ? x : (wParent[x] = wireFind(wParent[x])); }
    function wireUnion(a, b) { const ra = wireFind(a), rb = wireFind(b); if (ra !== rb) wParent[rb] = ra; }
    state.cables.forEach(c => wireUnion(endpointToBase(c.from), endpointToBase(c.to)));
    state.modules.forEach(m => {
      if (m.spec.type === "jumper" || ((m.spec.type === "switch" || m.spec.type === "pushbutton") && m.closed) || (m.spec.type === "fuse" && !m.blown)) {
        wireUnion(endpointToBase(m.sockA), endpointToBase(m.sockB));
      }
    });

    let hasNonLinear = false;
    const activeEdges = [];
    state.modules.forEach(m => {
      const t = m.spec.type;
      if (t === "diode" || t === "zener" || t === "led" || t === "lamp") hasNonLinear = true;
      if (t !== "jumper" && t !== "switch" && t !== "pushbutton" && t !== "fuse") {
        const u = wireFind(endpointToBase(m.sockA)), v = wireFind(endpointToBase(m.sockB));
        if (u !== v) activeEdges.push({ mod: m, u, v });
      }
    });

    const pRoot = wireFind("J:PSU+"), nRoot = wireFind("J:PSU-");
    const adj = {};
    activeEdges.forEach(e => { (adj[e.u] = adj[e.u] || []).push(e); (adj[e.v] = adj[e.v] || []).push(e); });

    const bfs = (start) => {
      const vis = new Set([start]), q = [start];
      while (q.length) {
        const cur = q.shift();
        (adj[cur] || []).forEach(e => { const nxt = e.u === cur ? e.v : e.u; if (!vis.has(nxt)) { vis.add(nxt); q.push(nxt); } });
      }
      return vis;
    };

    const fromP = bfs(pRoot);
    const closedEdges = fromP.has(nRoot) ? activeEdges.filter(e => fromP.has(e.u) && fromP.has(e.v)) : [];
    let label = "Circuit ouvert", cls = "topo-open";
    const relations = {};

    if (closedEdges.length === 1) { label = "Boucle simple (1 dipôle)"; cls = "topo-series"; }
    else if (closedEdges.length >= 2) {
      const pairGroups = {}, deg = {};
      closedEdges.forEach(e => {
        const key = e.u < e.v ? `${e.u}|${e.v}` : `${e.v}|${e.u}`;
        (pairGroups[key] = pairGroups[key] || []).push(e.mod);
        deg[e.u] = (deg[e.u] || 0) + 1;
        deg[e.v] = (deg[e.v] || 0) + 1;
      });
      const hasParallel = Object.values(pairGroups).some(g => g.length >= 2);
      const intermediateBranch = Object.entries(deg).some(([node, d]) => node !== pRoot && node !== nRoot && d > 2);
      const allSamePair = Object.keys(pairGroups).length === 1;

      if (allSamePair && hasParallel) { label = "Montage en Dérivation"; cls = "topo-parallel"; }
      else if (!hasParallel && !intermediateBranch && (deg[pRoot] || 0) === 1 && (deg[nRoot] || 0) === 1) { label = "Montage en Série"; cls = "topo-series"; }
      else { label = "Montage Mixte"; cls = "topo-mixed"; }

      closedEdges.forEach(e => {
        const key = e.u < e.v ? `${e.u}|${e.v}` : `${e.v}|${e.u}`;
        const parPeers = (pairGroups[key] || []).filter(m => m.id !== e.mod.id).map(m => m.spec.label);
        const parts = [];
        if (parPeers.length) parts.push("En dérivation avec : " + parPeers.join(", "));
        if (deg[e.u] === 2 || deg[e.v] === 2) {
          const serPeers = closedEdges
            .filter(o => o.mod.id !== e.mod.id && ((deg[e.u] === 2 && (o.u === e.u || o.v === e.u)) || (deg[e.v] === 2 && (o.u === e.v || o.v === e.v))))
            .map(o => o.mod.spec.label);
          if (serPeers.length) parts.push("En série avec : " + [...new Set(serPeers)].join(", "));
        }
        relations[e.mod.id] = parts.join(" · ");
      });
    }

    state.circuitAnalysis = { label, cls, relations };
    topoBadge.textContent = label;
    topoBadge.className = "topo-badge " + cls;

    state.topoCache = {
      find, wireFind, nodeIndex, numNodes, getIdx, hasNonLinear,
      psuPos: getIdx("J:PSU+"), psuNeg: getIdx("J:PSU-"),
      dmmP: getIdx("J:DMM+"), dmmN: getIdx("J:DMM-"),
      oscCh1: getIdx("J:OSC_CH1"), oscCh2: getIdx("J:OSC_CH2"), oscGnd: getIdx("J:OSC_GND")
    };
    state.topoDirty = false;
  }

  const _mnaPool = { cap: 0, A: [], z: null, x: null };
  function getMnaBuffers(n) {
    if (_mnaPool.cap < n) {
      _mnaPool.cap = n;
      _mnaPool.A = Array.from({ length: n }, () => new Float64Array(n));
      _mnaPool.z = new Float64Array(n);
      _mnaPool.x = new Float64Array(n);
    }
    for (let i = 0; i < n; i++) {
      _mnaPool.A[i].fill(0, 0, n);
      _mnaPool.z[i] = 0;
    }
    return _mnaPool;
  }

  function solveGaussian(A, b, n = b.length) {
    for (let i = 0; i < n; i++) {
      let maxR = i, maxV = Math.abs(A[i][i]);
      for (let r = i + 1; r < n; r++) {
        const v = Math.abs(A[r][i]);
        if (v > maxV) { maxV = v; maxR = r; }
      }
      if (maxV < 1e-14) continue;
      if (maxR !== i) {
        const tmp = A[i]; A[i] = A[maxR]; A[maxR] = tmp;
        const tb = b[i]; b[i] = b[maxR]; b[maxR] = tb;
      }
      const piv = A[i][i];
      for (let r = i + 1; r < n; r++) {
        const f = A[r][i] / piv;
        if (f === 0) continue;
        for (let c = i + 1; c < n; c++) A[r][c] -= f * A[i][c];
        b[r] -= f * b[i];
      }
    }
    const x = _mnaPool.x && _mnaPool.x.length >= n ? _mnaPool.x : new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let s = b[i];
      for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
      const d = A[i][i];
      x[i] = (d > -1e-14 && d < 1e-14) ? 0 : s / d;
    }
    return x;
  }

  function getLdrR(mod) {
    const rD = mod.spec.rDark || 100000, rL = mod.spec.rLight || 200;
    return rD * Math.pow(rL / rD, Math.min(1, Math.max(0, mod.light ?? 0.5)));
  }

  function getLampR(mod, vAbs) {
    const rC = mod.spec.rCold || 4, rH = mod.spec.rHot || 20, vN = mod.spec.vNom || 6;
    return rC + (rH - rC) * Math.min(1, Math.sqrt(Math.max(0, vAbs) / vN));
  }

  function getPsuInstantVoltage(t) {
    if (!state.psu.on) return 0;
    const v = state.psu.voltage, f = state.psu.freq;
    if (state.psu.wave === "dc") return v;
    const phase = (t * f) % 1;
    if (state.psu.wave === "sine") return v * Math.sin(2 * Math.PI * phase);
    if (state.psu.wave === "square") return phase < 0.5 ? v : -v;
    if (state.psu.wave === "triangle") return phase < 0.25 ? 4 * v * phase : phase < 0.75 ? 2 * v - 4 * v * phase : -4 * v + 4 * v * phase;
    return v;
  }

  function stepSimulation(dt) {
    if (state.topoDirty || !state.topoCache) rebuildTopologyAndAnalyze();
    const tc = state.topoCache;
    const { numNodes, getIdx, hasNonLinear, psuPos, psuNeg, dmmP, dmmN, oscCh1, oscCh2, oscGnd, wireFind } = tc;
    const hasPsu = state.psu.on;
    const hasOhmMeter = !state.psu.on && state.dmm.mode === "OHM";
    const totalVars = numNodes + (hasPsu ? 1 : 0) + (hasOhmMeter ? 1 : 0);

    if (totalVars === 0) { state.psu.current = 0; return; }

    const psuV = getPsuInstantVoltage(state.simTime);
    const maxIter = hasNonLinear ? 16 : 1;
    const vPrev = new Array(totalVars).fill(0);
    let solution = vPrev;

    for (let iter = 0; iter < maxIter; iter++) {
      const { A, z } = getMnaBuffers(totalVars);
      for (let i = 0; i < numNodes; i++) A[i][i] += 1e-9;

      const stampG = (n1, n2, g) => { if (n1 >= 0) A[n1][n1] += g; if (n2 >= 0) A[n2][n2] += g; if (n1 >= 0 && n2 >= 0) { A[n1][n2] -= g; A[n2][n1] -= g; } };
      const stampI = (n1, n2, iVal) => { if (n1 >= 0) z[n1] -= iVal; if (n2 >= 0) z[n2] += iVal; };

      stampG(dmmP, dmmN, state.dmm.mode === "mA" ? 10 : 1e-7);
      stampG(oscCh1, oscGnd, 1e-6);
      stampG(oscCh2, oscGnd, 1e-6);

      for (let mIdx = 0; mIdx < state.modules.length; mIdx++) {
        const mod = state.modules[mIdx];
        const nA = getIdx(mod.sockA), nB = getIdx(mod.sockB);
        if (nA === nB) continue;
        const t = mod.spec.type;
        if (t === "jumper") stampG(nA, nB, 100);
        else if (t === "switch" || t === "pushbutton") stampG(nA, nB, mod.closed ? 100 : 1e-9);
        else if (t === "fuse") stampG(nA, nB, mod.blown ? 1e-9 : (1 / (mod.spec.rOn || 0.2)));
        else if (t === "resistor") stampG(nA, nB, 1 / Math.max(0.01, mod.spec.value));
        else if (t === "pot") stampG(nA, nB, 1 / Math.max(1, mod.ratio * mod.spec.maxR));
        else if (t === "ldr") stampG(nA, nB, 1 / Math.max(1, getLdrR(mod)));
        else if (t === "lamp") {
          const vd = Math.abs((nA >= 0 ? vPrev[nA] : 0) - (nB >= 0 ? vPrev[nB] : 0));
          stampG(nA, nB, 1 / Math.max(0.5, getLampR(mod, vd)));
        }
        else if (t === "capacitor" || t === "capacitor_np") { const gC = mod.spec.value / Math.max(1e-5, dt); stampG(nA, nB, gC); stampI(nB, nA, gC * (mod.vCap || 0)); }
        else if (t === "inductor") {
          const rL = mod.spec.rSeries || 1, xL = (mod.spec.value || 10e-3) / Math.max(1e-5, dt);
          const gL = 1 / (rL + xL);
          stampG(nA, nB, gL);
          stampI(nA, nB, gL * xL * (mod.iL || 0));
        }
        else if (t === "diode" || t === "zener" || t === "led") {
          const vd = (nA >= 0 ? vPrev[nA] : 0) - (nB >= 0 ? vPrev[nB] : 0);
          const vf = mod.spec.vf || 0.7, vz = mod.spec.vz || 1e6;
          if (vd > vf) { stampG(nA, nB, 0.2); stampI(nA, nB, -0.2 * vf); }
          else if (t === "zener" && vd < -vz) { stampG(nA, nB, 0.2); stampI(nA, nB, 0.2 * vz); }
          else stampG(nA, nB, 1e-7);
        }
      }

      if (hasPsu) {
        const k = numNodes;
        if (psuPos >= 0) { A[psuPos][k] += 1; A[k][psuPos] += 1; }
        if (psuNeg >= 0) { A[psuNeg][k] -= 1; A[k][psuNeg] -= 1; }
        A[k][k] -= 0.2; z[k] = psuV;
      }

      if (hasOhmMeter) {
        const k = numNodes + (hasPsu ? 1 : 0);
        if (dmmP >= 0) { A[dmmP][k] += 1; A[k][dmmP] += 1; }
        if (dmmN >= 0) { A[dmmN][k] -= 1; A[k][dmmN] -= 1; }
        A[k][k] -= 100; z[k] = 1.0;
      }

      solution = solveGaussian(A, z, totalVars);
      if (!hasNonLinear) break;
      let maxDiff = 0;
      for (let i = 0; i < numNodes; i++) { const d = Math.abs(solution[i] - vPrev[i]); if (d > maxDiff) maxDiff = d; vPrev[i] = vPrev[i] + 0.7 * (solution[i] - vPrev[i]); }
      if (maxDiff < 1e-4) break;
    }

    const getV = (ep) => { const idx = getIdx(ep); return idx >= 0 ? (solution[idx] || 0) : 0; };
    for (let b = 0; b < 24; b++) { const idx = getIdx("B:" + b); state.nodeVoltagesByRoot[wireFind("B:" + b)] = idx >= 0 ? (solution[idx] || 0) : 0; }

    if (hasPsu) { const iPsu = -(solution[numNodes] || 0); state.psu.current = iPsu; state.psu.limiting = Math.abs(iPsu) > 1.0; }
    else { state.psu.current = 0; state.psu.limiting = false; }

    let anyOverload = false;
    for (let mIdx = 0; mIdx < state.modules.length; mIdx++) {
      const mod = state.modules[mIdx];
      const v = getV(mod.sockA) - getV(mod.sockB);
      let i = 0; const t = mod.spec.type;
      if (t === "jumper") i = v * 100;
      else if (t === "switch" || t === "pushbutton") i = mod.closed ? v * 100 : 0;
      else if (t === "fuse") i = mod.blown ? 0 : (v / (mod.spec.rOn || 0.2));
      else if (t === "resistor") i = v / Math.max(0.01, mod.spec.value);
      else if (t === "pot") i = v / Math.max(1, mod.ratio * mod.spec.maxR);
      else if (t === "ldr") i = v / Math.max(1, getLdrR(mod));
      else if (t === "lamp") i = v / Math.max(0.5, getLampR(mod, Math.abs(v)));
      else if (t === "capacitor" || t === "capacitor_np") { const gC = mod.spec.value / Math.max(1e-5, dt); i = gC * (v - (mod.vCap || 0)); mod.vCap = v; }
      else if (t === "inductor") {
        const rL = mod.spec.rSeries || 1, xL = (mod.spec.value || 10e-3) / Math.max(1e-5, dt);
        const gL = 1 / (rL + xL);
        i = gL * v + gL * xL * (mod.iL || 0);
        mod.iL = i;
      }
      else if (t === "diode" || t === "zener" || t === "led") {
        const vf = mod.spec.vf || 0.7, vz = mod.spec.vz || 1e6;
        if (v > vf) i = (v - vf) * 0.2; else if (t === "zener" && v < -vz) i = (v + vz) * 0.2; else i = v * 1e-7;
      }
      mod.lastV = v; mod.lastI = i; mod.lastP = Math.abs(v * i); mod.overloaded = false;
      if (t === "resistor" && mod.spec.power && mod.lastP > mod.spec.power * 1.1) { mod.overloaded = true; anyOverload = true; }
      if (t === "lamp" && mod.spec.power && mod.lastP > mod.spec.power * 1.4) { mod.overloaded = true; anyOverload = true; }
      if (t === "led" && mod.lastI > 0.035) { mod.overloaded = true; anyOverload = true; }
      if (t === "capacitor" && (v < -1.5 || Math.abs(v) > mod.spec.maxV)) { mod.overloaded = true; anyOverload = true; }
      if (t === "capacitor_np" && Math.abs(v) > mod.spec.maxV) { mod.overloaded = true; anyOverload = true; }
      if (t === "fuse") {
        if (!mod.blown && Math.abs(i) > (mod.spec.iMax || 0.25)) {
          mod.blown = true;
          markTopologyDirty();
          renderPlacedModules();
          if (state.selectedModuleId === mod.id) renderInspector();
        }
        if (mod.blown) { mod.overloaded = true; anyOverload = true; }
      }
    }

    const alerts = [];
    if (state.psu.limiting) alerts.push(`<span class="badge-err">⚠️ Limite 1 A</span>`);
    if (anyOverload) alerts.push(`<span class="badge-err">🔥 Surcharge !</span>`);
    const alertHtml = alerts.join(" ");
    if (alertHtml !== state.domCache.alerts) { state.domCache.alerts = alertHtml; alertZone.innerHTML = alertHtml; }

    const dmmV = getV("J:DMM+") - getV("J:DMM-");
    if (state.dmm.mode === "VDC") state.dmm.reading = dmmV.toFixed(2) + " V";
    else if (state.dmm.mode === "VAC") state.dmm.reading = Math.abs(dmmV).toFixed(2) + " V~";
    else if (state.dmm.mode === "mA") {
      const ma = (dmmV / 0.1) * 1000;
      state.dmm.reading = Math.abs(ma) >= 1000 ? (ma / 1000).toFixed(2) + " A" : ma.toFixed(1) + " mA";
    } else if (state.dmm.mode === "OHM") {
      if (state.psu.on) state.dmm.reading = "OFF ALIM!";
      else {
        const iTest = -(solution[numNodes] || 0);
        state.dmm.reading = Math.abs(iTest) < 1e-6 ? "OL (∞ Ω)" : formatResistance(Math.max(0, dmmV / iTest));
      }
    }

    state.dmm.idealReading = computeIdealDmmReading(dt, psuV, wireFind, hasNonLinear);

    const ch1 = getV("J:OSC_CH1") - getV("J:OSC_GND");
    const ch2 = getV("J:OSC_CH2") - getV("J:OSC_GND");
    if (state.scope.run) {
      state.scope.ch1Buf.push(ch1); state.scope.ch2Buf.push(ch2);
      if (state.scope.ch1Buf.length > 160) state.scope.ch1Buf.shift();
      if (state.scope.ch2Buf.length > 160) state.scope.ch2Buf.shift();
    }
  }

  function computeIdealDmmReading(dt, psuV, wireFind, hasNonLinear) {
    const gndRoot = wireFind("J:PSU-");
    const idxMap = {};
    let nIdeal = 0;
    BASE_NODES.forEach(bn => { const r = wireFind(bn); if (r === gndRoot) idxMap[r] = -1; else if (idxMap[r] === undefined) idxMap[r] = nIdeal++; });
    const getIIdx = (ep) => idxMap[wireFind(endpointToBase(ep))];

    const hasPsu = state.psu.on, isIdealAmmeter = state.dmm.mode === "mA", isIdealOhm = !state.psu.on && state.dmm.mode === "OHM";
    const dmmP = getIIdx("J:DMM+"), dmmN = getIIdx("J:DMM-"), psuPos = getIIdx("J:PSU+"), psuNeg = getIIdx("J:PSU-");
    const addDmmSrc = isIdealAmmeter || isIdealOhm;
    const tot = nIdeal + (hasPsu ? 1 : 0) + (addDmmSrc ? 1 : 0);
    if (tot === 0) return state.dmm.mode === "OHM" ? "OL (∞ Ω)" : "0.00 V";

    const maxIt = hasNonLinear ? 14 : 1, vP = new Array(tot).fill(0);
    let sol = vP;

    for (let it = 0; it < maxIt; it++) {
      const { A, z } = getMnaBuffers(tot);
      for (let i = 0; i < nIdeal; i++) A[i][i] += 1e-11;

      const sG = (n1, n2, g) => { if (n1 >= 0) A[n1][n1] += g; if (n2 >= 0) A[n2][n2] += g; if (n1 >= 0 && n2 >= 0) { A[n1][n2] -= g; A[n2][n1] -= g; } };
      const sI = (n1, n2, iv) => { if (n1 >= 0) z[n1] -= iv; if (n2 >= 0) z[n2] += iv; };

      for (let mIdx = 0; mIdx < state.modules.length; mIdx++) {
        const mod = state.modules[mIdx];
        const nA = getIIdx(mod.sockA), nB = getIIdx(mod.sockB);
        if (nA === nB) continue;
        const t = mod.spec.type;
        if (t === "jumper" || t === "switch" || t === "pushbutton" || t === "fuse") continue;
        else if (t === "resistor") sG(nA, nB, 1 / Math.max(0.01, mod.spec.value));
        else if (t === "pot") sG(nA, nB, 1 / Math.max(1, mod.ratio * mod.spec.maxR));
        else if (t === "ldr") sG(nA, nB, 1 / Math.max(1, getLdrR(mod)));
        else if (t === "lamp") sG(nA, nB, 1 / Math.max(1, mod.spec.rHot || 20));
        else if (t === "capacitor" || t === "capacitor_np") { const gC = mod.spec.value / Math.max(1e-5, dt); sG(nA, nB, gC); sI(nB, nA, gC * (mod.vCap || 0)); }
        else if (t === "inductor") {
          const xL = (mod.spec.value || 10e-3) / Math.max(1e-5, dt);
          const gL = 1 / Math.max(1e-4, xL);
          sG(nA, nB, gL);
          sI(nA, nB, gL * xL * (mod.iL || 0));
        }
        else if (t === "diode" || t === "zener" || t === "led") {
          const vd = (nA >= 0 ? vP[nA] : 0) - (nB >= 0 ? vP[nB] : 0);
          const vf = mod.spec.vf || 0.7, vz = mod.spec.vz || 1e6;
          if (vd > vf) { sG(nA, nB, 100); sI(nA, nB, -100 * vf); }
          else if (t === "zener" && vd < -vz) { sG(nA, nB, 100); sI(nA, nB, 100 * vz); }
          else sG(nA, nB, 1e-10);
        }
      }

      if (hasPsu) { const k = nIdeal; if (psuPos >= 0) { A[psuPos][k] += 1; A[k][psuPos] += 1; } if (psuNeg >= 0) { A[psuNeg][k] -= 1; A[k][psuNeg] -= 1; } z[k] = psuV; }
      if (addDmmSrc) { const k = nIdeal + (hasPsu ? 1 : 0); if (dmmP >= 0) { A[dmmP][k] += 1; A[k][dmmP] += 1; } if (dmmN >= 0) { A[dmmN][k] -= 1; A[k][dmmN] -= 1; } z[k] = isIdealOhm ? 1.0 : 0.0; }

      sol = solveGaussian(A, z, tot);
      if (!hasNonLinear) break;
      let md = 0;
      for (let i = 0; i < nIdeal; i++) { const d = Math.abs(sol[i] - vP[i]); if (d > md) md = d; vP[i] = vP[i] + 0.7 * (sol[i] - vP[i]); }
      if (md < 1e-4) break;
    }

    const vDiff = (dmmP >= 0 ? (sol[dmmP] || 0) : 0) - (dmmN >= 0 ? (sol[dmmN] || 0) : 0);
    if (state.dmm.mode === "VDC") return vDiff.toFixed(2) + " V";
    if (state.dmm.mode === "VAC") return Math.abs(vDiff).toFixed(2) + " V~";
    if (state.dmm.mode === "mA") {
      const iIdeal = -(sol[nIdeal + (hasPsu ? 1 : 0)] || 0) * 1000;
      return Math.abs(iIdeal) >= 1000 ? (iIdeal / 1000).toFixed(2) + " A" : iIdeal.toFixed(1) + " mA";
    }
    if (state.dmm.mode === "OHM") {
      if (state.psu.on) return "OFF ALIM!";
      const iTest = -(sol[nIdeal] || 0);
      return Math.abs(iTest) < 1e-7 ? "OL (∞ Ω)" : formatResistance(Math.max(0, 1.0 / iTest));
    }
    return "0.00 V";
  }

  