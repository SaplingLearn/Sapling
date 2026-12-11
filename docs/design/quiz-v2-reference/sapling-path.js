/* Shared prerequisite graph + "what to learn next" classifier.
   Source of truth for prerequisites used by Knowledge Tree and Quiz Launcher. */
(function () {
  const PREREQS = {
    "cell-membrane": [], organelles: [],
    "membrane-transport": ["cell-membrane"], osmosis: ["cell-membrane"],
    enzymes: [], "cellular-respiration": ["enzymes"], photosynthesis: ["enzymes"],
    "cell-cycle": [], "cell-cycle-checkpoints": ["cell-cycle"], mitosis: ["cell-cycle"], meiosis: ["mitosis"],
    cytokinesis: ["cell-membrane"],
    "dna-replication": [], "mendelian-inheritance": [], "gene-expression": ["dna-replication"], mutations: ["dna-replication"],
    limits: [], continuity: ["limits"], derivatives: ["limits"], "chain-rule": ["derivatives"],
    "implicit-differentiation": ["chain-rule"], "related-rates": ["implicit-differentiation"], optimization: ["derivatives"],
    antiderivatives: ["derivatives"], "definite-integrals": ["antiderivatives"],
    deontology: [], utilitarianism: [], "virtue-ethics": [],
  };
  const MASTERED = 0.75;
  const isMastered = c => c && c.m >= MASTERED;
  const list = names => names.length <= 2 ? names.join(" and ") : names.slice(0, 2).join(", ") + " +" + (names.length - 2);

  // Order matters: each concept lands in the first step it matches.
  const STEPS = [
    { key: "foundation", title: "Strengthen the foundations", note: "Shaky concepts that others build on", tone: "#b25855" },
    { key: "ready", title: "Start something new", note: "Prerequisites done", tone: "#3e6f8a" },
    { key: "practice", title: "Finish what you've started", note: "In progress", tone: "#c89b5e" },
    { key: "locked", title: "Unlocks later", note: "Master their prerequisites first", tone: "#9a9a9a" },
    { key: "mastered", title: "Mastered", note: "", tone: "#3a7d4e" },
  ];

  function classify(set) {
    const byId = {}; set.forEach(c => { byId[c.id] = c; });
    const pre = id => (PREREQS[id] || []).map(p => byId[p]).filter(Boolean);
    const dependents = id => set.filter(c => (PREREQS[c.id] || []).indexOf(id) >= 0);
    const out = {};
    set.forEach(c => {
      const ps = pre(c.id), missing = ps.filter(p => !isMastered(p)), blocks = dependents(c.id).filter(d => !isMastered(d));
      let step, why;
      if (isMastered(c)) { step = "mastered"; why = blocks.length ? "Unlocks " + list(blocks.map(b => b.name)) : "Mastered"; }
      else if (c.m > 0 && blocks.length) { step = "foundation"; why = "Unlocks " + list(blocks.map(b => b.name)); }
      else if (c.m === 0 && !missing.length) { step = "ready"; why = ps.length ? "Prerequisites done" : "No prerequisites"; }
      else if (c.m > 0) { step = "practice"; why = missing.length ? "Needs " + list(missing.map(p => p.name)) + " first" : "Prerequisites done"; }
      else { step = "locked"; why = "Needs " + list(missing.map(p => p.name)); }
      out[c.id] = { step, why, missing: missing.map(p => p.id), blocks: blocks.map(b => b.id), ready: step === "ready" };
    });
    return out;
  }

  window.SaplingPath = { PREREQS, STEPS, MASTERED, classify, isMastered };
})();
