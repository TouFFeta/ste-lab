const BASE_NODES = [];
  for (let i = 0; i < 24; i++) BASE_NODES.push("B:" + i);
  ["J:PSU+", "J:PSU-", "J:DMM+", "J:DMM-", "J:OSC_CH1", "J:OSC_CH2", "J:OSC_GND"].forEach(j => BASE_NODES.push(j));

  const state = {
    face: "squares",
    modules: [],
    cables: [],
    nextId: 1,
    selectedModuleId: null,
    armedSpec: null,
    activeCableColor: null,
    cableDisplayMode: window.__STE_IS_MOBILE ? "plugs" : "normal",
    pendingCableStart: null,
    customR: 2200,
    psu: { on: true, wave: "dc", voltage: 9.0, freq: 25, current: 0, limiting: false },
    dmm: { mode: "VDC", reading: "0.00 V", idealReading: "0.00 V" },
    scope: { run: true, timeMsDiv: 10, gainVDiv: 5, ch1Buf: [], ch2Buf: [] },
    simTime: 0,
    socketCoords: {},
    validBridges: [],
    topoCache: null,
    topoDirty: true,
    simDirty: true,
    steadyFrames: 0,
    nodeVoltagesByRoot: {},
    circuitAnalysis: { label: "En attente", cls: "topo-open", relations: {} },
    domCache: { dmm: "", dmmIdeal: "", psuI: "", psuLim: "", alerts: "", ch1: "", ch2: "" }
  };

  const boardGrid = document.getElementById("boardGrid");
  const modulesLayer = document.getElementById("modulesLayer");
  const slotsLayer = document.getElementById("slotsLayer");
  const cablesSvg = document.getElementById("cablesSvg");
  const libraryContainer = document.getElementById("libraryContainer");
  const inspectorBar = document.getElementById("inspectorBar");
  const alertZone = document.getElementById("alertZone");
  const topoBadge = document.getElementById("topoBadge");
  const nodeTooltip = document.getElementById("nodeTooltip");
  const toastEl = document.getElementById("toast");
  const wsEl = document.querySelector(".workspace");
  const instJackMap = {};
  document.querySelectorAll(".inst-jack[data-jack]").forEach(el => { instJackMap[el.dataset.jack] = el; });
  const moduleElMap = new Map();

  function markTopologyDirty() { state.topoDirty = true; state.simDirty = true; state.steadyFrames = 0; }
  function markSimDirty() { state.simDirty = true; state.steadyFrames = 0; }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove("show"), 2600);
  }

  
