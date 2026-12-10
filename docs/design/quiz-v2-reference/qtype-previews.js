// Looping mini previews of each question interaction, used by Quiz Setup's question-type picker.
(function () {
  const DUR = 3.8;
  const TONE = {
    sel: ["#f2f6ee", "#597536", "#445D22"], right: ["#ebf1ea", "#3a7d4e", "#2f4016"], wrong: ["#f8f1ee", "#b25855", "#8a3f3c"],
    rec: ["#b25855", "#8a3f3c", "#ffffff"], flaw: ["#f5d8d3", "#b25855", "#8a3f3c"], lift: ["#fdfcf9", "#597536", "#1a1814"],
  };
  const box = (x, y, w, h, o) => Object.assign({ k: "box", x, y, w, h }, o || {});
  const zone = (x, y, w, h, o) => Object.assign({ k: "zone", x, y, w, h }, o || {});
  const dot = (x, y, s, o) => Object.assign({ k: "dot", x, y, w: s, h: s }, o || {});
  const txt = (x, y, text, o) => Object.assign({ k: "text", x, y, w: 0, h: 14, text }, o || {});
  const path = (d, o) => Object.assign({ k: "path", d }, o || {});
  const C = (pts) => pts; // cursor [pct, x, y, click]

  // Layout grid: card 296×170, 16px side margins, prompt at y12, content from y34, content ends by y156.
  const CW = { w: 84, align: "center" }, MUTED = "#6f6857";
  const SPEC = {
    mc: { els: [txt(16, 12, "What holds sister chromatids together?"), box(16, 34, 264, 34, { text: "Spindle fibers" }), box(16, 76, 264, 34, { text: "Cohesin proteins", act: [38, 95, "right"] }), box(16, 118, 264, 34, { text: "Centrioles" })],
      cur: C([[0, 262, 162], [28, 150, 93], [38, 150, 93, 1], [92, 150, 93], [100, 262, 162]]), cap: "Pick one answer. Works for concepts or calculations." },
    tf: { els: [txt(16, 12, "True or false?", { color: MUTED }), box(16, 34, 264, 52, { text: "Crossing over happens in prophase II.", center: 1, plain: 1 }),
      box(16, 96, 126, 56, { text: "True", center: 1 }), box(154, 96, 126, 56, { text: "False", center: 1, act: [40, 95, "right"] })],
      cur: C([[0, 262, 162], [30, 217, 124], [40, 217, 124, 1], [92, 217, 124], [100, 262, 162]]), cap: "Decide if the statement is true. Works for concepts or calculations." },
    fill: { els: [txt(16, 12, "Fill the gaps.", { color: MUTED }),
      txt(16, 44, "Homologs pair in"), zone(103, 37, 60, 28, { act: [14, 95, "sel"] }), txt(103, 44, "prophase", { w: 60, align: "center", grow: [20, 36] }), txt(169, 44, "I, and"),
      txt(16, 82, "crossing over swaps"), zone(115, 75, 44, 28, { act: [50, 95, "sel"] }), txt(115, 82, "DNA", { w: 44, align: "center", grow: [56, 66] }), txt(165, 82, "between"),
      txt(16, 120, "the paired chromosomes.")],
      cur: C([[0, 262, 162], [8, 133, 51], [14, 133, 51, 1], [40, 133, 51], [44, 137, 89], [50, 137, 89, 1], [92, 137, 89], [100, 262, 162]]), cap: "Type the missing words in the sentence." },
    short: { els: [txt(16, 12, "What is a sister chromatid?"), txt(16, 28, "Answer in one sentence.", { color: MUTED }), box(16, 48, 264, 104, { act: [14, 95, "sel"] }),
      txt(28, 60, "One of two identical copies of a", { grow: [22, 50] }), txt(28, 78, "chromosome, joined at the centromere.", { grow: [50, 80] })],
      cur: C([[0, 262, 162], [8, 150, 100], [14, 150, 100, 1], [92, 150, 100], [100, 262, 162]]), cap: "Answer in a sentence." },
    explain: { els: [txt(16, 12, "Why are siblings genetically different?"), box(16, 34, 264, 84), dot(16, 126, 26, { act: [14, 54, "rec"], text: "" }), path("M29 134 V140 M26 138.5 A3 3 0 0 0 32 138.5 M29 141.5 V144", { stroke: "#3f3b31", width: 1.5 }), txt(52, 132, "Recording 0:06", { show: [16, 54], color: "#8a3f3c" }),
      txt(28, 46, "Crossing over swaps DNA between", { grow: [58, 70] }), txt(28, 64, "homologs, so every egg and sperm", { grow: [70, 82] }), txt(28, 82, "gets a different mix of genes.", { grow: [82, 92] })],
      cur: C([[0, 262, 162], [8, 29, 139], [13, 29, 139, 1], [48, 29, 139], [54, 29, 139, 1], [92, 29, 139], [100, 262, 162]]), cap: "Type it, or tap the mic and say it out loud." },
    connect: { els: [txt(16, 12, "Match each stage to what happens."), box(16, 34, 100, 34, { text: "Prophase I" }), box(16, 76, 100, 34, { text: "Metaphase I" }), box(16, 118, 100, 34, { text: "Anaphase I" }),
      box(180, 34, 100, 34, { text: "Separate" }), box(180, 76, 100, 34, { text: "Cross over" }), box(180, 118, 100, 34, { text: "Line up" }),
      path("M116 51 C148 51 148 93 180 93", { draw: [28, 36], stroke: "#688443" }), path("M116 93 C148 93 148 135 180 135", { draw: [52, 60], stroke: "#3e6f8a" }), path("M116 135 C148 135 148 51 180 51", { draw: [76, 84], stroke: "#c89b5e" })],
      cur: C([[0, 150, 162], [14, 66, 51], [18, 66, 51, 1], [26, 230, 93], [30, 230, 93, 1], [40, 66, 93], [44, 66, 93, 1], [50, 230, 135], [54, 230, 135, 1], [64, 66, 135], [68, 66, 135, 1], [74, 230, 51], [78, 230, 51, 1], [94, 230, 51], [100, 150, 162]]), cap: "Click an item, then its match." },
    compare: { els: [txt(104, 12, "Mitosis", { w: 84, align: "center", color: MUTED }), txt(196, 12, "Meiosis", { w: 84, align: "center", color: MUTED }),
      txt(16, 44, "Divisions"), txt(16, 86, "Cells made"), txt(16, 128, "Chromosomes"),
      box(104, 34, 84, 34, { act: [14, 100, "sel"] }), box(196, 34, 84, 34, { act: [26, 100, "sel"] }), box(104, 76, 84, 34, { act: [40, 100, "sel"] }), box(196, 76, 84, 34, { act: [52, 100, "sel"] }), box(104, 118, 84, 34, { act: [66, 100, "sel"] }), box(196, 118, 84, 34, { act: [78, 100, "sel"] }),
      txt(104, 44, "1", Object.assign({ show: [14, 100] }, CW)), txt(196, 44, "2", Object.assign({ show: [26, 100] }, CW)), txt(104, 86, "2", Object.assign({ show: [40, 100] }, CW)), txt(196, 86, "4", Object.assign({ show: [52, 100] }, CW)), txt(104, 128, "Same", Object.assign({ show: [66, 100] }, CW)), txt(196, 128, "Half", Object.assign({ show: [78, 100] }, CW))],
      cur: C([[0, 262, 162], [10, 146, 51], [14, 146, 51, 1], [22, 238, 51], [26, 238, 51, 1], [36, 146, 93], [40, 146, 93, 1], [48, 238, 93], [52, 238, 93, 1], [62, 146, 135], [66, 146, 135, 1], [74, 238, 135], [78, 238, 135, 1], [92, 238, 135], [100, 262, 162]]), cap: "Fill each cell of the table." },
    flaw: { els: [txt(16, 12, "Find the wrong step, then fix it."), box(16, 34, 264, 26), box(16, 66, 264, 26, { act: [30, 95, "flaw"] }), box(16, 98, 264, 26),
      txt(28, 40, "1", { color: MUTED }), txt(44, 40, "DNA is copied in S phase."), txt(28, 72, "2", { color: MUTED }), txt(44, 72, "Meiosis I splits sister chromatids."), txt(28, 104, "3", { color: MUTED }), txt(44, 104, "Meiosis II splits sister chromatids."),
      box(16, 130, 264, 26, { show: [38, 95], act: [38, 95, "sel"] }), txt(28, 136, "Meiosis I splits homologs, not sisters.", { grow: [46, 80] })],
      cur: C([[0, 262, 162], [20, 150, 79], [28, 150, 79, 1], [92, 150, 79], [100, 262, 162]]), cap: "Click the wrong line, then type a fix." },
    dialogue: { els: [dot(16, 14, 24, { bg: "#dfe9ef", border: 0 }), box(48, 12, 180, 28, { text: "Why can't mitosis make sex cells?", bg: "#eef4f7", border: 0, plain: 1, show: [4, 100] }),
      box(119, 50, 161, 28, { text: "They'd have 46 chromosomes.", bg: "#445D22", color: "#fff", border: 0, plain: 1, show: [30, 100] }),
      dot(16, 90, 24, { bg: "#dfe9ef", border: 0, show: [46, 100] }), box(48, 88, 46, 28, { text: "• • •", center: 1, bg: "#eef4f7", border: 0, plain: 1, show: [46, 62] }), box(48, 88, 190, 28, { text: "So what goes wrong at fertilization?", bg: "#eef4f7", border: 0, plain: 1, show: [62, 100] }),
      box(16, 128, 264, 28, { plain: 1, act: [10, 96, "sel"] }), txt(28, 135, "Type a reply…", { color: MUTED, vis: [[0, 12], [28, 70]] }),
      txt(28, 135, "They'd have 46 chromosomes.", { grow: [12, 24], vis: [[12, 28]] }), txt(28, 135, "The zygote ends up with 92.", { grow: [72, 88], vis: [[72, 97]] }),
      box(250, 131, 26, 22, { text: "↑", center: 1, bg: "#445D22", color: "#fff", border: 0, plainNoShadow: 1 })],
      cur: C([[0, 262, 162], [8, 150, 142], [10, 150, 142, 1], [24, 263, 146], [27, 263, 146, 1], [40, 262, 162], [66, 150, 142], [70, 150, 142, 1], [92, 230, 162], [100, 262, 162]]), cap: "Chat with a classmate who's confused." },
    rank: { els: [txt(16, 12, "Rank by how much variation each creates."), txt(16, 41, "1", { w: 14, align: "center", color: MUTED }), txt(16, 75, "2", { w: 14, align: "center", color: MUTED }), txt(16, 109, "3", { w: 14, align: "center", color: MUTED }),
      box(36, 34, 244, 28, { text: "Mutation", move: [[0, 0, 0], [40, 0, 0], [55, 0, 34], [100, 0, 34]] }), box(36, 68, 244, 28, { text: "Independent assortment", move: [[0, 0, 0], [40, 0, 0], [55, 0, 34], [100, 0, 34]] }),
      box(36, 102, 244, 28, { text: "Crossing over", move: [[0, 0, 0], [28, 0, 0], [55, 0, -68], [100, 0, -68]], act: [28, 58, "lift"] }), txt(16, 142, "Why first? It mixes genes within a chromosome.", { grow: [62, 90], color: "#3f3b31" })],
      cur: C([[0, 262, 162], [20, 158, 116], [28, 158, 116, 1], [55, 158, 48], [100, 158, 48]]), cap: "Drag to put the best choice first, then say why." },
    label: { els: [txt(16, 12, "Label the chromosome."), zone(16, 34, 150, 92), path("M68 46 L114 114 M114 46 L68 114", { stroke: "#a1bc83", width: 12 }), dot(85, 74, 12, { bg: "#688443", border: 0 }),
      path("M120 48 H180 M98 80 H180", { stroke: MUTED, width: 1.5, dash: 1 }), zone(180, 34, 100, 28), zone(180, 66, 100, 28),
      box(16, 130, 100, 26, { text: "Centromere", center: 1, move: [[0, 0, 0], [20, 0, 0], [40, 164, -63], [100, 164, -63]] }), box(124, 130, 100, 26, { text: "Chromatid", center: 1, move: [[0, 0, 0], [55, 0, 0], [75, 56, -95], [100, 56, -95]] })],
      cur: C([[0, 262, 162], [14, 66, 143], [20, 66, 143, 1], [40, 230, 80], [48, 174, 143], [55, 174, 143, 1], [75, 230, 48], [100, 230, 48]]), cap: "Drag labels onto the diagram." },
    sequence: { els: [txt(16, 12, "Order the stages of mitosis."), txt(16, 43, "1", { w: 14, align: "center", color: MUTED }), txt(16, 81, "2", { w: 14, align: "center", color: MUTED }), txt(16, 119, "3", { w: 14, align: "center", color: MUTED }),
      zone(36, 34, 244, 32), zone(36, 72, 244, 32), zone(36, 110, 244, 32),
      box(36, 110, 244, 32, { text: "Prophase", move: [[0, 0, 0], [22, 0, 0], [48, 0, -76], [100, 0, -76]], act: [60, 95, "right"] }),
      box(36, 34, 244, 32, { text: "Metaphase", move: [[0, 0, 0], [32, 0, 0], [48, 0, 38], [100, 0, 38]], act: [60, 95, "right"] }),
      box(36, 72, 244, 32, { text: "Anaphase", move: [[0, 0, 0], [32, 0, 0], [48, 0, 38], [100, 0, 38]], act: [60, 95, "right"] })],
      cur: C([[0, 262, 162], [16, 158, 126], [22, 158, 126, 1], [48, 158, 50], [100, 158, 50]]), cap: "Drag the cards into the right order." },
    sketch: { els: [txt(16, 12, "Sketch DNA per cell from G1 to meiosis II."), box(16, 34, 264, 122, { plain: 1 }), txt(46, 42, "DNA", { color: MUTED }), path("M40 44 V132 H268", { stroke: MUTED, width: 1.5 }),
      txt(55, 138, "G1", { color: MUTED }), txt(95, 138, "S", { color: MUTED }), txt(125, 138, "Meiosis I", { color: MUTED }), txt(202, 138, "Meiosis II", { color: MUTED }),
      path("M44 104 H80 L116 60 H170 L180 104 H222 L230 124 H264", { stroke: "#445D22", width: 3, draw: [8, 66] }),
      path("M44 104 H80 L116 60 H170 L180 104 H222 L230 124 H264", { stroke: "#3e6f8a", width: 2, dash: 1, show: [76, 98] })],
      cur: C([[0, 44, 104], [8, 44, 104], [18, 80, 104], [26, 116, 60], [40, 170, 60], [46, 180, 104], [56, 222, 104], [62, 230, 124], [66, 264, 124], [100, 264, 124]]), cap: "Draw on the graph. Sapling marks key points after." },
    sort: { els: [txt(16, 12, "Which process?"), zone(16, 72, 126, 84), zone(154, 72, 126, 84), txt(26, 80, "Meiosis", { color: "#3f3b31" }), txt(164, 80, "Mitosis", { color: "#3f3b31" }),
      box(16, 34, 106, 28, { text: "Crossing over", center: 1, move: [[0, 0, 0], [16, 0, 0], [38, 10, 66], [100, 10, 66]] }), box(130, 34, 106, 28, { text: "Identical cells", center: 1, move: [[0, 0, 0], [50, 0, 0], [72, 34, 66], [100, 34, 66]] })],
      cur: C([[0, 262, 162], [10, 69, 48], [16, 69, 48, 1], [38, 79, 114], [44, 183, 48], [50, 183, 48, 1], [72, 217, 114], [100, 217, 114]]), cap: "Drop each item into the right group." },
    highlight: { els: [box(12, 55, 204, 20, { bg: "#e1ecd7", border: 0, grow: [24, 40], plainNoShadow: 1 }), box(12, 103, 168, 20, { bg: "#e1ecd7", border: 0, grow: [58, 74], plainNoShadow: 1 }),
      txt(16, 12, "Highlight what makes each sex cell unique.", { color: MUTED }), txt(16, 34, "Meiosis starts after DNA is copied."), txt(16, 58, "In prophase I, crossing over swaps DNA."), txt(16, 82, "The nuclear envelope breaks down."), txt(16, 106, "Homolog pairs line up randomly."), txt(16, 130, "Cytokinesis splits the cell.")],
      cur: C([[0, 262, 162], [16, 16, 65], [24, 16, 65, 1], [40, 207, 65], [50, 16, 113], [58, 16, 113, 1], [74, 171, 113], [100, 171, 113]]), cap: "Select the parts that answer the question." },
    position: { els: [txt(16, 12, "Place each process by the variation it creates."), box(24, 120, 248, 8, { bg: "linear-gradient(90deg,#e1ecd7,#688443)", border: 0, plainNoShadow: 1 }), txt(24, 136, "Less", { color: MUTED }), txt(232, 136, "More", { w: 40, align: "right", color: MUTED }),
      box(16, 34, 70, 26, { text: "Mitosis", center: 1, move: [[0, 0, 0], [18, 0, 0], [42, 8, 52], [100, 8, 52]] }), box(94, 34, 86, 26, { text: "Crossing over", center: 1, move: [[0, 0, 0], [52, 0, 0], [76, 92, 52], [100, 92, 52]] })],
      cur: C([[0, 262, 162], [12, 51, 47], [18, 51, 47, 1], [42, 59, 99], [46, 137, 47], [52, 137, 47, 1], [76, 229, 99], [100, 229, 99]]), cap: "Drag markers along the scale." },
    calc: { els: [txt(16, 12, "6.4 pg of DNA per cell in G1. How much"), txt(16, 28, "per cell after meiosis II?"), box(16, 46, 170, 40, { act: [16, 95, "sel"] }), txt(30, 55, "3.2", { grow: [22, 36], big: 1 }), box(194, 46, 86, 40, { text: "pg", center: 1 }),
      txt(16, 98, "▸ Show your working", { color: "#445D22" }), txt(16, 118, "6.4 × 2 = 12.8 pg after S phase", { grow: [56, 70], color: "#3f3b31" }), txt(16, 136, "12.8 ÷ 2 ÷ 2 = 3.2 pg", { grow: [70, 84], color: "#3f3b31" })],
      cur: C([[0, 262, 162], [10, 100, 66], [16, 100, 66, 1], [44, 70, 105], [50, 70, 105, 1], [100, 70, 105]]), cap: "Enter a number and unit. Show your working." },
    manip: { els: [txt(16, 12, "Slide to the first stage where cells are haploid."),
      dot(130, 50, 36, { bg: "#e1ecd7", text: "?", hideAt: 40 }), dot(106, 50, 36, { bg: "#e1ecd7", text: "?", show: [40, 100] }), dot(154, 50, 36, { bg: "#e1ecd7", text: "?", show: [40, 100] }), box(196, 50, 84, 24, { text: "✓ Correct", center: 1, act: [72, 100, "right"], show: [72, 100] }),
      box(24, 118, 248, 6, { bg: "#d8d1c2", border: 0, plainNoShadow: 1 }), dot(14, 111, 20, { bg: "#445D22", border: 0, move: [[0, 0, 0], [14, 0, 0], [40, 165, 0], [100, 165, 0]] }),
      txt(16, 136, "G1", { color: MUTED }), txt(84, 136, "S phase", { w: 46, align: "center", color: MUTED }), txt(160, 136, "Meiosis I", { w: 58, align: "center", color: MUTED }), txt(220, 136, "Meiosis II", { w: 60, align: "right", color: MUTED })],
      cur: C([[0, 24, 121], [10, 24, 121, 1], [40, 189, 121], [100, 189, 121]]), cap: "Move the slider to your answer, then check it." },
    predict: { els: [txt(16, 12, "A cell with 4 chromosomes goes through meiosis."), txt(16, 28, "How many chromosomes in each final cell?"),
      box(16, 46, 60, 34, { text: "1", center: 1, big: 1 }), box(84, 46, 60, 34, { text: "2", center: 1, big: 1, act: [22, 100, "sel"] }), box(152, 46, 60, 34, { text: "4", center: 1, big: 1 }), box(220, 46, 60, 34, { text: "8", center: 1, big: 1 }),
      dot(24, 108, 30, { bg: "#e1ecd7", text: "4", show: [40, 100] }), txt(62, 116, "→", { color: MUTED, show: [54, 100] }), dot(84, 96, 24, { bg: "#e1ecd7", text: "2", show: [54, 100] }), dot(84, 126, 24, { bg: "#e1ecd7", text: "2", show: [54, 100] }),
      txt(116, 116, "→", { color: MUTED, show: [68, 100] }), dot(136, 96, 24, { bg: "#e1ecd7", text: "2", show: [68, 100] }), dot(164, 96, 24, { bg: "#e1ecd7", text: "2", show: [68, 100] }), dot(136, 126, 24, { bg: "#e1ecd7", text: "2", show: [68, 100] }), dot(164, 126, 24, { bg: "#e1ecd7", text: "2", show: [68, 100] }),
      box(204, 111, 76, 26, { text: "✓ Correct", center: 1, act: [80, 100, "right"], show: [80, 100] })],
      cur: C([[0, 262, 162], [14, 114, 63], [22, 114, 63, 1], [34, 114, 63], [100, 262, 162]]), cap: "Commit to a prediction, then watch what happens." },
    build: { els: [txt(16, 12, "Build: what does meiosis make?"), zone(16, 34, 264, 44, { act: [86, 96, "right"] }),
      box(16, 122, 56, 28, { text: "Meiosis", center: 1, move: [[0, 0, 0], [6, 0, 0], [22, 10, -80], [100, 10, -80]] }), box(80, 122, 50, 28, { text: "makes", center: 1, move: [[0, 0, 0], [28, 0, 0], [42, 8, -80], [100, 8, -80]] }),
      box(138, 122, 40, 28, { text: "four", center: 1, move: [[0, 0, 0], [48, 0, 0], [62, 6, -80], [100, 6, -80]] }), box(186, 122, 38, 28, { text: "two", center: 1 }), box(232, 122, 40, 28, { text: "cells", center: 1, move: [[0, 0, 0], [68, 0, 0], [82, -42, -80], [100, -42, -80]] })],
      cur: C([[0, 262, 162], [4, 44, 136], [6, 44, 136, 1], [22, 54, 56], [26, 105, 136], [28, 105, 136, 1], [42, 113, 56], [46, 158, 136], [48, 158, 136, 1], [62, 164, 56], [66, 252, 136], [68, 252, 136, 1], [82, 210, 56], [100, 210, 56]]), cap: "Assemble the answer from blocks. Some are decoys." },
    why: { els: [txt(16, 12, "8 chromosomes. How many after meiosis I?"), box(16, 32, 60, 30, { text: "16", center: 1 }), box(84, 32, 60, 30, { text: "8", center: 1 }), box(152, 32, 60, 30, { text: "4", center: 1, act: [16, 95, "sel"] }), box(220, 32, 60, 30, { text: "2", center: 1 }),
      txt(16, 74, "Because…", { color: MUTED }), box(16, 92, 264, 26, { text: "Sister chromatids separated" }), box(16, 124, 264, 26, { text: "Homologs separated", act: [44, 95, "sel"] })],
      cur: C([[0, 262, 162], [10, 182, 47], [16, 182, 47, 1], [38, 148, 137], [44, 148, 137, 1], [92, 148, 137], [100, 262, 162]]), cap: "Pick an answer, then the reason behind it." },
    data: { els: [txt(16, 12, "What does drug X do?"),
      box(36, 64, 14, 36, { bg: "#3e6f8a", border: 0, plainNoShadow: 1 }), box(52, 80, 14, 20, { bg: "#c86a1e", border: 0, plainNoShadow: 1 }), box(96, 84, 14, 16, { bg: "#3e6f8a", border: 0, plainNoShadow: 1 }), box(112, 46, 14, 54, { bg: "#c86a1e", border: 0, plainNoShadow: 1 }),
      box(156, 88, 14, 12, { bg: "#3e6f8a", border: 0, plainNoShadow: 1 }), box(172, 98, 14, 2, { bg: "#c86a1e", border: 0, plainNoShadow: 1 }), box(216, 84, 14, 16, { bg: "#3e6f8a", border: 0, plainNoShadow: 1 }), box(232, 96, 14, 4, { bg: "#c86a1e", border: 0, plainNoShadow: 1 }),
      box(24, 100, 248, 1.5, { bg: MUTED, border: 0, plainNoShadow: 1 }), box(16, 108, 264, 22, { text: "Cells stall at metaphase", act: [40, 95, "right"] }), box(16, 134, 264, 22, { text: "Speeds up DNA copying" })],
      cur: C([[0, 262, 162], [12, 120, 70], [28, 120, 70], [36, 148, 119], [40, 148, 119, 1], [92, 148, 119], [100, 262, 162]]), cap: "Read the chart, then answer from the evidence." },
    scenario: { els: [box(16, 10, 264, 40, { text: "Homologs can't pair in prophase I.", bg: "#eef4f7", border: 0, plain: 1 }), txt(16, 60, "What happens to the sex cells, and why?", { color: MUTED }),
      box(16, 80, 264, 76, { act: [14, 95, "sel"] }), txt(28, 92, "No crossing over, so less variation.", { grow: [22, 52] }), txt(28, 110, "Homologs may also split unevenly.", { grow: [56, 84] })],
      cur: C([[0, 262, 162], [8, 150, 118], [14, 150, 118, 1], [92, 150, 118], [100, 262, 162]]), cap: "Apply what you know to a situation you haven't seen." },
    case: { els: [box(16, 8, 264, 30, { text: "47 chromosomes, 3 copies of chr 21", bg: "#eef4f7", border: 0, plain: 1 }),
      txt(16, 46, "A  Most likely cause?", { color: "#445D22" }), box(16, 62, 126, 26, { text: "Nondisjunction", act: [20, 95, "sel"] }), box(154, 62, 126, 26, { text: "Adult mutation" }),
      txt(16, 98, "B  How many cells affected?", { color: "#445D22" }), box(16, 114, 60, 26, { text: "1", center: 1 }), box(84, 114, 60, 26, { text: "2", center: 1 }), box(152, 114, 60, 26, { text: "All 4", center: 1, act: [50, 95, "sel"] })],
      cur: C([[0, 262, 162], [14, 79, 75], [20, 79, 75, 1], [44, 182, 127], [50, 182, 127, 1], [92, 182, 127], [100, 262, 162]]), cap: "Answer linked questions about one case." },
    passage: { els: [txt(16, 6, "Excerpt · study abstract", { color: MUTED }), box(16, 22, 264, 70, { plain: 1 }), box(22, 45, 186, 18, { bg: "#e1ecd7", border: 0, plainNoShadow: 1, grow: [24, 36] }),
      txt(28, 30, "Rate was 1 in 1,200 under age 30."), txt(28, 48, "Over 40 it rose to 1 in 100."), txt(28, 66, "Fathers' age had little effect."),
      txt(16, 100, "A  Main finding?", { color: "#445D22" }), box(16, 118, 126, 30, { text: "Risk rises with age", act: [58, 95, "sel"] }), box(154, 118, 126, 30, { text: "Fathers matter most" })],
      cur: C([[0, 262, 162], [18, 32, 54], [24, 32, 54, 1], [36, 200, 54], [52, 79, 133], [58, 79, 133, 1], [92, 79, 133], [100, 262, 162]]), cap: "Read the passage, mark the evidence, then answer." },
    design: { els: [txt(16, 12, "Does drug X block anaphase? Set up the test."),
      txt(16, 42, "Change", { color: MUTED }), zone(96, 34, 184, 28, { act: [14, 95, "sel"] }), txt(108, 41, "Drug X or no drug", { show: [14, 100] }),
      txt(16, 78, "Measure", { color: MUTED }), zone(96, 70, 184, 28, { act: [38, 95, "sel"] }), txt(108, 77, "% of cells in anaphase", { show: [38, 100] }),
      txt(16, 114, "Compare to", { color: MUTED }), zone(96, 106, 184, 28, { act: [62, 95, "sel"] }), txt(108, 113, "Same cells, no drug", { show: [62, 100] }),
      txt(16, 144, "Keep the same: cell type, temperature", { color: MUTED, show: [76, 100] })],
      cur: C([[0, 262, 162], [8, 188, 48], [14, 188, 48, 1], [32, 188, 84], [38, 188, 84, 1], [56, 188, 120], [62, 188, 120, 1], [92, 188, 120], [100, 262, 162]]), cap: "Choose what to change, what to measure and what to compare against." },
    steps: { els: [txt(16, 12, "Aa × Aa, 200 offspring. How many are aa?"),
      txt(16, 42, "1", { w: 14, align: "center", color: MUTED }), txt(36, 42, "Chance a gamete carries a"), box(200, 34, 80, 28, { act: [12, 95, "right"] }), txt(200, 41, "1/2", { w: 80, align: "center", grow: [14, 22] }),
      txt(16, 78, "2", { w: 14, align: "center", color: MUTED }), txt(36, 78, "Chance both carry a"), box(200, 70, 80, 28, { act: [36, 95, "right"] }), txt(200, 77, "1/4", { w: 80, align: "center", grow: [38, 46] }),
      txt(16, 114, "3", { w: 14, align: "center", color: MUTED }), txt(36, 114, "Expected aa out of 200"), box(200, 106, 80, 28, { act: [60, 95, "right"] }), txt(200, 113, "50", { w: 80, align: "center", grow: [62, 70] }),
      txt(16, 144, "Each step is checked on its own.", { color: MUTED, show: [74, 100] })],
      cur: C([[0, 262, 162], [6, 240, 48], [10, 240, 48, 1], [30, 240, 84], [34, 240, 84, 1], [54, 240, 120], [58, 240, 120, 1], [92, 240, 120], [100, 262, 162]]), cap: "Work it out one step at a time. Each step is checked." },
  };

  let cssDone = false;
  function css() {
    if (cssDone) return; cssDone = true;
    let out = "";
    Object.keys(SPEC).forEach(k => {
      SPEC[k].els.forEach((e, i) => {
        const id = "qp-" + k + "-" + i;
        if (e.act) { const [a, b, tn] = e.act, T = TONE[tn], P = e.bg ? [e.bg, "rgba(42,39,31,0.16)", e.color || "#1a1814"] : ["#fdfcf9", "rgba(42,39,31,0.16)", "#1a1814"];
          const s = (t) => `background:${t[0]};border-color:${t[1]};color:${t[2]}`;
          out += `@keyframes ${id}-a{0%,${a - 1}%{${s(P)}}${a}%,${b}%{${s(T)}}${Math.min(99.9, b + 1)}%,100%{${s(P)}}}`; }
        if (e.show) { const [a, b] = e.show; out += `@keyframes ${id}-s{0%,${Math.max(0, a - 0.1)}%{opacity:0;transform:translateY(4px)}${a + 4}%,${b === 100 ? 96 : b}%{opacity:1;transform:none}${b === 100 ? 100 : b + 2}%,100%{opacity:0}}`; }
        if (e.vis) out += `@keyframes ${id}-v{0%{opacity:0}` + e.vis.map(([a, b]) => `${Math.max(0, a - 0.01)}%{opacity:0}${a}%{opacity:1}${b}%{opacity:1}${Math.min(100, b + 0.01)}%{opacity:0}`).join("") + `100%{opacity:0}}`;
        if (e.hideAt) out += `@keyframes ${id}-h{0%,${e.hideAt - 1}%{opacity:1}${e.hideAt}%,96%{opacity:0}100%{opacity:1}}`;
        if (e.grow) { const [a, b] = e.grow; out += `@keyframes ${id}-g{0%,${a}%{clip-path:inset(0 100% 0 0)}${b}%,96%{clip-path:inset(0 0 0 0)}100%{clip-path:inset(0 100% 0 0)}}`; }
        if (e.draw) { const [a, b] = e.draw; out += `@keyframes ${id}-d{0%,${a}%{stroke-dashoffset:400}${b}%,96%{stroke-dashoffset:0}100%{stroke-dashoffset:400}}`; }
        if (e.move) out += `@keyframes ${id}-m{` + e.move.map(m => `${m[0]}%{transform:translate(${m[1]}px,${m[2]}px)}`).join("") + `}`;
      });
      const cur = SPEC[k].cur;
      if (cur) {
        out += `@keyframes qp-${k}-cur{` + cur.map(c => `${c[0]}%{transform:translate(${c[1]}px,${c[2]}px) scale(1)}`).join("") + `}`;
        const clicks = cur.filter(c => c[3]);
        if (clicks.length) out += `@keyframes qp-${k}-clk{0%{opacity:0}` + clicks.map(c => `${Math.max(0, c[0] - 0.5)}%{opacity:0;transform:translate(${c[1] - 9}px,${c[2] - 9}px) scale(.4)}${c[0]}%{opacity:.9;transform:translate(${c[1] - 9}px,${c[2] - 9}px) scale(.6)}${Math.min(100, c[0] + 5)}%{opacity:0;transform:translate(${c[1] - 9}px,${c[2] - 9}px) scale(1.4)}`).join("") + `100%{opacity:0}}`;
      }
    });
    const st = document.createElement("style"); st.id = "qp-css"; st.textContent = out; document.head.appendChild(st);
  }

  function render(React, k) {
    css();
    const h = React.createElement, S = SPEC[k]; if (!S) return null;
    const anim = (id, name) => `${id}-${name} ${DUR}s linear infinite`;
    const kids = S.els.map((e, i) => {
      const id = "qp-" + k + "-" + i, an = [];
      if (e.act) an.push(anim(id, "a")); if (e.show) an.push(anim(id, "s")); if (e.hideAt) an.push(anim(id, "h")); if (e.vis) an.push(anim(id, "v")); if (e.grow) an.push(anim(id, "g")); if (e.move) an.push(anim(id, "m"));
      if (e.k === "path") {
        return h("svg", { key: i, width: 296, height: 170, style: { position: "absolute", inset: 0, overflow: "visible", animation: e.show ? anim(id, "s") : undefined } },
          h("path", { d: e.d, fill: "none", stroke: e.stroke || "#445D22", strokeWidth: e.width || 2.5, strokeLinecap: "round", strokeLinejoin: "round", strokeDasharray: e.draw ? 400 : e.dash ? "6 5" : undefined, style: e.draw ? { animation: anim(id, "d") } : undefined }));
      }
      const base = { position: "absolute", left: e.x, top: e.y, boxSizing: "border-box", animation: an.join(",") || undefined };
      if (e.k === "line") return h("span", { key: i, style: Object.assign(base, { width: e.w, height: e.h, borderRadius: 4, background: "#d8d1c2" }) });
      if (e.k === "text") return h("span", { key: i, style: Object.assign(base, { width: e.w || undefined, textAlign: e.align || undefined, fontSize: e.big ? 18 : 11, fontWeight: e.big ? 700 : 600, whiteSpace: "nowrap", color: e.color || "#1a1814", lineHeight: e.big ? "22px" : "14px", fontFamily: e.big ? "'Aleo',georgia,serif" : undefined }) }, e.text);
      if (e.k === "zone") return h("span", { key: i, style: Object.assign(base, { width: e.w, height: e.h, borderRadius: 8, border: "1.5px dashed rgba(42,39,31,0.3)", background: "rgba(253,252,249,0.6)" }) });
      const isDot = e.k === "dot";
      return h("span", { key: i, style: Object.assign(base, { width: e.w, height: e.h, borderRadius: isDot ? "50%" : 8, display: "flex", alignItems: "center", justifyContent: e.center || isDot ? "center" : "flex-start", padding: isDot ? 0 : "0 12px",
        background: e.bg || "#fdfcf9", color: e.color || "#1a1814", border: e.border === 0 ? "none" : "1.5px solid rgba(42,39,31,0.16)", boxShadow: e.plainNoShadow || e.plain ? "none" : "0 2px 0 #e3ddd0",
        fontSize: e.big ? 16 : 11, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", fontFamily: e.big ? "'Aleo',georgia,serif" : "inherit" }) }, e.text || null);
    });
    if (S.cur) {
      kids.push(h("span", { key: "clk", style: { position: "absolute", left: 0, top: 0, width: 18, height: 18, borderRadius: "50%", border: "2px solid #445D22", animation: `qp-${k}-clk ${DUR}s linear infinite`, opacity: 0 } }));
      kids.push(h("svg", { key: "cur", width: 16, height: 20, viewBox: "0 0 16 20", style: { position: "absolute", left: 0, top: 0, animation: `qp-${k}-cur ${DUR}s cubic-bezier(.4,0,.2,1) infinite`, filter: "drop-shadow(0 1px 1px rgba(0,0,0,.25))" } },
        h("path", { d: "M1 1l13 11-6 1 3 6-2.5 1-3-6L1 17z", fill: "#1a1814", stroke: "#fff", strokeWidth: 1.2, strokeLinejoin: "round" })));
    }
    return h("div", { style: { position: "relative", width: 296, height: 170, borderRadius: 12, background: "#f4f1ea", overflow: "hidden", fontFamily: "'SUSE',system-ui,sans-serif" } }, kids);
  }

  window.QTypePreview = { render, caption: k => (SPEC[k] || {}).cap || "" };
})();
