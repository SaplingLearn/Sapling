/* Builders for the quiz component frames (Quiz Components *.dc.html).
   Data files (quiz-data-*.js) describe each component's states with these;
   build() turns them into the frame objects the shared template renders. */
(function () {
  const SH = "0 1px 2px rgba(25,37,11,0.04),0 1px 1px rgba(25,37,11,0.03)", LIFT = "0 20px 48px rgba(25,37,11,0.10),0 4px 8px rgba(25,37,11,0.04)";
  const B = "rgba(42,39,31,0.18)", B1 = "rgba(42,39,31,0.10)";
  const SANS = "'SUSE',system-ui,sans-serif", SERIF = "'Aleo',georgia,serif", MONO = "'SUSE',system-ui,sans-serif";
  const TONE = {
    plain: { border: "1.5px solid " + B, bg: "#fdfcf9", shadow: "0 4px 0 #e3ddd0" },
    sel: { border: "1.5px solid #597536", bg: "#f2f6ee", shadow: "0 4px 0 #a1bc83" },
    right: { border: "1.5px solid #3a7d4e", bg: "#ebf1ea", shadow: "0 4px 0 #a9c9b1" },
    wrong: { border: "1.5px solid #b25855", bg: "#f8f1ee", shadow: "0 4px 0 #e2b3ae" },
    part: { border: "1.5px solid #b4562c", bg: "#fbf3ea", shadow: "0 4px 0 #e8c3a6" },
    lift: { border: "1.5px solid #597536", bg: "#fdfcf9", shadow: LIFT },
    empty: { border: "1.5px dashed " + B, bg: "transparent", shadow: "none" },
    target: { border: "1.5px dashed #597536", bg: "#f2f6ee", shadow: "none" },
    muted: { border: "1px solid " + B1, bg: "transparent", shadow: "none" },
    flag: { border: "1px solid #b25855", bg: "#f5d8d3", shadow: "none" },
  };
  const FLAT = { sel: "inset 0 0 0 1px #597536", right: "inset 0 0 0 1px #3a7d4e", wrong: "inset 0 0 0 1px #b25855", part: "inset 0 0 0 1px #b4562c" };
  const mark = (k) => ({ hasMark: k === "right" || k === "wrong" || k === "part", markD: k === "right" || k === "wrong" || k === "part" ? "inline-grid" : "none", markBg: k === "right" ? "#3a7d4e" : k === "part" ? "#b4562c" : "#b25855", markIcon: "assets/icons/white/" + (k === "right" ? "check" : k === "part" ? "minus" : "cross") + ".svg" });
  const X = (o) => ({ ghost: (o && o.ghost) || "", ghostD: o && o.ghost ? "inline-flex" : "none", ai: (o && o.ai) || "", aiD: o && o.ai ? "inline-flex" : "none" });
  const card = (text, kind, o) => Object.assign({ text, font: (o && o.font) || SANS, op: (o && o.op) || 1, tf: (o && o.tf) || "none", grip: o && o.grip === false ? "none" : "block" }, TONE[kind || "plain"], mark(kind), X(o));

  const KINDS = ["Banner", "Note", "Lines", "Toolbar", "Tray", "Options", "Lock", "Buckets", "Stage", "Table", "Sliders", "Chat", "Fields", "Rubric"];
  const blk = (kind, data) => { const b = {}; KINDS.forEach(k => { b["is" + k] = k === kind; }); return Object.assign(b, data); };

  const note = (text) => blk("Note", { text });
  const banner = (kind, title, text, right) => blk("Banner", Object.assign({ title, text, right: right || "", bg: kind === "reached" ? "#e1ecd7" : kind === "time" ? "#f7e6d8" : "#f4f1ea" }, mark(kind === "reached" ? "right" : null)));
  const tray = (label, cards, empty) => blk("Tray", { label, cards, empty: empty || "", emptyD: cards.length ? "none" : "inline" });
  const bucket = (name, items, tone, hint, minH, dir) => ({ name, nameD: name ? "block" : "none", items, border: TONE[tone || "empty"].border, bg: TONE[tone || "empty"].bg, hint: hint || "", hintD: hint ? "block" : "none", minH: minH || "0", dir: dir || "column", align: dir === "row" ? "center" : "stretch" });
  const buckets = (cols, list) => blk("Buckets", { cols, list });

  const row = (pre, o) => {
    o = o || {}; const bt = TONE[o.blankTone || "plain"];
    return Object.assign({ tag: o.tag || "", tagD: o.tag ? "inline" : "none", pre, post: o.post || "", blank: o.blank || "", blankD: o.blank !== undefined ? "inline-flex" : "none",
      blankW: o.blankW || "44px", blankH: o.blankH || "30px", blankBorder: o.blankTone ? bt.border : "1.5px solid rgba(42,39,31,0.28)", blankBg: bt.bg, blankShadow: o.blankTone ? bt.shadow : "none",
      bg: o.bg || "transparent", rule: o.rule === false ? "0" : "1px solid " + B1, hl: o.hl ? "#e1ecd7" : "transparent", hlPad: o.hl ? "2px 5px" : "0", trailM: o.center ? "0" : "auto" }, mark(o.mark), X(o));
  };
  const lines = (rows, o) => blk("Lines", Object.assign({ rows, font: SERIF, size: "18px", bg: "#fdfcf9", border: "1px solid " + B, pad: "0", rowH: "52px", rowPad: "0 16px", maxW: "none", align: "stretch", justify: "flex-start", gap: "0px" }, o));
  const code = (rows) => lines(rows, { font: MONO, size: "15px", bg: "#f4f1ea", border: "0", pad: "12px 0", rowH: "30px", rowPad: "0 20px" });

  const L = (x1, y1, x2, y2) => "M" + x1 + " " + y1 + "L" + x2 + " " + y2;
  const C = (cx, cy, r) => "M" + (cx - r) + " " + cy + "a" + r + " " + r + " 0 1 0 " + 2 * r + " 0a" + r + " " + r + " 0 1 0 " + -2 * r + " 0";
  const R = (x, y, w, h, r) => "M" + (x + r) + " " + y + "h" + (w - 2 * r) + "a" + r + " " + r + " 0 0 1 " + r + " " + r + "v" + (h - 2 * r) + "a" + r + " " + r + " 0 0 1 " + -r + " " + r + "h" + -(w - 2 * r) + "a" + r + " " + r + " 0 0 1 " + -r + " " + -r + "v" + -(h - 2 * r) + "a" + r + " " + r + " 0 0 1 " + r + " " + -r + "z";
  const P = (d, stroke, sw, o) => Object.assign({ d, stroke: stroke || "none", sw: sw || 0, fill: "none", dash: "none", marker: "none", op: 1 }, o);
  const TV = {
    node: { tone: "plain", pad: "0 14px", r: "10px", size: "14px", fw: 500, h: "44px" },
    slot: { tone: "empty", pad: "0 14px", r: "10px", size: "13px", fw: 400, h: "44px", color: "#6f6857" },
    chip: { tone: "plain", pad: "0 12px", r: "999px", size: "13px", fw: 500, h: "30px", shadow: "none" },
    input: { tone: "sel", pad: "0 12px", r: "6px", size: "13px", fw: 400, h: "30px", color: "#6f6857", shadow: "inset 0 0 0 1px #597536" },
    label: { border: "0", bg: "transparent", shadow: "none", pad: "0", r: "0", size: "12px", fw: 400, h: "auto", color: "#6f6857" },
    ghost: { border: "1.5px dashed #3a7d4e", bg: "#fdfcf9", shadow: "none", pad: "0 10px", r: "999px", size: "12px", fw: 500, h: "24px" },
    ai: { border: "1px solid #b25855", bg: "#fdfcf9", shadow: "none", pad: "0 9px", r: "999px", size: "11px", fw: 600, h: "22px" },
    tip: { border: "1px solid #3e6f8a", bg: "#fdfcf9", shadow: "none", pad: "0 9px", r: "999px", size: "11px", fw: 600, h: "22px" },
    num: { border: "2px solid #597536", bg: "#fdfcf9", shadow: "none", pad: "0", r: "50%", size: "13px", fw: 600, h: "28px", w: "28px", font: MONO },
  };
  ["right", "wrong", "sel", "target", "lift"].forEach(k => { TV[k] = Object.assign({}, TV.node, { tone: k }); });
  const tag = (x, y, text, variant, o) => {
    const v = TV[variant || "node"], t = v.tone ? TONE[v.tone] : v, m = mark(o && o.mark);
    return Object.assign({ x: x + "px", y: y + "px", tf: "translate(-50%,-50%)", w: v.w || "auto", h: v.h, pad: v.pad, r: v.r, border: t.border, bg: t.bg, shadow: v.shadow || t.shadow,
      color: v.color || "#1a1814", font: v.font || SANS, size: v.size, fw: v.fw, ws: "nowrap", text }, m, { markD: m.markD === "none" ? "none" : "inline-grid" }, o, { mark: undefined });
  };
  const stage = (w, h, paths, tags, o) => blk("Stage", Object.assign({ w: w + "px", h: h + "px", wn: w, hn: h, bg: "#f4f1ea", border: "0", paths, tags }, o));

  const opt = (text, kind, o) => Object.assign({ text, font: (o && o.font) || SANS, op: kind === "muted" ? 0.6 : 1, radio: kind === "sel" ? "5px solid #597536" : "1.5px solid rgba(42,39,31,0.28)" }, TONE[kind || "plain"], mark(kind), X(o));
  const options = (list) => blk("Options", { list });
  const lock = (state, text) => blk("Lock", { label: state === "done" ? "Locked in" : "Lock in", op: state === "off" ? 0.55 : 1, bg: state === "ready" ? "#445D22" : "#fdfcf9", fg: state === "ready" ? "#ffffff" : "#1a1814", border: state === "ready" ? "1.5px solid transparent" : "1.5px solid " + B, shadow: state === "ready" ? "0 4px 0 #2f4016" : state === "done" ? "none" : "0 4px 0 #e3ddd0", icon: "assets/icons/" + (state === "ready" ? "white" : "dim") + "/lock.svg", text: text || "" });
  const sl = (label, value, pct, min, max, color) => ({ label, value, pct: pct + "%", min, max, color: color || "#597536" });
  const sliders = (list) => blk("Sliders", { list, cols: "repeat(" + list.length + ",minmax(0,1fr))" });
  const toolbar = (drawn, text) => blk("Toolbar", { op: drawn ? 1 : 0.55, text: text || "" });

  const cell = (text, kind, o) => Object.assign({ text, color: o && o.ph ? "#6f6857" : "#1a1814", caret: (o && o.caret) || "" }, TONE[kind || "plain"], { shadow: (kind && FLAT[kind]) || "none" }, mark(kind), X(o));
  const tr = (label, cells, last) => ({ label, cells, rule: last ? "0" : "1px solid " + B1 });
  const table = (cols, head, rows, o) => blk("Table", Object.assign({ cols, head, rows, w: "auto", align: "stretch" }, o));
  const msg = (who, text, o) => Object.assign({ text, align: who === "me" ? "flex-end" : "flex-start", dir: who === "me" ? "row-reverse" : "row", items: who === "me" ? "flex-end" : "flex-start", avD: who === "me" ? "none" : "grid",
    icon: "assets/icons/dim/" + ((o && o.icon) || "social") + ".svg", role: (o && o.role) || "", roleD: o && o.role ? "block" : "none", r: who === "me" ? "14px 4px 14px 14px" : "4px 14px 14px 14px",
    bg: who === "me" ? "#ebe6dc" : "#fdfcf9", border: who === "me" ? "1px solid transparent" : "1px solid " + B1 }, X(o));
  const chat = (list) => blk("Chat", { list });
  const fld = (text, o) => {
    o = o || {}; const t = TONE[o.tone || "plain"];
    return Object.assign({ label: o.label || "", labelD: o.label ? "block" : "none", text, color: o.ph ? "#6f6857" : "#1a1814", flex: o.w ? "none" : "1", w: o.w || "auto", h: o.h || "44px",
      valign: o.area ? "flex-start" : "center", pad: o.area ? "12px 14px" : "0 12px", r: o.area ? "10px" : "6px", font: o.font || SANS, size: o.size || "15px",
      border: t.border, bg: o.off ? "#f4f1ea" : t.bg, shadow: (o.tone && FLAT[o.tone]) || "none", status: o.status || "", statusD: o.status || o.mark ? "inline-flex" : "none", statusAlign: o.area ? "flex-end" : "center",
      unit: o.unit || "", unitD: o.unit ? "inline-flex" : "none", unitColor: o.unitPh ? "#6f6857" : "#1a1814", unitBorder: TONE[o.unitTone || "plain"].border, unitBg: TONE[o.unitTone || "plain"].bg,
      btnD: o.btn ? "grid" : "none", btnIcon: "assets/icons/" + (o.btn || "dim/mic") + ".svg", btnBg: o.btnBg || "#fdfcf9", btnBorder: o.btnBorder || "1px solid " + B, sendD: o.send ? "grid" : "none", sendOp: o.send === "off" ? 0.55 : 1,
      hint: o.hint || "", hintD: o.hint ? "block" : "none", dotD: o.dot ? "block" : "none", spinD: o.spin ? "block" : "none" }, mark(o.mark), X(o));
  };
  const fields = (list) => blk("Fields", { list });
  const rr = (text, kind) => Object.assign({ text }, mark(kind));
  const rubric = (rows, title) => blk("Rubric", { rows, title: title || "Rubric" });

  const BASE = { 1: 5, 2: 8, 3: 12, 4: 16, 5: 20 }, WG = { unsure: [0, 0], fairly: [10, -5], certain: [25, -15] };
  const STATES = [["empty", "Empty"], ["progress", "In progress"], ["voice1", "Voice input – Recording"], ["voice2", "Voice input – Transcribing"], ["voice3", "Voice input – Done"], ["warn", "Timer at 1:00"], ["correct", "Correct"], ["partial", "Partially correct"], ["incorrect", "Incorrect"], ["timeup", "Time's up"]];
  const action = (label, text) => blk("Lock", { label, op: 1, bg: "#fdfcf9", fg: "#1a1814", border: "1px solid " + B, icon: "assets/icons/dim/check.svg", text: text || "" });
  const signed = (n) => (n < 0 ? "−" + Math.abs(n) : "+" + n);
  function xpLine(state, dist, weak, wager) {
    const b = BASE[dist], w = weak ? Math.round(b / 2) : 0, g = WG[wager || "unsure"]; let parts, total;
    if (state === "correct") { parts = ["+" + b + " base"]; if (w) parts.push("+" + w + " weak topic bonus"); if (g[0]) parts.push("+" + g[0] + " wager"); total = b + w + g[0]; }
    else if (state === "partial") { const hb = Math.round(b / 2), hw = Math.round(w / 2); parts = ["+" + hb + " base"]; if (hw) parts.push("+" + hw + " weak topic bonus"); total = hb + hw; }
    else { parts = ["+0 base"]; if (g[1]) parts.push("−" + Math.abs(g[1]) + " wager"); total = g[1]; }
    return { line: signed(total) + " XP", total };
  }
  /** comps: [{ num, name, ex: [{ key, meta, prompt, exam, states: { empty: { c: [blocks] }, … } }] }] */
  function build(comps, F, FB, G) {
    return comps.map(c => {
      let cols = 0; const frames = [];
      c.ex.forEach(ex => {
        const m = ex.meta, tier = m.tier || "learning", mastery = m.mastery == null ? 0.55 : m.mastery; let count = 0;
        STATES.forEach(st => {
          const s = ex.states[st[0]]; if (!s) return; count++;
          const kind = s.as || st[0], done = kind === "correct" || kind === "partial" || kind === "incorrect";
          const wager = done ? (kind === "partial" ? "unsure" : s.wager || (kind === "correct" ? "certain" : "fairly")) : null;
          const xp = done ? xpLine(kind, m.dist, tier === "struggling", wager) : null;
          const fr = F((c.num + ex.key + "-" + st[0]).toLowerCase().replace(".", "-"), c.num + ex.key + " – " + c.name + " – " + (s.label || st[1]),
            { seq: s.seq || "full", wager, feedback: done ? kind : undefined, xp: (1240 + (xp ? xp.total : 0)).toLocaleString("en-US") + " XP" });
          if (done) fr.fb = Object.assign({}, FB[kind], { xpLine: xp.line }, ex.exam ? { exam: ex.exam } : null, s.text ? { text: s.text, mis: s.mis || "", hasMis: false } : null);
          Object.assign(fr, { course: m.course, topic: m.topic, concept: m.concept || m.topic, skill: m.skill, source: m.source || "Lecture 3, slide 8", qLabel: "Question 4 of 12", qPct: "33.3%", distLabel: m.dist + " of 5",
            pips: [1, 2, 3, 4, 5].map(i => ({ bg: i <= m.dist ? "#597536" : "transparent", border: i <= m.dist ? "#597536" : "rgba(42,39,31,0.28)" })),
            dot: G.conceptMark(m.id || m.topic, mastery, tier, m.color || "#3e8030"), prompt: ex.prompt, showSeq: !!s.seq, blocks: s.c || [],
            cardBg: "transparent", cardRadius: "0", cardBorder: "0", cardPad: "4px 0", cardShadow: "none", promptFont: SANS, promptWeight: 600, isExam: false, examTag: "", hasTimer: false, timer: "", timerBorder: B1, timerBg: "#fdfcf9" }, s.frame);
          frames.push(fr);
        });
        cols = Math.max(cols, count);
      });
      return { kicker: "Section " + c.num, title: c.name, cols: "repeat(" + cols + ",1440px)", frames };
    });
  }
  window.QuizKit = { SANS, SERIF, MONO, TONE, card, note, banner, tray, bucket, buckets, row, lines, code, L, C, R, P, tag, stage, opt, options, lock, sl, sliders, toolbar, cell, tr, table, msg, chat, fld, fields, rr, rubric, action, build };
})();
