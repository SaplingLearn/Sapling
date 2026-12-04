# Scroll hand-off: full-bleed scene into a framed product panel

Research for one fix on the Sapling landing page: the act (three.js constellation, ~100 dots, four captions) hands off to "The study loop" (pinned rail on the left, rounded white frame on the right holding the real 2D KnowledgeGraph). Owner's report: the frame appears on the right while nodes and links spill past its left edge onto the page, the left column is empty, and the motion is not smooth and does not track the scroll. Goal: keep both sections, make the hand-off continuous, and draw nothing outside the frame once the frame exists.

Date: 2026-12-03. Code read on branch `feat/landing-tree-hero` (worktree `landing-tree`). Nothing in `frontend/` was modified.

---

## 0. TL;DR recipe

1. **Run the hand-off while everything is pinned.** Source (scene) and target (frame) must both be stationary during the move. Then nothing moves on the compositor while JS moves the picture, so the two cannot drift apart. Use one sticky viewport with two layers, or overlap the act's pin with the stage's pin by the length of the hand-off.
2. **Drive everything from one progress value `h` (0..1) over about one screen of pinned scroll.** Read `scrollY` and nothing else each frame. Measure the frame rect once (it is pinned), then again only on resize.
3. **Let the scene become the frame.** The clip rect goes from the viewport to the frame rect with one eased value `e`. The scene renders *inside the current clip* (three.js `setViewport` + `setScissor`, or a CSS transform fitted to the current clip, not to a separately interpolated scale). Round the corners with `clip-path: inset(... round r)` on the wrapper, which also clips the DOM labels.
4. **Tie dependent opacities to the geometry (`e`), not to time windows.** The frame's paper, the rail and the scope line come in only once the clip has cleared their area, so the scene can never be seen outside the frame next to a visible frame.
5. **Freeze the scene's own motion during the hand-off** (ambient yaw, bob, pointer lean, drag, time-smoothed `through`). Then **morph the named dots onto the real graph's node centres** (read once from the settled, hidden graph), fade the filler dots, and crossfade to the real graph. The two pictures are now the same, so the crossfade is invisible.
6. **Keep heavy work out of the hand-off.** Mount and settle the real graph (d3 `settleQuietly`, up to 150 ms synchronous) and its code chunk while the act is still playing. Do not set inherited CSS variables on the section per frame. Use one rAF writer that does all reads, then all writes.
7. **Reduced motion and narrow or short windows: no hand-off.** Show a still map, then the stacked page. Sapling's `usePinnedLoop` already does this.

---

## 1. Root causes in the current code

Files: `frontend/src/components/landing-v5/bodies/stage/useHandOff.ts`, `PinnedLoop.tsx`, `pinnedParts.tsx`, `steps.ts`, `kit/Constellation.tsx`, `kit/constellationBeats.ts`, `lib/landing/engine/constellation/scene.ts`, `components/graph/KnowledgeGraph2D.tsx`.

Measured against a 1440 x 900 window. The act's short runway is 215vh (span 115vh); the title card is gone at `through` ≈ 0.95 (`HANDOFF_BEATS` card 0.70..0.88 plus FADE 0.07); `PULL_UP` is -30svh. So the "rise" `p` (0..1) runs over about **76vh** of scroll. The act's sticky screen releases about 6vh into it (p ≈ 0.08).

