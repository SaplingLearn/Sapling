/* Frames for components 7.1–7.9: every state, both examples (spec section 7). */
window.QuizData4 = function (K) {
  const { card, note, banner, tray, bucket, buckets, row, lines, code, L, C, R, P, tag, stage, opt, options, lock, sl, sliders, toolbar, fld, fields } = K;
  const GREEN = "#3a7d4e", CORAL = "#b25855", ACC = "#597536", GREY = "#6f6857", BLUE = "#3e6f8a", LIFTED = { tf: "rotate(-1.5deg)" };
  const mono = { font: K.MONO, size: "11px" };

  /* 7.1 Sort */
  const sort = (names, items, assign, done, o) => {
    o = o || {}; const bs = names.map(() => []), pool = [];
    items.forEach((it, i) => {
      const a = assign[i];
      if (a === "drag") return;
      if (a < 0) { pool.push(card(it[0])); return; }
      const ok = a === it[1];
      bs[a].push(card(it[0], done ? (ok ? "right" : "wrong") : "plain", done && !ok ? { ghost: names[it[1]], ai: o.ai && o.ai[i] } : null));
    });
    if (o.drag != null) pool.push(card(items[o.drag][0], "lift", LIFTED));
    return (done ? [] : [tray("Items", pool, "Every item is sorted.")]).concat([buckets("repeat(" + names.length + ",minmax(0,1fr))",
      names.map((n, i) => bucket(n, bs[i], o.over === i ? "target" : "empty", bs[i].length ? "" : "Drop items here", done ? "0" : "120px")))]);
  };
  const NA = ["Prokaryote", "Eukaryote"], SA = [["E. coli", 0], ["Yeast", 1], ["Amoeba", 1], ["Cyanobacteria", 0], ["Human skin cell", 1], ["Streptococcus", 0]];
  const NB = ["Deontology", "Utilitarianism", "Virtue ethics"], SB = [["Maximize overall happiness", 1], ["Act only by rules you could will as universal law", 0], ["Ask what a person of good character would do", 2], ["Lying is wrong even to save a friend", 0], ["The right act produces the greatest good for the greatest number", 1], ["Courage is the mean between cowardice and recklessness", 2]];

  /* 7.2B Sequence, timeline variant */
  const EV = [["Storming of the Bastille", "1789"], ["Reign of Terror begins", "1793"], ["Napoleon's coup", "1799"], ["Napoleon crowned Emperor", "1804"]];
  const timeline = (order, done, o) => {
    o = o || {}; const xs = [102, 306, 510, 714], paths = [P(L(20, 118, 796, 118), GREY, 2)], tags = [];
    xs.forEach((x, i) => {
      const e = order[i], ok = e === i;
      paths.push(P(C(x, 118, 6), GREY, 2, { fill: "#fdfcf9" }));
      tags.push(e < 0 ? tag(x, 58, o.over === i ? "" : "Drop an event", o.over === i ? "target" : "slot", { w: "188px", h: "64px" })
        : tag(x, 58, EV[e][0], done ? (ok ? "right" : "wrong") : "node", { w: "188px", h: "64px", ws: "normal", mark: done ? (ok ? "right" : "wrong") : null }));
      tags.push(tag(x, 142, done ? EV[i][1] : i === 0 ? "Earliest" : i === 3 ? "Latest" : "", "label", done ? { font: K.MONO, color: "#1a1814", fw: 600 } : null));
      if (done && e >= 0 && !ok) tags.push(tag(x, 170, EV[i][0], "ghost"));
    });
    if (o.ai) tags.push(tag(xs[o.ai[0]], 12, "✦ " + o.ai[1], "ai"));
    const pool = [2, 0, 3, 1].filter(i => order.indexOf(i) < 0 && i !== o.drag).map(i => card(EV[i][0]));
    if (o.drag != null) pool.push(card(EV[o.drag][0], "lift", LIFTED));
    return (done ? [] : [tray("Events", pool, "All four events are placed.")]).concat([stage(816, 190, paths, tags, { bg: "transparent" })]);
  };

  /* 7.3A Connect, match mode */
  const DR = ["Aspirin", "Penicillin", "Omeprazole", "Metformin"], ME = ["Blocks the gastric proton pump", "Inhibits COX enzymes", "Reduces liver glucose production", "Inhibits bacterial cell wall synthesis"], OKM = [1, 3, 0, 2];
  const match = (links, done, o) => {
    o = o || {}; const y = i => 24 + i * 58, paths = [], tags = [];
    DR.forEach((d, i) => {
      const j = links[i], ok = j === OKM[i];
      tags.push(tag(110, y(i), d, done ? (ok ? "right" : "wrong") : "node", { w: "220px", h: "48px", fw: 600, mark: done ? (ok ? "right" : "wrong") : null }));
      if (done && j >= 0 && !ok) paths.push(P(L(226, y(i), 446, y(OKM[i])), GREEN, 1.5, { dash: "5 5" }));
      if (j >= 0) paths.push(P(L(226, y(i), 446, y(j)), done ? (ok ? GREEN : CORAL) : ACC, 2.5));
    });
    if (o.loose) paths.push(P(L(226, y(o.loose[0]), o.loose[1], o.loose[2]), ACC, 2.5, { dash: "2 6" }));
    DR.forEach((d, i) => paths.push(P(C(226, y(i), 6), ACC, 2, { fill: "#fdfcf9" })));
    ME.forEach((m, j) => { tags.push(tag(634, y(j), m, "node", { w: "364px", h: "48px", fw: 400 })); paths.push(P(C(446, y(j), 6), "rgba(42,39,31,0.4)", 2, { fill: "#fdfcf9" })); });
    if (o.ai) tags.push(tag(336, o.ai[0], "✦ " + o.ai[1], "ai"));
    if (o.hint) tags.push(tag(336, 111, "Draw a line from each drug to its mechanism", "label", { w: "150px", ws: "normal" }));
    return [stage(816, 222, paths, tags, { bg: "transparent" })];
  };

  /* 7.3B Connect, concept map mode */
  const NO = [["Interest rates rise", 150, 56], ["Borrowing falls", 650, 56], ["Investment falls", 150, 244], ["Aggregate demand falls", 650, 244]];
  const EDGE = [[247, 56, 549, 56, 398, 56], [598, 82, 206, 218, 400, 150], [247, 244, 541, 244, 394, 244]];
  const cmap = (edges, o) => {
    o = o || {}; const paths = [], tags = NO.map(n => tag(n[1], n[2], n[0], "node", { w: n[0].length > 20 ? "206px" : "190px", h: "48px", fw: 600 }));
    edges.forEach((e, i) => {
      if (!e) return;
      const g = EDGE[i], k = e.kind, col = k === "right" ? GREEN : k === "wrong" ? CORAL : ACC;
      paths.push(P(e.rev ? L(g[2], g[3], g[0], g[1]) : L(g[0], g[1], g[2], g[3]), col, 2.5, { marker: "url(#mk-" + (k === "right" ? "g" : k === "wrong" ? "r" : "a") + ")" }));
      tags.push(tag(g[4], g[5], e.label || "Label this arrow", e.label ? (k || "chip") : "input", { h: "30px", r: "999px", size: "13px", mark: k }));
      if (e.ghost) tags.push(tag(g[4], g[5] + 32, e.ghost, "ghost"));
    });
    if (o.ai) tags.push(tag(o.ai[0], o.ai[1], "✦ " + o.ai[2], "ai"));
    if (o.hint) tags.push(tag(400, 150, o.hint, "label", { w: "230px", ws: "normal" }));
    return [stage(816, 300, paths, tags, { border: "1px solid rgba(42,39,31,0.10)" })];
  };
  const E = (label, kind, x) => Object.assign({ label, kind }, x);

  /* 7.4 Label */
  const HEART = { h: 310, order: [3, 2, 0, 1], names: ["Aorta", "Pulmonary artery", "Right atrium", "Left ventricle"], spots: [[518, 44, 1], [310, 76, -1], [306, 141, -1], [500, 240, 1]], paths: [
    P("M448 170V86q0 -46 48 -46q44 0 44 40", GREY, 22), P("M448 170V86q0 -46 48 -46q44 0 44 40", "#e1ecd7", 18),
    P("M376 170V120q0 -44 -46 -44H294", GREY, 22), P("M376 170V120q0 -44 -46 -44H294", "#dfe9ef", 18),
    P(R(290, 104, 100, 74, 22), GREY, 2, { fill: "#fdfcf9" }), P(R(426, 104, 100, 74, 22), GREY, 2, { fill: "#fdfcf9" }),
    P("M298 186h94v110q-70 -4 -94 -70z", GREY, 2, { fill: "#fdfcf9" }), P("M424 186h94v40q-24 66 -94 70z", GREY, 2, { fill: "#e1ecd7" })] };
  const CIRCUIT = { h: 300, order: [2, 0, 3, 1], names: ["Battery", "Resistor", "Capacitor", "Ground"], spots: [[220, 150, -1], [408, 24, 1], [596, 150, 1], [444, 270, 1]], paths: [
    P("M258 240V158M258 142V60H368M448 60H558V142M558 158V240H258M408 240V262", GREY, 2), P("M238 142H278", GREY, 2), P("M248 158H268", GREY, 5),
    P("M368 60l10 -12l15 24l15 -24l15 24l15 -24l10 12", GREY, 2), P("M538 142H578M538 158H578", GREY, 3), P("M390 262H426M396 270H420M402 278H414", GREY, 2)] };
  const label = (d, placed, done, o) => {
    o = o || {}; const tags = [];
    d.spots.forEach((s, i) => {
      const p = placed[i], ok = p === i, tf = s[2] > 0 ? "translate(0,-50%)" : "translate(-100%,-50%)", x = s[0] + s[2] * 22;
      tags.push(tag(s[0], s[1], String(i + 1), "num", done && p >= 0 ? { border: "2px solid " + (ok ? GREEN : CORAL) } : null));
      if (p >= 0) tags.push(tag(x, s[1], d.names[p], done ? (ok ? "right" : "wrong") : "node", { tf, h: "36px", mark: done ? (ok ? "right" : "wrong") : null }));
      if (done && p >= 0 && !ok) tags.push(tag(x, s[1] + 34, d.names[i], "ghost", { tf }));
      if (o.over === i) tags.push(tag(x, s[1], "", "target", { tf, w: "130px", h: "36px" }));
    });
    if (o.ai) tags.push(tag(o.ai[0], o.ai[1], "✦ " + o.ai[2], "ai"));
    const left = d.order.filter(i => placed.indexOf(i) < 0 && i !== o.drag).map(i => card(d.names[i]));
    if (o.drag != null) left.push(card(d.names[o.drag], "lift", LIFTED));
    return [stage(816, d.h, d.paths, tags)].concat(done ? [] : [tray("Labels", left, "Every label is placed.")]);
  };

  /* 7.5 Sketch */
  const gridD = (ox, oy, sx, sy) => { let d = ""; for (let x = ox % sx; x < 816; x += sx) d += "M" + x + " 0V300"; for (let y = oy % sy; y < 300; y += sy) d += "M0 " + y + "H816"; return d; };
  const AXA = { paths: [P(gridD(408, 150, 82, 40), "rgba(42,39,31,0.10)", 1), P("M0 150H816M408 0V300", "#3f3b31", 2)],
    tags: [[244, 164, "−2"], [326, 164, "−1"], [490, 164, "1"], [572, 164, "2"], [394, 30, "3"], [392, 270, "−3"], [802, 138, "x"], [420, 12, "y"]].map(t => tag(t[0], t[1], t[2], "label", mono)) };
  const AXB = { paths: [P(gridD(120, 20, 58, 40), "rgba(42,39,31,0.10)", 1), P("M120 30V260H700", "#3f3b31", 2), P(L(170, 60, 620, 240), GREY, 2.5), P(L(200, 240, 640, 70), GREY, 2.5)],
    tags: [tag(120, 16, "Price", "label"), tag(672, 278, "Quantity", "label"), tag(636, 246, "D", "label", { fw: 600, color: "#1a1814" }), tag(656, 62, "S", "label", { fw: 600, color: "#1a1814" })] };
  const sketch = (base, curve, tips, hint) => {
    const paths = base.paths.slice(), tags = base.tags.slice();
    if (curve) paths.push(P(curve, ACC, 3));
    (tips || []).forEach(t => { paths.push(P(C(t[0], t[1], 9), BLUE, 2.5)); tags.push(tag(t[0] + t[3], t[1] + t[4], t[2], "tip")); });
    return [toolbar(!!curve, hint || ""), stage(816, 300, paths, tags, { bg: "#fdfcf9", border: "1px solid rgba(42,39,31,0.18)" })];
  };

  /* 7.6 Manipulate */
  const shot = (cx, cy, ex, o) => {
    o = o || {}; const col = o.color || ACC;
    const paths = [P(R(516, 26, 24, 124, 1), "none", 0, { fill: "#e1ecd7" }), P(L(528, 26, 528, 150), ACC, 2, { dash: "4 4" }), P("M24 150H792" + [0, 1, 2, 3, 4, 5, 6].map(i => "M" + (48 + i * 120) + " 150v8").join(""), GREY, 2),
      P("M48 150Q" + cx + " " + cy + " " + ex + " 150", col, 3), P(C(ex, 146, 6), "none", 0, { fill: col })];
    const tags = [0, 10, 20, 30, 40, 50, 60].map((m, i) => tag(48 + i * 120, 170, i === 4 ? "40 m" : String(m), "label", mono)).concat([tag(528, 12, "Target", "label")]);
    if (o.ai) tags.push(tag(ex, 120, "✦ " + o.ai, "ai"));
    return stage(816, 184, paths, tags, { bg: "transparent" });
  };
  const launch = (goal, right, s, angle, speed, o) => [banner(goal, goal === "reached" ? "Goal reached" : "Goal", goal === "reached" ? right : "Land the ball at 40 m (±1 m)", goal === "reached" ? "" : right), s,
    sliders([sl("Angle", angle + "°", angle / 90 * 100, "0°", "90°", o), sl("Speed", speed + " m/s", (speed - 5) / 25 * 100, "5 m/s", "30 m/s", o)])];
  const ci = (half, text, o) => {
    o = o || {}; const col = o.color || ACC;
    const paths = [P("M108 96H708" + [0, 1, 2, 3, 4].map(i => "M" + (108 + i * 150) + " 96v8").join(""), GREY, 2), P(L(408 - half, 56, 408 + half, 56), col, 8), P(L(408 - half, 42, 408 - half, 70) + L(408 + half, 42, 408 + half, 70), col, 3), P(C(408, 56, 6), "#fdfcf9", 2, { fill: col })];
    const tags = [40, 45, 50, 55, 60].map((u, i) => tag(108 + i * 150, 118, String(u), "label", mono)).concat([tag(408, 22, text, "label", { color: "#1a1814", fw: 600, size: "13px" })]);
    if (o.ai) tags.push(tag(408 + half + 104, 56, "✦ " + o.ai, "ai"));
    return stage(816, 134, paths, tags, { bg: "transparent" });
  };
  const sample = (goal, right, s, n, o) => [banner(goal, goal === "reached" ? "Goal reached" : "Goal", goal === "reached" ? right : "Make the 95% confidence interval narrower than 4 units", goal === "reached" ? "" : right), s,
    sliders([sl("Sample size", "n = " + n, (n - 10) / 490 * 100, "10", "500", o)])];

  /* 7.7 Predict & Reveal */
  const predict = (pre, texts, pick, done, right, o) => {
    o = o || {};
    const list = texts.map((t, i) => opt(t, !done ? (pick === i ? "sel" : "plain") : i === right ? "right" : i === pick ? "wrong" : "muted", { font: o.font, ai: done && i === pick && i !== right ? o.ai : "" }));
    const lk = done ? lock("done", "Here is what happens.") : pick == null ? lock("off", "Pick an option to lock in your prediction.") : lock("ready", "You can't change your prediction after you lock in.");
    return pre.concat([options(list), lk]).concat(done ? [o.reveal] : []);
  };
  const cell = (cx, r, dash) => P(C(cx, 62, r), CORAL, 2, { fill: "#f5d8d3", dash: dash || "none" });
  const arrow = (x1, y1, x2, y2) => P(L(x1, y1, x2, y2), BLUE, 2, { marker: "url(#mk-i)" });
  const OSMOSIS = stage(816, 150, [cell(150, 24), P(L(214, 62, 318, 62), GREY, 2, { marker: "url(#mk-a)", op: 0.5 }), cell(408, 32), arrow(336, 62, 368, 62), arrow(480, 62, 448, 62), arrow(408, 2, 408, 22), P(L(498, 62, 594, 62), GREY, 2, { marker: "url(#mk-a)", op: 0.5 }), cell(666, 46, "6 5")],
    [tag(150, 130, "In distilled water", "label"), tag(408, 130, "Water moves into the cell", "label"), tag(666, 130, "The cell swells", "label")]);
  const SAMELIST = stage(816, 140, [arrow(206, 44, 412, 62), arrow(206, 96, 412, 78)],
    [tag(180, 44, "x", "chip", { font: K.MONO, w: "44px" }), tag(180, 96, "y", "chip", { font: K.MONO, w: "44px" }), tag(520, 70, "[1, 2, 3, 4]", "node", { font: K.MONO, w: "200px", h: "48px" }), tag(520, 118, "x and y point to the same list", "label")]);
  const PY = [code(["x = [1, 2, 3]", "y = x", "y.append(4)", "print(x)"].map(t => row(t, { rule: false })))];

  /* 7.8 Spot the Flaw (the flaw is always line 3) */
  const flaw = (ls, pick, fix, done, o) => {
    o = o || {};
    const rows = ls.map((t, i) => row(t, { tag: "Line " + (i + 1), rule: i < ls.length - 1, bg: pick !== i ? "transparent" : done && i === 2 ? "#ebf1ea" : "#f5d8d3",
      mark: done && pick === i ? (i === 2 ? "right" : "wrong") : null, ghost: done && i === 2 && pick !== 2 ? "The flaw is here" : "", ai: done && pick === i && i !== 2 ? o.ai : "" }));
    return [note("One line is wrong. Click it, then explain the fix in one sentence."), lines(rows),
      fields([fld(fix || "Pick a line, then explain the fix in one sentence", { ph: !fix, off: pick < 0, tone: o.tone, status: o.status, mark: o.tone, ghost: o.ghost })])];
  };
  const LA = ["Let u = x²", "d/dx sin(u) = cos(u)", "So the answer is cos(x²)"], LB = ["All of my friends support Policy X.", "My friends are people.", "Therefore, most people support Policy X."];

  /* 7.9 Fill the Gap */
  const eq = (v, tone, x) => [lines([row("2H₂ + O₂  →", Object.assign({ blank: v, blankTone: tone, blankW: "56px", blankH: "56px", post: "H₂O", center: true, rule: false, mark: tone === "right" || tone === "wrong" ? tone : null }, x))],
    { size: "34px", bg: "#f4f1ea", border: "0", rowH: "128px", justify: "center", gap: "12px" })];
  const fact = (v, tone, x) => [code([row("def factorial(n):", { rule: false }), row("    if n == 0:", { rule: false }),
    row("        return ", Object.assign({ blank: v, blankTone: tone, blankH: "26px", rule: false, mark: tone === "right" || tone === "wrong" ? tone : null }, x)), row("    return n * factorial(n - 1)", { rule: false })])];

  const M = (course, topic, skill, dist, color, x) => Object.assign({ course, topic, skill, dist, color }, x);
  return [
    { num: "7.1", name: "Sort", ex: [
      { key: "A", meta: M("BIO 201", "Cell Biology", "Understand", 2, "#3e8030"), prompt: "Sort these into Prokaryote or Eukaryote.", exam: "Classifying cells as prokaryote or eukaryote was worth 3 marks on your Fall 2025 midterm.", states: {
        empty: { c: sort(NA, SA, [-1, -1, -1, -1, -1, -1]) }, progress: { c: sort(NA, SA, [0, 1, "drag", -1, -1, -1], false, { drag: 2, over: 1 }) },
        correct: { c: sort(NA, SA, [0, 1, 1, 0, 1, 0], true), text: "Prokaryotes have no nucleus. E. coli, Cyanobacteria and Streptococcus are bacteria. Yeast, Amoeba and human skin cells keep their DNA in a nucleus, so they are eukaryotes." },
        partial: { c: sort(NA, SA, [0, 0, 1, 0, 1, 1], true, { ai: { 1: "Yeast has a nucleus" } }), text: "Four of six are right. Yeast is single-celled, but it has a nucleus, so it is a eukaryote. Streptococcus is a bacterium, so it is a prokaryote.", mis: "Misconception: single-celled means prokaryote." },
        incorrect: { c: sort(NA, SA, [1, 0, 0, 1, 0, 1], true, { ai: { 1: "These two groups are swapped" } }), text: "The two groups are reversed. Prokaryotes are the cells without a nucleus, which here are the three bacteria.", mis: "Misconception: prokaryote and eukaryote reversed." } } },
      { key: "B", meta: M("PHIL 110", "Ethics", "Understand", 2, "#7030a8"), prompt: "Sort each statement by ethical theory.", exam: "Matching claims to ethical theories is a short-answer question on your PHIL 110 midterm.", states: {
        empty: { c: sort(NB, SB, [-1, -1, -1, -1, -1, -1]) }, progress: { c: sort(NB, SB, [1, 0, "drag", -1, -1, -1], false, { drag: 2, over: 2 }) },
        correct: { c: sort(NB, SB, [1, 0, 2, 0, 1, 2], true), wager: "fairly", text: "Deontology judges acts by rules, utilitarianism by outcomes, and virtue ethics by character." },
        partial: { c: sort(NB, SB, [1, 0, 2, 1, 1, 2], true, { ai: { 3: "A rule that holds whatever the outcome" } }), text: "Five of six are right. \"Lying is wrong even to save a friend\" sets the outcome aside and follows a rule, which makes it deontology.", mis: "Misconception: any moral rule is utilitarian." },
        incorrect: { c: sort(NB, SB, [0, 1, 0, 1, 2, 1], true, { ai: { 0: "This judges an act by its outcome" } }), wager: "certain", text: "Look at what each statement uses to judge an act: a rule (deontology), the outcome (utilitarianism), or character (virtue ethics).", mis: "Misconception: the three theories are interchangeable." } } }] },
    { num: "7.2", name: "Sequence", ex: [
      { key: "A", meta: M("BIO 201", "Cell Division", "Recall", 2, "#3e8030", { concept: "Mitosis", id: "mitosis", tier: "struggling", mastery: 0.36 }), prompt: "Put the stages of mitosis in order.", states: {
        empty: { seq: "empty" }, progress: { seq: "dragging" }, correct: { seq: "correct" }, partial: { seq: "partial" }, incorrect: { seq: "incorrect" } } },
      { key: "B", meta: M("HIST 230", "The French Revolution", "Recall", 2, "#7a4220"), prompt: "Place these events on the timeline.", exam: "Your HIST 230 midterm opens by asking you to order events from the Revolution.", states: {
        empty: { c: timeline([-1, -1, -1, -1]) }, progress: { c: timeline([0, -1, -1, 3], false, { drag: 1, over: 1 }) },
        correct: { c: timeline([0, 1, 2, 3], true), wager: "fairly", text: "The Bastille fell in 1789, the Terror began in 1793, Napoleon seized power in 1799 and was crowned Emperor in 1804." },
        partial: { c: timeline([0, 2, 1, 3], true, { ai: [1, "The coup came after the Terror"] }), text: "The first and last events are right. The Reign of Terror (1793) came before Napoleon's coup (1799), which ended the Revolution.", mis: "Misconception: Napoleon's coup before the Terror." },
        incorrect: { c: timeline([3, 2, 1, 0], true, { ai: [0, "This order runs backwards"] }), wager: "certain", text: "The order is reversed. The Revolution starts with the Bastille in 1789 and ends with Napoleon as Emperor in 1804.", mis: "Misconception: Napoleon's rule came before the Revolution." } } }] },
    { num: "7.3", name: "Connect", ex: [
      { key: "A", meta: M("PHAR 300", "Drug Mechanisms", "Recall", 2, "#b02888"), prompt: "Match each drug to its mechanism.", exam: "Drug and mechanism matching makes up the first ten questions of your PHAR 300 exams.", states: {
        empty: { c: match([-1, -1, -1, -1], false, { hint: true }) }, progress: { c: match([1, -1, -1, -1], false, { loose: [1, 338, 128] }) },
        correct: { c: match([1, 3, 0, 2], true), text: "Aspirin inhibits COX enzymes, penicillin blocks bacterial cell wall synthesis, omeprazole blocks the gastric proton pump, and metformin reduces glucose production in the liver." },
        partial: { c: match([1, 3, 2, 0], true, { ai: [170, "Omeprazole acts in the stomach"] }), text: "Aspirin and penicillin are right. Omeprazole is the proton pump inhibitor. Metformin is the one that lowers glucose production in the liver.", mis: "Misconception: omeprazole and metformin mechanisms mixed up." },
        incorrect: { c: match([3, 1, 2, 0], true, { ai: [54, "Aspirin and penicillin are swapped"] }), text: "None of the four pairs match. Start from what each drug treats: pain, infection, stomach acid, blood sugar.", mis: "Misconception: drug names not linked to what they treat." } } },
      { key: "B", meta: M("ECON 102", "Monetary Policy", "Analyze", 3, "#a88020"), prompt: "Connect the nodes to show how a rise in interest rates reaches aggregate demand. Label each arrow.", exam: "Your ECON 102 final asks you to draw this chain and label each step.", states: {
        empty: { c: cmap([null, null, null], { hint: "Drag from one node to another to draw an arrow, then type a short label." }) },
        progress: { c: cmap([E("makes loans costlier"), E(""), null]) },
        correct: { c: cmap([E("makes loans costlier", "right"), E("so firms invest less", "right"), E("lowers total spending", "right")]), wager: "fairly", text: "Higher interest rates make loans costlier, so borrowing falls. Firms then invest less, and lower investment reduces total spending in the economy." },
        partial: { c: cmap([E("makes loans costlier", "right"), E("so firms invest less", "right"), E("is the same as", "wrong", { ghost: "lowers total spending" })], { ai: [394, 212, "Investment is one part of demand"] }), text: "Your arrows are right. Investment is not the same as aggregate demand. It is one part of it, so a fall in investment lowers total spending.", mis: "Misconception: investment equals aggregate demand." },
        incorrect: { c: cmap([E("causes", "wrong", { rev: true, ghost: "makes loans costlier" }), E("causes", "wrong", { rev: true, ghost: "so firms invest less" }), E("pushes up", "wrong", { rev: true, ghost: "lowers total spending" })], { ai: [398, 22, "The chain starts with interest rates"] }), wager: "certain", text: "The arrows point the wrong way. The chain starts with interest rates rising and ends with lower aggregate demand.", mis: "Misconception: demand drives interest rates in this chain." } } }] },
    { num: "7.4", name: "Label", ex: [
      { key: "A", meta: M("ANAT 210", "The Heart", "Recall", 2, "#c03535"), prompt: "Label the parts of the heart.", exam: "Your ANAT 210 practical asks you to label a heart diagram like this one.", states: {
        empty: { c: label(HEART, [-1, -1, -1, -1]) }, progress: { c: label(HEART, [0, -1, 2, -1], false, { drag: 3, over: 3 }) },
        correct: { c: label(HEART, [0, 1, 2, 3], true), text: "The aorta leaves the left ventricle, the pulmonary artery leaves the right ventricle, and the atria sit above the ventricles." },
        partial: { c: label(HEART, [1, 0, 2, 3], true, { ai: [640, 16, "The aorta leaves the left ventricle"] }), text: "The chambers are right. The two great vessels are swapped: the aorta arches from the left ventricle, and the pulmonary artery leaves the right.", mis: "Misconception: aorta and pulmonary artery swapped." },
        incorrect: { c: label(HEART, [1, 0, 3, 2], true, { ai: [150, 250, "Left and right are the patient's"] }), text: "Diagrams show the heart from the front, so the patient's left is on your right. That flips the labels here.", mis: "Misconception: left and right read from the viewer's side." } } },
      { key: "B", meta: M("EE 101", "Circuit Components", "Recall", 2, "#207878"), prompt: "Label the circuit components.", exam: "Reading circuit symbols is assumed in every problem on your EE 101 exams.", states: {
        empty: { c: label(CIRCUIT, [-1, -1, -1, -1]) }, progress: { c: label(CIRCUIT, [0, -1, -1, 3], false, { drag: 1, over: 1 }) },
        correct: { c: label(CIRCUIT, [0, 1, 2, 3], true), wager: "fairly", text: "The long and short plates are the battery, the zigzag is the resistor, the two equal plates are the capacitor, and the stacked lines are ground." },
        partial: { c: label(CIRCUIT, [0, 2, 1, 3], true, { ai: [690, 110, "Two equal plates: a capacitor"] }), text: "Battery and ground are right. The zigzag is the resistor, and the two equal parallel plates are the capacitor.", mis: "Misconception: resistor and capacitor symbols swapped." },
        incorrect: { c: label(CIRCUIT, [3, 2, 1, 0], true, { ai: [250, 24, "The zigzag is the resistor"] }), wager: "certain", text: "None of the symbols match. Start with the zigzag: it is always a resistor.", mis: "Misconception: circuit symbols not yet learned." } } }] },
    { num: "7.5", name: "Sketch", ex: [
      { key: "A", meta: M("MATH 151", "Derivatives", "Apply", 3, "#2868b0"), prompt: "Given f(x) = x³ − 3x, sketch f′(x).", exam: "Sketching a derivative from its function was worth 6 marks on your last MATH 151 midterm.", states: {
        empty: { c: sketch(AXA, null, null, "Draw on the grid") }, progress: { c: sketch(AXA, "M276.8 -37Q342.4 270 408 270") },
        correct: { c: sketch(AXA, "M276.8 -37Q408 577 539.2 -37", [[326, 150, "Root at x = −1", -78, -26], [490, 150, "Root at x = 1", 76, -26], [408, 270, "Minimum at (0, −3)", 104, -6]]), text: "f′(x) = 3x² − 3 is an upward parabola. It crosses the x-axis at x = −1 and x = 1, where f has its turning points, and its lowest point is (0, −3)." },
        partial: { c: sketch(AXA, "M244 -30Q408 450 572 -30", [[408, 210, "Minimum should be at (0, −3)", 136, 4]]), text: "Your roots are in the right place. The minimum should be lower: f′(0) = −3, so the parabola bottoms out at (0, −3).", mis: "Misconception: the depth of f′ read off the graph of f." },
        incorrect: { c: sketch(AXA, "M211.2 -37Q408 577 604.8 -37", [[531, 150, "Should cross at x = 1.", 100, -26]]), text: "f′(x) = 3x² − 3 equals zero at x = −1 and x = 1. Your curve crosses the axis further out.", mis: "Misconception: roots of f′ taken from the roots of f." } } },
      { key: "B", meta: M("ECON 101", "Supply and Demand", "Apply", 3, "#a88020"), prompt: "Production costs rise. Sketch the new supply curve.", exam: "Shifting supply and demand curves appears on every ECON 101 problem set and exam.", states: {
        empty: { c: sketch(AXB, null, null, "Draw the new supply curve") }, progress: { c: sketch(AXB, "M130 220L300 155") },
        correct: { c: sketch(AXB, "M120 224.5L520 70", [[355, 134, "New equilibrium: higher price, lower quantity", 0, -96]]), wager: "fairly", text: "Higher production costs mean firms supply less at every price, so the supply curve shifts left. The new equilibrium has a higher price and a lower quantity." },
        partial: { c: sketch(AXB, "M150 240L640 70", [[150, 240, "The whole curve shifts, not just the bottom", 150, -30]]), text: "The direction is right. A cost increase moves the whole supply curve left by the same amount at every price, so the new curve should be parallel to the old one.", mis: "Misconception: a shift drawn as a pivot." },
        incorrect: { c: sketch(AXB, "M320 240L700 93.2", [[473, 181, "Higher costs shift supply left, not right", 150, 34]]), wager: "certain", text: "A rise in costs reduces supply, which is a shift to the left. A shift to the right would mean firms supply more at every price.", mis: "Misconception: higher costs increase supply." } } }] },
    { num: "7.6", name: "Manipulate", ex: [
      { key: "A", meta: M("PHYS 111", "Projectile Motion", "Understand", 1, "#c06020"), prompt: "Adjust the launch so the ball lands at 40 m (±1 m).", exam: "Projectile range problems appear on every PHYS 111 midterm, usually with the angle given.", states: {
        empty: { c: launch("goal", "Lands at 19.9 m", shot(167.3, 81.1, 286.6), 30, 15) }, progress: { c: launch("goal", "Lands at 33.1 m", shot(246.4, -48, 444.7), 45, 18) },
        correct: { c: launch("reached", "The ball lands at 39.9 m", shot(287.5, -44, 527, { color: GREEN }), 39, 20, GREEN), text: "At 20 m/s and 39°, the range is v² sin(2θ) / g = 39.9 m. Any speed and angle that give the same value also work." },
        incorrect: { c: launch("goal", "Lands at 49.4 m", shot(344.3, -146, 640.7, { color: CORAL, ai: "9.4 m past the target" }), 45, 22, CORAL), text: "At 22 m/s and 45° the ball travels 49.4 m. Range grows with the square of the speed, so a small change in speed moves the landing point a lot.", mis: "Misconception: range grows in proportion to speed." } } },
      { key: "B", meta: M("STAT 200", "Confidence Intervals", "Understand", 1, "#b83060"), prompt: "Increase the sample size until the 95% confidence interval is narrower than 4 units.", exam: "Your STAT 200 final asks how sample size changes the width of a confidence interval.", states: {
        empty: { c: sample("goal", "12.4 units wide", ci(186, "95% confidence interval"), 10) }, progress: { c: sample("goal", "5.5 units wide", ci(83, "95% confidence interval"), 50) },
        correct: { c: sample("reached", "The interval is 3.9 units wide", ci(59, "95% confidence interval", { color: GREEN }), 100, GREEN), wager: "fairly", text: "The interval's width is 2 × 1.96 × σ / √n. With n = 100 it is 3.9 units, just under the target." },
        incorrect: { c: sample("goal", "5.1 units wide", ci(76, "95% confidence interval", { color: CORAL, ai: "Still 1.1 units too wide" }), 60, CORAL), wager: "certain", text: "At n = 60 the interval is still 5.1 units wide. Width shrinks with the square root of n, so you need more than a few extra observations.", mis: "Misconception: doubling n halves the interval." } } }] },
    { num: "7.7", name: "Predict & Reveal", ex: [
      { key: "A", meta: M("BIO 201", "Osmosis", "Understand", 2, "#3e8030"), prompt: "A red blood cell is placed in distilled water. What happens?", exam: "Predicting what happens to cells in different solutions was worth 4 marks on your Fall 2025 midterm.", states: {
        empty: { c: predict([], ["Shrinks", "Stays the same", "Swells and may burst"], null, false, 2) }, progress: { c: predict([], ["Shrinks", "Stays the same", "Swells and may burst"], 2, false, 2) },
        correct: { c: predict([], ["Shrinks", "Stays the same", "Swells and may burst"], 2, true, 2, { reveal: OSMOSIS }), text: "Distilled water has no solutes, so water moves into the cell by osmosis. The cell swells and can burst." },
        incorrect: { c: predict([], ["Shrinks", "Stays the same", "Swells and may burst"], 0, true, 2, { reveal: OSMOSIS, ai: "Water moves toward more solute" }), text: "Water moves toward the side with more solutes, which is inside the cell. The cell gains water and swells. It would only shrink in a saltier solution.", mis: "Misconception: water leaves a cell placed in pure water." } } },
      { key: "B", meta: M("CS 101", "Lists and References", "Understand", 2, "#207878"), prompt: "What does this code print?", exam: "Tracing code with shared references is a standard question on CS 101 exams.", states: {
        empty: { c: predict(PY, ["[1, 2, 3]", "[1, 2, 3, 4]", "Error"], null, false, 1, { font: K.MONO }) }, progress: { c: predict(PY, ["[1, 2, 3]", "[1, 2, 3, 4]", "Error"], 1, false, 1, { font: K.MONO }) },
        correct: { c: predict(PY, ["[1, 2, 3]", "[1, 2, 3, 4]", "Error"], 1, true, 1, { font: K.MONO, reveal: SAMELIST }), wager: "fairly", text: "y = x does not copy the list. Both names point to the same object, so appending through y changes what x prints." },
        incorrect: { c: predict(PY, ["[1, 2, 3]", "[1, 2, 3, 4]", "Error"], 0, true, 1, { font: K.MONO, reveal: SAMELIST, ai: "y = x shares the list" }), wager: "certain", text: "y = x makes y a second name for the same list. The append changes that one list, so print(x) shows [1, 2, 3, 4].", mis: "Misconception: assignment copies a list." } } }] },
    { num: "7.8", name: "Spot the Flaw", ex: [
      { key: "A", meta: M("MATH 151", "Chain Rule", "Evaluate", 4, "#2868b0"), prompt: "Find d/dx of sin(x²).", exam: "This exact step was worth 2 marks on your 2024 midterm.", states: {
        empty: { c: flaw(LA, -1, "") }, progress: { c: flaw(LA, 2, "It needs the derivative of the inside function.") },
        correct: { c: flaw(LA, 2, "Multiply by du/dx = 2x, so the answer is 2x·cos(x²).", true, { tone: "right", status: "Fix accepted" }), text: "The chain rule needs the derivative of the inside function. With u = x², du/dx = 2x, so d/dx sin(x²) = 2x·cos(x²)." },
        partial: { c: flaw(LA, 2, "The chain rule was not finished.", true, { tone: "part", status: "Needs more", ghost: "Multiply by du/dx = 2x, giving 2x·cos(x²)" }), text: "You found the right line. A full fix names the missing factor: multiply by du/dx = 2x to get 2x·cos(x²).", mis: "Misconception: missing the inner derivative." },
        incorrect: { c: flaw(LA, 1, "The derivative of sin is −cos.", true, { tone: "wrong", status: "Wrong line", ai: "The missing factor shows up in line 3" }), text: "The derivative of sin is cos, so that step holds. The error is in line 3, which leaves out du/dx = 2x.", mis: "Misconception: missing the inner derivative." } } },
      { key: "B", meta: M("PHIL 105", "Logical Fallacies", "Evaluate", 4, "#7030a8"), prompt: "Find the flaw in this argument.", exam: "Identifying fallacies in short arguments is Part B of your PHIL 105 exams.", states: {
        empty: { c: flaw(LB, -1, "") }, progress: { c: flaw(LB, 2, "My friends are not everyone.") },
        correct: { c: flaw(LB, 2, "A group of friends is not a representative sample of all people.", true, { tone: "right", status: "Fix accepted" }), wager: "fairly", text: "The argument generalizes from a small, unrepresentative sample. What a group of friends believes says little about what most people believe." },
        partial: { c: flaw(LB, 2, "The conclusion does not follow.", true, { tone: "part", status: "Needs more", ghost: "It generalizes from an unrepresentative sample" }), text: "Line 3 is the flaw. To fix it, say why it fails: the sample is small and not representative.", mis: "Misconception: naming the flaw without the reason." },
        incorrect: { c: flaw(LB, 1, "Friends are not the same as people.", true, { tone: "wrong", status: "Wrong line", ai: "This premise is true" }), wager: "certain", text: "Line 2 is true. The problem is the jump in line 3 from \"my friends\" to \"most people\".", mis: "Misconception: hasty generalization not recognized." } } }] },
    { num: "7.9", name: "Fill the Gap", ex: [
      { key: "A", meta: M("CHEM 101", "Balancing Equations", "Apply", 4, "#b83060"), prompt: "Balance the equation.", exam: "Balancing equations is the first question on every CHEM 101 quiz and exam.", states: {
        empty: { c: eq("") }, progress: { c: eq("2", "sel") },
        correct: { c: eq("2", "right"), text: "Two water molecules give 4 hydrogen atoms and 2 oxygen atoms, which matches 2H₂ + O₂." },
        incorrect: { c: eq("1", "wrong", { ghost: "2", ai: "Count the hydrogen atoms on each side" }), text: "With one H₂O the right side has 2 hydrogen atoms and 1 oxygen atom, but the left has 4 and 2. A coefficient of 2 balances both.", mis: "Misconception: balancing one element at a time." } } },
      { key: "B", meta: M("CS 101", "Recursion", "Apply", 4, "#207878"), prompt: "Complete the function.", exam: "Writing the base case of a recursive function was worth 3 marks on your CS 101 midterm.", states: {
        empty: { c: fact("") }, progress: { c: fact("1", "sel") },
        correct: { c: fact("1", "right"), wager: "fairly", text: "0! is 1. Returning 1 when n is 0 also makes every larger factorial multiply out correctly." },
        incorrect: { c: fact("0", "wrong", { ghost: "1", ai: "factorial(0) is 1, not 0" }), wager: "certain", text: "Returning 0 makes every result 0, because each call multiplies by the one below it. The base case has to return 1.", mis: "Misconception: the base case returns 0." } } }] },
  ];
};