function renderLibrary() {
    libraryContainer.innerHTML = "";
    MODULE_GROUPS.forEach(group => {
      const wrap = document.createElement("div");
      wrap.className = "lib-group";
      const title = document.createElement("div");
      title.className = "lib-group-title";
      title.textContent = group.title;
      wrap.appendChild(title);

      const grid = document.createElement("div");
      grid.className = "lib-grid";

      group.items.forEach(item => {
        const el = document.createElement("div");
        el.className = "lib-item";
        el.innerHTML = `
          <div style="background:#eef2f7;border-radius:4px;padding:2px 4px;border:1px solid #cbd5e1">${getSymbolSvg(item, true)}</div>
          <div class="lib-item-label">${item.label}</div>
          <div class="lib-item-sub">${item.sub}</div>
        `;
        el.addEventListener("click", () => armSpecForPlacement({ ...item }, el));
        el.addEventListener("pointerdown", (e) => {
          if (e.pointerType === "mouse" && e.button === 0) startLibraryDrag(e, { ...item });
        });
        grid.appendChild(el);
      });
      wrap.appendChild(grid);

      if (group.hasCustomResistor) {
        const customBox = document.createElement("div");
        customBox.className = "custom-res-box";
        customBox.innerHTML = `
          <input type="number" id="customRInput" min="1" max="10000000" value="${state.customR}" title="Valeur en Ohms" />
          <span style="font-size:11px;color:#9ba3b4">Ω</span>
          <button id="addCustomRBtn" class="mini-btn active" style="white-space:nowrap">Poser</button>
        `;
        wrap.appendChild(customBox);
      }

      libraryContainer.appendChild(wrap);
    });

    const customInput = document.getElementById("customRInput");
    const customBtn = document.getElementById("addCustomRBtn");
    if (customInput && customBtn) {
      customInput.addEventListener("input", () => { state.customR = Math.max(1, parseFloat(customInput.value) || 1000); });
      customBtn.addEventListener("click", () => {
        const val = Math.max(1, parseFloat(customInput.value) || 1000);
        armSpecForPlacement({ type: "resistor", label: formatResistance(val), sub: "0,5 W (Perso)", value: val, power: 0.5 }, customBtn);
      });
    }
  }

  function armSpecForPlacement(spec, el) {
    state.activeCableColor = null;
    state.pendingCableStart = null;
    updateCableButtons();
    renderCables();

    document.querySelectorAll(".lib-item.armed").forEach(x => x.classList.remove("armed"));
    if (state.armedSpec && state.armedSpec.label === spec.label && state.armedSpec.type === spec.type) {
      state.armedSpec = null;
      renderAvailableSlots();
      return;
    }
    state.armedSpec = spec;
    if (el && el.classList.contains("lib-item")) el.classList.add("armed");
    renderAvailableSlots();
    showToast(`« ${spec.label} » prêt : touchez une case verte sur la platine.`);
  }

  function getBlockSocketsLayout(face) {
    if (face === "squares") {
      const pos = [14, 50, 86];
      const sockets = [];
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) sockets.push({ r, c, x: pos[c], y: pos[r] });
      return sockets;
    }
    return [
      { r: 0, c: 1, x: 50, y: 14 },
      { r: 1, c: 0, x: 14, y: 50 },
      { r: 1, c: 1, x: 50, y: 50 },
      { r: 1, c: 2, x: 86, y: 50 },
      { r: 2, c: 1, x: 50, y: 86 }
    ];
  }

  function buildValidBridges() {
    const bridges = [];
    for (let br = 0; br < 4; br++) {
      for (let bc = 0; bc < 6; bc++) {
        const b1 = br * 6 + bc;
        if (bc < 5) {
          const b2 = br * 6 + (bc + 1);
          const rows = state.face === "squares" ? [0, 1, 2] : [1];
          rows.forEach(r => bridges.push({ sockA: `S:${b1}:${r}:2`, sockB: `S:${b2}:${r}:0`, rot: 0, dir: "H" }));
        }
        if (br < 3) {
          const b2 = (br + 1) * 6 + bc;
          const cols = state.face === "squares" ? [0, 1, 2] : [1];
          cols.forEach(c => bridges.push({ sockA: `S:${b1}:2:${c}`, sockB: `S:${b2}:0:${c}`, rot: 90, dir: "V" }));
        }
      }
    }
    state.validBridges = bridges;
  }

  function isSlotOccupied(sockA, sockB, ignoreModId = null) {
    return state.modules.some(m => {
      if (m.id === ignoreModId) return false;
      return (m.sockA === sockA && m.sockB === sockB) || (m.sockA === sockB && m.sockB === sockA);
    });
  }

  function renderAvailableSlots() {
    slotsLayer.innerHTML = "";
    if (!state.armedSpec) return;

    state.validBridges.forEach(br => {
      if (isSlotOccupied(br.sockA, br.sockB)) return;
      const a = state.socketCoords[br.sockA], b = state.socketCoords[br.sockB];
      if (!a || !b) return;

      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const w = br.dir === "H" ? Math.max(32, dist + 10) : 24;
      const h = br.dir === "V" ? Math.max(32, dist + 10) : 24;

      const slotEl = document.createElement("div");
      slotEl.className = "bridge-slot-target";
      slotEl.style.width = w + "px";
      slotEl.style.height = h + "px";
      slotEl.style.left = (cx - w / 2) + "px";
      slotEl.style.top = (cy - h / 2) + "px";
      slotEl.addEventListener("click", (e) => {
        e.stopPropagation();
        placeModuleAtSlot(state.armedSpec, br.sockA, br.sockB, br.rot);
        state.armedSpec = null;
        document.querySelectorAll(".lib-item.armed").forEach(x => x.classList.remove("armed"));
        renderAvailableSlots();
      });
      slotsLayer.appendChild(slotEl);
    });
  }

  function placeModuleAtSlot(spec, sockA, sockB, rot) {
    if (isSlotOccupied(sockA, sockB)) { showToast("⚠️ Emplacement déjà occupé !"); return; }
    const newMod = {
      id: "M" + state.nextId++, spec: { ...spec }, sockA, sockB, rot,
      closed: spec.closed !== undefined ? spec.closed : true,
      ratio: spec.ratio !== undefined ? spec.ratio : 0.5,
      light: spec.light !== undefined ? spec.light : 0.5,
      blown: false, iL: 0,
      vCap: 0, lastI: 0, lastV: 0, lastP: 0, overloaded: false
    };
    state.modules.push(newMod);
    state.selectedModuleId = newMod.id;
    markTopologyDirty();
    renderPlacedModules();
    renderInspector();
  }

  function highlightEquipotentialBlock(blockIdx, clientX, clientY) {
    boardGrid.querySelectorAll(".socket.equipotential").forEach(el => el.classList.remove("equipotential"));
    if (blockIdx === null || !state.topoCache) { nodeTooltip.style.display = "none"; return; }
    const { wireFind } = state.topoCache;
    const targetRoot = wireFind("B:" + blockIdx);
    for (let b = 0; b < 24; b++) {
      if (wireFind("B:" + b) === targetRoot) {
        const blk = boardGrid.children[b];
        if (blk) blk.querySelectorAll(".socket").forEach(s => s.classList.add("equipotential"));
      }
    }
    const v = state.nodeVoltagesByRoot[targetRoot];
    nodeTooltip.textContent = `Équipotentielle · V = ${v !== undefined ? v.toFixed(2) : "0.00"} V`;
    nodeTooltip.style.left = Math.min(window.innerWidth - 170, clientX + 10) + "px";
    nodeTooltip.style.top = Math.max(8, clientY - 28) + "px";
    nodeTooltip.style.display = "block";
  }


  boardGrid.addEventListener("pointerover", (e) => {
    const sock = e.target.closest(".socket");
    if (sock && !dragState && sock.dataset.block !== undefined) {
      highlightEquipotentialBlock(parseInt(sock.dataset.block, 10), e.clientX, e.clientY);
    }
  });
  boardGrid.addEventListener("pointerout", (e) => {
    if (e.target.closest(".socket")) highlightEquipotentialBlock(null);
  });
  boardGrid.addEventListener("click", (e) => {
    const sock = e.target.closest(".socket");
    if (!sock) return;
    e.stopPropagation();
    const blockIdx = parseInt(sock.dataset.block, 10);
    if (state.activeCableColor) handleCableEndpointClick(sock.dataset.socketId);
    else highlightEquipotentialBlock(blockIdx, e.clientX, e.clientY);
  });

  function renderBoard() {
    boardGrid.innerHTML = "";
    const layout = getBlockSocketsLayout(state.face);

    for (let br = 0; br < 6; br++) {
      for (let bc = 0; bc < 4; bc++) {
        const blockIdx = br * 4 + bc;
        const blockEl = document.createElement("div");
        blockEl.className = "node-block";
        blockEl.dataset.block = blockIdx;

        const linesSvg = state.face === "squares"
          ? `<line x1="14%" y1="14%" x2="86%" y2="14%" stroke="#14171c" stroke-width="2"/>
             <line x1="14%" y1="50%" x2="86%" y2="50%" stroke="#14171c" stroke-width="2"/>
             <line x1="14%" y1="86%" x2="86%" y2="86%" stroke="#14171c" stroke-width="2"/>
             <line x1="14%" y1="14%" x2="14%" y2="86%" stroke="#14171c" stroke-width="2"/>
             <line x1="50%" y1="14%" x2="50%" y2="86%" stroke="#14171c" stroke-width="2"/>
             <line x1="86%" y1="14%" x2="86%" y2="86%" stroke="#14171c" stroke-width="2"/>`
          : `<line x1="14%" y1="50%" x2="86%" y2="50%" stroke="#14171c" stroke-width="2"/>
             <line x1="50%" y1="14%" x2="50%" y2="86%" stroke="#14171c" stroke-width="2"/>`;
        blockEl.innerHTML = `<svg class="node-svg">${linesSvg}</svg>`;

        layout.forEach(s => {
          const sockId = `S:${blockIdx}:${s.r}:${s.c}`;
          const sockEl = document.createElement("div");
          sockEl.className = "socket";
          sockEl.style.left = s.x + "%";
          sockEl.style.top = s.y + "%";
          sockEl.dataset.socketId = sockId;
          sockEl.dataset.block = blockIdx;


          blockEl.appendChild(sockEl);
        });
        boardGrid.appendChild(blockEl);
      }
    }

    document.getElementById("faceLabel").textContent = state.face === "squares" ? "24 Carrés" : "24 Croix";
    document.getElementById("topologyBadge").textContent = state.face === "squares" ? "FACE A · 24 CARRÉS" : "FACE B · 24 CROIX";

    buildValidBridges();
    requestAnimationFrame(() => {
      updateSocketCoordinates();
      renderPlacedModules();
      renderAvailableSlots();
      renderCables();
    });
  }

  function updateSocketCoordinates() {
    const layerRect = modulesLayer.getBoundingClientRect();
    state.socketCoords = {};
    boardGrid.querySelectorAll(".socket").forEach(el => {
      const r = el.getBoundingClientRect();
      state.socketCoords[el.dataset.socketId] = {
        x: r.left + r.width / 2 - layerRect.left,
        y: r.top + r.height / 2 - layerRect.top,
        clientX: r.left + r.width / 2,
        clientY: r.top + r.height / 2,
        block: parseInt(el.dataset.block, 10),
        el
      };
    });
  }

  let dragState = null;

  function findBestBridgeSlot(clientX, clientY, ignoreModId = null) {
    const gridRect = boardGrid.getBoundingClientRect();
    if (clientX < gridRect.left - 24 || clientX > gridRect.right + 24 || clientY < gridRect.top - 24 || clientY > gridRect.bottom + 24) return null;
    const layerRect = modulesLayer.getBoundingClientRect();
    const px = clientX - layerRect.left, py = clientY - layerRect.top;
    let best = null, bestDist = 42;
    for (let i = 0; i < state.validBridges.length; i++) {
      const br = state.validBridges[i];
      if (isSlotOccupied(br.sockA, br.sockB, ignoreModId)) continue;
      const a = state.socketCoords[br.sockA], b = state.socketCoords[br.sockB];
      if (!a || !b) continue;
      const d = Math.hypot(px - (a.x + b.x) / 2, py - (a.y + b.y) / 2);
      if (d < bestDist) { bestDist = d; best = br; }
    }
    return best;
  }

  function createGhostElement(spec, rot) {
    const ghost = document.createElement("div");
    ghost.className = "drag-ghost";
    ghost.style.width = "58px";
    ghost.style.height = "30px";
    ghost.innerHTML = buildModuleVisualHtml(spec, rot, true, 0);
    document.body.appendChild(ghost);
    return ghost;
  }

  function startLibraryDrag(e, spec) {
    e.preventDefault();
    updateSocketCoordinates();
    const ghost = createGhostElement(spec, 0);
    ghost.style.left = e.clientX + "px";
    ghost.style.top = e.clientY + "px";
    dragState = { mode: "new", spec, rot: 0, ghost, snap: null, startX: e.clientX, startY: e.clientY, moved: false };
  }

  function startExistingModuleDrag(e, mod) {
    e.preventDefault();
    e.stopPropagation();
    updateSocketCoordinates();
    highlightEquipotentialBlock(null);
    const ghost = createGhostElement(mod.spec, mod.rot);
    ghost.style.left = e.clientX + "px";
    ghost.style.top = e.clientY + "px";
    dragState = { mode: "move", mod, rot: mod.rot, ghost, snap: null, startX: e.clientX, startY: e.clientY, moved: false };
  }

  function clearSnapHighlights() { boardGrid.querySelectorAll(".socket.snap-valid").forEach(el => el.classList.remove("snap-valid")); }

  window.addEventListener("pointermove", (e) => {
    if (!dragState) return;
    if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) > 6) dragState.moved = true;
    dragState.ghost.style.left = e.clientX + "px";
    dragState.ghost.style.top = e.clientY + "px";
    clearSnapHighlights();
    const snap = findBestBridgeSlot(e.clientX, e.clientY, dragState.mode === "move" ? dragState.mod.id : null);
    dragState.snap = snap;
    if (snap) {
      state.socketCoords[snap.sockA]?.el.classList.add("snap-valid");
      state.socketCoords[snap.sockB]?.el.classList.add("snap-valid");
      dragState.ghost.style.transform = `translate(-50%, -50%) rotate(${snap.rot}deg)`;
    }
  });

  window.addEventListener("pointerup", () => {
    if (!dragState) return;
    clearSnapHighlights();
    dragState.ghost.remove();
    if (dragState.mode === "new" && dragState.moved && dragState.snap) {
      state.armedSpec = null;
      document.querySelectorAll(".lib-item.armed").forEach(x => x.classList.remove("armed"));
      placeModuleAtSlot(dragState.spec, dragState.snap.sockA, dragState.snap.sockB, dragState.snap.rot);
      renderAvailableSlots();
    } else if (dragState.mode === "move") {
      if (!dragState.moved) {
        state.selectedModuleId = dragState.mod.id;
        renderPlacedModules();
        renderInspector();
      } else if (dragState.snap) {
        dragState.mod.sockA = dragState.snap.sockA;
        dragState.mod.sockB = dragState.snap.sockB;
        dragState.mod.rot = dragState.snap.rot;
        markTopologyDirty();
        renderPlacedModules();
        renderInspector();
      } else {
        removeModule(dragState.mod.id);
        showToast("Module retiré de la platine.");
      }
    }
    dragState = null;
  });

  function rotateModule(mod) {
    const a = state.socketCoords[mod.sockA], b = state.socketCoords[mod.sockB];
    if (!a || !b) return;
    const isVert = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
    const targetDir = isVert ? "H" : "V";
    const bA = mod.sockA.split(":")[1], bB = mod.sockB.split(":")[1];
    const perp = state.validBridges.find(br => {
      if (br.dir !== targetDir || isSlotOccupied(br.sockA, br.sockB, mod.id)) return false;
      const brA = br.sockA.split(":")[1], brB = br.sockB.split(":")[1];
      return brA === bA || brB === bA || brA === bB || brB === bB;
    });
    if (perp) { mod.sockA = perp.sockA; mod.sockB = perp.sockB; mod.rot = perp.rot; }
    else {
      const tmp = mod.sockA; mod.sockA = mod.sockB; mod.sockB = tmp;
      mod.rot = (mod.rot + 180) % 360;
      showToast("Polarité inversée (180°).");
    }
    markTopologyDirty();
    renderPlacedModules();
    renderInspector();
  }

  function invertPolarity(mod) {
    const tmp = mod.sockA; mod.sockA = mod.sockB; mod.sockB = tmp;
    mod.rot = (mod.rot + 180) % 360;
    markTopologyDirty();
    renderPlacedModules();
    renderInspector();
  }

  function removeModule(id) {
    state.modules = state.modules.filter(m => m.id !== id);
    if (state.selectedModuleId === id) state.selectedModuleId = null;
    markTopologyDirty();
    renderPlacedModules();
    renderAvailableSlots();
    renderInspector();
  }

  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if ((e.key === "r" || e.key === "R") && state.selectedModuleId) {
      const mod = state.modules.find(m => m.id === state.selectedModuleId);
      if (mod) rotateModule(mod);
    } else if ((e.key === "Delete" || e.key === "Backspace") && state.selectedModuleId) {
      removeModule(state.selectedModuleId);
    } else if (e.key === "Escape") {
      state.activeCableColor = null; state.pendingCableStart = null; state.armedSpec = null;
      document.querySelectorAll(".lib-item.armed").forEach(x => x.classList.remove("armed"));
      updateCableButtons(); renderAvailableSlots(); renderCables();
    }
  });

  function buildModuleVisualHtml(spec, rot, isClosed = true, glow = 0, blown = false) {
    const isJumper = spec.type === "jumper";
    const flip = rot === 180 || rot === 270;
    const specCopy = { ...spec, closed: isClosed, glow, blown };
    const innerDetail = !isJumper
      ? `<div style="position:absolute;inset:2px;pointer-events:none;opacity:0.35;display:flex;align-items:center;justify-content:center"><div style="width:74%;height:3px;background:#b45309;border-radius:2px"></div></div>`
      : "";
    let halo = "";
    if (spec.type === "led" && glow > 0.02) {
      const c = spec.color === "green" ? "16, 185, 129" : "239, 68, 68";
      halo = `<div style="position:absolute;inset:-4px;border-radius:8px;background:radial-gradient(circle, rgba(${c},${Math.min(0.85, glow)}) 0%, rgba(${c},0) 72%);pointer-events:none;z-index:3"></div>`;
    } else if (spec.type === "lamp" && glow > 0.02) {
      halo = `<div style="position:absolute;inset:-5px;border-radius:9px;background:radial-gradient(circle, rgba(250,204,21,${Math.min(0.88, glow)}) 0%, rgba(250,204,21,0) 74%);pointer-events:none;z-index:3"></div>`;
    }
    const subText = blown ? "GRILLÉ !" : spec.sub;
    return `
      <div class="ste-body ${isJumper ? "jumper" : ""}" style="transform: rotate(${flip ? 180 : 0}deg)">
        ${innerDetail}${halo}
        ${isJumper
          ? `<div style="width:82%;height:4px;background:#111827;border-radius:2px"></div>`
          : `<div class="ste-plate">${getSymbolSvg(specCopy, true)}<div class="ste-plate-text">${spec.label}</div><div class="ste-plate-sub" style="${blown ? "color:#dc2626;font-weight:800" : ""}">${subText}</div></div>`
        }
      </div>
    `;
  }

  function renderPlacedModules() {
    modulesLayer.innerHTML = "";
    moduleElMap.clear();
    state.modules.forEach(mod => {
      const a = state.socketCoords[mod.sockA], b = state.socketCoords[mod.sockB];
      if (!a || !b) return;
      const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const isVert = Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
      const width = Math.max(42, dist + 15);
      const height = Math.min(38, Math.max(30, width * 0.62));

      const el = document.createElement("div");
      el.className = "ste-module" + (state.selectedModuleId === mod.id ? " selected" : "") + (mod.overloaded ? " overloaded" : "");
      el.dataset.id = mod.id;
      el.style.width = width + "px";
      el.style.height = height + "px";
      el.style.left = (cx - width / 2) + "px";
      el.style.top = (cy - height / 2) + "px";
      if (isVert) el.style.transform = "rotate(90deg)";

      const glow = mod.spec.type === "led"
        ? Math.min(1, Math.max(0, mod.lastI / 0.018))
        : (mod.spec.type === "lamp" ? Math.min(1, Math.sqrt(Math.max(0, mod.lastP / (mod.spec.power || 1)))) : 0);
      el.innerHTML = buildModuleVisualHtml(mod.spec, mod.rot, mod.closed, glow, mod.blown);

      if (mod.spec.type === "switch" || mod.spec.type === "pushbutton") {
        const swBtn = document.createElement("button");
        swBtn.className = "module-action-btn";
        swBtn.textContent = mod.spec.type === "pushbutton" ? (mod.closed ? "APPUYÉ" : "RELÂCHÉ") : (mod.closed ? "FERMÉ" : "OUVERT");
        swBtn.style.borderColor = mod.closed ? "#10b981" : "#ef4444";
        swBtn.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        swBtn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          mod.closed = !mod.closed;
          markTopologyDirty();
          renderPlacedModules();
          renderInspector();
        });
        el.appendChild(swBtn);
      }

      el.addEventListener("pointerdown", (e) => { if (e.button === 0) startExistingModuleDrag(e, mod); });
      el.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); rotateModule(mod); });
      modulesLayer.appendChild(el);
      moduleElMap.set(mod.id, el);
    });
  }

  function renderInspector() {
    const mod = state.modules.find(m => m.id === state.selectedModuleId);
    if (!mod) {
      inspectorBar.innerHTML = `<span style="color:var(--text-muted)">Touchez un composant de la bibliothèque puis touchez une case verte sur la platine.</span>`;
      return;
    }

    let extraCtrl = "";
    if (mod.spec.type === "pot") {
      const rVal = Math.round(mod.ratio * mod.spec.maxR);
      extraCtrl = `
        <div style="display:flex;align-items:center;gap:6px">
          <span>Curseur (${formatResistance(rVal)}) :</span>
          <input type="range" id="inspPotSlider" min="0.01" max="1" step="0.01" value="${mod.ratio}" style="width:110px" />
        </div>
      `;
    } else if (mod.spec.type === "switch" || mod.spec.type === "pushbutton") {
      extraCtrl = `<button id="inspSwitchBtn" class="mini-btn active">${mod.closed ? "Ouvrir" : "Fermer"}</button>`;
    } else if (mod.spec.type === "ldr") {
      const rLdr = getLdrR(mod);
      extraCtrl = `
        <div style="display:flex;align-items:center;gap:6px">
          <span>Lumière ${Math.round(mod.light * 100)}% (${formatResistance(rLdr)}) :</span>
          <input type="range" id="inspLdrSlider" min="0" max="1" step="0.02" value="${mod.light}" style="width:110px" />
        </div>
      `;
    } else if (mod.spec.type === "fuse") {
      extraCtrl = mod.blown
        ? `<span class="badge-err">🔥 Fusible grillé</span> <button id="inspFuseBtn" class="mini-btn active">🔄 Remplacer</button>`
        : `<span style="color:#4ade80;font-size:11px;font-weight:700">● Intact (${Math.round(mod.spec.iMax * 1000)} mA max)</span>`;
    }

    const vStr = (mod.lastV || 0).toFixed(2) + " V";
    const iStr = Math.abs(mod.lastI || 0) >= 1 ? (mod.lastI || 0).toFixed(2) + " A" : ((mod.lastI || 0) * 1000).toFixed(1) + " mA";
    const pStr = ((mod.lastP || 0) * 1000).toFixed(1) + " mW";
    const rel = state.circuitAnalysis.relations[mod.id] || "";

    inspectorBar.innerHTML = `
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
        <strong>${mod.spec.label}</strong>
        <span style="color:var(--text-muted)">U = <b style="color:#fff">${vStr}</b> · I = <b style="color:#fff">${iStr}</b> · P = <b style="color:${mod.overloaded ? "#f87171" : "#fff"}">${pStr}</b></span>
        ${rel ? `<span style="color:#cbd5e1;font-size:11px;background:#181c22;padding:2px 7px;border-radius:4px;border:1px solid #37404f">${rel}</span>` : ""}
        ${extraCtrl}
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <button id="inspRotBtn" class="mini-btn">↻ Pivoter 90°</button>
        <button id="inspFlipBtn" class="mini-btn">⇄ Inverser sens</button>
        <button id="inspDelBtn" class="mini-btn" style="color:#ffb4ab;border-color:#93000a">🗑️ Retirer</button>
      </div>
    `;

    document.getElementById("inspRotBtn").onclick = () => rotateModule(mod);
    document.getElementById("inspFlipBtn").onclick = () => invertPolarity(mod);
    document.getElementById("inspDelBtn").onclick = () => removeModule(mod.id);

    const potSlider = document.getElementById("inspPotSlider");
    if (potSlider) potSlider.oninput = () => { mod.ratio = parseFloat(potSlider.value); markSimDirty(); renderInspector(); };
    const swBtn = document.getElementById("inspSwitchBtn");
    if (swBtn) swBtn.onclick = () => { mod.closed = !mod.closed; markTopologyDirty(); renderPlacedModules(); renderInspector(); };
    const ldrSlider = document.getElementById("inspLdrSlider");
    if (ldrSlider) ldrSlider.oninput = () => { mod.light = parseFloat(ldrSlider.value); markSimDirty(); renderInspector(); };
    const fuseBtn = document.getElementById("inspFuseBtn");
    if (fuseBtn) fuseBtn.onclick = () => { mod.blown = false; mod.overloaded = false; markTopologyDirty(); renderPlacedModules(); renderInspector(); };
  }

  function updateCableButtons() {
    document.querySelectorAll(".cable-mode-btn").forEach(btn => btn.classList.toggle("active", btn.dataset.color === state.activeCableColor));
  }

  document.querySelectorAll(".cable-mode-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      state.armedSpec = null;
      document.querySelectorAll(".lib-item.armed").forEach(x => x.classList.remove("armed"));
      renderAvailableSlots();
      const col = btn.dataset.color;
      state.activeCableColor = state.activeCableColor === col ? null : col;
      state.pendingCableStart = null;
      updateCableButtons();
      renderCables();
      if (state.activeCableColor) showToast("Mode cordon actif : touchez deux douilles.");
    });
  });

  document.querySelectorAll(".inst-jack").forEach(el => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const jackId = "J:" + el.dataset.jack;
      if (!state.activeCableColor) {
        state.activeCableColor = el.classList.contains("black") ? "black" : "red";
        updateCableButtons();
      }
      handleCableEndpointClick(jackId);
    });
  });

  function handleCableEndpointClick(endpointId) {
    if (!state.pendingCableStart) {
      state.pendingCableStart = endpointId;
      highlightCableStart(endpointId);
    } else {
      if (state.pendingCableStart !== endpointId) {
        state.cables.push({ id: "C" + state.nextId++, from: state.pendingCableStart, to: endpointId, color: state.activeCableColor || "red" });
        markTopologyDirty();
      }
      state.pendingCableStart = null;
      clearCableStartHighlight();
      renderCables();
    }
  }

  function highlightCableStart(id) {
    clearCableStartHighlight();
    if (id.startsWith("S:")) state.socketCoords[id]?.el.classList.add("cable-start");
    else document.querySelector(`.inst-jack[data-jack="${id.slice(2)}"]`)?.classList.add("cable-start");
  }

  function clearCableStartHighlight() { document.querySelectorAll(".cable-start").forEach(el => el.classList.remove("cable-start")); }

  function formatJackShort(ep) {
    if (!ep.startsWith("J:")) return "";
    const k = ep.slice(2);
    if (k === "PSU+") return "+V";
    if (k === "PSU-") return "GND";
    if (k === "DMM+") return "V/Ω";
    if (k === "DMM-") return "COM";
    if (k === "OSC_CH1") return "CH1";
    if (k === "OSC_CH2") return "CH2";
    if (k === "OSC_GND") return "GND";
    return k;
  }

  function getEndpointClientPos(endpointId, cachedWsRect = null) {
    const wsRect = cachedWsRect || wsEl.getBoundingClientRect();
    if (endpointId.startsWith("S:")) {
      const el = state.socketCoords[endpointId]?.el;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return { x: r.left + r.width / 2 - wsRect.left, y: r.top + r.height / 2 - wsRect.top };
    }
    if (endpointId.startsWith("J:")) {
      const el = instJackMap[endpointId.slice(2)];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return null;
      return { x: r.left + r.width / 2 - wsRect.left, y: r.top + r.height / 2 - wsRect.top };
    }
    return null;
  }

  function buildRoundedPolyPath(pts, r = 7) {
    if (pts.length < 2) return "";
    // Remove collinear/duplicate points
    const clean = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const prev = clean[clean.length - 1];
      if (Math.hypot(pts[i].x - prev.x, pts[i].y - prev.y) > 0.5) clean.push(pts[i]);
    }
    if (clean.length < 2) return "";
    let d = `M ${clean[0].x.toFixed(1)} ${clean[0].y.toFixed(1)}`;
    for (let i = 1; i < clean.length - 1; i++) {
      const p0 = clean[i - 1], p1 = clean[i], p2 = clean[i + 1];
      const dx1 = p1.x - p0.x, dy1 = p1.y - p0.y;
      const dx2 = p2.x - p1.x, dy2 = p2.y - p1.y;
      const l1 = Math.hypot(dx1, dy1), l2 = Math.hypot(dx2, dy2);
      const rad = Math.min(r, l1 / 2, l2 / 2);
      if (rad < 1) {
        d += ` L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
      } else {
        const ax = p1.x - (dx1 / l1) * rad, ay = p1.y - (dy1 / l1) * rad;
        const bx = p1.x + (dx2 / l2) * rad, by = p1.y + (dy2 / l2) * rad;
        d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
      }
    }
    const last = clean[clean.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  function getBoardRowGutters(wsRect) {
    const blocks = boardGrid.children;
    if (blocks.length < 24) return [];
    const rowRects = [0, 6, 12, 18].map(idx => blocks[idx].getBoundingClientRect());
    const gutters = [rowRects[0].top - wsRect.top - 8];
    for (let r = 0; r < 3; r++) {
      gutters.push(((rowRects[r].bottom + rowRects[r + 1].top) / 2) - wsRect.top);
    }
    gutters.push(rowRects[3].bottom - wsRect.top + 8);
    return gutters;
  }

  function nearestGutter(y, gutters, offset = 0) {
    if (!gutters.length) return y + 18;
    let best = gutters[0], bestD = Math.abs(y - gutters[0]);
    for (let i = 1; i < gutters.length; i++) {
      const d = Math.abs(y - gutters[i]);
      if (d < bestD) { bestD = d; best = gutters[i]; }
    }
    return best + offset;
  }

  function renderCables() {
    cablesSvg.innerHTML = "";
    cablesSvg.classList.remove("has-hover");
    const colorMap = { red: "#dc2626", blue: "#2563eb", black: "#181c22" };
    const mode = state.cableDisplayMode;
    const wireOpacity = mode === "ghost" ? "0.22" : "0.9";

    const wsEl = document.querySelector(".workspace");
    const wsRect = wsEl ? wsEl.getBoundingClientRect() : { left: 0, top: 0 };
    const chassisRect = document.getElementById("leyboldChassis")?.getBoundingClientRect();
    const boardRight = chassisRect ? (chassisRect.right - wsRect.left + 12) : 700;
    const gutters = getBoardRowGutters(wsRect);

    state.cables.forEach((cable, idx) => {
      const p1 = getEndpointClientPos(cable.from, wsRect);
      const p2 = getEndpointClientPos(cable.to, wsRect);
      if (!p1 && !p2) return;
      const strokeCol = colorMap[cable.color] || "#dc2626";

      const grp = document.createElementNS("http://www.w3.org/2000/svg", "g");
      grp.setAttribute("class", "wire-group" + (mode === "plugs" ? " plug-only-wire" : ""));
      grp.style.opacity = wireOpacity;

      const setHover = (on) => {
        if (on) {
          cablesSvg.classList.add("has-hover");
          grp.classList.add("is-hovered");
        } else {
          cablesSvg.classList.remove("has-hover");
          grp.classList.remove("is-hovered");
        }
      };

      if (p1 && p2) {
        const isToInst = cable.from.startsWith("J:") || cable.to.startsWith("J:");
        const laneOffset = ((idx % 5) - 2) * 3.5;
        let pts;
        if (isToInst && window.innerWidth > 820) {
          const boardPt = cable.from.startsWith("S:") ? p1 : p2;
          const instPt = cable.from.startsWith("J:") ? p1 : p2;
          const gy = nearestGutter(boardPt.y, gutters, laneOffset);
          const exitX = boardRight + ((idx % 5) * 6);
          pts = [
            boardPt,
            { x: boardPt.x, y: gy },
            { x: exitX, y: gy },
            { x: exitX, y: instPt.y },
            instPt
          ];
        } else {
          const gy = nearestGutter((p1.y + p2.y) / 2, gutters, laneOffset);
          pts = [
            p1,
            { x: p1.x, y: gy },
            { x: p2.x, y: gy },
            p2
          ];
        }
        const d = buildRoundedPolyPath(pts, 7);

        const shadow = document.createElementNS("http://www.w3.org/2000/svg", "path");
        shadow.setAttribute("d", d);
        shadow.setAttribute("fill", "none");
        shadow.setAttribute("stroke", "rgba(0,0,0,0.42)");
        shadow.setAttribute("stroke-width", "4.8");
        shadow.setAttribute("stroke-linecap", "round");
        grp.appendChild(shadow);

        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", strokeCol);
        path.setAttribute("stroke-width", "2.8");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("class", "cable-hit wire-main");
        const removeCable = (ev) => {
          ev.preventDefault();
          state.cables = state.cables.filter(c => c.id !== cable.id);
          markTopologyDirty();
          renderCables();
        };
        path.addEventListener("pointerenter", () => setHover(true));
        path.addEventListener("pointerleave", () => setHover(false));
        path.addEventListener("click", removeCable);
        path.addEventListener("contextmenu", removeCable);
        grp.appendChild(path);
      }
      cablesSvg.appendChild(grp);

      [
        { pt: p1, other: cable.to, self: cable.from },
        { pt: p2, other: cable.from, self: cable.to }
      ].forEach(({ pt, other, self }) => {
        if (!pt) return;
        const plug = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        plug.setAttribute("cx", pt.x);
        plug.setAttribute("cy", pt.y);
        plug.setAttribute("r", mode === "plugs" ? "5.8" : "4.8");
        plug.setAttribute("fill", strokeCol);
        plug.setAttribute("stroke", "#f8fafc");
        plug.setAttribute("stroke-width", "1.4");
        plug.style.pointerEvents = "auto";
        plug.style.cursor = "pointer";
        plug.addEventListener("pointerenter", () => setHover(true));
        plug.addEventListener("pointerleave", () => setHover(false));
        plug.addEventListener("click", (e) => {
          e.stopPropagation();
          state.cables = state.cables.filter(c => c.id !== cable.id);
          markTopologyDirty();
          renderCables();
          showToast("Cordon débranché.");
        });
        cablesSvg.appendChild(plug);
        if (mode === "plugs" && self.startsWith("S:") && other.startsWith("J:")) {
          const lbl = document.createElementNS("http://www.w3.org/2000/svg", "text");
          lbl.setAttribute("x", pt.x);
          lbl.setAttribute("y", pt.y - 8);
          lbl.setAttribute("text-anchor", "middle");
          lbl.setAttribute("class", "plug-badge");
          lbl.textContent = formatJackShort(other);
          cablesSvg.appendChild(lbl);
        }
      });
    });
  }

  const scopeCanvas = document.getElementById("scopeCanvas");
  const scopeCtx = scopeCanvas.getContext("2d");

  function drawScope() {
    const w = scopeCanvas.width, h = scopeCanvas.height;
    scopeCtx.fillStyle = "#080d12";
    scopeCtx.fillRect(0, 0, w, h);

    scopeCtx.strokeStyle = "rgba(148, 163, 184, 0.16)";
    scopeCtx.lineWidth = 1;
    scopeCtx.beginPath();
    for (let i = 1; i < 10; i++) { const x = (w / 10) * i; scopeCtx.moveTo(x, 0); scopeCtx.lineTo(x, h); }
    for (let j = 1; j < 8; j++) { const y = (h / 8) * j; scopeCtx.moveTo(0, y); scopeCtx.lineTo(w, y); }
    scopeCtx.stroke();

    scopeCtx.strokeStyle = "rgba(148, 163, 184, 0.42)";
    scopeCtx.lineWidth = 1.5;
    scopeCtx.beginPath(); scopeCtx.moveTo(0, h / 2); scopeCtx.lineTo(w, h / 2); scopeCtx.stroke();

    const pxPerVolt = (h / 6) / state.scope.gainVDiv;
    const plotTrace = (buf, color) => {
      if (buf.length < 2) return;
      scopeCtx.strokeStyle = color;
      scopeCtx.lineWidth = 2.8;
      scopeCtx.lineJoin = "round";
      scopeCtx.lineCap = "round";
      scopeCtx.shadowBlur = 7;
      scopeCtx.shadowColor = color;
      scopeCtx.beginPath();
      for (let i = 0; i < buf.length; i++) {
        const x = (i / Math.max(1, buf.length - 1)) * w, y = h / 2 - buf[i] * pxPerVolt;
        if (i === 0) scopeCtx.moveTo(x, y); else scopeCtx.lineTo(x, y);
      }
      scopeCtx.stroke();
      scopeCtx.shadowBlur = 0;
    };

    plotTrace(state.scope.ch1Buf, "#facc15");
    plotTrace(state.scope.ch2Buf, "#22d3ee");

    const ch1Txt = `CH1: ${(state.scope.ch1Buf[state.scope.ch1Buf.length - 1] || 0).toFixed(2)} V`;
    const ch2Txt = `CH2: ${(state.scope.ch2Buf[state.scope.ch2Buf.length - 1] || 0).toFixed(2)} V`;
    if (ch1Txt !== state.domCache.ch1) { state.domCache.ch1 = ch1Txt; document.getElementById("scopeCh1Stat").textContent = ch1Txt; }
    if (ch2Txt !== state.domCache.ch2) { state.domCache.ch2 = ch2Txt; document.getElementById("scopeCh2Stat").textContent = ch2Txt; }
  }

  let lastTickTs = 0;
  let shouldKeepAnimating = false;
  function tick(now = 0) {
    const minFrameMs = window.__STE_IS_MOBILE ? 42 : 16;
    if (!document.hidden && (now - lastTickTs >= minFrameMs)) {
      lastTickTs = now;
      const isDc = !state.psu.on || state.psu.wave === "dc";
      let hasReactive = false;
      for (let i = 0; i < state.modules.length; i++) {
        const t = state.modules[i].spec.type;
        if (t === "capacitor" || t === "capacitor_np" || t === "inductor") { hasReactive = true; break; }
      }
      const needSim = !isDc || hasReactive || state.topoDirty || state.simDirty || state.steadyFrames < 3;
      shouldKeepAnimating = needSim;

      if (needSim) {
        const dt = (state.scope.timeMsDiv / 1000) * 0.12;
        state.simTime += dt;
        stepSimulation(dt);
        state.simDirty = false;
        state.steadyFrames++;

        if (state.dmm.reading !== state.domCache.dmm) {
          state.domCache.dmm = state.dmm.reading;
          document.getElementById("dmmReadout").textContent = state.dmm.reading;
          const mobDmm = document.getElementById("mobDmmDisplay");
          if (mobDmm) mobDmm.textContent = state.dmm.reading;
        }
        if (state.dmm.idealReading !== state.domCache.dmmIdeal) {
          state.domCache.dmmIdeal = state.dmm.idealReading;
          document.getElementById("dmmIdealReadout").textContent = state.dmm.idealReading;
          const mobIdeal = document.getElementById("mobDmmIdealDisplay");
          if (mobIdeal) mobIdeal.textContent = "Idéal: " + state.dmm.idealReading;
        }

        const ma = state.psu.current * 1000;
        const psuTxt = Math.abs(ma) >= 1000 ? (ma / 1000).toFixed(2) + " A" : ma.toFixed(1) + " mA";
        if (psuTxt !== state.domCache.psuI) { state.domCache.psuI = psuTxt; document.getElementById("psuCurrentVal").textContent = psuTxt; }

        const limTxt = state.psu.limiting ? "CC (LIMITE 1 A)" : "CV (1.0 A max)";
        if (limTxt !== state.domCache.psuLim) {
          state.domCache.psuLim = limTxt;
          const limitBadge = document.getElementById("psuLimitBadge");
          limitBadge.textContent = limTxt;
          limitBadge.style.color = state.psu.limiting ? "#ef4444" : "#10b981";
        }

        state.modules.forEach(mod => {
          if (mod.spec.type === "led" || mod.spec.type === "lamp" || mod.overloaded) {
            const el = moduleElMap.get(mod.id);
            if (el) {
              el.classList.toggle("overloaded", !!mod.overloaded);
              if (mod.spec.type === "led" || mod.spec.type === "lamp") {
                const glow = mod.spec.type === "led"
                  ? Math.min(1, Math.max(0, mod.lastI / 0.018))
                  : Math.min(1, Math.sqrt(Math.max(0, mod.lastP / (mod.spec.power || 1))));
                if (Math.abs((mod._lastGlow || 0) - glow) > 0.04) {
                  mod._lastGlow = glow;
                  el.innerHTML = buildModuleVisualHtml(mod.spec, mod.rot, mod.closed, glow, mod.blown);
                }
              }
            }
          }
        });

        if (state.selectedModuleId) {
          const mod = state.modules.find(m => m.id === state.selectedModuleId);
          if (mod && !document.activeElement?.id?.startsWith("insp")) {
            const bolds = inspectorBar.querySelectorAll("b");
            if (bolds.length >= 3) {
              bolds[0].textContent = (mod.lastV || 0).toFixed(2) + " V";
              bolds[1].textContent = Math.abs(mod.lastI || 0) >= 1 ? (mod.lastI || 0).toFixed(2) + " A" : ((mod.lastI || 0) * 1000).toFixed(1) + " mA";
              bolds[2].textContent = ((mod.lastP || 0) * 1000).toFixed(1) + " mW";
              bolds[2].style.color = mod.overloaded ? "#f87171" : "#fff";
            }
          }
        }
        if (!window.__STE_IS_MOBILE || document.body.dataset.mobTab === "scope") {
          drawScope();
        }
      }
    }
    // Pause le cycle rapide lorsque le montage est stable : un réveil lent suffit
    // pour détecter les changements d'état, sans faire tourner le téléphone à vide.
    if (document.hidden) {
      window.setTimeout(() => requestAnimationFrame(tick), 1000);
    } else if (shouldKeepAnimating) {
      requestAnimationFrame(tick);
    } else {
      window.setTimeout(() => requestAnimationFrame(tick), window.__STE_IS_MOBILE ? 220 : 350);
    }
  }

  document.getElementById("psuPowerBtn").addEventListener("click", (e) => {
    state.psu.on = !state.psu.on;
    e.target.textContent = state.psu.on ? "ON" : "OFF";
    e.target.classList.toggle("active", state.psu.on);
    markTopologyDirty();
  });

  document.querySelectorAll("#psuWaveBtns .mini-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#psuWaveBtns .mini-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.psu.wave = btn.dataset.wave; markSimDirty();
      document.getElementById("psuFreqRow").style.display = state.psu.wave === "dc" ? "none" : "flex";
      document.getElementById("psuVoltLabel").textContent = state.psu.wave === "dc" ? "Tension :" : "Amplitude :";
    });
  });

  document.getElementById("psuVoltSlider").addEventListener("input", (e) => {
    state.psu.voltage = parseFloat(e.target.value); markSimDirty();
    document.getElementById("psuVoltVal").textContent = state.psu.voltage.toFixed(1) + " V";
  });

  document.getElementById("psuFreqSlider").addEventListener("input", (e) => {
    state.psu.freq = parseInt(e.target.value, 10); markSimDirty();
    document.getElementById("psuFreqVal").textContent = state.psu.freq + " Hz";
  });

  document.querySelectorAll("#dmmModeBtns .mini-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#dmmModeBtns .mini-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.dmm.mode = btn.dataset.mode;
      const subMap = { VDC: "Réel · 10 MΩ", VAC: "Réel AC · 10 MΩ", mA: "Réel · Shunt 0,1 Ω", OHM: "Réel (Alim OFF)" };
      document.getElementById("dmmSub").textContent = subMap[state.dmm.mode];
      markTopologyDirty();
    });
  });

  document.getElementById("scopeRunBtn").addEventListener("click", (e) => {
    state.scope.run = !state.scope.run; markSimDirty();
    e.target.textContent = state.scope.run ? "RUN" : "PAUSE";
    e.target.classList.toggle("active", state.scope.run);
  });

  document.getElementById("scopeTimeSlider").addEventListener("input", (e) => {
    state.scope.timeMsDiv = parseInt(e.target.value, 10);
    document.getElementById("scopeTimeVal").textContent = state.scope.timeMsDiv + " ms/d";
  });

  document.getElementById("scopeGainSlider").addEventListener("input", (e) => {
    state.scope.gainVDiv = parseInt(e.target.value, 10);
    document.getElementById("scopeGainVal").textContent = state.scope.gainVDiv + " V/div";
  });

  document.getElementById("flipBoardBtn").addEventListener("click", () => {
    if (state.modules.length > 0 || state.cables.length > 0) {
      state.modules = []; state.cables = []; state.selectedModuleId = null;
      showToast("Platine retournée et réinitialisée.");
    }
    state.face = state.face === "squares" ? "cross" : "squares";
    markTopologyDirty();
    renderBoard();
    renderInspector();
  });

  document.getElementById("cableVisBtn").addEventListener("click", (e) => {
    const order = ["normal", "ghost", "plugs"];
    const labels = { normal: "👁️ Fils : Normaux", ghost: "👁️ Fils : Transparents", plugs: "👁️ Fils : Fiches seules" };
    const next = order[(order.indexOf(state.cableDisplayMode) + 1) % order.length];
    state.cableDisplayMode = next;
    e.currentTarget.textContent = labels[next];
    renderCables();
  });

  document.getElementById("clearBoardBtn").addEventListener("click", () => {
    state.modules = []; state.cables = []; state.selectedModuleId = null;
    markTopologyDirty();
    renderPlacedModules(); renderAvailableSlots(); renderCables(); renderInspector();
    showToast("Platine vidée.");
  });

  function loadPreset(name) {
    if (!name) return;
    state.face = "squares";
    state.modules = []; state.cables = []; state.selectedModuleId = null;
    state.scope.ch1Buf = []; state.scope.ch2Buf = [];

    const addMod = (spec, sockA, sockB, rot = 0) => {
      state.modules.push({
        id: "M" + state.nextId++, spec: { ...spec }, sockA, sockB, rot,
        closed: spec.closed !== undefined ? spec.closed : true,
        ratio: spec.ratio !== undefined ? spec.ratio : 0.5,
        light: spec.light !== undefined ? spec.light : 0.5,
        blown: false, iL: 0,
        vCap: 0, lastI: 0, lastV: 0, lastP: 0, overloaded: false
      });
    };
    const addCable = (from, to, color) => state.cables.push({ id: "C" + state.nextId++, from, to, color });

    if (name === "divider") {
      state.psu.on = true; state.psu.wave = "dc"; state.psu.voltage = 10.0;
      addMod({ type: "resistor", label: "1 kΩ", sub: "2 W", value: 1000, power: 2 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "resistor", label: "1 kΩ", sub: "2 W", value: 1000, power: 2 }, "S:8:1:2", "S:9:1:0", 0);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:9:2:1", "black");
      addCable("J:DMM+", "S:8:0:1", "red");
      addCable("J:DMM-", "S:9:2:0", "black");
      addCable("J:OSC_CH1", "S:7:0:2", "blue");
      addCable("J:OSC_CH2", "S:8:2:1", "blue");
      addCable("J:OSC_GND", "J:PSU-", "black");
    } else if (name === "parallel") {
      state.psu.on = true; state.psu.wave = "dc"; state.psu.voltage = 9.0;
      addMod({ type: "resistor", label: "1 kΩ", sub: "2 W", value: 1000, power: 2 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "resistor", label: "470 Ω", sub: "2 W", value: 470, power: 2 }, "S:7:2:2", "S:8:2:0", 0);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:8:0:1", "black");
      addCable("J:DMM+", "S:7:0:2", "red");
      addCable("J:DMM-", "S:8:0:2", "black");
    } else if (name === "zener") {
      state.psu.on = true; state.psu.wave = "dc"; state.psu.voltage = 12.0;
      addMod({ type: "resistor", label: "470 Ω", sub: "2 W", value: 470, power: 2 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "zener", label: "ZPD 6.2", sub: "Zener 6,2 V", vz: 6.2, vf: 0.7 }, "S:14:0:1", "S:8:2:1", 270);
      addMod({ type: "resistor", label: "3,3 kΩ", sub: "2 W", value: 3300, power: 2 }, "S:9:2:1", "S:15:0:1", 90);
      addMod({ type: "jumper", label: "Cavalier blanc", sub: "Pont R ≈ 0 Ω", value: 0.01 }, "S:8:1:2", "S:9:1:0", 0);
      addMod({ type: "jumper", label: "Cavalier blanc", sub: "Pont R ≈ 0 Ω", value: 0.01 }, "S:14:1:2", "S:15:1:0", 0);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:14:2:1", "black");
      addCable("J:DMM+", "S:8:0:1", "red");
      addCable("J:DMM-", "S:14:2:0", "black");
    } else if (name === "rectifier") {
      state.psu.on = true; state.psu.wave = "sine"; state.psu.voltage = 10.0; state.psu.freq = 20;
      addMod({ type: "diode", label: "1N4007", sub: "Diode 0,7 V", vf: 0.7 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "capacitor", label: "470 µF", sub: "16 V polarisé", value: 470e-6, maxV: 16 }, "S:8:2:1", "S:14:0:1", 90);
      addMod({ type: "resistor", label: "1 kΩ", sub: "2 W", value: 1000, power: 2 }, "S:9:2:1", "S:15:0:1", 90);
      addMod({ type: "jumper", label: "Cavalier blanc", sub: "Pont R ≈ 0 Ω", value: 0.01 }, "S:8:1:2", "S:9:1:0", 0);
      addMod({ type: "jumper", label: "Cavalier blanc", sub: "Pont R ≈ 0 Ω", value: 0.01 }, "S:14:1:2", "S:15:1:0", 0);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:14:2:1", "black");
      addCable("J:OSC_CH1", "S:7:0:2", "blue");
      addCable("J:OSC_CH2", "S:8:0:1", "red");
      addCable("J:OSC_GND", "J:PSU-", "black");
      addCable("J:DMM+", "S:9:0:1", "red");
      addCable("J:DMM-", "S:15:2:1", "black");
    } else if (name === "led_pot") {
      state.psu.on = true; state.psu.wave = "dc"; state.psu.voltage = 9.0;
      addMod({ type: "resistor", label: "330 Ω", sub: "2 W", value: 330, power: 2 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "pot", label: "Potentiomètre", sub: "1 kΩ réglable", maxR: 1000, ratio: 0.25 }, "S:8:1:2", "S:9:1:0", 0);
      addMod({ type: "led", label: "DEL Rouge", sub: "Vf ≈ 1,8 V", color: "red", vf: 1.8 }, "S:9:2:1", "S:15:0:1", 90);
      addMod({ type: "switch", label: "Interrupteur", sub: "À bascule", value: 0, closed: true }, "S:15:1:0", "S:14:1:2", 180);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:14:2:1", "black");
      addCable("J:DMM+", "S:9:2:2", "red");
      addCable("J:DMM-", "S:15:0:2", "black");
    } else if (name === "lamp_switch") {
      state.psu.on = true; state.psu.wave = "dc"; state.psu.voltage = 6.0;
      addMod({ type: "switch", label: "Interrupteur", sub: "À bascule", value: 0, closed: true }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "lamp", label: "Lampe 6 V", sub: "0,3 A · 20 Ω", vNom: 6, iNom: 0.3, rCold: 4, rHot: 20, power: 1.8 }, "S:8:1:2", "S:9:1:0", 0);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:9:2:1", "black");
      addCable("J:DMM+", "S:8:2:1", "red");
      addCable("J:DMM-", "S:9:2:0", "black");
    } else if (name === "rlc_serie") {
      state.psu.on = true; state.psu.wave = "sine"; state.psu.voltage = 10.0; state.psu.freq = 35;
      addMod({ type: "resistor", label: "100 Ω", sub: "2 W", value: 100, power: 2 }, "S:7:1:2", "S:8:1:0", 0);
      addMod({ type: "inductor", label: "100 mH", sub: "Bobine · 5 Ω", value: 100e-3, rSeries: 5.0 }, "S:8:1:2", "S:9:1:0", 0);
      addMod({ type: "capacitor_np", label: "10 µF", sub: "Non polarisé", value: 10e-6, maxV: 63 }, "S:9:2:1", "S:15:0:1", 90);
      addCable("J:PSU+", "S:7:0:1", "red");
      addCable("J:PSU-", "S:15:2:1", "black");
      addCable("J:OSC_CH1", "S:7:0:2", "blue");
      addCable("J:OSC_CH2", "S:9:2:2", "blue");
      addCable("J:OSC_GND", "J:PSU-", "black");
      addCable("J:DMM+", "S:9:2:0", "red");
      addCable("J:DMM-", "S:15:2:0", "black");
    }

    document.getElementById("psuVoltSlider").value = state.psu.voltage;
    document.getElementById("psuVoltVal").textContent = state.psu.voltage.toFixed(1) + " V";
    document.getElementById("psuFreqSlider").value = state.psu.freq;
    document.getElementById("psuFreqVal").textContent = state.psu.freq + " Hz";
    document.getElementById("psuFreqRow").style.display = state.psu.wave === "dc" ? "none" : "flex";
    document.querySelectorAll("#psuWaveBtns .mini-btn").forEach(b => b.classList.toggle("active", b.dataset.wave === state.psu.wave));

    markTopologyDirty();
    renderBoard();
    renderInspector();
  }

  document.getElementById("presetSelect").addEventListener("change", (e) => {
    loadPreset(e.target.value);
    e.target.value = "";
  });

  let resizeRaf = 0;
  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      updateSocketCoordinates();
      renderPlacedModules();
      renderAvailableSlots();
      renderCables();
    });
  });


  const cableVisBtn = document.getElementById("cableVisBtn");
  if (cableVisBtn) {
    const modeLabels = { normal: "👁️ Fils : Normaux", ghost: "👁️ Fils : Transparents", plugs: "👁️ Fils : Fiches seules" };
    cableVisBtn.textContent = modeLabels[state.cableDisplayMode] || "👁️ Fils : Normaux";
    cableVisBtn.classList.toggle("active", state.cableDisplayMode !== "normal");
  }

  document.querySelectorAll(".mob-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mob-tab-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.body.dataset.mobTab = btn.dataset.tab;
      requestAnimationFrame(() => {
        updateSocketCoordinates();
        renderPlacedModules();
        renderAvailableSlots();
        renderCables();
        if (btn.dataset.tab === "scope") drawScope();
      });
    });
  });

  const mobZoomBtn = document.getElementById("mobZoomBtn");
  const boardViewport = document.getElementById("boardScrollViewport");
  if (boardViewport) {
    let _scrollRaf = 0;
    boardViewport.addEventListener("scroll", () => { if (_scrollRaf) return; _scrollRaf = requestAnimationFrame(() => { _scrollRaf = 0; renderCables(); }); }, { passive: true });
  }
  if (mobZoomBtn && boardViewport) {
    mobZoomBtn.addEventListener("click", () => {
      const isFit = boardViewport.classList.toggle("fit-view");
      mobZoomBtn.textContent = isFit ? "🔍 Zoom 1.4×" : "🔍 Vue globale";
      requestAnimationFrame(() => {
        updateSocketCoordinates();
        renderPlacedModules();
        renderAvailableSlots();
        renderCables();
      });
    });
  }

  const mobPsuBtn = document.getElementById("mobPsuBtn");
  if (mobPsuBtn) {
    mobPsuBtn.addEventListener("click", () => {
      document.getElementById("psuPowerBtn").click();
      mobPsuBtn.textContent = state.psu.on ? "⚡ Alim ON" : "⚡ Alim OFF";
      mobPsuBtn.classList.toggle("active", state.psu.on);
    });
  }

  const viewModeBtn = document.getElementById("viewModeBtn");
  if (viewModeBtn) {
    viewModeBtn.textContent = window.__STE_IS_MOBILE ? "🖥️ Vue PC" : "📱 Vue Mobile";
    viewModeBtn.addEventListener("click", () => {
      const nextMobile = !window.__STE_IS_MOBILE;
      window.__STE_IS_MOBILE = nextMobile;
      const deskSheet = document.getElementById("desktopStylesheet");
      const mobSheet = document.getElementById("mobileStylesheet");
      if (deskSheet) deskSheet.media = nextMobile ? "not all" : "all";
      if (mobSheet) mobSheet.media = nextMobile ? "all" : "not all";
      viewModeBtn.textContent = nextMobile ? "🖥️ Vue PC" : "📱 Vue Mobile";
      setTimeout(() => {
        updateSocketCoordinates();
        renderPlacedModules();
        renderAvailableSlots();
        renderCables();
      }, 60);
    });
  }

  renderLibrary();
  renderBoard();
  loadPreset("divider");
  requestAnimationFrame(tick);
