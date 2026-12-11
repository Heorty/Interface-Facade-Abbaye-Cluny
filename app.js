/**
 * Abbaye de Cluny — Prototype d'interface de pilotage 2,4 GHz
 * Disposition fidèle à la photo (2e étage) :
 *   10 (Aile G) - 9 (Central G) - 3 baies / 4 spots (Galerie) - 9 (Central D) - 10 (Aile D)
 *   = 42 spots pilotables + 1 Clocher de l'Eau Bénite
 */

(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";

  /* ========================================================================
     1. DÉFINITION DES ZONES (42 SPOTS 2e ÉTAGE + 1 CLOCHER)
     ======================================================================== */

  const zones = new Map(); // id -> { id, label, group, x, y, on, color, brightness, contrast, cct }
  const zoneElements = new Map(); // id -> { root, halo, pane, outline }
  const selectedIds = new Set();

  let currentAnim = "static";
  let animSpeed = 50;
  let animFrameId = null;
  let animStartTime = performance.now();
  let lastHardwareEmit = 0;
  let masterSavedStates = null; // Map<id, boolean> avant coupure générale
  let masterSavedConfig = null; // data-config actif avant coupure générale
  let currentZoom = 1;
  const undoStack = [];
  let lastUndoPushTime = 0;
  const MAX_UNDO = 20;

  function createDefaultZone(id, label, group, x, y, overrides = {}) {
    return {
      id,
      label,
      group,
      x,
      y,
      hw: 8,
      hh: 20,
      on: true,
      color: "#FFD89B",
      brightness: 85,
      contrast: 75,
      cct: 3200,
      ...overrides,
    };
  }

  /**
   * Fenêtre décorative du RDC (non pilotée).
   */
  function createDecorativeWindow(x, y, width, height, skewDeg = 0, isArch = false) {
    const rect = document.createElementNS(SVG_NS, "rect");
    rect.setAttribute("x", (-width / 2).toFixed(1));
    rect.setAttribute("y", (-height / 2).toFixed(1));
    rect.setAttribute("width", width.toFixed(1));
    rect.setAttribute("height", height.toFixed(1));
    rect.setAttribute("rx", isArch ? (width / 2).toFixed(1) : "1.5");
    rect.setAttribute("fill", "#263142");
    rect.setAttribute("stroke", "#64748B");
    rect.setAttribute("stroke-width", "0.8");
    rect.setAttribute("opacity", "0.88");
    const transform = skewDeg !== 0
      ? `translate(${x.toFixed(1)}, ${y.toFixed(1)}) skewY(${skewDeg})`
      : `translate(${x.toFixed(1)}, ${y.toFixed(1)})`;
    rect.setAttribute("transform", transform);
    return rect;
  }

  /**
   * Fenêtre interactive du 2e étage (ou spot individuel de la galerie centrale).
   */
  function createInteractivePoint(zone, width, height, skewDeg = 0, isSpot = false) {
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "zone-interactive");
    g.setAttribute("data-zone-id", zone.id);
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", zone.label);

    const transform = skewDeg !== 0
      ? `translate(${zone.x.toFixed(1)}, ${zone.y.toFixed(1)}) skewY(${skewDeg})`
      : `translate(${zone.x.toFixed(1)}, ${zone.y.toFixed(1)})`;
    g.setAttribute("transform", transform);

    const hw = width / 2;
    const hh = height / 2;

    // Halo lumineux externe
    const halo = document.createElementNS(SVG_NS, "ellipse");
    halo.setAttribute("cx", "0");
    halo.setAttribute("cy", "0");
    halo.setAttribute("rx", (hw + (isSpot ? 9 : 8)).toFixed(1));
    halo.setAttribute("ry", (hh + (isSpot ? 14 : 10)).toFixed(1));
    halo.setAttribute("filter", "url(#glowSoft)");
    halo.setAttribute("pointer-events", "none");

    // Vitrage / Spot lumineux
    const pane = document.createElementNS(SVG_NS, "rect");
    pane.setAttribute("x", (-hw).toFixed(1));
    pane.setAttribute("y", (-hh).toFixed(1));
    pane.setAttribute("width", width.toFixed(1));
    pane.setAttribute("height", height.toFixed(1));
    pane.setAttribute("rx", isSpot ? hw.toFixed(1) : "1.8");

    g.appendChild(halo);
    g.appendChild(pane);

    // Croisillons discrets pour les fenêtres classiques
    if (!isSpot) {
      const mullionV = document.createElementNS(SVG_NS, "line");
      mullionV.setAttribute("x1", "0");
      mullionV.setAttribute("y1", (-hh + 1).toFixed(1));
      mullionV.setAttribute("x2", "0");
      mullionV.setAttribute("y2", (hh - 1).toFixed(1));
      mullionV.setAttribute("stroke", "#475569");
      mullionV.setAttribute("stroke-width", "0.8");
      mullionV.setAttribute("opacity", "0.55");
      mullionV.setAttribute("pointer-events", "none");

      const mullionH = document.createElementNS(SVG_NS, "line");
      mullionH.setAttribute("x1", (-hw + 1).toFixed(1));
      mullionH.setAttribute("y1", "0");
      mullionH.setAttribute("x2", (hw - 1).toFixed(1));
      mullionH.setAttribute("y2", "0");
      mullionH.setAttribute("stroke", "#475569");
      mullionH.setAttribute("stroke-width", "0.8");
      mullionH.setAttribute("opacity", "0.55");
      mullionH.setAttribute("pointer-events", "none");

      g.appendChild(mullionV);
      g.appendChild(mullionH);
    }

    // Contour bleu de sélection
    const outline = document.createElementNS(SVG_NS, "rect");
    outline.setAttribute("x", (-hw - 2.5).toFixed(1));
    outline.setAttribute("y", (-hh - 2.5).toFixed(1));
    outline.setAttribute("width", (width + 5).toFixed(1));
    outline.setAttribute("height", (height + 5).toFixed(1));
    outline.setAttribute("rx", (isSpot ? hw + 2 : 3).toFixed(1));
    outline.setAttribute("fill", "none");
    outline.setAttribute("stroke", "#3B82F6");
    outline.setAttribute("stroke-width", "2.2");
    outline.setAttribute("opacity", "0");
    outline.setAttribute("class", "window-frame");
    outline.setAttribute("pointer-events", "none");

    g.appendChild(outline);

    // Zone tactile élargie (évite le chevauchement entre spots voisins)
    const padX = isSpot ? 1.4 : 2.5;
    const padY = isSpot ? 10 : 5;
    const hitArea = document.createElementNS(SVG_NS, "rect");
    hitArea.setAttribute("x", (-hw - padX).toFixed(1));
    hitArea.setAttribute("y", (-hh - padY).toFixed(1));
    hitArea.setAttribute("width", (width + padX * 2).toFixed(1));
    hitArea.setAttribute("height", (height + padY * 2).toFixed(1));
    hitArea.setAttribute("rx", (isSpot ? hw + padX : 3).toFixed(1));
    hitArea.setAttribute("fill", "transparent");
    hitArea.setAttribute("class", "window-hit");
    hitArea.setAttribute("pointer-events", "all");
    g.appendChild(hitArea);

    return { root: g, halo, pane, outline };
  }

  /**
   * Place les 42 spots du 2e étage (10 - 9 - 3(4 spots) - 9 - 10) + RDC décoratif + Clocher.
   */
  function initFacadeGeometry() {
    const centralGround = document.getElementById("centralGroundLayer");
    const centralLayer = document.getElementById("centralWindowsLayer");
    const leftGround = document.getElementById("leftGroundLayer");
    const leftLayer = document.getElementById("leftWindowsLayer");
    const rightGround = document.getElementById("rightGroundLayer");
    const rightLayer = document.getElementById("rightWindowsLayer");

    // ------------------------------------------------------------------
    // 1. AILE GAUCHE (10 fenêtres au 2e étage + 10 RDC décoratives)
    // ------------------------------------------------------------------
    for (let col = 0; col < 10; col++) {
      const t = 0.06 + col * 0.097;
      const x = 158 + 172 * t;
      const yTop = 282 + 23 * t;
      const yMid = 382 - 6 * t;
      const yBot = 476 - 26 * t;

      const w = 11.5 - 1.5 * t;
      const h2 = 42 - 4 * t;
      const h1 = 46 - 4 * t;

      // RDC (non piloté)
      leftGround.appendChild(createDecorativeWindow(x, (yMid + yBot) / 2, w, h1, 2.5));

      // 2e étage (piloté)
      const id = `L${col + 1}`;
      const zone = createDefaultZone(id, `Aile Gauche #${col + 1}`, "left", x, (yTop + yMid) / 2, {
        hw: w / 2,
        hh: h2 / 2,
      });
      zones.set(id, zone);
      const els = createInteractivePoint(zone, w, h2, -1.5, false);
      leftLayer.appendChild(els.root);
      zoneElements.set(id, els);
    }

    // ------------------------------------------------------------------
    // 2. CORPS CENTRAL GAUCHE (9 fenêtres au 2e étage + 9 RDC décoratives)
    // ------------------------------------------------------------------
    for (let col = 0; col < 9; col++) {
      const x = 348 + col * 29.5;
      centralGround.appendChild(createDecorativeWindow(x, 414, 15, 44, 0));

      const id = `CL${col + 1}`;
      const zone = createDefaultZone(id, `Central Gauche #${col + 1}`, "central", x, 341, {
        hw: 7.5,
        hh: 21,
      });
      zones.set(id, zone);
      const els = createInteractivePoint(zone, 15, 42, 0, false);
      centralLayer.appendChild(els.root);
      zoneElements.set(id, els);
    }

    // ------------------------------------------------------------------
    // 3. GALERIE CENTRALE (3 baies avec 4 spots au 2e étage + 3 arches RDC)
    // ------------------------------------------------------------------
    [627, 660, 693].forEach((x) => {
      centralGround.appendChild(createDecorativeWindow(x, 416, 22, 48, 0, true));
    });

    const gallerySpots = [
      { id: "CC1", label: "Galerie Baie G (Spot 1)", x: 627, y: 344 },
      { id: "CC2", label: "Galerie Baie Centre (Spot 2)", x: 654, y: 344 },
      { id: "CC3", label: "Galerie Baie Centre (Spot 3)", x: 666, y: 344 },
      { id: "CC4", label: "Galerie Baie D (Spot 4)", x: 693, y: 344 },
    ];

    gallerySpots.forEach((sp) => {
      const zone = createDefaultZone(sp.id, sp.label, "gallery", sp.x, sp.y, {
        hw: 4.5,
        hh: 12,
      });
      zones.set(sp.id, zone);
      const els = createInteractivePoint(zone, 9, 24, 0, true);
      centralLayer.appendChild(els.root);
      zoneElements.set(sp.id, els);
    });

    // ------------------------------------------------------------------
    // 4. CORPS CENTRAL DROITE (9 fenêtres au 2e étage + 9 RDC décoratives)
    // ------------------------------------------------------------------
    for (let col = 0; col < 9; col++) {
      const x = 736 + col * 29.5;
      centralGround.appendChild(createDecorativeWindow(x, 414, 15, 44, 0));

      const id = `CR${col + 1}`;
      const zone = createDefaultZone(id, `Central Droite #${col + 1}`, "central", x, 341, {
        hw: 7.5,
        hh: 21,
      });
      zones.set(id, zone);
      const els = createInteractivePoint(zone, 15, 42, 0, false);
      centralLayer.appendChild(els.root);
      zoneElements.set(id, els);
    }

    // ------------------------------------------------------------------
    // 5. AILE DROITE (10 fenêtres au 2e étage + 10 RDC décoratives)
    // ------------------------------------------------------------------
    for (let col = 0; col < 10; col++) {
      const t = 0.06 + col * 0.097;
      const x = 990 + 172 * t;
      const yTop = 305 - 23 * t;
      const yMid = 376 + 6 * t;
      const yBot = 450 + 26 * t;

      const w = 10 + 1.5 * t;
      const h2 = 38 + 4 * t;
      const h1 = 42 + 4 * t;

      rightGround.appendChild(createDecorativeWindow(x, (yMid + yBot) / 2, w, h1, -2.5));

      const id = `R${col + 1}`;
      const zone = createDefaultZone(id, `Aile Droite #${col + 1}`, "right", x, (yTop + yMid) / 2, {
        hw: w / 2,
        hh: h2 / 2,
      });
      zones.set(id, zone);
      const els = createInteractivePoint(zone, w, h2, 1.5, false);
      rightLayer.appendChild(els.root);
      zoneElements.set(id, els);
    }

    // ------------------------------------------------------------------
    // 6. CLOCHER DE L'EAU BÉNITE (1 zone dédiée)
    // ------------------------------------------------------------------
    const clocherZone = createDefaultZone("clocher", "Clocher de l'Eau Bénite", "clocher", 1118, 130, {
      hw: 50,
      hh: 96,
      color: "#7C3AED",
      brightness: 90,
      contrast: 92,
    });
    zones.set("clocher", clocherZone);

    zoneElements.set("clocher", {
      root: document.getElementById("clocherGroup"),
      halo: document.getElementById("clocherHalo"),
      openings: document.getElementById("clocherOpenings"),
      outline: document.getElementById("clocherSelectOutline"),
    });
  }

  /* ========================================================================
     2. UTILITAIRES COULEUR (HEX, RGB, HSV, KELVIN)
     ======================================================================== */

  function hexToRgb(hex) {
    const clean = hex.replace("#", "");
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
  }

  function rgbToHex(r, g, b) {
    const toHex = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  }

  function hsvToRgb(h, s, v) {
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let rp = 0, gp = 0, bp = 0;

    if (h < 60) [rp, gp, bp] = [c, x, 0];
    else if (h < 120) [rp, gp, bp] = [x, c, 0];
    else if (h < 180) [rp, gp, bp] = [0, c, x];
    else if (h < 240) [rp, gp, bp] = [0, x, c];
    else if (h < 300) [rp, gp, bp] = [x, 0, c];
    else [rp, gp, bp] = [c, 0, x];

    return {
      r: Math.round((rp + m) * 255),
      g: Math.round((gp + m) * 255),
      b: Math.round((bp + m) * 255),
    };
  }

  function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;

    if (d !== 0) {
      if (max === rn) h = ((gn - bn) / d) % 6;
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }

    const s = max === 0 ? 0 : d / max;
    return { h, s, v: max };
  }

  function kelvinToHex(kelvin) {
    const t = (kelvin - 2700) / (6500 - 2700);
    const r = Math.round(255 - 15 * t);
    const g = Math.round(212 + 34 * t);
    const b = Math.round(150 + 105 * t);
    return rgbToHex(r, g, b);
  }

  function computeProjectedColor(hexColor, brightnessPct, contrastPct) {
    const { r, g, b } = hexToRgb(hexColor);
    const satFactor = 0.25 + (contrastPct / 100) * 0.75;
    const lum = r * 0.299 + g * 0.587 + b * 0.114;

    const sr = lum + (r - lum) * satFactor;
    const sg = lum + (g - lum) * satFactor;
    const sb = lum + (b - lum) * satFactor;

    const bFactor = Math.max(0, Math.min(1, brightnessPct / 100));
    const coreR = Math.round(45 + (sr - 45) * bFactor);
    const coreG = Math.round(55 + (sg - 55) * bFactor);
    const coreB = Math.round(72 + (sb - 72) * bFactor);

    return {
      haloHex: rgbToHex(sr, sg, sb),
      paneHex: rgbToHex(coreR, coreG, coreB),
      haloOpacity: (0.14 + 0.8 * bFactor) * (0.55 + 0.45 * (contrastPct / 100)),
    };
  }

  /* ========================================================================
     3. RENDU TEMPS RÉEL SUR LE SVG
     ======================================================================== */

  function renderZone(zone, overrideState = null) {
    const els = zoneElements.get(zone.id);
    if (!els) return;

    const isOn = overrideState ? overrideState.on : zone.on;
    const color = overrideState ? overrideState.color : zone.color;
    const brightness = overrideState ? overrideState.brightness : zone.brightness;
    const contrast = overrideState ? overrideState.contrast : zone.contrast;

    const isSelected = selectedIds.has(zone.id);
    els.outline.setAttribute("opacity", isSelected ? "1" : "0");

    if (zone.id === "clocher") {
      const openings = els.openings.querySelectorAll("rect");
      if (!isOn || brightness <= 0) {
        els.halo.setAttribute("opacity", "0");
        openings.forEach((op) => op.setAttribute("fill", "#1E293B"));
      } else {
        const proj = computeProjectedColor(color, brightness, contrast);
        els.halo.setAttribute("fill", proj.haloHex);
        els.halo.setAttribute("opacity", Math.min(0.85, proj.haloOpacity * 0.85).toFixed(2));
        openings.forEach((op) => op.setAttribute("fill", proj.paneHex));
      }
      return;
    }

    if (!isOn || brightness <= 0) {
      els.halo.setAttribute("opacity", "0");
      els.pane.setAttribute("fill", "#1E293B");
      els.pane.setAttribute("stroke", "#334155");
      els.pane.setAttribute("stroke-width", "0.8");
    } else {
      const proj = computeProjectedColor(color, brightness, contrast);
      els.halo.setAttribute("fill", proj.haloHex);
      els.halo.setAttribute("opacity", proj.haloOpacity.toFixed(2));
      els.pane.setAttribute("fill", proj.paneHex);
      els.pane.setAttribute("stroke", proj.haloHex);
      els.pane.setAttribute("stroke-width", "0.8");
    }
  }

  function renderAllStatic() {
    zones.forEach((zone) => renderZone(zone));
  }

  /* ========================================================================
     4. CONFIGURATIONS PAR DÉFAUT (1 CLIC)
     ======================================================================== */

  function applyPresetConfig(configName, recordUndo = true) {
    if (recordUndo) pushUndoSnapshot(false);
    setAnimationMode("static", false);
    masterSavedStates = null;
    masterSavedConfig = null;

    document.querySelectorAll(".config-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.config === configName);
    });

    if (configName === "white-warm") {
      zones.forEach((z) => {
        Object.assign(z, { on: true, color: "#FFD89B", brightness: 85, contrast: 75, cct: 3200 });
      });
    } else if (configName === "white-pure") {
      zones.forEach((z) => {
        Object.assign(z, { on: true, color: "#F8FAFC", brightness: 90, contrast: 20, cct: 6000 });
      });
    } else if (configName === "tricolor-center") {
      zones.forEach((z) => {
        if (z.id === "CC1") {
          Object.assign(z, { on: true, color: "#2563EB", brightness: 95, contrast: 95 });
        } else if (z.id === "CC2" || z.id === "CC3") {
          Object.assign(z, { on: true, color: "#F8FAFC", brightness: 95, contrast: 20, cct: 6000 });
        } else if (z.id === "CC4") {
          Object.assign(z, { on: true, color: "#DC2626", brightness: 95, contrast: 95 });
        } else {
          Object.assign(z, { on: true, color: "#FFF4E0", brightness: 85, contrast: 45, cct: 3800 });
        }
      });
    } else if (configName === "event-clocher") {
      zones.forEach((z) => {
        if (z.id === "clocher") {
          Object.assign(z, { on: true, color: "#7C3AED", brightness: 95, contrast: 95 });
        } else {
          Object.assign(z, { on: true, color: "#FFD89B", brightness: 85, contrast: 75, cct: 3200 });
        }
      });
    }

    renderAllStatic();
    syncRemoteToSelection();
    syncMasterPowerSwitch();
    sendCommandToHardware({ type: "preset_config", config: configName });
  }

  /* ========================================================================
     5. MOTEUR D'ANIMATIONS
     ======================================================================== */

  function interpolateHex(hexA, hexB, t) {
    const a = hexToRgb(hexA);
    const b = hexToRgb(hexB);
    return rgbToHex(
      a.r + (b.r - a.r) * t,
      a.g + (b.g - a.g) * t,
      a.b + (b.b - a.b) * t
    );
  }

  function stepAnimation(now) {
    if (currentAnim === "static") {
      animFrameId = null;
      return;
    }

    const elapsedSec = (now - animStartTime) / 1000;
    const speedMult = 0.35 + (animSpeed / 100) * 2.4;

    zones.forEach((zone) => {
      if (!zone.on) {
        renderZone(zone);
        return;
      }

      const normX = (zone.x - 150) / 1020;

      if (currentAnim === "wave") {
        const phase = elapsedSec * speedMult * 2.2 - normX * Math.PI * 2.4;
        const wave = 0.25 + 0.75 * ((Math.sin(phase) + 1) / 2);
        renderZone(zone, {
          on: true,
          color: zone.color,
          brightness: Math.round(zone.brightness * wave),
          contrast: zone.contrast,
        });
      } else if (currentAnim === "breath") {
        const breath = 0.2 + 0.8 * ((Math.sin(elapsedSec * speedMult * 2.0) + 1) / 2);
        renderZone(zone, {
          on: true,
          color: zone.color,
          brightness: Math.round(zone.brightness * breath),
          contrast: zone.contrast,
        });
      } else if (currentAnim === "tricolor") {
        const palette = ["#2563EB", "#F8FAFC", "#DC2626"];
        const pos = (((normX * 1.5 - elapsedSec * speedMult * 0.35) % 3) + 3) % 3;
        const idxA = Math.floor(pos);
        const idxB = (idxA + 1) % 3;
        const frac = pos - idxA;
        const color = interpolateHex(palette[idxA], palette[idxB], frac);
        renderZone(zone, {
          on: true,
          color,
          brightness: zone.brightness,
          contrast: Math.max(70, zone.contrast),
        });
      }
    });

    animFrameId = requestAnimationFrame(stepAnimation);
  }

  function setAnimationMode(mode, recordUndo = true) {
    if (recordUndo && mode !== currentAnim) {
      pushUndoSnapshot(false);
    }
    currentAnim = mode;
    animStartTime = performance.now();

    document.querySelectorAll(".anim-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.anim === mode);
    });

    const labels = {
      static: "Statique",
      wave: "Vague horizontale",
      breath: "Respiration",
      tricolor: "Dégradé tricolore",
    };
    document.getElementById("animStatusPill").textContent = labels[mode] || "Statique";

    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }

    if (mode === "static") {
      renderAllStatic();
    } else {
      animFrameId = requestAnimationFrame(stepAnimation);
    }

    sendCommandToHardware({ type: "animation", mode, speed: animSpeed });
  }

  /* ========================================================================
     6. SÉLECTION ET SYNCHRONISATION TÉLÉCOMMANDE
     ======================================================================== */

  function selectGroup(groupName) {
    selectedIds.clear();
    if (groupName === "none") {
      // sélection vidée
    } else if (groupName === "all") {
      zones.forEach((z) => selectedIds.add(z.id));
    } else if (groupName === "central") {
      zones.forEach((z) => {
        if (z.group === "central" || z.group === "gallery") selectedIds.add(z.id);
      });
    } else if (groupName === "gallery") {
      zones.forEach((z) => {
        if (z.group === "gallery") selectedIds.add(z.id);
      });
    } else if (groupName === "wings") {
      zones.forEach((z) => {
        if (z.group === "left" || z.group === "right") selectedIds.add(z.id);
      });
    } else if (groupName === "clocher") {
      selectedIds.add("clocher");
    }

    updateQuickSelectChips(groupName);
    syncRemoteToSelection();
    if (currentAnim === "static") renderAllStatic();
  }

  function getSelectionSummary() {
    const count = selectedIds.size;
    if (count === 0) {
      return {
        badge: "Aucune sélection",
        target: "Cliquez ou glissez sur la façade",
        ref: null,
      };
    }

    const firstId = selectedIds.values().next().value;
    const ref = zones.get(firstId);

    if (count === 1) {
      return { badge: ref.label, target: ref.label, ref };
    }
    if (count === zones.size) {
      return {
        badge: `Toute la façade (${count} zones)`,
        target: "42 spots + Clocher",
        ref,
      };
    }
    return {
      badge: `${count} zones sélectionnées`,
      target: `Multi-sélection (${count} zones)`,
      ref,
    };
  }

  function getPortionZoneIds(portion) {
    const ids = [];
    zones.forEach((z) => {
      if (portion === "left" && z.group === "left") ids.push(z.id);
      else if (portion === "central-left" && z.id.startsWith("CL")) ids.push(z.id);
      else if (portion === "gallery" && z.group === "gallery") ids.push(z.id);
      else if (portion === "central-right" && z.id.startsWith("CR")) ids.push(z.id);
      else if (portion === "right" && z.group === "right") ids.push(z.id);
    });
    return ids;
  }

  function updatePortionButtons() {
    document.querySelectorAll(".svg-zone-btn").forEach((btn) => {
      const ids = getPortionZoneIds(btn.dataset.portion);
      const selectedCount = ids.filter((id) => selectedIds.has(id)).length;
      const isAll = ids.length > 0 && selectedCount === ids.length;
      const isPartial = selectedCount > 0 && selectedCount < ids.length;
      btn.classList.toggle("is-active", isAll);
      btn.classList.toggle("is-partial", isPartial);
      btn.setAttribute("aria-pressed", String(isAll));
    });
  }

  function togglePortion(portion) {
    const ids = getPortionZoneIds(portion);
    if (ids.length === 0) return;
    const allSelected = ids.every((id) => selectedIds.has(id));
    ids.forEach((id) => {
      if (allSelected) selectedIds.delete(id);
      else selectedIds.add(id);
    });
    updateQuickSelectChips(null);
    syncRemoteToSelection();
    if (currentAnim === "static") renderAllStatic();
  }

  function renderSelectionOutlines() {
    zoneElements.forEach((els, id) => {
      els.outline.setAttribute("opacity", selectedIds.has(id) ? "1" : "0");
    });
    document.getElementById("selectionBadge").textContent = getSelectionSummary().badge;
    const remotePanel = document.querySelector(".remote-panel");
    if (remotePanel) {
      remotePanel.classList.toggle("is-no-selection", selectedIds.size === 0);
    }
    updatePortionButtons();
  }

  function updateQuickSelectChips(activeGroup = null) {
    document.querySelectorAll(".chip-btn[data-select]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.select === activeGroup);
    });
  }

  function syncWheelCursorToHex(hex) {
    const cursor = document.getElementById("wheelCursor");
    if (!cursor) return;
    const { r, g, b } = hexToRgb(hex);
    const { h, s } = rgbToHsv(r, g, b);
    const rad = ((h - 180) * Math.PI) / 180;
    cursor.style.left = `${(50 + Math.cos(rad) * s * 50).toFixed(2)}%`;
    cursor.style.top = `${(50 + Math.sin(rad) * s * 50).toFixed(2)}%`;
  }

  function syncRemoteToSelection() {
    const badge = document.getElementById("selectionBadge");
    const targetLabel = document.getElementById("remoteTargetLabel");
    const powerSwitch = document.getElementById("powerSwitch");
    const cctSlider = document.getElementById("cctSlider");
    const brightnessSlider = document.getElementById("brightnessSlider");
    const contrastSlider = document.getElementById("contrastSlider");
    const colorReadout = document.getElementById("colorReadout");
    const colorSwatch = document.getElementById("colorReadoutSwatch");
    const remotePanel = document.querySelector(".remote-panel");
    const noSelectionBanner = document.getElementById("noSelectionBanner");

    const summary = getSelectionSummary();
    badge.textContent = summary.badge;
    targetLabel.textContent = summary.target;
    updatePortionButtons();

    const isEmpty = !summary.ref;
    if (remotePanel) remotePanel.classList.toggle("is-no-selection", isEmpty);
    if (noSelectionBanner) noSelectionBanner.hidden = !isEmpty;

    powerSwitch.disabled = isEmpty;
    cctSlider.disabled = isEmpty;
    brightnessSlider.disabled = isEmpty;
    contrastSlider.disabled = isEmpty;

    if (isEmpty) return;
    const ref = summary.ref;

    powerSwitch.checked = ref.on;
    brightnessSlider.value = ref.brightness;
    contrastSlider.value = ref.contrast;
    document.getElementById("brightnessReadout").textContent = `${ref.brightness} %`;
    document.getElementById("contrastReadout").textContent = `${ref.contrast} %`;
    colorReadout.textContent = ref.color;
    if (colorSwatch) colorSwatch.style.backgroundColor = ref.color;
    cctSlider.value = ref.cct;
    document.getElementById("cctReadout").textContent = `${ref.cct} K`;
    syncWheelCursorToHex(ref.color);
  }

  function applyToSelection(patch) {
    if (selectedIds.size === 0) return;

    pushUndoSnapshot(true);

    if (patch.on === true) {
      masterSavedStates = null;
      masterSavedConfig = null;
    }

    document.querySelectorAll(".config-btn").forEach((btn) => btn.classList.remove("active"));

    const updatedIds = [];
    selectedIds.forEach((id) => {
      const z = zones.get(id);
      if (!z) return;
      Object.assign(z, patch);
      updatedIds.push(id);
      if (currentAnim === "static") renderZone(z);
    });

    syncRemoteToSelection();
    syncMasterPowerSwitch();
    sendCommandToHardware({ type: "zone_update", targets: updatedIds, patch });
  }

  function syncMasterPowerSwitch() {
    const masterSwitch = document.getElementById("masterPowerSwitch");
    if (!masterSwitch) return;
    masterSwitch.checked = Array.from(zones.values()).some((z) => z.on);
  }

  function setMasterPower(turnOn) {
    pushUndoSnapshot(false);

    if (!turnOn) {
      const anyOn = Array.from(zones.values()).some((z) => z.on);
      if (anyOn) {
        masterSavedStates = new Map();
        zones.forEach((z) => {
          masterSavedStates.set(z.id, z.on);
        });
        masterSavedConfig = document.querySelector(".config-btn.active")?.dataset.config || null;
      }

      zones.forEach((z) => {
        z.on = false;
      });
      document.querySelectorAll(".config-btn").forEach((btn) => btn.classList.remove("active"));

      if (currentAnim === "static") {
        renderAllStatic();
      }
      syncRemoteToSelection();
      syncMasterPowerSwitch();
      sendCommandToHardware({ type: "master_power", on: false });
      return;
    }

    const hasSavedOn =
      masterSavedStates && Array.from(masterSavedStates.values()).some(Boolean);

    if (hasSavedOn) {
      zones.forEach((z) => {
        z.on = Boolean(masterSavedStates.get(z.id));
      });
      if (masterSavedConfig) {
        document.querySelectorAll(".config-btn").forEach((btn) => {
          btn.classList.toggle("active", btn.dataset.config === masterSavedConfig);
        });
      }
      masterSavedStates = null;
      masterSavedConfig = null;
    } else {
      zones.forEach((z) => {
        z.on = true;
      });
    }

    if (currentAnim === "static") {
      renderAllStatic();
    }
    syncRemoteToSelection();
    syncMasterPowerSwitch();
    sendCommandToHardware({
      type: "master_power",
      on: true,
      states: Object.fromEntries(Array.from(zones.values()).map((z) => [z.id, z.on])),
    });
  }

  function captureSnapshot() {
    return {
      animation: currentAnim,
      speed: animSpeed,
      activeConfig: document.querySelector(".config-btn.active")?.dataset.config || null,
      zones: Array.from(zones.values()).map((z) => ({
        id: z.id,
        on: z.on,
        color: z.color,
        brightness: z.brightness,
        contrast: z.contrast,
        cct: z.cct,
      })),
    };
  }

  function pushUndoSnapshot(coalesce = false) {
    const now = performance.now();
    if (coalesce && undoStack.length > 0 && now - lastUndoPushTime < 450) {
      return;
    }
    lastUndoPushTime = now;
    undoStack.push(captureSnapshot());
    if (undoStack.length > MAX_UNDO) {
      undoStack.shift();
    }
  }

  function undoLastAction() {
    const snap = undoStack.pop();
    if (!snap) return;

    snap.zones.forEach((item) => {
      const target = zones.get(item.id);
      if (target) Object.assign(target, item);
    });

    animSpeed = snap.speed;
    document.getElementById("speedSlider").value = animSpeed;
    document.getElementById("speedReadout").textContent = `${animSpeed} %`;

    document.querySelectorAll(".config-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.config === snap.activeConfig);
    });

    masterSavedStates = null;
    masterSavedConfig = null;
    setAnimationMode(snap.animation, false);
    if (currentAnim === "static") renderAllStatic();
    syncRemoteToSelection();
    syncMasterPowerSwitch();
    sendCommandToHardware({ type: "undo" });
  }

  /* ========================================================================
     7. ROUE CHROMATIQUE RGB (CANVAS)
     ======================================================================== */

  function initColorWheel() {
    const canvas = document.getElementById("colorWheel");
    const ctx = canvas.getContext("2d");
    const cursor = document.getElementById("wheelCursor");
    const size = canvas.width;
    const radius = size / 2;

    const img = ctx.createImageData(size, size);
    const data = img.data;

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - radius;
        const dy = y - radius;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;

        if (dist <= radius) {
          const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
          const sat = dist / radius;
          const rgb = hsvToRgb(angle, sat, 1);
          data[idx] = rgb.r;
          data[idx + 1] = rgb.g;
          data[idx + 2] = rgb.b;
          data[idx + 3] = 255;
        } else {
          data[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    let dragging = false;

    function pickFromEvent(e) {
      const rect = canvas.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      let dx = e.clientX - rect.left - cx;
      let dy = e.clientY - rect.top - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > cx) {
        dx = (dx / dist) * cx;
        dy = (dy / dist) * cy;
      }

      cursor.style.left = `${(((cx + dx) / rect.width) * 100).toFixed(2)}%`;
      cursor.style.top = `${(((cy + dy) / rect.height) * 100).toFixed(2)}%`;

      const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 180;
      const sat = Math.min(1, Math.sqrt(dx * dx + dy * dy) / cx);
      const rgb = hsvToRgb(angle, sat, 1);
      const hex = rgbToHex(rgb.r, rgb.g, rgb.b);

      applyToSelection({ color: hex, on: true });
    }

    canvas.addEventListener("pointerdown", (e) => {
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      pickFromEvent(e);
    });

    canvas.addEventListener("pointermove", (e) => {
      if (dragging) pickFromEvent(e);
    });

    canvas.addEventListener("pointerup", () => {
      dragging = false;
    });

    canvas.addEventListener("pointercancel", () => {
      dragging = false;
    });
  }

  /* ========================================================================
     8. IMPORT / EXPORT JSON & PONT MATÉRIEL ESP32
     ======================================================================== */

  function sendCommandToHardware(payload) {
    const packet = {
      timestamp: Date.now(),
      protocol: "2.4GHz-sim",
      ...payload,
    };

    console.debug("[ESP32 TX]", packet);

    const now = performance.now();
    if (now - lastHardwareEmit > 80) {
      lastHardwareEmit = now;
      const statusEl = document.getElementById("hardwareStatus");
      statusEl.classList.add("tx");
      setTimeout(() => statusEl.classList.remove("tx"), 140);
    }
  }

  function exportScenarioJson() {
    const scenario = {
      version: 2,
      monument: "Abbaye de Cluny (2e etage 10-9-3(4)-9-10 + Clocher)",
      exportedAt: new Date().toISOString(),
      animation: currentAnim,
      speed: animSpeed,
      zones: Array.from(zones.values()).map((z) => ({
        id: z.id,
        on: z.on,
        color: z.color,
        brightness: z.brightness,
        contrast: z.contrast,
        cct: z.cct,
      })),
    };

    const blob = new Blob([JSON.stringify(scenario, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cluny-facade-scenario.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importScenarioJson(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result);
        pushUndoSnapshot(false);
        if (Array.isArray(data.zones)) {
          data.zones.forEach((item) => {
            const target = zones.get(item.id);
            if (!target) return;
            if (typeof item.on === "boolean") target.on = item.on;
            if (typeof item.color === "string") target.color = item.color;
            if (typeof item.brightness === "number") target.brightness = item.brightness;
            if (typeof item.contrast === "number") target.contrast = item.contrast;
            if (typeof item.cct === "number") target.cct = item.cct;
          });
        }
        if (typeof data.speed === "number") {
          animSpeed = Math.max(10, Math.min(100, data.speed));
          document.getElementById("speedSlider").value = animSpeed;
          document.getElementById("speedReadout").textContent = `${animSpeed} %`;
        }
        if (typeof data.animation === "string") {
          setAnimationMode(data.animation, false);
        } else {
          renderAllStatic();
        }
        masterSavedStates = null;
        masterSavedConfig = null;
        syncRemoteToSelection();
        syncMasterPowerSwitch();
        sendCommandToHardware({ type: "scenario_import", count: zones.size });
      } catch (err) {
        alert("Fichier JSON invalide.");
        console.error(err);
      }
    };
    reader.readAsText(file);
  }

  /* ========================================================================
     9. SÉLECTION PAR CLIQUER-GLISSER, ZOOM MOBILE & BRANCHEMENT UI
     ======================================================================== */

  function clientToSvgPoint(svg, clientX, clientY) {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      return pt.matrixTransform(ctm.inverse());
    }
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    const vx = vb && vb.width ? vb.x : 0;
    const vy = vb && vb.height ? vb.y : 0;
    const vw = vb && vb.width ? vb.width : 1320;
    const vh = vb && vb.height ? vb.height : 560;
    return {
      x: vx + ((clientX - rect.left) / rect.width) * vw,
      y: vy + ((clientY - rect.top) / rect.height) * vh,
    };
  }

  function clampSvgCoord(svg, pt) {
    const vb = svg.viewBox.baseVal;
    const vx = vb && vb.width ? vb.x : 0;
    const vy = vb && vb.height ? vb.y : 0;
    const vw = vb && vb.width ? vb.width : 1320;
    const vh = vb && vb.height ? vb.height : 560;
    return {
      x: Math.max(vx, Math.min(vx + vw, pt.x)),
      y: Math.max(vy, Math.min(vy + vh, pt.y)),
    };
  }

  function applySvgZoom(newZoom, anchor = null) {
    const svgStage = document.querySelector(".svg-stage");
    const svg = document.getElementById("clunySvg");
    const zoomBtn = document.getElementById("btnZoomToggle");
    const panBar = document.getElementById("panBar");
    const panSlider = document.getElementById("panSlider");
    if (!svgStage || !svg) return;

    currentZoom = Math.max(1, Math.min(3.2, newZoom));
    const zoomed = currentZoom > 1.03;
    if (!zoomed) currentZoom = 1;

    svgStage.classList.toggle("is-zoomed", zoomed);
    svg.style.width = zoomed ? `${(currentZoom * 100).toFixed(1)}%` : "";

    if (zoomBtn) {
      zoomBtn.classList.toggle("active", zoomed);
      zoomBtn.setAttribute("aria-pressed", String(zoomed));
      zoomBtn.textContent = zoomed ? "Vue 1×" : "Zoom 2,5×";
    }
    if (panBar) panBar.hidden = !zoomed;

    if (!zoomed) {
      svgStage.scrollLeft = 0;
      if (panSlider) panSlider.value = "50";
      return;
    }

    if (anchor) {
      const newContentX = anchor.contentX * (currentZoom / anchor.startZoom);
      const maxScroll = Math.max(0, svgStage.scrollWidth - svgStage.clientWidth);
      const nextScroll = Math.max(
        0,
        Math.min(maxScroll, newContentX - (anchor.curMidX - anchor.stageLeft))
      );
      svgStage.scrollLeft = nextScroll;
      if (panSlider && maxScroll > 0) {
        panSlider.value = String(Math.round((nextScroll / maxScroll) * 100));
      }
    }
  }

  function initSvgSelection() {
    const svg = document.getElementById("clunySvg");
    const svgStage = document.querySelector(".svg-stage");
    const box = document.getElementById("selectionBox");

    const PORTION_BOXES = [
      { portion: "left", x1: 150, y1: 482, x2: 330, y2: 548 },
      { portion: "central-left", x1: 338, y1: 482, x2: 590, y2: 548 },
      { portion: "gallery", x1: 598, y1: 482, x2: 722, y2: 548 },
      { portion: "central-right", x1: 730, y1: 482, x2: 982, y2: 548 },
      { portion: "right", x1: 990, y1: 482, x2: 1170, y2: 548 },
    ];

    const activePointers = new Map();
    let activePointerId = null;
    let startClient = { x: 0, y: 0 };
    let startSvg = { x: 0, y: 0 };
    let downZoneId = null;
    let downPortion = null;
    let dragBaseSelection = new Set();
    let isDragging = false;
    let isPinching = false;
    let suppressSingleUntilClear = false;
    let pinchState = null;

    function hideBox() {
      box.setAttribute("visibility", "hidden");
      box.classList.remove("is-deselect");
    }

    svg.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;

      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!svg.hasPointerCapture(e.pointerId)) {
        svg.setPointerCapture(e.pointerId);
      }

      if (activePointers.size === 2 && svgStage) {
        if (isDragging) {
          hideBox();
          selectedIds.clear();
          dragBaseSelection.forEach((id) => selectedIds.add(id));
          renderSelectionOutlines();
        }
        activePointerId = null;
        isDragging = false;
        downZoneId = null;
        downPortion = null;
        isPinching = true;
        suppressSingleUntilClear = true;

        const pts = Array.from(activePointers.values());
        const startDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const startMidX = (pts[0].x + pts[1].x) / 2;
        const stageRect = svgStage.getBoundingClientRect();
        pinchState = {
          startDist,
          startZoom: currentZoom,
          contentX: svgStage.scrollLeft + (startMidX - stageRect.left),
          stageLeft: stageRect.left,
        };
        return;
      }

      if (activePointers.size > 1 || suppressSingleUntilClear || activePointerId !== null) {
        return;
      }

      activePointerId = e.pointerId;
      startClient = { x: e.clientX, y: e.clientY };
      startSvg = clampSvgCoord(svg, clientToSvgPoint(svg, e.clientX, e.clientY));
      const zoneTarget = e.target.closest(".zone-interactive");
      const portionTarget = e.target.closest(".svg-zone-btn");
      downZoneId = zoneTarget ? zoneTarget.dataset.zoneId : null;
      downPortion = portionTarget ? portionTarget.dataset.portion : null;
      dragBaseSelection = new Set(selectedIds);
      isDragging = false;
    });

    svg.addEventListener("pointermove", (e) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (isPinching && activePointers.size >= 2 && pinchState) {
        const pts = Array.from(activePointers.values());
        const curDist = Math.max(10, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const curMidX = (pts[0].x + pts[1].x) / 2;
        const nextZoom = pinchState.startZoom * (curDist / pinchState.startDist);
        applySvgZoom(nextZoom, {
          contentX: pinchState.contentX,
          startZoom: pinchState.startZoom,
          curMidX,
          stageLeft: pinchState.stageLeft,
        });
        return;
      }

      if (e.pointerId !== activePointerId) return;

      const dist = Math.hypot(e.clientX - startClient.x, e.clientY - startClient.y);
      if (!isDragging && dist < 6) return;
      isDragging = true;

      const curSvg = clampSvgCoord(svg, clientToSvgPoint(svg, e.clientX, e.clientY));
      const bx = Math.min(startSvg.x, curSvg.x);
      const by = Math.min(startSvg.y, curSvg.y);
      const bw = Math.abs(curSvg.x - startSvg.x);
      const bh = Math.abs(curSvg.y - startSvg.y);

      box.setAttribute("x", bx.toFixed(1));
      box.setAttribute("y", by.toFixed(1));
      box.setAttribute("width", bw.toFixed(1));
      box.setAttribute("height", bh.toFixed(1));
      box.setAttribute("visibility", "visible");

      const hitIds = new Set();
      zones.forEach((z) => {
        if (
          z.x + z.hw >= bx &&
          z.x - z.hw <= bx + bw &&
          z.y + z.hh >= by &&
          z.y - z.hh <= by + bh
        ) {
          hitIds.add(z.id);
        }
      });

      selectedIds.clear();
      zones.forEach((z) => {
        const wasSelected = dragBaseSelection.has(z.id);
        const isHit = hitIds.has(z.id);
        if (wasSelected !== isHit) {
          selectedIds.add(z.id);
        }
      });

      PORTION_BOXES.forEach((p) => {
        if (p.x2 >= bx && p.x1 <= bx + bw && p.y2 >= by && p.y1 <= by + bh) {
          const ids = getPortionZoneIds(p.portion);
          const allBaseSelected = ids.length > 0 && ids.every((id) => dragBaseSelection.has(id));
          ids.forEach((id) => {
            if (allBaseSelected) selectedIds.delete(id);
            else selectedIds.add(id);
          });
        }
      });

      renderSelectionOutlines();
    });

    function finishPointer(e, cancelled) {
      activePointers.delete(e.pointerId);
      if (svg.hasPointerCapture(e.pointerId)) {
        svg.releasePointerCapture(e.pointerId);
      }

      if (isPinching || suppressSingleUntilClear) {
        if (activePointers.size === 0) {
          isPinching = false;
          suppressSingleUntilClear = false;
          pinchState = null;
        }
        return;
      }

      if (e.pointerId !== activePointerId) return;

      hideBox();

      if (cancelled) {
        if (isDragging) {
          selectedIds.clear();
          dragBaseSelection.forEach((id) => selectedIds.add(id));
          renderSelectionOutlines();
        }
        activePointerId = null;
        return;
      }

      if (isDragging) {
        updateQuickSelectChips(null);
        syncRemoteToSelection();
        if (currentAnim === "static") renderAllStatic();
      } else if (downZoneId) {
        if (selectedIds.has(downZoneId)) selectedIds.delete(downZoneId);
        else selectedIds.add(downZoneId);

        updateQuickSelectChips(null);
        syncRemoteToSelection();
        if (currentAnim === "static") renderAllStatic();
      } else if (downPortion) {
        togglePortion(downPortion);
      } else {
        selectGroup("none");
      }

      activePointerId = null;
    }

    svg.addEventListener("pointerup", (e) => finishPointer(e, false));
    svg.addEventListener("pointercancel", (e) => finishPointer(e, true));

    // Accessibilité clavier sur les boutons rapides de la maquette SVG
    document.querySelectorAll(".svg-zone-btn").forEach((btn) => {
      btn.addEventListener("keydown", (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        e.stopPropagation();
        togglePortion(btn.dataset.portion);
      });
    });

    // Accessibilité clavier sur les éléments SVG
    svg.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const target = e.target.closest(".zone-interactive");
      if (!target) return;
      e.preventDefault();
      const id = target.dataset.zoneId;
      if (selectedIds.has(id)) selectedIds.delete(id);
      else selectedIds.add(id);
      updateQuickSelectChips(null);
      syncRemoteToSelection();
      if (currentAnim === "static") renderAllStatic();
    });
  }

  function initThemeToggle() {
    const btn = document.getElementById("btnThemeToggle");
    if (!btn) return;

    function applyTheme(dark) {
      if (dark) {
        document.documentElement.dataset.theme = "dark";
      } else {
        delete document.documentElement.dataset.theme;
      }
      btn.setAttribute("aria-pressed", String(dark));
      try {
        localStorage.setItem("cluny-theme", dark ? "dark" : "light");
      } catch (_) {
        // Ignorer si le stockage local est bloqué
      }
    }

    let savedDark = false;
    try {
      savedDark = localStorage.getItem("cluny-theme") === "dark";
    } catch (_) {
      savedDark = false;
    }
    applyTheme(savedDark);

    btn.addEventListener("click", () => {
      applyTheme(document.documentElement.dataset.theme !== "dark");
    });
  }

  function initTopbarMenu() {
    const moreBtn = document.getElementById("btnMoreMenu");
    const menu = document.getElementById("topbarIoMenu");
    if (!moreBtn || !menu) return;

    function closeMenu() {
      menu.classList.remove("is-open");
      moreBtn.setAttribute("aria-expanded", "false");
    }

    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = menu.classList.toggle("is-open");
      moreBtn.setAttribute("aria-expanded", String(isOpen));
    });

    menu.querySelectorAll("button").forEach((btn) => {
      btn.addEventListener("click", closeMenu);
    });

    document.addEventListener("click", (e) => {
      if (menu.classList.contains("is-open") && !e.target.closest(".topbar-io-wrap")) {
        closeMenu();
      }
    });
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", (e) => {
      const target = e.target;
      if (
        target &&
        typeof target.matches === "function" &&
        (target.matches('input[type="text"], input[type="search"], textarea, select') ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "Escape") {
        const menu = document.getElementById("topbarIoMenu");
        const moreBtn = document.getElementById("btnMoreMenu");
        if (menu && menu.classList.contains("is-open")) {
          menu.classList.remove("is-open");
          if (moreBtn) moreBtn.setAttribute("aria-expanded", "false");
          return;
        }
        if (selectedIds.size > 0) {
          selectGroup("none");
        }
        return;
      }

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectGroup("all");
        return;
      }

      if (mod && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undoLastAction();
        return;
      }

      if (
        e.key === " " &&
        !mod &&
        !e.altKey &&
        (!target || !target.closest('button, input, label, a, [role="button"]')) &&
        selectedIds.size > 0
      ) {
        e.preventDefault();
        const anyOn = Array.from(selectedIds).some((id) => zones.get(id)?.on);
        applyToSelection({ on: !anyOn });
      }
    });
  }

  function initMobileControls() {
    const svgStage = document.querySelector(".svg-stage");
    const zoomBtn = document.getElementById("btnZoomToggle");
    const panBar = document.getElementById("panBar");
    const panSlider = document.getElementById("panSlider");
    const workspace = document.querySelector(".workspace");

    if (zoomBtn && svgStage && panBar && panSlider) {
      zoomBtn.addEventListener("click", () => {
        if (currentZoom > 1.03) {
          applySvgZoom(1);
        } else {
          applySvgZoom(2.5);
          panSlider.value = "50";
          requestAnimationFrame(() => {
            const maxScroll = svgStage.scrollWidth - svgStage.clientWidth;
            svgStage.scrollLeft = maxScroll * 0.5;
          });
        }
      });

      panSlider.addEventListener("input", () => {
        const maxScroll = svgStage.scrollWidth - svgStage.clientWidth;
        if (maxScroll > 0) {
          svgStage.scrollLeft = (Number(panSlider.value) / 100) * maxScroll;
        }
      });

      document.querySelectorAll(".pan-jump").forEach((btn) => {
        btn.addEventListener("click", () => {
          const pct = Number(btn.dataset.pan);
          panSlider.value = String(pct);
          const maxScroll = svgStage.scrollWidth - svgStage.clientWidth;
          if (maxScroll > 0) {
            svgStage.scrollLeft = (pct / 100) * maxScroll;
          }
        });
      });

      svgStage.addEventListener("scroll", () => {
        const maxScroll = svgStage.scrollWidth - svgStage.clientWidth;
        if (maxScroll > 0) {
          panSlider.value = String(Math.round((svgStage.scrollLeft / maxScroll) * 100));
        }
      });
    }

    if (workspace) {
      document.querySelectorAll(".mobile-tab").forEach((tab) => {
        tab.addEventListener("click", () => {
          const targetTab = tab.dataset.mobileTab;
          workspace.dataset.activeTab = targetTab;
          document.querySelectorAll(".mobile-tab").forEach((btn) => {
            const isActive = btn.dataset.mobileTab === targetTab;
            btn.classList.toggle("active", isActive);
            btn.setAttribute("aria-selected", String(isActive));
          });
        });
      });
    }
  }

  function initResponsiveViewBox() {
    const svg = document.getElementById("clunySvg");
    if (!svg || typeof window.matchMedia !== "function") return;

    const mq = window.matchMedia("(max-width: 680px)");
    function applyViewBox(isMobile) {
      svg.setAttribute("viewBox", isMobile ? "136 16 1048 540" : "0 0 1320 560");
    }

    applyViewBox(mq.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", (e) => applyViewBox(e.matches));
    } else if (typeof mq.addListener === "function") {
      mq.addListener((e) => applyViewBox(e.matches));
    }
  }

  function bindEvents() {
    initResponsiveViewBox();
    initSvgSelection();
    initMobileControls();
    initThemeToggle();
    initTopbarMenu();
    initKeyboardShortcuts();

    document.querySelectorAll(".chip-btn[data-select]").forEach((btn) => {
      btn.addEventListener("click", () => selectGroup(btn.dataset.select));
    });

    document.querySelectorAll(".config-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyPresetConfig(btn.dataset.config));
    });

    document.getElementById("masterPowerSwitch").addEventListener("change", (e) => {
      setMasterPower(e.target.checked);
    });

    document.getElementById("powerSwitch").addEventListener("change", (e) => {
      applyToSelection({ on: e.target.checked });
    });

    document.getElementById("cctSlider").addEventListener("input", (e) => {
      const kelvin = Number(e.target.value);
      const hex = kelvinToHex(kelvin);
      applyToSelection({ color: hex, cct: kelvin, on: true });
    });

    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        applyToSelection({ color: btn.dataset.color, on: true });
      });
    });

    document.getElementById("brightnessSlider").addEventListener("input", (e) => {
      if (selectedIds.size === 0) return;
      const val = Number(e.target.value);
      document.getElementById("brightnessReadout").textContent = `${val} %`;
      applyToSelection({ brightness: val });
    });

    document.getElementById("contrastSlider").addEventListener("input", (e) => {
      if (selectedIds.size === 0) return;
      const val = Number(e.target.value);
      document.getElementById("contrastReadout").textContent = `${val} %`;
      applyToSelection({ contrast: val });
    });

    document.querySelectorAll(".anim-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.dataset.anim;
        if (mode !== "static" && currentAnim === mode) {
          setAnimationMode("static");
        } else {
          setAnimationMode(mode);
        }
      });
    });

    document.getElementById("speedSlider").addEventListener("input", (e) => {
      animSpeed = Number(e.target.value);
      document.getElementById("speedReadout").textContent = `${animSpeed} %`;
      sendCommandToHardware({ type: "animation_speed", speed: animSpeed });
    });

    document.getElementById("btnExport").addEventListener("click", exportScenarioJson);
    const fileInput = document.getElementById("fileImportInput");
    document.getElementById("btnImport").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files[0]) {
        importScenarioJson(e.target.files[0]);
        fileInput.value = "";
      }
    });

    document.addEventListener("click", (e) => {
      if (selectedIds.size === 0) return;
      if (
        e.target === document.body ||
        e.target.classList.contains("app-shell") ||
        e.target.classList.contains("workspace")
      ) {
        selectGroup("none");
      }
    });
  }

  /* ========================================================================
     INITIALISATION
     ======================================================================== */

  initFacadeGeometry();
  initColorWheel();
  bindEvents();
  selectGroup("all");
  applyPresetConfig("event-clocher", false);
})();
