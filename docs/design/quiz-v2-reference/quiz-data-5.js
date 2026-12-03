/* Frames for components 7.10–7.18: every state, both examples (spec section 7). */
window.QuizData5 = function (K) {
  const { card, note, banner, tray, bucket, buckets, row, lines, L, C, P, tag, stage, cell, tr, table, msg, chat, fld, fields, rr, rubric, action } = K;
  const GREEN = "#3a7d4e", CORAL = "#b25855", ACC = "#597536", GREY = "#6f6857", mono = { font: K.MONO, size: "11px" };
  const M = (course, topic, skill, dist, color, x) => Object.assign({ course, topic, skill, dist, color }, x);

  /* 7.10 Highlight */
  const POEM = ["But thy eternal summer shall not fade,", "Nor lose possession of that fair thou ow'st,", "Nor shall death brag thou wander'st in his shade,", "When in eternal lines to time thou grow'st:", "So long as men can breathe or eyes can see,", "So long lives this, and this gives life to thee."];
  const poem = (picked, done, o) => {
    o = o || {};
    return [note("Select text to highlight it. You can make more than one selection."), lines(POEM.map((t, i) => {
      const on = picked.indexOf(i) >= 0, ok = i >= 4;
      return row(t, { rule: false, hl: on, mark: done && on ? (ok ? "right" : "wrong") : null, ghost: done && ok && !on ? "Highlight this line" : "", ai: done && on && !ok ? o.ai : "" });
    }), { bg: "#f4f1ea", border: "0", pad: "14px 0", rowH: "38px", rowPad: "0 22px" })];
  };
  const DATA = ["4.1", "4.3", "4.0", "9.8", "4.2", "4.1"];
  const outlier = (picked, done, o) => {
    o = o || {};
    return [note("Click a value to highlight it."), table("110px 210px", ["Trial", "Measurement"], DATA.map((v, i) => {
      const on = picked.indexOf(i) >= 0, ok = i === 3;
      return tr(String(i + 1), [cell(v, !on ? "muted" : !done ? "sel" : ok ? "right" : "wrong", { ghost: done && ok && !on ? "9.8 is the outlier" : "", ai: done && on && !ok ? o.ai : "" })], i === 5);
    }), { w: "320px", align: "flex-start" })];
  };

  /* 7.11 Build */
  const PROOF = { title: "Your proof", hint: "Drag blocks here, in order", dir: "column", font: K.SERIF, right: ["Let a = 2m and b = 2n for integers m, n", "a + b = 2m + 2n", "a + b = 2(m + n)", "m + n is an integer", "So a + b is even"],
    all: ["a + b = 2(m + n)", "Assume a + b is odd", "Let a = 2m and b = 2n for integers m, n", "So a + b is even", "a + b = 2mn", "m + n is an integer", "a + b = 2m + 2n"] };
  const SPAN = { title: "Your sentence", hint: "Drag words here, in order", dir: "row", font: K.SANS, right: ["Voy", "a", "la", "biblioteca"], all: ["la", "Soy", "biblioteca", "a", "el", "Voy"] };
  const build = (cfg, placed, done, o) => {
    o = o || {};
    const items = placed.map((t, i) => { const ok = t === cfg.right[i]; return card(t, done ? (ok ? "right" : "wrong") : "plain", Object.assign({ font: cfg.font }, done && !ok ? { ghost: cfg.right[i], ai: o.ai && o.ai[i] } : null)); });
    if (o.lift) items.push(card(o.lift, "lift", { font: cfg.font, tf: "rotate(-1deg)" }));
    const rest = cfg.all.filter(t => placed.indexOf(t) < 0 && t !== o.lift).map(t => card(t, "plain", { font: cfg.font, op: done ? 0.6 : 1 }));
    return [buckets("minmax(0,1fr)", [bucket(cfg.title, items, o.lift ? "target" : "empty", items.length ? "" : cfg.hint, done ? "0" : "104px", cfg.dir)]), tray(done ? "Unused blocks" : "Blocks", rest, "Every block is used.")];
  };
  const PR = PROOF.right;

  /* 7.12 Position */
  const PH = { names: ["Lemon juice", "Pure water", "Baking soda solution", "Bleach"], at: [2, 7, 9, 13], x: v => 48 + v * 51.43, min: 0, max: 14, suffix: i => " ≈" + [2, 7, 9, 13][i],
    ticks: Array.from({ length: 15 }, (_, i) => [i, String(i)]), caps: [[48, "Acidic", "translate(0,-50%)"], [408, "Neutral"], [768, "Basic", "translate(-100%,-50%)"]] };
  const SPEC = { names: ["Descartes", "Kant", "Locke", "Hume"], at: [8, 50, 78, 92], x: v => 68 + v * 6.8, min: 0, max: 100, suffix: () => "",
    ticks: [[0, ""], [50, ""], [100, ""]], caps: [[68, "Rationalism", "translate(0,-50%)"], [748, "Empiricism", "translate(-100%,-50%)"]] };
  const position = (cfg, placed, done, o) => {
    o = o || {}; const paths = [P(L(cfg.x(cfg.min), 104, cfg.x(cfg.max), 104), GREY, 2)], tags = [];
    cfg.ticks.forEach(t => { paths.push(P(L(cfg.x(t[0]), 98, cfg.x(t[0]), 110), GREY, 2)); if (t[1] !== "") tags.push(tag(cfg.x(t[0]), 126, t[1], "label", mono)); });
    cfg.caps.forEach(c => tags.push(tag(c[0], 148, c[1], "label", c[2] ? { tf: c[2] } : null)));
    placed.forEach((p, i) => {
      if (!p) return; const x = cfg.x(p[0]), y = i % 2 ? 52 : 18, ok = p[1], col = done ? (ok ? GREEN : CORAL) : ACC;
      paths.push(P(L(x, y + 14, x, 104), col, 2)); paths.push(P(C(x, 104, 5), "none", 0, { fill: col }));
      tags.push(tag(x, y, cfg.names[i], done ? (ok ? "right" : "wrong") : "node", { h: "28px", size: "13px", pad: "0 10px", r: "999px", mark: done ? (ok ? "right" : "wrong") : null }));
      if (done && !ok) { const gx = cfg.x(cfg.at[i]); paths.push(P(C(gx, 104, 8), GREEN, 1.5, { dash: "3 3" })); tags.push(tag(gx, 80, cfg.names[i] + cfg.suffix(i), "ghost")); }
    });
    if (o.ai) tags.push(tag(o.ai[0], o.ai[1], "✦ " + o.ai[2], "ai"));
    const left = cfg.names.map((n, i) => i).filter(i => !placed[i]).map(i => card(cfg.names[i]));
    return [stage(816, 160, paths, tags, { bg: "transparent" })].concat(done ? [] : [tray("Markers", left, "Every marker is placed.")]);
  };

  /* 7.13 Calculate */
  const calc = (v, unit, steps, o) => {
    o = o || {};
    const f = fld(v || "Your answer", { ph: !v, w: "220px", h: "48px", font: K.SERIF, size: "20px", unit: unit || "Units", unitPh: !unit, tone: o.tone, unitTone: o.unitTone || o.tone, mark: o.tone, ghost: o.ghost, ai: o.ai });
    return [fields([f]), note(steps ? "▾  Show your working" : "▸  Show your working")].concat(steps ? [lines(steps.map((s, i) => row(s[0], { tag: "Step " + (i + 1), rule: i < steps.length - 1, mark: s[1], ai: s[2] })), { rowH: "44px", size: "17px" })] : []);
  };
  const CAR = {
    empty: { c: calc("", "", null) }, progress: { c: calc("12", "m/s", [["v = u + at"], ["v = 0 + 3 × 4"]]) },
    correct: { c: calc("12", "m/s", [["v = u + at", "right"], ["v = 0 + 3 × 4", "right"], ["v = 12 m/s", "right"]], { tone: "right" }), text: "From rest, v = u + at = 0 + 3 × 4 = 12 m/s." },
    partial: { c: calc("12", "m/s²", [["v = u + at", "right"], ["v = 0 + 3 × 4", "right"], ["v = 12 m/s²", "wrong"]], { tone: "right", unitTone: "wrong", ghost: "12 m/s", ai: "Speed is measured in m/s" }), text: "12 is the right number. m/s² is the unit of acceleration. The question asks for a speed, which is in m/s.", mis: "Misconception: units of speed and acceleration mixed up." },
    incorrect: { c: calc("7", "m/s", [["v = u + a + t", "wrong", "First wrong step: it should be v = u + at"], ["v = 0 + 3 + 4"], ["v = 7 m/s"]], { tone: "wrong", ghost: "12 m/s" }), text: "The first step should be v = u + at. Multiply acceleration by time: 3 × 4 = 12 m/s.", mis: "Misconception: adding acceleration and time." } };

  /* 7.14 Compare */
  const MM = { a: "Mitosis", b: "Meiosis", rows: [["Number of divisions", "1", "2"], ["Daughter cells produced", "2", "4"], ["Genetically identical to parent?", "Yes", "No", 1], ["Chromosome number", "Diploid", "Haploid", 1]] };
  const NET = { a: "TCP", b: "UDP", rows: [["Connection", "Connection-oriented", "Connectionless", 1], ["Guarantees delivery?", "Yes", "No", 1], ["Relative speed", "Slower", "Faster", 1], ["Typical use", "Web pages, email", "Video calls, online gaming", 1]] };
  const cmp = (cfg, vals, done, o) => {
    o = o || {};
    return [table("1.3fr 1fr 1fr", ["", cfg.a, cfg.b], cfg.rows.map((r, i) => tr(r[0], [0, 1].map(c => {
      const v = vals[i][c], ok = v === r[1 + c];
      return v ? cell(v, done ? (ok ? "right" : "wrong") : "plain", done && !ok ? { ghost: r[1 + c], ai: o.ai && o.ai[0] === i && o.ai[1] === c ? o.ai[2] : "" } : null) : cell(r[3] ? "Select" : "Type a number", "plain", { ph: true, caret: r[3] ? "▾" : "" });
    }), i === cfg.rows.length - 1)))];
  };
  const good = cfg => cfg.rows.map(r => [r[1], r[2]]), swap = cfg => cfg.rows.map(r => [r[2], r[1]]), blank = cfg => cfg.rows.map(() => ["", ""]);
  const some = cfg => cfg.rows.map((r, i) => (i < 2 ? [r[1], r[2]] : ["", ""]));
  const edit = (cfg, i, pair) => { const v = good(cfg); v[i] = pair; return v; };

  /* 7.15 Rank & Judge */
  const rank = (order, right, done, why, hint, o) => {
    o = o || {};
    const items = order.map((t, i) => { const ok = t === right[i]; return card((i + 1) + ".  " + t, done ? (ok ? "right" : "wrong") : o.lift === i ? "lift" : "plain", done && !ok ? { ghost: right[i], ai: o.ai && o.ai[i] } : o.lift === i ? { tf: "rotate(-1deg)" } : null); });
    return [note(hint), buckets("minmax(0,1fr)", [bucket("", items, "muted")]), fields([fld(why || "One or two sentences", { label: "Why is your top choice first?", ph: !why, tone: o.tone, status: o.status, mark: o.tone })])];
  };
  const DX = ["Myocardial infarction", "Gastroesophageal reflux", "Costochondritis"], SO = ["Insertion sort", "Merge sort", "Selection sort"];
  const DXH = "Most likely at the top. Drag to reorder.", SOH = "Best at the top. Drag to reorder.";
  const WHYA = "Crushing chest pain that spreads to the left arm, with sweating, is the classic picture of a heart attack, and it is the most dangerous to miss.";
  const WHYB = "The list is nearly sorted, so insertion sort moves each item only a short way and runs in close to linear time.";

  /* 7.16 Explain */
  const explain = (text, f, rows) => [fields([fld(text, Object.assign({ area: true, h: rows ? "0px" : "150px", font: K.SERIF, size: "17px", btn: rows ? "" : "dim/mic" }, f))])].concat(rows ? [rubric(rows)] : []);
  const voice = { rec: { ph: true, dot: true, status: "0:12", btn: "err/stop", btnBorder: "1px solid #b25855", btnBg: "#f8f1ee", hint: "Recording. Press stop when you have finished." }, trans: { ph: true, spin: true, btn: "muted/mic", hint: "Your recording is being turned into text." } };
  const RA = ["The station and astronauts are in continuous free fall", "They fall at the same rate, so nothing pushes against them", "Their sideways speed keeps them in orbit rather than hitting Earth"];
  const RB = ["Defines opportunity cost as the value of the next best alternative given up", "Names a specific forgone alternative, such as full-time wages", "Links it to the decision to attend university"];
  const rub = (pts, marks) => pts.map((t, i) => rr(t, marks[i] ? "right" : "wrong"));
  const ISS = "The station and the astronauts are both in free fall around Earth. They fall at the same rate, so the floor never pushes up on them, and their sideways speed keeps them missing the planet.";
  const ORBIT = {
    empty: { c: explain("Type your explanation, or use the microphone", { ph: true }) },
    progress: { c: explain("The station and the astronauts are both falling around Earth, so", {}) },
    correct: { c: explain(ISS, { tone: "right" }, rub(RA, [1, 1, 1])), text: "Weightlessness is the feeling of nothing pushing back on you. In orbit, the station and everyone in it fall together, and their sideways speed means they keep missing Earth." },
    partial: { c: explain("They are falling the whole time, and everything inside the station falls together, so nothing pushes on them.", { tone: "part" }, rub(RA, [1, 1, 0])), text: "You explained free fall and why nothing pushes on the astronauts. Add why they do not hit Earth: their sideways speed carries them around it.", mis: "Misconception: orbit explained without sideways motion." },
    incorrect: { c: explain("There is almost no gravity that far from Earth, so they float.", { tone: "wrong", ai: "Gravity there is still about 90% as strong" }, rub(RA, [0, 0, 0])), text: "Gravity at the ISS is about 90% of its surface value. Astronauts feel weightless because they and the station are falling together, not because gravity is missing.", mis: "Misconception: there is no gravity in orbit." } };

  /* 7.17 Dialogue */
  const talk = (cfg, mine, done, o) => {
    o = o || {}; const who = { role: cfg.role, icon: cfg.icon }, list = [msg("ai", cfg.open, who)];
    if (mine[0]) list.push(msg("me", mine[0], o.ai ? { ai: o.ai } : null));
    if (mine[0]) list.push(msg("ai", o.follow || cfg.follow, who));
    if (mine[1]) list.push(msg("me", mine[1]));
    const out = [chat(list)];
    if (done) return out.concat([rubric(rub(cfg.rubric, o.marks))]);
    out.push(fields([fld(cfg.ph, { ph: true, btn: "dim/mic", send: "off", hint: mine.length + " of 4 messages sent" })]));
    if (mine.length >= 2) out.push(action("Finish conversation", "You can send 2 more messages, or finish now."));
    return out;
  };
  const FALL = { role: "Confused Classmate", icon: "social", ph: "Reply to your classmate", open: "Heavier objects fall faster, right? A bowling ball obviously beats a tennis ball.", follow: "But the bowling ball is pulled harder. Doesn't a bigger force mean it falls faster?",
    rubric: ["States that all objects fall with the same acceleration without air resistance", "Explains that a larger force is offset by a larger mass", "Corrects the classmate's claim directly"] };
  const F1 = "Not without air resistance. Gravity gives every object the same acceleration, about 9.8 m/s².", F2 = "The force is bigger, but so is the mass it has to move. The two cancel, so the acceleration is the same.";
  const WW2 = { role: "Strict Examiner", icon: "study", ph: "Reply to the examiner", open: "You said the Treaty of Versailles caused WWII. Defend that in two sentences, then tell me one other cause.", follow: "Which of those two causes mattered more, and why?",
    rubric: ["Defends the Versailles claim in two sentences", "Gives one other cause", "Answers the follow-up with a reasoned judgment"] };
  const W1 = "The treaty imposed heavy reparations and territorial losses on Germany, which fed economic crisis and resentment. Hitler used that resentment to win support for overturning the settlement. Another cause was the failure of appeasement in the 1930s.";
  const W2 = "The treaty mattered more, because it created the grievances that appeasement later failed to contain.";

  /* 7.18 Exam Twin wrapper */
  const AMBER = { timerBorder: "#b4562c", timerBg: "#f7e6d8" }, PAPER = "1px solid rgba(42,39,31,0.28)";
  const twin = (states, tagText) => {
    const fr = (timer, x, green) => Object.assign({ isExam: true, examTag: tagText, hasTimer: true, timer, cardBg: "#ffffff", cardRadius: "4px", cardBorder: green ? "1px solid #3a7d4e" : PAPER, cardPad: "36px 40px", cardShadow: "0 6px 0 #e3ddd0", promptFont: K.SERIF, promptWeight: 400 }, green ? null : { cardBorder: PAPER }, x);
    const T = { empty: "12:00", progress: "8:46", correct: "6:12", partial: "5:40", incorrect: "7:05" }, out = {};
    ["empty", "progress", "correct", "partial", "incorrect"].forEach(k => { out[k] = Object.assign({}, states[k], { frame: fr(T[k], null, k === "correct") }); });
    out.warn = Object.assign({}, states.progress, { frame: fr("1:00", AMBER) });
    out.timeup = Object.assign({}, states.partial, { as: "partial", c: [banner("time", "Time's up.", "Your answer was submitted.")].concat(states.partial.c), frame: fr("0:00", AMBER) });
    return out;
  };

  return [
    { num: "7.10", name: "Highlight", ex: [
      { key: "A", meta: M("ENGL 220", "Shakespeare's Sonnets", "Analyze", 3, "#b83060"), prompt: "Highlight the line(s) where the speaker claims the poem itself makes the beloved immortal.", exam: "Close reading of a sonnet's final couplet is a standard essay prompt in ENGL 220.", states: {
        empty: { c: poem([]) }, progress: { c: poem([4]) },
        correct: { c: poem([4, 5], true), text: "The final couplet makes the claim directly: as long as people are alive to read \"this\", the poem, it gives life to the beloved." },
        partial: { c: poem([5], true), text: "\"So long lives this\" is half of the claim. The line before it sets the condition: as long as anyone is alive to read.", mis: "Misconception: the couplet read as a single line." },
        incorrect: { c: poem([0], true, { ai: "This line is about beauty, not the poem" }), text: "That line says the beloved's beauty will not fade. The claim that the poem is what preserves it comes in the last two lines.", mis: "Misconception: the promise of immortality confused with its cause." } } },
      { key: "B", meta: M("STAT 200", "Outliers", "Analyze", 3, "#b83060"), prompt: "Highlight the outlier.", exam: "Spotting and justifying outliers is part of every STAT 200 lab report.", states: {
        empty: { c: outlier([]) }, progress: { c: outlier([3]) },
        correct: { c: outlier([3], true), wager: "fairly", text: "Five of the six values sit between 4.0 and 4.3. 9.8 is more than twice the others, so it is the outlier." },
        partial: { c: outlier([3, 2], true, { ai: "4.0 is close to the others" }), text: "9.8 is the outlier. 4.0 is the lowest of the rest, but it is only 0.1 below the next value, so it belongs with the group.", mis: "Misconception: the smallest value is always an outlier." },
        incorrect: { c: outlier([2], true, { ai: "4.0 is close to the others" }), wager: "certain", text: "4.0 is within 0.3 of four other values. 9.8 is the one that stands apart.", mis: "Misconception: the smallest value is always an outlier." } } }] },
    { num: "7.11", name: "Build", ex: [
      { key: "A", meta: M("MATH 200", "Intro to Proofs", "Create", 3, "#2868b0"), prompt: "Prove that the sum of two even numbers is even.", exam: "A short direct proof like this one opens every MATH 200 exam.", states: {
        empty: { c: build(PROOF, []) }, progress: { c: build(PROOF, [PR[0], PR[1]], false, { lift: PR[2] }) },
        correct: { c: build(PROOF, PR, true), text: "Writing a and b as 2m and 2n lets you factor out a 2. Since m + n is an integer, a + b is twice an integer, which is the definition of even." },
        partial: { c: build(PROOF, [PR[0], PR[1], PR[3], PR[2], PR[4]], true, { ai: { 2: "Factor before you use m + n" } }), text: "Every step you used belongs in the proof. Factor first: a + b = 2(m + n) has to come before you say what m + n is.", mis: "Misconception: a justification placed before the step it supports." },
        incorrect: { c: build(PROOF, ["Assume a + b is odd", "a + b = 2mn", PR[4], PR[2], PR[3]], true, { ai: { 0: "This starts a proof by contradiction", 1: "Adding is not multiplying" } }), text: "A direct proof starts from the definition of even: a = 2m and b = 2n. Adding them gives 2m + 2n, not 2mn.", mis: "Misconception: sum and product of even numbers confused." } } },
      { key: "B", meta: M("SPAN 101", "Basic Sentences", "Create", 3, "#c06020"), prompt: "Translate: I am going to the library.", exam: "Translating short sentences is Section 1 of every SPAN 101 quiz.", states: {
        empty: { c: build(SPAN, []) }, progress: { c: build(SPAN, ["Voy", "a"], false, { lift: "la" }) },
        correct: { c: build(SPAN, SPAN.right, true), wager: "fairly", text: "\"Voy a la biblioteca\" uses ir (voy) for going. Biblioteca is feminine, so it takes la." },
        partial: { c: build(SPAN, ["Voy", "a", "el", "biblioteca"], true, { ai: { 2: "Biblioteca is feminine" } }), text: "The verb and word order are right. Biblioteca is feminine, so the article is la, not el.", mis: "Misconception: el used for every noun." },
        incorrect: { c: build(SPAN, ["Soy", "el", "biblioteca", "a"], true, { ai: { 0: "Soy is from ser, to be" } }), wager: "certain", text: "\"Soy\" is from ser (to be). Going somewhere uses ir, so the sentence starts with \"Voy a\".", mis: "Misconception: ser used for movement." } } }] },
    { num: "7.12", name: "Position", ex: [
      { key: "A", meta: M("CHEM 101", "Acids and Bases", "Analyze", 2, "#207878"), prompt: "Place each substance on the pH scale.", exam: "Placing common substances on the pH scale was worth 4 marks on your CHEM 101 midterm.", states: {
        empty: { c: position(PH, [null, null, null, null]) }, progress: { c: position(PH, [[2, 1], [7, 1], null, null]) },
        correct: { c: position(PH, [[2.3, 1], [7, 1], [8.8, 1], [12.6, 1]], true), text: "Lemon juice is strongly acidic, pure water is neutral at 7, baking soda solution is a weak base near 9, and bleach is a strong base near 13." },
        partial: { c: position(PH, [[2, 1], [7, 1], [5, 0], [13, 1]], true, { ai: [430, 16, "Baking soda is a weak base"] }), text: "Three of four are right. Baking soda solution is a weak base, so it sits just above 7, at about 9.", mis: "Misconception: baking soda is acidic." },
        incorrect: { c: position(PH, [[11, 0], [7, 1], [4, 0], [2, 0]], true, { ai: [408, 16, "Acids sit below 7, bases above"] }), text: "The scale is flipped. Acids like lemon juice sit below 7 and bases like bleach sit above it.", mis: "Misconception: a high pH means acidic." } } },
      { key: "B", meta: M("PHIL 220", "Rationalism and Empiricism", "Analyze", 2, "#7030a8"), prompt: "Place each philosopher on the spectrum from Rationalism to Empiricism.", exam: "Your PHIL 220 final asks you to place these four thinkers and justify each position.", states: {
        empty: { c: position(SPEC, [null, null, null, null]) }, progress: { c: position(SPEC, [[10, 1], null, null, [90, 1]]) },
        correct: { c: position(SPEC, [[8, 1], [50, 1], [78, 1], [92, 1]], true), wager: "fairly", text: "Descartes grounds knowledge in reason. Locke and Hume ground it in experience, with Hume the most thoroughgoing. Kant combines the two." },
        partial: { c: position(SPEC, [[8, 1], [50, 1], [92, 0], [78, 0]], true, { ai: [408, 16, "Hume goes further than Locke"] }), text: "Descartes and Kant are placed well. Hume takes empiricism further than Locke, so he belongs at the far end.", mis: "Misconception: Locke as the most radical empiricist." },
        incorrect: { c: position(SPEC, [[92, 0], [75, 0], [15, 0], [6, 0]], true, { ai: [408, 16, "Descartes trusted reason over the senses"] }), wager: "certain", text: "Descartes is the rationalist here: he trusts reason over the senses. Locke and Hume are the empiricists.", mis: "Misconception: rationalism and empiricism reversed." } } }] },
    { num: "7.13", name: "Calculate", ex: [
      { key: "A", meta: M("PHYS 111", "Kinematics", "Apply", 4, "#c06020"), prompt: "A car accelerates from rest at 3 m/s² for 4 s. What is its final speed?", exam: "One-step kinematics questions like this open every PHYS 111 exam.", states: CAR },
      { key: "B", meta: M("FIN 201", "Compound Interest", "Apply", 4, "#a88020"), prompt: "$1,000 is invested at 5% interest compounded annually. What is it worth after 2 years?", exam: "Compound interest over two or three periods is a standard FIN 201 exam question.", states: {
        empty: { c: calc("", "", null) }, progress: { c: calc("1102.50", "$", [["A = P(1 + r)ⁿ"], ["A = 1000 × 1.05²"]]) },
        correct: { c: calc("1102.50", "$", [["A = P(1 + r)ⁿ", "right"], ["A = 1000 × 1.05²", "right"], ["A = 1000 × 1.1025 = 1102.50", "right"]], { tone: "right" }), wager: "fairly", text: "With annual compounding, A = 1000 × 1.05² = $1,102.50. The second year earns interest on the first year's interest." },
        partial: { c: calc("1102.50", "$", [["A = P(1 + r)ⁿ", "right"], ["A = 1000 × 1.05 × 2", "wrong", "Compounding multiplies by 1.05 twice"], ["A = 1102.50"]], { tone: "right" }), text: "Your final value is right, but step 2 is not. Compounding multiplies by 1.05 once per year, so it is 1.05², not 1.05 × 2.", mis: "Misconception: compounding written as rate times years." },
        incorrect: { c: calc("1100", "$", [["A = P + P × r × n", "wrong", "First wrong step: this is simple interest"], ["A = 1000 + 1000 × 0.05 × 2"], ["A = 1100"]], { tone: "wrong", ghost: "$1,102.50" }), wager: "certain", text: "$1,100 is simple interest. With compounding, year two earns interest on $1,050, which adds $2.50.", mis: "Misconception: simple interest used for compound growth." } } }] },
    { num: "7.14", name: "Compare", ex: [
      { key: "A", meta: M("BIO 201", "Cell Division", "Analyze", 3, "#3e8030", { concept: "Meiosis", id: "meiosis", tier: "struggling", mastery: 0.28 }), prompt: "Compare mitosis and meiosis.", exam: "A mitosis and meiosis comparison table was worth 8 marks on your Fall 2025 midterm.", states: {
        empty: { c: cmp(MM, blank(MM)) }, progress: { c: cmp(MM, some(MM)) },
        correct: { c: cmp(MM, good(MM), true), text: "Mitosis divides once and makes two identical diploid cells. Meiosis divides twice and makes four haploid cells that differ from the parent." },
        partial: { c: cmp(MM, edit(MM, 1, ["2", "2"]), true, { ai: [1, 1, "Two divisions make four cells"] }), text: "Seven of eight are right. Meiosis has two divisions, so one cell becomes four, not two.", mis: "Misconception: meiosis produces two cells." },
        incorrect: { c: cmp(MM, swap(MM), true, { ai: [0, 0, "These two columns are swapped"] }), text: "The two columns are reversed. Mitosis is the single division that copies a cell. Meiosis is the double division that makes gametes.", mis: "Misconception: mitosis and meiosis swapped." } } },
      { key: "B", meta: M("CS 340", "Networking Protocols", "Analyze", 3, "#207878"), prompt: "Compare TCP and UDP.", exam: "Your CS 340 midterm asks for this comparison in a short table.", states: {
        empty: { c: cmp(NET, blank(NET)) }, progress: { c: cmp(NET, some(NET)) },
        correct: { c: cmp(NET, good(NET), true), wager: "fairly", text: "TCP sets up a connection and confirms delivery, which costs time. UDP sends without either, so it is faster and suits live audio, video and games." },
        partial: { c: cmp(NET, edit(NET, 2, ["Faster", "Slower"]), true, { ai: [2, 0, "Delivery guarantees cost time"] }), text: "Six of eight are right. TCP's delivery guarantees add overhead, so TCP is the slower of the two.", mis: "Misconception: reliable means fast." },
        incorrect: { c: cmp(NET, swap(NET), true, { ai: [0, 0, "These two columns are swapped"] }), wager: "certain", text: "The columns are reversed. TCP is the connection-oriented, reliable protocol. UDP is the connectionless, faster one.", mis: "Misconception: TCP and UDP swapped." } } }] },
    { num: "7.15", name: "Rank & Judge", ex: [
      { key: "A", meta: M("MED 400", "Chest Pain", "Evaluate", 4, "#c03535"), prompt: "A 58-year-old has crushing chest pain radiating to the left arm and is sweating. Rank the diagnoses from most to least likely.", exam: "Ranking a differential diagnosis with a justification is the format of your MED 400 case questions.", states: {
        empty: { c: rank([DX[1], DX[2], DX[0]], DX, false, "", DXH) }, progress: { c: rank([DX[0], DX[1], DX[2]], DX, false, "Crushing pain that spreads to the left arm", DXH, { lift: 0 }) },
        correct: { c: rank(DX, DX, true, WHYA, DXH, { tone: "right", status: "Reasoning accepted" }), text: "Crushing chest pain radiating to the left arm with sweating is a heart attack until proven otherwise. Reflux can mimic it. Costochondritis is tender to the touch and rarely causes sweating." },
        partial: { c: rank([DX[0], DX[2], DX[1]], DX, true, WHYA, DXH, { tone: "right", status: "Reasoning accepted", ai: { 1: "Reflux can mimic cardiac pain" } }), text: "Myocardial infarction is rightly first. Reflux is more likely than costochondritis here, because reflux can cause chest pain like this while costochondritis pain is sharp and tender to touch.", mis: "Misconception: chest wall pain ranked above reflux." },
        incorrect: { c: rank([DX[1], DX[0], DX[2]], DX, true, "Chest pain is usually reflux.", DXH, { tone: "wrong", status: "Reasoning doesn't hold", ai: { 0: "Radiating pain and sweating point to the heart" } }), text: "Radiating pain with sweating points to the heart first. Reflux is a diagnosis to consider only after a heart attack is ruled out.", mis: "Misconception: the most common cause ranked above the most dangerous." } } },
      { key: "B", meta: M("CS 210", "Sorting Algorithms", "Evaluate", 4, "#207878"), prompt: "Rank these sorting algorithms for a nearly sorted list of 10,000 items, best first.", exam: "Choosing an algorithm for a given input shape is a short-answer question on CS 210 exams.", states: {
        empty: { c: rank([SO[1], SO[2], SO[0]], SO, false, "", SOH) }, progress: { c: rank([SO[0], SO[1], SO[2]], SO, false, "The list is nearly sorted, so", SOH, { lift: 0 }) },
        correct: { c: rank(SO, SO, true, WHYB, SOH, { tone: "right", status: "Reasoning accepted" }), wager: "fairly", text: "Insertion sort runs in close to linear time on nearly sorted input. Merge sort stays at n log n. Selection sort always makes about n²/2 comparisons." },
        partial: { c: rank([SO[0], SO[2], SO[1]], SO, true, WHYB, SOH, { tone: "right", status: "Reasoning accepted", ai: { 1: "Selection sort gains nothing from order" } }), text: "Insertion sort is rightly first. Merge sort's n log n beats selection sort's n², which gains nothing from the input being nearly sorted.", mis: "Misconception: selection sort benefits from sorted input." },
        incorrect: { c: rank([SO[1], SO[0], SO[2]], SO, true, "Merge sort is always O(n log n).", SOH, { tone: "wrong", status: "Reasoning doesn't hold", ai: { 0: "Nearly sorted input favors insertion sort" } }), wager: "certain", text: "On nearly sorted input, insertion sort does very little work per item, so it beats merge sort's n log n.", mis: "Misconception: the best worst-case algorithm is always best." } } }] },
    { num: "7.16", name: "Explain", ex: [
      { key: "A", meta: M("PHYS 111", "Orbits", "Understand", 5, "#c06020"), prompt: "Astronauts on the ISS feel weightless, yet gravity there is about 90% as strong as on Earth's surface. Explain why.", exam: "\"Explain why\" questions on orbits are worth 5 marks on your PHYS 111 final.", states: Object.assign({}, ORBIT, {
        voice1: { c: explain("Listening…", voice.rec) }, voice2: { c: explain("Transcribing…", voice.trans) },
        voice3: { c: explain(ISS, { hint: "Transcript ready. You can edit it before you submit." }) } }) },
      { key: "B", meta: M("ECON 101", "Opportunity Cost", "Understand", 5, "#a88020"), prompt: "Explain opportunity cost using the decision to attend university.", exam: "Defining opportunity cost with an example is a guaranteed short answer on ECON 101 exams.", states: {
        empty: { c: explain("Type your explanation, or use the microphone", { ph: true }) }, progress: { c: explain("Opportunity cost is the value of the next best alternative", {}) },
        correct: { c: explain("Opportunity cost is the value of the next best alternative you give up. If I go to university, I give up about four years of full-time wages, so those wages are part of what my degree costs.", { tone: "right" }, rub(RB, [1, 1, 1])), wager: "fairly", text: "You defined opportunity cost, named forgone wages as the alternative, and tied it to the decision. Tuition is a separate, direct cost." },
        partial: { c: explain("Opportunity cost is what you give up when you choose something, so choosing university has a cost beyond tuition.", { tone: "part" }, rub(RB, [1, 0, 1])), text: "Your definition is right and you link it to university. Name the alternative you give up, such as the wages from working full time.", mis: "Misconception: opportunity cost left abstract." },
        incorrect: { c: explain("Opportunity cost is the tuition and fees you pay for university.", { tone: "wrong", ai: "Tuition is a direct cost" }, rub(RB, [0, 0, 0])), wager: "certain", text: "Tuition is a direct cost. Opportunity cost is the value of what you could have done instead, such as earning full-time wages.", mis: "Misconception: opportunity cost means money paid." } } }] },
    { num: "7.17", name: "Dialogue", ex: [
      { key: "A", meta: M("PHYS 111", "Free Fall", "Evaluate", 3, "#c06020"), prompt: "Talk it through with your classmate and correct the misconception.", exam: "Your PHYS 111 final includes a \"correct this statement\" question on free fall.", states: {
        empty: { c: talk(FALL, []) }, progress: { c: talk(FALL, [F1, F2]) },
        correct: { c: talk(FALL, [F1, F2], true, { marks: [1, 1, 1] }), text: "You corrected the claim and gave the reason: a heavier object feels more force but also has more mass, so the acceleration is the same." },
        partial: { c: talk(FALL, [F1, "It just does. Galileo showed it."], true, { marks: [1, 0, 1] }), text: "You stated the right rule. When your classmate pushed back, the answer needed the reason: more force is balanced by more mass.", mis: "Misconception: the rule stated without the mechanism." },
        incorrect: { c: talk(FALL, ["Yes, heavier things fall faster because gravity pulls harder on them.", "So the bowling ball lands first."], true, { marks: [0, 0, 0], ai: "This agrees with the misconception", follow: "So it lands first every time, even with no air?" }), text: "Without air resistance, every object falls with the same acceleration. A heavier object is pulled harder, but it is also harder to accelerate.", mis: "Misconception: heavier objects fall faster." } } },
      { key: "B", meta: M("HIST 240", "Causes of WWII", "Evaluate", 3, "#7a4220"), prompt: "Answer the examiner.", exam: "\"Defend, then extend\" questions mirror the essay prompts on your HIST 240 final.", states: {
        empty: { c: talk(WW2, []) }, progress: { c: talk(WW2, [W1, W2]) },
        correct: { c: talk(WW2, [W1, W2], true, { marks: [1, 1, 1] }), wager: "fairly", text: "You defended the claim in two sentences, named appeasement as a second cause, and gave a reasoned answer to the follow-up." },
        partial: { c: talk(WW2, [W1, "Both mattered."], true, { marks: [1, 1, 0] }), text: "Your defense and second cause were clear. The follow-up asked which mattered more and why, and \"both\" does not answer it.", mis: "Misconception: avoiding a judgment when asked to weigh causes." },
        incorrect: { c: talk(WW2, ["The treaty ended WWI, so it could not have caused another war.", "I'm not sure."], true, { marks: [0, 0, 0], ai: "This does not defend the claim" }), wager: "certain", text: "The question asked you to defend the claim, not reject it. A defense links the treaty's reparations and territorial terms to German resentment in the 1930s.", mis: "Misconception: the question's instruction not followed." } } }] },
    { num: "7.18", name: "Exam Twin", ex: [
      { key: "A", meta: M("PHYS 111", "Kinematics", "Apply", 5, "#c06020"), prompt: "A car accelerates from rest at 3 m/s² for 4 s. What is its final speed?", exam: "One-step kinematics questions like this open every PHYS 111 exam.", states: twin(CAR, "Q3 · 8 marks") },
      { key: "B", meta: M("PHYS 111", "Orbits", "Understand", 5, "#c06020"), prompt: "Astronauts on the ISS feel weightless, yet gravity there is about 90% as strong as on Earth's surface. Explain why.", exam: "\"Explain why\" questions on orbits are worth 5 marks on your PHYS 111 final.", states: twin(ORBIT, "Q3 · 8 marks") }] },
  ];
};