| # | What the owner sees | Cause in code |
|---|---|---|
| 1 | Nodes and links past the frame's left edge | `travelStyle` interpolates the clip from the whole viewport to the frame with `clip = travel` (`useHandOff.ts:74`), while the stage (frame included) is already fading in at `stage: smooth(0.2, 0.6, p)` and travel runs over `smooth(0, 0.72, p)` (`:55`). At p = 0.4 the stage is about half visible, travel ≈ 0.58, and the clip's left edge is at lerp(0, 565, 0.58) ≈ 330px against a frame starting at 565px. That is about 235px of constellation drawn left of a visible frame, and about 65px right of it. The spill is built into the timing. |
| 2 | Empty left column | The rail is held at opacity 0 until `rail: smooth(0.64, 0.88, p)` (`RAIL_WAITS`), by time and not by where the picture is. For most of the rise the left column holds only the travelling picture or nothing. |
| 3 | "Not smooth, does not move accordingly" | The hand-off happens while **neither layer is pinned**. The act's sticky screen releases at p ≈ 0.08 and the stage keeps rising until p = 1 (`PULL_UP` -30svh), so both the source and the target move by native scrolling (compositor thread). Meanwhile the picture's transform is written from a `scroll` event → rAF (`moveScreen`), which trails the compositor by about a frame, more on Safari and Firefox APZ (see Mozilla's "Scroll-linked effects"). The map therefore swims against the frame. The frame also stops dead when the stage's sticky engages at p = 1. |
| 4 | Jank | **Forced layout every frame**: `moveScreen` first calls `reset()` (style writes, `:131`), then reads `act.getBoundingClientRect()`, `screen.offsetHeight`, the target's and the frame's rects (`:137`+). The same frame has already written `section.style.opacity` and two **inherited custom properties on the whole section** (`--stage-handoff-graph`, `--stage-handoff-rail`, `:163`), which makes the browser recalculate style for every descendant, the SVG graph's ~100 nodes included, inside that forced recalc. Three separate rAF loops (the act's `useAct`, `useHandOff`, `useLoopScroll`) interleave reads and writes on top of that. |
| 5 | The picture moves on its own clock | The scene eases `through` with `1 - exp(-7·dt)` (`scene.ts:401-403`, about a 140 ms lag) while the DOM transform follows the scroll at once. `turn.rotation.y` adds the ambient `sin(time·0.12)·0.2`, the pointer lean, the scroll term and the drag yaw (`:355`). The content inside the moving window keeps turning and drifting, so the window and its contents do not move as one thing. |
| 6 | Landing fit is a guess | `MAP_BOX` (`useHandOff.ts:40`, 0.03..0.86 × 0.12..0.68 of the screen) is a hard-coded estimate of where the map sits. It ignores the rig's aspect-dependent scale and offset, the rotation and the user's drag. The fit scale is `lerp(1, fit, travel)`, independent of the current clip, so mid-travel the content box and the clip box are not related. |
| 7 | The crossfade swaps pictures | The 3D constellation's projected layout (seeded shells) is not the d3-force radial layout the real graph settles into. The scene fades out over 0.68..0.84 and the graph fades in over 0.80..0.97. That is a swap between two different maps, not a continuation, and the 78 filler dots have no counterpart at all. |
| 8 | Long task mid-move | The real graph mounts when the frame is within one screen (`useStage` `seen`, `rootMargin: 100%`, `PinnedLoop.tsx:96`), that is, during the act's tail or the rise: a dynamic `import()` of the graph chunk plus `settleQuietly`, which runs up to 300 ticks or **150 ms synchronously** (`KnowledgeGraph2D.tsx:340-341`). A 150 ms task during a scrubbed move is about 9 dropped frames at 60 Hz, 18 at 120 Hz. |
| 9 | A second, timed motion on top | `MAP_ZOOM_AT = 0.05` (`steps.ts:39`) starts the graph's 700 ms timed camera move onto MA 242 right as the pin engages, straight after the scrubbed hand-off. A scrubbed move followed at once by a clock-driven one reads as "the scroll lost control". Scrolling back up also starts a timed zoom-out, so the real graph may not be at its semester layout when the reverse hand-off runs. |

Summary: the spill is caused by timing (frame visible before the clip reaches it), the empty column by time-based rail gating, and the lack of smoothness by moving the picture with JS while both ends move natively. Per-frame forced layout over a subtree with a changing inherited variable, a 150 ms settle and the scene's own ambient clock make it worse.

---

## 2. Proven patterns

### (a) The full-bleed element becomes the frame: animated clip (`inset() round r`), content counter-fitted

