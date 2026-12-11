/* Sapling graph arithmetic, ported from the repo so every design draws concept
   marks the way the app does:
   - lib/data.ts::hashSeed
   - lib/graph/blobShape.ts (hand-drawn node outline)
   - lib/graph/nodeStyle.ts (shade, radius, tier opacity, mastery palette)
   - components/graph/knowledgeGraph2DPaint.ts::organicLinkSegment
   - components/graph/ConceptNode.tsx::markRadius (30x30 reference box) */
(function () {
  function hashSeed(s) { let h = 0; for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0; return h >>> 0; }
  function seeded(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0; let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function wobbleFor(r) { const size = Number.isFinite(r) ? Math.max(r, 1) : 1; return Math.max(0.07, Math.min(0.13, 0.055 + 0.6 / size)); }
  function blobProfile(nodeId, wobble) {
    const rand = seeded(hashSeed("blob:" + nodeId));
    const w2 = 0.55 + rand() * 0.45, w3 = 0.3 + rand() * 0.45, w4 = 0.12 + rand() * 0.3;
    const k = wobble / (w2 + w3 + w4);
    return { a2: w2 * k, p2: rand() * Math.PI * 2, a3: w3 * k, p3: rand() * Math.PI * 2, a4: w4 * k, p4: rand() * Math.PI * 2 };
  }
  function rimFactor(p, th) { return 1 + p.a2 * Math.sin(2 * th + p.p2) + p.a3 * Math.sin(3 * th + p.p3) + p.a4 * Math.sin(4 * th + p.p4); }
  const fmt = (v) => { const t = v.toFixed(2).replace(/\.?0+$/, ""); return t === "-0" || t === "" ? "0" : t; };
  const SAMPLES = 16, STEP = (Math.PI * 2) / SAMPLES;
  function blobPath(p, r, cx, cy) {
    cx = cx || 0; cy = cy || 0;
    const xs = [], ys = [];
    for (let i = 0; i < SAMPLES; i++) { const th = i * STEP, rr = r * rimFactor(p, th); xs[i] = cx + rr * Math.cos(th); ys[i] = cy + rr * Math.sin(th); }
    let d = "M" + fmt(xs[0]) + " " + fmt(ys[0]);
    for (let i = 0; i < SAMPLES; i++) {
      const i0 = (i - 1 + SAMPLES) % SAMPLES, i2 = (i + 1) % SAMPLES, i3 = (i + 2) % SAMPLES;
      d += "C" + fmt(xs[i] + (xs[i2] - xs[i0]) / 6) + " " + fmt(ys[i] + (ys[i2] - ys[i0]) / 6) + " " + fmt(xs[i2] - (xs[i3] - xs[i]) / 6) + " " + fmt(ys[i2] - (ys[i3] - ys[i]) / 6) + " " + fmt(xs[i2]) + " " + fmt(ys[i2]);
    }
    return d + "Z";
  }
  /** A node's outline at radius r (shape chosen for `shapeR`, default r), centred on (cx, cy). */
  function nodePath(id, r, cx, cy, shapeR) { return blobPath(blobProfile(id, wobbleFor(shapeR == null ? r : shapeR)), r, cx, cy); }
  function rimRadius(id, shapeR, r, theta) { return r * rimFactor(blobProfile(id, wobbleFor(shapeR)), theta); }

  function hexToHsl(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex).trim()); if (!m) return null;
    const r = parseInt(m[1].slice(0, 2), 16) / 255, g = parseInt(m[1].slice(2, 4), 16) / 255, b = parseInt(m[1].slice(4, 6), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2; let h = 0, s = 0;
    if (max !== min) {
      const d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60; else if (max === g) h = ((b - r) / d + 2) * 60; else h = ((r - g) / d + 4) * 60;
    }
    return { h, s: s * 100, l: l * 100 };
  }
  /** Per-node shade of the course colour (nodeStyle.ts::shadeFor). */
  function shadeFor(baseHex, nodeId) {
    const hsl = hexToHsl(baseHex); if (!hsl) return baseHex;
    const seed = hashSeed(nodeId);
    const h = (hsl.h + ((seed % 51) - 25) + 360) % 360;
    const s = Math.max(20, Math.min(85, hsl.s + (((seed >> 5) % 17) - 8)));
    const l = Math.max(28, Math.min(62, hsl.l + (((seed >> 10) % 25) - 12)));
    return "hsl(" + h.toFixed(0) + " " + s.toFixed(0) + "% " + l.toFixed(0) + "%)";
  }
  const COURSE_NODE_R = 28;
  const radiusFor = (mastery, isRoot) => (isRoot ? COURSE_NODE_R : 8 + (mastery || 0) * 12);
  const TIER_OPACITY = { mastered: 1, learning: 0.78, struggling: 0.55, unexplored: 0.28 };
  const opacityFor = (tier) => (tier === "subject_root" ? 1 : TIER_OPACITY[tier] == null ? 0.6 : TIER_OPACITY[tier]);
  const tierFor = (score) => (score >= 0.75 ? "mastered" : score >= 0.45 ? "learning" : score >= 0.1 ? "struggling" : "unexplored");
  const TIER_LABEL = { mastered: "Mastered", learning: "Learning", struggling: "Struggling", unexplored: "Unexplored" };
  const MASTERY_PALETTE = { mastered: "#A3B06D", learning: "#FCC98A", struggling: "#EF908F", unexplored: "#DECDC1", hub: "#6C462F" };

  const LINK_OVERLAP = 0.5, ARROW_SIZE = 8, ARROW_REF_X = 2, ARROW_REACH = (ARROW_SIZE * (10 - ARROW_REF_X)) / 10 + 1;
  /** Visible part of a hand-drawn link between two nodes {id,x,y,r}. */
  function linkSegment(s, t, arrow) {
    const dx = t.x - s.x, dy = t.y - s.y, len = Math.hypot(dx, dy), th = Math.atan2(dy, dx);
    const r1 = len > 0 ? rimRadius(s.id, s.r, s.r, th) - LINK_OVERLAP : 0;
    const r2 = len > 0 ? rimRadius(t.id, t.r, t.r, th + Math.PI) + (arrow ? ARROW_REACH : -LINK_OVERLAP) : 0;
    if (len <= r1 + r2) { const mx = (s.x + t.x) / 2, my = (s.y + t.y) / 2; return [mx, my, mx, my]; }
    const ux = dx / len, uy = dy / len;
    return [s.x + ux * r1, s.y + uy * r1, t.x - ux * r2, t.y - uy * r2];
  }
  const edgeWidthFor = (strength) => 2.2 + (strength || 0.5) * 2.8;

  /** ConceptNode's mark in its 30x30 reference box: { d, fill, opacity }. */
  function conceptMark(id, mastery, tier, courseColor, isRoot) {
    const r = Math.min(radiusFor(mastery, isRoot), 15 - 0.75);
    return { d: nodePath(id, r, 15, 15), fill: isRoot ? courseColor : shadeFor(courseColor, id), opacity: isRoot ? 1 : opacityFor(tier), r };
  }
  /** The dashed "before" ring of ConceptNode's growth variant. */
  function conceptBeforeRing(id, before) { const r = Math.min(radiusFor(before, false), 15 - 0.75); return nodePath(id, r, 15, 15); }

  window.SaplingGraph = { hashSeed, wobbleFor, nodePath, rimRadius, shadeFor, radiusFor, opacityFor, tierFor, TIER_OPACITY, TIER_LABEL, MASTERY_PALETTE, COURSE_NODE_R, linkSegment, edgeWidthFor, ARROW_SIZE, ARROW_REF_X, conceptMark, conceptBeforeRing };
})();
