/** Keep only the active controls, their portals, and the coach reachable. */
export function createPracticeLock(resolve: () => HTMLElement[], focusCoach: () => void) {
  const locked = new Set<HTMLElement>();
  const tabStops = new Map<HTMLElement, string>();
  const update = () => {
    const allowed = new Set(resolve());
    const ancestors = new Set<HTMLElement>();
    for (const target of allowed) {
      for (let node = target.parentElement; node; node = node.parentElement) ancestors.add(node);
    }
    // The shell owns its inert attribute when switching to modal steps.
    for (let node = document.querySelector<HTMLElement>("[data-product-tour-app]"); node; node = node.parentElement) {
      ancestors.add(node);
    }

    for (const node of locked) {
      if (!node.isConnected || allowed.has(node) || ancestors.has(node) || [...allowed].some(target => target.contains(node))) {
        node.removeAttribute("inert");
        locked.delete(node);
      }
    }

    const visit = (node: HTMLElement) => {
      if (allowed.has(node)) return;
      if (!ancestors.has(node)) {
        if (!node.hasAttribute("inert")) {
          node.setAttribute("inert", "");
          locked.add(node);
        }
        return;
      }
      const tabIndex = node.getAttribute("tabindex");
      if (tabIndex !== null && node.tabIndex >= 0) {
        tabStops.set(node, tabIndex);
        node.tabIndex = -1;
      }
      for (const child of node.children) if (child instanceof HTMLElement) visit(child);
    };

    for (const [node, tabIndex] of tabStops) {
      if (!ancestors.has(node)) {
        node.setAttribute("tabindex", tabIndex);
        tabStops.delete(node);
      }
    }
    for (const child of document.body.children) if (child instanceof HTMLElement) visit(child);
  };

  const guard = (event: Event) => {
    const target = event.target;
    if (target instanceof Node && resolve().some(node => node.contains(target))) return;
    if (event.type === "focusin") focusCoach();
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const events = ["click", "pointerdown", "keydown", "focusin", "dragover", "drop", "wheel", "touchmove"];
  for (const event of events) document.addEventListener(event, guard, { capture: true, passive: false });
  return {
    update,
    dispose() {
      for (const event of events) document.removeEventListener(event, guard, true);
      for (const node of locked) node.removeAttribute("inert");
      for (const [node, tabIndex] of tabStops) node.setAttribute("tabindex", tabIndex);
    },
  };
}