- **How:** One layer. `clip-path: inset(top right bottom left round R)` goes from `inset(0 round 0)` to the frame's insets, driven by scroll. The content inside is scaled, or re-rendered, so that it fits the *current* clip box, which keeps it from squashing or overflowing.
- **Seen in:** Apple product pages (a full-bleed visual that shrinks into a device or card inside a sticky stage) and many GSAP showcases (a fixed overlay whose inset is computed from a card's `getBoundingClientRect()`). Motion's docs show the same idea: `useTransform(scrollYProgress, [0,1], ["inset(0% 50% 0% 50%)", "inset(0% 0% 0% 0%)"])`. Emil Kowalski's "The magic of clip-path" covers `inset(... round 17px)`.
- **Pros:** Nothing outside the clip can draw, **by construction**. A single element means there is no double-image. Fully reversible when it is a pure function of progress. Clips canvas and DOM labels alike.
- **Cons and performance:** `clip-path` is not reliably compositor-only. Chrome has announced, but not clearly shipped, accelerated clip-path animations; WebKit does not composite it (bug 185816). A per-frame JS write repaints the clip mask but does **no layout**. For one element that is cheap. Never animate `width`/`height`/`left`/`top` of the canvas box and never resize the WebGL drawing buffer per frame (`renderer.setSize`), which reallocates.
- **Reversible:** yes, if every value is `f(h)`.

### (b) Shared-element FLIP from the canvas bounds to the frame bounds

- **How:** Measure the first and last rects, then animate a `transform: translate() scale()` that maps one onto the other. GSAP `Flip.fit(el, target, {duration, ease: 'none'})` inside a scrubbed timeline (Codrops "Consecutive Scroll Animations with One Element"; Osmo "Scaling element on scroll", `scrub: 0.25`, rebuilt on resize with `clearProps`). Motion `layout`/`layoutId` does the same with automatic scale correction of `border-radius` and `box-shadow`.
- **Pros:** Transform-only, so compositor-friendly. This is close to what Sapling does today.
- **Cons:** A scaled container scales its children (squash unless the scale is uniform or counter-scaled), and `border-radius` distorts under non-uniform scale (Motion corrects it per frame; hand-rolled code must do the same). A transform does not clip, so it must be **combined with a clip** to keep things inside a frame. Measurements go stale on resize, so rebuild. Motion's layout animations run on the main thread.
- **Reversible:** yes when scrubbed. Flip measures once, so a target that moves during the scrub (Sapling's rising stage) breaks it unless the target is pinned.

### (c) One full-screen canvas, scene drawn into a rect with `setViewport` + `setScissor`

- **How (three.js `webgl_multiple_elements` / manual "Multiple Canvases, Multiple Scenes"):**
  ```js
  renderer.setScissorTest(false); renderer.clear();          // clear the whole canvas
  renderer.setScissorTest(true);
  const r = rect;                                             // window px
  const bottom = renderer.domElement.clientHeight - r.bottom; // GL origin is bottom-left
  renderer.setViewport(r.left, bottom, r.width, r.height);
  renderer.setScissor(r.left, bottom, r.width, r.height);
  camera.aspect = r.width / r.height; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  ```
  For the hand-off, `rect = lerpRect(viewport, frameRect, e)`. The scene is *re-rendered* at the new size and stays crisp: no CSS scaling, so hairlines stay 1px. The scissor guarantees no pixel outside the rect.
- **Sync caveat:** A `position: fixed` canvas plus DOM elements that move by native scroll drift by about a frame. Lusion's open-source **WebGL-Scroll-Sync** makes the canvas `position: absolute` and writes `translate(scrollX, scrollY)` every rAF (with 25% top and bottom render padding), so the canvas scrolls *with* the page and a late frame shows as edge reveal instead of swimming. The three.js example does the same with `canvas.style.transform = translateY(${scrollY}px)`. Codrops (HAOQI.DESIGN case study) notes that perfect sync on a fixed canvas needs scrolling driven on the main thread (Lenis) or a single loop that owns scroll and render. **If the hand-off happens while pinned, the caveat disappears**, because nothing moves natively.
- **Rounded corners:** The scissor is rectangular. Either clip the wrapper with `clip-path: inset(... round r)` (simplest; also clips DOM labels), or discard in the fragment shader with a rounded-rect SDF on `gl_FragCoord` against a `uRect`/`uRadius` uniform. Codrops' "Distortion and grain effects on scroll" reads `getComputedStyle(el).borderRadius` into `uBorderRadius` for exactly this.
- **Pros:** Never draws outside. Cheapest fill as the rect shrinks. No CSS transform on a big layer. Labels project through the same viewport math.
- **Cons:** The labels (DOM) and canvas must update in the same frame. Picking and raycasting must use the sub-viewport. The WebGPU `RenderPipeline` reportedly does not support multiple viewports yet (three.js forum, 2025), which does not matter for Sapling's WebGLRenderer.

### (d) Crossfade 3D into 2D with matched node positions

- **How:** At the end of the move, the 3D dots must sit exactly where the 2D graph's nodes sit. Either seed the 2D layout from the projected 3D positions, or (better here, since it leaves the app's graph untouched) **read the settled 2D graph's node centres and morph the 3D dots onto them in screen space**, then crossfade. Fade out the dots with no 2D counterpart early. The same idea as a FLIP, applied per node.
- **Pros:** The only option that makes "the scene becomes the real graph" read as one object. With identical pictures, the crossfade overlap can be generous without a double image.
- **Cons:** Needs a shared id space (Sapling has one: the constellation's non-filler stars are `SAMPLE_GRAPH` nodes and the semester `stageGraph` is the same nodes and edges) and a settled 2D layout to read before the move (mount it early). Point sizes and colours should match at the end.
- **Reversible:** yes, because the morph is `mix(projected, seat, flat(h))`.

### (e) Render the 3D scene into a render target and draw it into the frame

- **How:** Render the scene into a `WebGLRenderTarget`, then draw it as a texture on a quad whose rect animates to the frame, with an SDF rounded mask, edge feather, maybe distortion. Shader.se (Codrops, 2026) renders scenes in reverse so each gets the next one's output as a texture, and starts rendering the upcoming scene a few scroll units early so its texture is ready.
- **Pros:** Any transition effect (blur, ripple, soft mask); one composited quad.
- **Cons:** An extra full-screen FBO and pass. Text and DOM labels do not come along. Overkill for a clean shrink. Use it only if the design wants a shader transition.

**Which for Sapling:** (c) for the pixels, (a)'s rounded `clip-path` on the wrapper for the corners and the DOM labels, and (d) for continuity, all inside one pin. (b) is acceptable instead of (c) if a CSS-scaled canvas is preferred, but the fit must be computed from the **current** clip box at every frame.

---

## 3. Timing and easing

- **Scroll distance:** a full-bleed-to-frame shrink usually gets about **one screen of pinned scroll** (GSAP demos commonly `end: "+=100%"`; Apple-style sticky stages are 1–1.5 screens per beat). Treat that as a heuristic; I could not measure specific award sites. Sapling's current travel runs over about 55vh but un-pinned. Recommendation: a pinned hand-off zone of **~100–110svh**:
  - 0 → 0.55: geometry (clip, content, seat morph), about 55–60vh. A user's wheel flick (~100–120px) is then about 12% of the move, so it never jumps.
  - 0.6 → 0.8: crossfade to the real graph.
  - 0.8 → 1.0: a **hold** (nothing changes) before the Map step and before any camera move. A hold at the end of a scrubbed beat is what makes it read as "landed".
- **Easing a scrubbed move:** the input (scroll) is linear, so ease the *mapping*. For geometry use an in-out curve with zero velocity at both ends: `smoothstep` t²(3−2t) or `easeInOutCubic` (CSS `cubic-bezier(0.65, 0, 0.35, 1)`; GSAP `power2.inOut`/`power3.inOut`). Zero end velocity means no jolt where the pin engages or releases, and reversing looks the same backwards. Avoid ease-out-only curves on scrubbed geometry: they start at full speed exactly where the user starts scrolling. Opacity windows can use `smoothstep` over short sub-ranges.
- **Smoothing:** either none (pure native scroll; fine when everything is pinned) or **one** shared low-pass on `h` (a ~80–120 ms critically damped follow, GSAP `scrub: 0.25..1`, Lenis `lerp ~0.1`) applied before **all** consumers: the scene, the clip, the DOM. Sapling now smooths only the scene's `through` (`exp(-7·dt)`), which is exactly the case where text and frame arrive at different moments. If Lenis is ever added: `lenis.on('scroll', ScrollTrigger.update); gsap.ticker.add(t => lenis.raf(t*1000)); gsap.ticker.lagSmoothing(0)` and drive the three.js render from that same ticker (as Trionn does), so scroll and render share one loop.
- **Keeping text and frame in step (choreography):**
  - The **lead** is the picture travelling into the frame: clip + content + labels are one object, so they move **together** with the *same* `e`, never separate windows.
  - **Support** (rail label, statement, steps, scope line) is keyed to **geometry**: it starts when the clip's left edge has passed the rail's right edge, about `e ≥ 0.88` at 1440 px (rail right ≈ 509 px, frame left 565 px). Then it overlaps the landing with a short stagger (label, statement, steps; 8–12px rise), finishing by h ≈ 0.6.
  - **Decoration** (the moss ground) only fades and can start at h = 0, under the scene.
  - The **frame paper** is static until the clip equals the frame (`e ≥ 0.85`), then fades in *under* the scene. It is never visible while the scene could be outside it.
  - Captions of the act must be fully gone before h = 0 (already true: `CARD_GONE`).

---

## 4. Keeping canvas content strictly inside a rounded frame

1. **One clip rect, one source of truth.** The same rect feeds `setScissor` (pixels) and the wrapper's `clip-path` (corners and DOM labels), written in the same frame.
2. **The frame itself:** `overflow: clip` (better than `hidden`: it creates no scroll container, so focus or `scrollIntoView` cannot scroll the graph inside the frame) plus `border-radius`, plus **`isolation: isolate`**. A long-running WebKit bug (67950 / 68196 / 98538) lets transformed or composited children escape an `overflow: hidden` rounded parent unless the parent is a stacking context; `isolation: isolate`, `position: relative; z-index: 0` or `clip-path: inset(0 round R)` on the frame fixes it. The view layers in `pinnedParts` animate `translate`, so they are composited children: apply this.
3. **`contain: paint`** on the frame also clips descendants (rectangular), which suits a rect frame. For rounded corners keep `overflow: clip` + radius.
4. **Graph bleed:** the real graph's `BLEED` (24 px) stays inside the frame's padding (`mx-7` = 28 px), which is fine as long as the frame clips. Do not let the travelling scene use a bleed outside the clip.
5. **Labels:** DOM labels moved by the scene must live *inside* the clipped wrapper, which is true today: they are children of the act's sticky screen.

---

## 5. Reduced motion and mobile

- **Reduced motion:** no hand-off and no scroll-linked transforms. The act is one still finished map (already), and the stage is the stacked page with the real graph shown at once (already: `usePinnedLoop` returns false). If anything animates, it is opacity only, ≤ 200 ms, collapsed, not shortened. Make sure `useHandOff` writes nothing (it does `reset()`; keep that).
- **Narrow or short windows / touch:** do not pin two layers or move a WebGL scene into a frame on phones. Sapling already stacks below 1024 × 680. If a phone transition is wanted, use a **CSS scroll-driven** clip reveal of the stacked frame (`animation-timeline: view(); animation-range: entry 0% entry 60%`, inside `@supports (animation-timeline: view())`, with `@media (prefers-reduced-motion: reduce) { animation: none }`). It runs in sync with scrolling with no JS. Chrome/Edge 115+, Safari 26; Firefox behind a flag.
- **Mobile specifics:** measure in `svh` (the iOS toolbar resizes `dvh` mid-scroll); cap DPR at 1.5; stop the WebGL loop when off-screen (the scene already uses an IntersectionObserver); avoid Lenis `syncTouch` on iOS unless tested on a device.

---

## 6. Recommended recipe for Sapling (React 19 / Next.js, sticky pin, one progress value)

### 6.1 Structure: the hand-off happens inside a pin

**Ideal (S2): one track, one sticky viewport, two layers.**

```tsx
<section id="constellation-and-loop" className="relative">
  <div className="relative h-[calc(var(--act)+var(--handoff)+var(--steps))]">   {/* one timeline */}
    <div className="sticky top-0 h-svh">
      <StageLayer />   {/* ground, rail, frame (paper, real graph, views) — below */}
      <SceneLayer />   {/* three.js canvas + labels — above, pointer-events:none once handing off */}
    </div>
  </div>
</section>
```

One scroll value gives `through` for the act, `h` for the hand-off, and the step index for the loop. This is the GSAP "one pin, one scrubbed timeline" structure without GSAP.

**Incremental (S1): overlap the two existing pins by the hand-off's length.** Keep `kit/Constellation` and `PinnedLoop` and change three things:

- The act's title card is gone earlier (its pin has `H` of runway left after `CARD_GONE`), or the act's runway grows by `H`.
- The stage's pull-up becomes `-(100svh + H)`. Its sticky screen then pins while the act's sticky screen is still pinned, and both stay pinned for `H`.
- The stage's track gains `H` at its start (a hand-off zone before Map) so Map keeps its 0.8 screens.

The stage must be `visibility: hidden` and `inert` (not only opacity 0) while it rises under the act, so its rail cannot be tabbed to or clicked before the hand-off.

### 6.2 One timeline function (pure; unit-testable like `handOffAt`)

```ts
const seg = (v: number, a: number, b: number) => clamp01((v - a) / (b - a));
const smooth = (a: number, b: number, v: number) => { const t = seg(v, a, b); return t * t * (3 - 2 * t); };
const inOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function handOff(h: number) {
  const e = inOutCubic(seg(h, 0, 0.55));          // geometry: clip + content + labels, together
  return {
    e,
    ambient: 1 - smooth(0, 0.2, h),                // the scene's own motion leaves first
    fillers: 1 - smooth(0.08, 0.4, h),             // dots the real graph does not have
    flat: inOutCubic(seg(h, 0.12, 0.55)),          // named dots slide onto the graph's seats; ends with e
    paper: smooth(0.85, 1, e),                     // frame surface only once clip == frame
    rail: smooth(0.88, 1, e),                      // rail only once the clip has cleared its column
    graph: smooth(0.6, 0.72, h),                   // real graph in (same picture: overlap is safe)
    scene: 1 - smooth(0.66, 0.8, h),               // scene out
    radius: 22 * e,
  };                                               // 0.8..1: hold
}
```

Tests to keep (like `handOff.test.ts`): `paper > 0 ⇒ e ≥ 0.85`; `rail > 0 ⇒ clipLeft ≥ railRight` at the reference widths; `flat` reaches 1 no later than `e`; and at every sampled `h` the content box ⊆ clip box.

### 6.3 One writer per frame (reads first, then writes; no inherited CSS variables)

```ts
function useHandOffTimeline(refs: {
  zone: RefObject<HTMLElement>;   // the hand-off zone at the start of the stage's track
  frame: RefObject<HTMLElement>; lane: RefObject<HTMLElement>;
  wrap: RefObject<HTMLElement>;   // the act's sticky screen (canvas + labels)
  paper: RefObject<HTMLElement>; rail: RefObject<HTMLElement>;
  scene: RefObject<Constellation | null>;
}) {
  useLayoutEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let start = 0, len = 1, vw = 0, vh = 0, frame = { left: 0, top: 0, width: 0, height: 0 };
    const measure = () => {                        // mount, ResizeObserver, fonts.ready — never per frame
      vw = innerWidth; vh = innerHeight;
      start = refs.zone.current!.getBoundingClientRect().top + scrollY;
      len = Math.max(1, refs.zone.current!.offsetHeight);
      frame = pinnedRect(refs.frame.current!, start); // where the frame sits once pinned (constant during h)
      refs.scene.current?.setSeats(readSeats(refs.lane.current!, frame)); // settled graph, unzoomed
      queue();
    };
    let raf = 0;
    const tick = () => {
      raf = 0;
      const h = clamp01((scrollY - start) / len);   // the only per-frame read
      const b = handOff(h);
      const clip = lerpRect({ left: 0, top: 0, width: vw, height: vh }, frame, b.e);
      refs.scene.current?.handOff({ h, clip, ...b });           // pixels: viewport+scissor = clip
      refs.wrap.current!.style.clipPath =                        // corners + labels: same rect, same frame
        h > 0 ? `inset(${clip.top}px ${vw - clip.left - clip.width}px ${vh - clip.top - clip.height}px ${clip.left}px round ${b.radius}px)` : '';
      refs.wrap.current!.style.visibility = b.scene <= 0.001 ? 'hidden' : '';
      refs.paper.current!.style.opacity = `${b.paper}`;
      refs.rail.current!.style.opacity = `${b.rail}`;
      refs.rail.current!.style.transform = `translateY(${(1 - b.rail) * 12}px)`;
      refs.lane.current!.style.opacity = `${b.graph}`;
    };
    const queue = () => { if (!raf) raf = requestAnimationFrame(tick); };
    addEventListener('scroll', queue, { passive: true });
    const ro = new ResizeObserver(measure); ro.observe(document.documentElement);
    measure();
    return () => { removeEventListener('scroll', queue); ro.disconnect(); cancelAnimationFrame(raf); /* reset styles */ };
  }, []);
}
```

Notes:
- Write `opacity`/`transform` on the **leaf** elements (the rail, paper, lane), not as `--var`s on `<section>`. If a CSS variable is preferred, register it with `@property --h { syntax: '<number>'; inherits: false; initial-value: 0 }` and set it on each consuming element, never on an ancestor of the graph.
- If the act's `useAct` loop and `useLoopScroll` keep their own rAF, order them read → write, or fold them into this one ticker.
- Decoration only (the ground, the scope line) could run on a native CSS scroll timeline instead (`view-timeline: --loop block` on the zone + `timeline-scope`, `animation-range: contain 0% contain 20%`), behind `@supports`. Keep the **clip and the canvas in the same JS writer**, so they never differ by a frame.

### 6.4 Scene side (`scene.ts`): render into the clip, freeze, morph, fade

```ts
handOff({ h, clip, ambient, fillers, flat, scene: opacity }) {
  handing = h > 0;                                       // main loop: skip its own draw while handing off
  // the act's beats are over: no time smoothing of `through` now
  through = wantThrough = 1;
  turn.rotation.y = FINAL_YAW + ambient * (Math.sin(time * 0.12) * 0.2 + leanX * 0.16 + yaw);
  turn.rotation.x = FINAL_PITCH + ambient * (leanY * 0.07 + pitch);
  bob.value = ambient;                                   // multiply the shader's sin() bob
  dragEnabled = h === 0;

  renderer.setScissorTest(false); renderer.clear();
  const y = canvasH - (clip.top + clip.height);
  renderer.setViewport(clip.left, y, clip.width, clip.height);
  renderer.setScissor(clip.left, y, clip.width, clip.height);
  renderer.setScissorTest(true);
  camera.aspect = clip.width / clip.height;
  fitCameraTo(camera, MAP_BOUNDS_AT_FINAL_POSE, PAD);    // distance/zoom so the map fills the clip
  camera.updateProjectionMatrix();
  uFlat.value = flat; uFiller.value = fillers; uOpacity.value = opacity;
  uPixels.value = clip.height / (2 * Math.tan(FOV_RAD / 2)) * dpr;  // point sizes follow the clip
  renderer.render(scene, camera);
  placeLabels(clip, flat);                               // same projection into `clip`; lerp to seat + label offset
}
```

Seat morph in the vertex shaders (stars and link ends share the attributes):

```glsl
attribute vec2  aSeat;    // real graph node centre in the frame's NDC (-1..1); unused for fillers
attribute float aFiller;  // 1 = no counterpart in the real graph
uniform float uFlat, uFiller, uOpacity, uBob;
...
gl_Position = projectionMatrix * mv;
gl_Position.xy = mix(gl_Position.xy, aSeat * gl_Position.w, uFlat * (1.0 - aFiller));
vAlpha *= mix(1.0, uFiller, aFiller) * uOpacity;
```

`readSeats`: once the hidden semester graph has settled, `lane.querySelectorAll('[data-testid="graph-node"][data-node-id]')`, take each element's rect centre relative to the frame's pinned rect, convert to NDC (`x = (cx - frame.left)/frame.width*2-1`, `y = 1-(cy - frame.top)/frame.height*2`), and map by `data-node-id` to the star index (the constellation's non-filler stars are `SAMPLE_GRAPH` nodes, the same ids as `stageGraph('semester')`). Re-read on resize. Read the **unzoomed** layout, and gate the reverse crossfade on the graph's camera being back at the semester (or scrub that camera; see cause 9).

### 6.5 Housekeeping that the smoothness depends on

- Mount the Map graph (hidden, `inert`) and fetch its chunk while the act plays: start it at the act's entry (e.g. `requestIdleCallback`), not at "frame within one screen". Its 150 ms `settleQuietly` must finish before `h > 0`.
- Start MA 242's camera move after the hold (or scrub it over the first part of Map), not at `MAP_ZOOM_AT = 0.05`.
- Frame: `overflow: clip; isolation: isolate` (WebKit rounded-clip fix; no programmatic scroll inside).
- Every value written is a pure function of `h`. The only one-way flags are "mounted" flags, which do not change pixels, so scrolling up plays the hand-off backwards exactly.
- Verify on a recording, scrubbing frame by frame at h ≈ 0.3, 0.55 and 0.7. Check: nothing outside the frame once paper > 0; rail appears as the clip clears it; the dots sit on the real graph's nodes at the crossfade. Test on a 120 Hz laptop and in Safari.

---

## 7. What I could and could not verify

- **Verified from code:** every root cause in §1 (line references), the overlapping fades (computed at 1440 × 900), the shared node ids between the constellation and `stageGraph('semester')`, the `data-node-id` attribute on 2D nodes, and the 150 ms synchronous settle.
- **Verified from sources:** the scroll-event lag under async scrolling (Mozilla), the three.js viewport/scissor pattern and the canvas `translateY(scrollY)` trick (three.js example, Lusion repo source), Flip.fit scrub timelines (Codrops, Osmo), Motion scroll clip-path and scale correction, clip-path not reliably composited (Chrome blog, WebKit bug), the WebKit rounded-clip escape and its `isolation: isolate` fix, Lenis + ScrollTrigger wiring, and CSS scroll-driven animation support.
- **Not verified:** the exact implementations on Lusion's, Igloo Inc's, Linear's or Stripe Sessions' own sites. No public write-ups of their canvas-to-card hand-offs turned up, and Codrops pages blocked automated fetches (search snippets only). The ~1-screen scroll distance is a heuristic from GSAP and Apple-style demos, not a measurement.
- **Needs a device recording:** the frame cost of a per-frame `clip-path` on the act screen in Safari, and whether the pinned overlap (S1) feels right on a trackpad versus a wheel.

---

## Sources

- Mozilla, Scroll-linked effects: https://firefox-source-docs.mozilla.org/performance/scroll-linked_effects.html
- three.js example `webgl_multiple_elements` (viewport/scissor, `translateY(scrollY)`): https://github.com/mrdoob/three.js/blob/dev/examples/webgl_multiple_elements.html
- three.js manual, Multiple Canvases Multiple Scenes: https://threejs.org/manual/en/multiple-scenes.html
- Lusion, WebGL-Scroll-Sync (absolute canvas + per-rAF offset, render padding): https://github.com/lusionltd/WebGL-Scroll-Sync
- Codrops, Inside HAOQI.DESIGN (DOM rect → `uRect` uniform, single loop): https://tympanus.net/codrops/2026/08/15/inside-haoqi-design-letting-dom-and-webgl-share-a-retro-futurist-stage/
- Codrops, Distortion and grain effects on scroll (`uBorderRadius` from computed style): https://tympanus.net/codrops/2024/07/18/how-to-create-distortion-and-grain-effects-on-scroll-with-shaders-in-three-js/
- Codrops, Consecutive Scroll Animations with One Element (Flip.fit + scrub): https://tympanus.net/codrops/2024/11/20/consecutive-scroll-animations-with-one-element
- Codrops, Shader.se scroll-driven WebGPU pipeline (render next scene early): https://tympanus.net/codrops/2026/05/19/80s-business-tech-seamless-scene-transitions-inside-shader-ses-scroll-driven-webgpu-pipeline/
- Codrops, The Architecture Behind Trionn (Lenis on gsap.ticker with three.js): https://tympanus.net/codrops/2026/07/15/the-architecture-behind-trionn-coordinating-gsap-three-js-lenis-and-web-audio/
- Osmo, Scaling element on scroll (GSAP Flip): https://www.osmo.supply/resource/scaling-element-on-scroll-gsap-flip
- GSAP ScrollTrigger: https://gsap.com/docs/v3/Plugins/ScrollTrigger · Flip: https://gsap.com/docs/v3/Plugins/Flip
- Lenis README: https://github.com/darkroomengineering/lenis
- Motion, scroll animations: https://motion.dev/docs/react-scroll-animations · layout animations (scale correction): https://motion.dev/docs/react-layout-animations
- Emil Kowalski, The magic of clip-path: https://emilkowal.ski/ui/the-magic-of-clip-path
- Chrome, Scroll-driven animations: https://developer.chrome.com/docs/css-ui/scroll-driven-animations · MDN timelines: https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_scroll-driven_animations/Timelines
- Chrome, Hardware-accelerated animation updates (clip-path pending): https://developer.chrome.com/blog/hardware-accelerated-animations
- WebKit bug 67950 (rounded overflow clip escaped by composited children): https://bugs.webkit.org/show_bug.cgi?id=67950
- Apple-style sticky stage write-up: https://ddingpy.github.io/mynote/posts/building-an-apple-style-scroll-experience-like-the-macbook-neo-page
