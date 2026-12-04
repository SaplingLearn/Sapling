# Showing many app pages "in pictures" without a cheap screenshot rail (2023–2026)

Research for a Sapling landing section that shows 8 app pages (Dashboard, Study guide, Flashcards, Notetaker, Calendar, Gradebook / Grades, Study rooms / Social, Library). Written 2026-12-03.

## 0. Method, evidence files, caveats

- **Live capture.** On 2026-12-03, headless Chromium (Playwright, from `frontend/`) loaded 33 live pages at 1440×900 and at 390×844 (iPhone 13 profile). It scrolled in half-viewport steps. At each step a DOM probe recorded:
  - media: tag, rendered size, natural size, and ratio `r` = rendered / natural;
  - transforms on large elements (2D/3D matrices, perspective, opacity);
  - sticky elements;
  - running animations (`document.getAnimations()`: name, duration, easing).
- **Interaction tests:** clicking through Linear's hero sidebar; mobile probes of Linear's and Notion's heroes; Apple tile styles; Capacities' cross-fade timing sampled once per second; a rough page-weight pass (content-length sums).
- **Archive.** Linear's 2023 hero was read from the Wayback Machine snapshot `web.archive.org/web/20230615000000/https://linear.app/`, including its CSS rules.
- **Evidence files**, in `shots/screens_showcase/`:
  - one contact sheet per site and viewport: `<site>__sheet_d.jpg` (desktop, every 900 px of scroll) and `<site>__sheet_m.jpg` (mobile);
  - full-resolution key frames in `frames/`;
  - the condensed probe output, `_probe_summary.txt` (`M` = media, `T` = transform, `S` = sticky, `ANIMS` = animations).
- **Caveats.**
  - Screenshots show the sites as they stood on 2026-12-03, not at launch.
  - Content-length weights under-count streamed or compressed scripts.
  - Headless rendering is slower than real GPUs.
  - Several sites changed since their award year: Amie is now an AI note-taker, Arc is a farewell letter, Kosmik is sunset, Mobbin dropped its 2023 tilted screen wall, and Opal opened a blocking discount modal.
- **Award status.** Awwwards blocks headless browsers ("Forbidden"), and guessed `/sites/<slug>` URLs mostly 404. So awards are given only where an Awwwards or Webby page was actually fetched. Everything else is marked **unverified**.

### Verified awards used below

| Site | Award | Date / score | Source |
|---|---|---|---|
| Shopify Editions Summer '24 (shopify.com/editions/summer2024) | Awwwards Site of the Day | 2025-01-04; 7.27 (Dev 7.24); "150+ updates through about 75 interactive graphics and videos" | https://www.awwwards.com/sites/shopify-editions-summer-24 |
| Shopify Editions Winter '24 | Awwwards Honorable Mention | 2024-02-12; "100+ product updates" | https://awwwards.com/sites/shopify-editions-winter-24 |
| Shopify Summer '23 Edition | Webby 2024 Honoree (Best User Experience); Nominee (Best Navigation/Structure) | 2024 | https://winners.webbyawards.com/2024/websites-and-mobile-sites/features-design/best-navigationstructure/283236/shopify-summer-23-edition |
| Cosmos (cosmos.so), by Unseen Studio | Awwwards Site of the Day | 2023-07-19; 7.56 (Dev 8.05) | https://www.awwwards.com/sites/cosmos |
| Reflect (reflect.app) | Awwwards Honorable Mention | 2023-05-11 | https://www.awwwards.com/sites/reflect |
| Opal, by Pixeto | Awwwards Nominee | 2025-07-19 | https://www.awwwards.com/sites/opal |
| Superlist, by Unseen Studio | Awwwards Site of the Day | 2021-04-19 (outside the window; context only) | https://www.awwwards.com/sites/superlist |
| Apple iMac page | Webby 2025 People's Voice, Best Visual Design – Function | 2025, from a search result only (page not opened) | https://winners.webbyawards.com/winners/websites-and-mobile-sites/features-design/best-visual-design-function |

- **Unverified, but the de facto references designers cite:** Linear, Apple's OS pages, Notion, Capacities, Heptabase, Things, Craft, Pitch, Gamma, Screen Studio, Clerk, Framer, Fantastical, Notion Calendar, Readwise Reader, Brilliant, Mobbin.
- **Godly** has no awards (it is a curated feed). I could not search it by slug, so Godly inclusion is unverified for every site here.

---

## 1. Why the rejected rail read as cheap (diagnosis with numbers)

The rejected section was a horizontal rail of full-app screenshots, each about 900 px wide, with the sidebar in every shot. It had prev/next arrows and captions ("Flashcard review", "Notetaker", "Study guide") under the heading "Everything a course needs."

Against the references, it fails on six counts:

- **Scale.** A full 1440 px app shot shown at 900 px is scale 0.625. App text at 12/13/14 px renders at 7.5/8.1/8.75 CSS px. No reference above ever shows product text below about 11.7 px on desktop. The lowest is Notion's hero at scale 0.9: 13 px becomes about 11.7 px.
  - Apple serves every crop at its exact display size (`r = 1.00` on all 44 images on the macOS page).
  - Linear renders its hero UI at 13 px with no scale.
- **Repeated chrome.** Sapling's SideNav is 200 px wide (`SIDE_NAV_EXPANDED = 200` in `components/SideNav.tsx`). At 0.625 it fills 125 px of every 900 px shot, so about 14% of each picture is the same sidebar, repeated on every page.
  - The best one-window sites (Linear, Capacities, Notion) show the sidebar once, and it does the switching.
  - Tile sites (Apple, Heptabase, Notion Calendar, Shopify Editions) show no chrome at all.
- **Uniform frames.** Every reference rail mixes sizes.
  - Apple alternates 696×452 and 372×452 tiles.
  - Shopify Winter '26 sets 563 + 274 + 274 px tiles side by side.
  - Craft and Pitch rotate or offset neighbours.
  - Equal cards turn a set of pages into an inventory (see the prior notes' "bento sprawl" critique in `../Award landing pages below the hero/product_ui_showcase.md`).
- **Whole page instead of one idea.** Every legible reference crops to one region or one component:
  - Apple: a Passwords list; a Safari corner that bleeds off the tile;
  - Heptabase: a "/" menu, a backlinks panel;
  - Notion Calendar: the time-zones column;
  - Shopify Editions: one prompt bar on a photo.
- **Manual arrows as the only motion.** Apple does keep small paddles (bottom right, beside a rail that bleeds off the viewport). But its tiles also stagger in on scroll (opacity 0→1, translateY 30→0 px, about 60–100 ms apart), and its big gallery auto-advances with a progress bar (`aap-animate-progress`, 6150 ms linear). The rejected rail had nothing but the arrows.
- **Captions as labels.** "Flashcard review" names a screen. Apple's captions are a bold lead-in sentence plus a grey continuation: 17 px / 21 px, grey `#86868b`, lead-in at weight 600 in ink. For example: "**Fix passwords with a click.** The Passwords app alerts you…". The caption says what changes for the user, not which page it is.

---

## 2. Pattern catalogue: references, behaviour, sizes, timing, mobile

### P1 — One window, many pages: the app's own nav is the picker

**Linear** — https://linear.app (award unverified; captured 2026-12-03)
- **Behaviour.** The hero is a full DOM app shell, 1320×720 inside a 1440×720 wrapper at x=60. Its sidebar items are live buttons. Clicking Pulse, Inbox, My issues, Reviews, Initiatives or Projects swaps the main pane to a different, complete page: a feed, a triage inbox with an issue, an issue list, a code review diff, an initiatives table, a project timeline.
  - The 6 screenshots all differ (md5).
  - The URL does not change and no dialog opens.
  - No transition animation was running 120 ms after a click, so the swap is effectively instant.
  - Ambient loops keep running: cursor blink 1250 ms; agent border sweep 2000 ms.
- **Type.** 13 px, the app's own size (`Inbox` = 13px). The pane is cropped at the window's bottom edge and fades into the page.
- **Mobile.** The same 1320×720 frame at `transform: scale(0.5)`, i.e. 660×360, `overflow:hidden`. It bleeds past the 390 px viewport. 13 px becomes 6.5 CSS px: legible only on retina, and the weakest point of the pattern. See `frames/linear_mobile_hero.jpg`.
- **Weight.** 5,035 DOM nodes, 0 videos, about 0.77 MB by content-length.
- Evidence: `linearhero__sheet_d.jpg`, `frames/linear_hero_*.jpg`.

**Capacities** — https://capacities.io (unverified)
- **Behaviour.** The hero holds one window with 8 stacked desktop screenshots: whiteboard, project garden, daily-note agenda, tasks board, PDF highlights, audio transcript, knowledge graph, trip. Each is a 900×564 webp rendered at 922×578, at x=762. The window bleeds 244 px past the right edge of a 1440 viewport. A phone or tablet in front swaps in step.
- **Timing.** About 3–3.5 s per page (sampled once per second). The cross-fade is `opacity .3s cubic-bezier(0.4,0,1,1)`.
- **Mobile.** 547×343 at x=45, still bleeding past the viewport, upscaled 1.40× from a 390 px source (slightly soft).
- **Weight.** About 1.12 MB, 24 images, 0 video, 1,605 nodes. This is the cheapest way to show 8 pages.

**Notion** — https://www.notion.com (unverified)
- **Behaviour.** The hero stage is DOM built at a fixed design size and scaled: a 1252×766 box at `scale(0.9)`, with the app window 1037×648 inside. It sits over a painterly image backdrop and has a visible pause button (prior notes).
- **Mobile.** The stage is 1056×638 at `scale(0.75)`, cropped to 358 px wide. Mobile shows the window's left part plus a dock, not a shrunk whole.

**Heptabase** — https://heptabase.com (unverified)
- **Behaviour.** A tab row (PDFs · Webpages · YouTube videos · Podcasts…) sits over one app window on a painted landscape. The app frame is 1180×738 at `scale(0.92)`.
- **Weight.** 11,840 DOM nodes and 24 canvases (heavy).

**Clerk** — https://clerk.com (unverified)
- **Behaviour.** A tab row (User Authentication · Multi-tenancy · Enterprise Authentication · Agent Authentication) above one live component stage.

**Pattern rule.** The sidebar or tab bar appears once and is the control. Pages render at 1:1 inside one frame; only the frame's edge crops them.

### P2 — Sticky list + one stage, or an auto-advancing gallery

**Framer** — https://www.framer.com (unverified)
- **Behaviour.** A sticky text rail (260×640, `top:120px`). Feature panels 930×640 slide in beside it, at opacity 0.73→1 and translateX −6.7→0 px as each reaches the viewport.

**Apple macOS 27 page** — https://www.apple.com/macos/ (title "macOS 27 Golden Gate"; Apple pages hold Webbys, but this page is not verified)
- **Behaviour.** "Explore what's new" is a paged gallery of 1260×680 cards, 87.5% of 1440. Each card has a video plus start-frame and end-frame JPEG stills. Dots and a play/pause sit under it.
- **Timing.** Auto-advance progress is `aap-animate-progress` 6150 ms linear per item. Cards enter at opacity 0→1 and translateY 30→0, scroll-linked and staggered (cards measured at 0.80 / 0.54 / 0.25 / 0.07 opacity at one scroll position).
- **Mobile.** Separate art-directed portrait cards at 420×480 (`*_small_2x.jpg`).

**Attio, Granola, Dia** — covered in `../Award landing pages below the hero/product_ui_showcase.md` §5. Attio: a 5-step sticky rail. Granola: before / during / after. Dia: 01–03 with crossfading windows.

### P3 — Zoomed crops: one detail per page, mixed sizes

**Apple caption-tile rails** — same macOS page
- **Sizes.** Tiles are 696×452 (wide) or 372×452 (narrow), mixed in one row, with a 20 px gap.
- **Crops.** Each crop is served at its display size (`r = 1.00`). A crop is a corner of a real window bleeding off the tile (Safari at its own UI size, "LE PUZZ" page), or a single component centred on a white tile (Passwords list, 13 px text).
- **Captions.** 17/21 px, bold lead-in plus a grey continuation, under the tile.
- **Navigation.** The rail bleeds off the right edge of the viewport. Paddles sit bottom right (33×60 hit area). No CSS scroll-snap; JS drives it.
- **Motion.** Tiles stagger in, opacity 0→1 and translateY 30→0.
- **Mobile.** Caption tiles become 260×316 with separate mobile crops.
- **Weight.** About 3.5 MB (2.45 MB of JPEG), 44 images, 1 video.
- Evidence: `frames/macos__d_04.jpg`.

**Notion Calendar** — https://www.notion.com/product/calendar (unverified)
- **Layout.** Warm-grey solid tiles. A 2-up row of 496×357 crops and full-width 1020×506 crops, as 2× images (`r = 0.50`).
- **Crops.** Each is one region of the calendar: the menu-bar dropdown, the scheduler with a mini month, the time-zones column, the command bar.
- **Motion.** None captured. Evidence: `frames/notioncal__d_02.jpg`.

**Pitch** — https://pitch.com (the Awwwards slug "pitch" is a different site; unverified)
- **Behaviour.** A horizontal sequence of step cards about 945×702: "(01) Create", "(02) Collab…".
- **Crops.** Each card holds a crop zoomed about 2×: the text toolbar reads at about 28 px, and a cropped "DESIGNING" headline is held by a selection box with a collaborator cursor.
- **Composition.** The next card peeks in at the right, rotated 3°.
- Evidence: `frames/pitch__d_04.jpg`.

**Heptabase "All the essentials, done right"**
- **Layout.** A 5×2 grid of tiles about 238×195. Each holds a single small component at roughly 1:1 (12–14 px): a slash menu, a backlinks list, a journal header with a date strip, a web-clipper popover, a highlight with a colour palette. An 18 px label sits below each tile.
- **Assessment.** It is legible because each tile is one component, not a page.
- Evidence: `frames/hepta__d_05.jpg`.

**Cosmos (SOTD 2023-07-19)**
- **Layout.** A feature rail of crops on grey: "Search by color" shows a colour chip; "Organize your inspiration" shows a "saved to" pill; "Hide AI" shows a toggle plus a grid.

**Things** — https://culturedcode.com/things/
- **Behaviour.** A giant tilted crop of the sidebar and a to-do, far above 1:1 scale, is used as a section opener. A device-family composition follows (see P5).

**Readwise Reader** — https://readwise.io/read
- **Behaviour.** An enormous tilted crop of highlighted article text is used as a section backdrop.

**Rules seen across P3**
- Each tile shows one idea.
- Crops render at 1:1, or enlarge 1.5–2× only when the crop is a single component.
- Crops bleed off the tile edge, so they read as a piece of a real page.
- Surfaces are solid (Apple white on `#f5f5f7`, Notion Calendar warm grey, Heptabase off-white).

### P4 — Chapter index + vignettes (many features, one long editorial page)

**Shopify Editions Summer '24** — https://www.shopify.com/editions/summer2024 (Awwwards SOTD 2025-01-04)
- **Index.** A sticky left chapter index, 286 px wide (about 20% of 1440): an accordion with "Top 10", "Expand across markets", "Sell online", "Sell in person"…
- **Panels.** A right column of 16:9 panels, 1148×646, on flat saturated fields (cyan, pink, yellow, black). Each has an uppercase title and a UI crop (phone, browser) or a video.
- **Media.**
  - At least 15 autoplay muted looping webm files at 1920 px, 5.4–12.7 s each.
  - Long videos (187–257 s) wait paused behind play buttons.
  - 29 `media-entrance` animations of 300 ms.
- **Length.** The page is about 50,000 px tall.
- Evidence: `ed24__sheet_d.jpg`, `frames/ed24__d_05.jpg`.

**Shopify Editions Winter '26** — https://www.shopify.com/editions/winter2026 (unverified)
- **Index.** Fixed left, I–XII in roman numerals: Sidekick, Agentic, Online, Retail, Marketing, Checkout, Operations, Shop app, B2B, Finance, Shipping, Developer.
- **Tiles.** Mixed widths in one row, 563 + 274 + 274 px, with differing heights (432 vs 475). Each is one UI moment at real size, for example a prompt bar ("Show this model sitting at a skatepark") on a photo or painting.
- **Captions.** A bold title plus two lines plus a "Read help doc" chip.
- **Motion.** `stagger-fade-in` 600 ms.
- **Mobile.** The index lives only in the hero and the menu. Vignettes stack in one column, close to full width.
- **Cost.** My headless capture took 30–60 s per screenshot here, against about 1 s on other sites, a sign of heavy WebGL and JS.
- **Brand note.** It uses glow halos, which Sapling would not.
- Evidence: `editions__sheet_d.jpg`, `editions__sheet_m.jpg`, `frames/editions__d_08.jpg`.

### P5 — Desktop / device composition with overlapping windows

**Apple macOS 27 hero**
- **Layout.** One composed picture of all devices, each as its own 1:1 image: MacBook 682×650 (bleeding off the left), iPhone 140×286, iPad 472×336, Vision Pro 312×172.
- **Motion.** The MacBook layer is offset 24 px.
- **Mobile.** Re-cropped 352×334 and 242×172 assets.

**Things**
- **Layout.** A Mac window, iPhone, iPad and Watch overlap in one 1000×1000 image at 2×. Every screen shows a different view (Today, a project, Upcoming).

**Readwise Reader, Capacities, Notion Calendar (closing)**
- **Layout.** A window plus a phone, overlapping.

**Craft** — https://www.craft.do
- **Layout.** Stacked and fanned document cards on solid colour fields: "Spaces / Folders & Tags / Collections" tiles; "Make it unmistakably yours" as a fanned row of document covers. Its hero window is a light skew: `matrix(1,0,0.105,1,…)` ≈ 6° skewX.

**Clerk**
- **Layout.** Live component images (720×506, 352×428) scattered around a live sign-in, offset by translate: x −248…+194 px, y −66…+216 px.
- **Motion.** The entrance is a spring written as CSS `linear()`, 1500 ms.

**Pattern rule.** One front window at 1:1. The others sit partly covered, at 60–90% of its size, as context. No device bezels are needed (Clerk, Craft); Apple and Things keep devices because they sell hardware-spanning apps.

### P6 — Stacked or fanned cards

**Brilliant** — https://brilliant.org (unverified)
- **Behaviour.** The hero's arc of tilted lesson cards is a single PNG (1584×477) shown at 1306 px. It scales up about 4% over 900 px of scroll (1306→1359 px).
- **Cost.** Cheap, but static: no live cards.

**Gamma** — https://gamma.app
- **Behaviour.** A curved (concave cylinder) marquee of slide cards, about 361–369 px each, across a 14,976 px track. Edge cards are rotated in Y about −28° and +20°.
- **Assessment.** It works only because slides are big-type visuals. App screens would not read at 365 px.

**Shopify Editions Winter '26** — cards drop in fanned from the top of the viewport before a section (`frames/editions__d_04.jpg`).

**Craft** — the fanned covers row (above).

### P7 — Tilted plane or screen wall that straightens

**Linear 2023 hero** — archived https://web.archive.org/web/20230615000000/https://linear.app/
- **CSS.**
  - Container `.dxsLAN { perspective: 2000px }`.
  - Image wrapper (1294×605) `.kuGJXQ { transform: rotateX(25deg); transition: transform 400ms ease-out; margin-top:128px }`.
  - `.kuGJXQ.visible { animation: gfyCUb 1400ms ease forwards; animation-delay: calc(var(--base-delay) + 400ms) }`.
  - Keyframes: `0% rotateX(25deg)` → `25% rotateX(25deg) scale(0.9)` → `60%,100% none`.
- **Assessment.** A one-shot entrance on view, not scroll-scrubbed. It is the canonical "straightens" move.

**Aceternity "Container Scroll Animation"** — https://ui.aceternity.com/components/container-scroll-animation (MIT, widely copied; values from public copies on GitHub)
- **Values.**
  - `rotateX` 20→0 over the container's scroll.
  - `scale` 1.05→1 on desktop, 0.7→0.9 on mobile (≤768 px).
  - `translateY` 0→−100.
  - `perspective: 1000px`.
  - Card `h-[30rem] md:h-[40rem]`, border 4 px, `rounded-[30px]`.

**Aceternity "Hero Parallax"** — https://ui.aceternity.com/components/hero-parallax
- **Layout.** Three rows of 5 cards (`h-96 w-[30rem]`) in a `h-[300vh]` section with `perspective:1000px`.
- **Values over the first 20% of scroll.** rotateX 15→0, rotateZ 20→0, translateY −700→500, opacity 0.2→1.
- **Rows.** translateX 0→±1000 across the whole scroll.
- **Spring.** `{stiffness:300, damping:30}`.

**Pitch** — a full-width plane rotating in X from about 85° to about 63° over 900 px of scroll (matrix3d cos 0.079→0.455). Slide rows drift about −26 px per 450 px of scroll. The hero backdrop is a dim wall of slides.

**Assessment.** UI is unreadable while tilted, and the Aceternity values now read as template defaults. A short Linear-style entrance on one window is the defensible use.

### P8 — Scroll-scrubbed camera over one composite

**Screen Studio** — https://screen.studio (unverified)
- **Behaviour.** The hero recording (1126×633, 78% width) scales 1.0→0.63 over about 1,800 px of scroll, while the editor frame scales 1.08→1.0 and fades 0→1. The timeline strip translates −994→−688 px. A camera pull-back from screen to editor follows.
- **Media.** A rail of 745×420 video clips. Every video has `autoplay=false` and plays in view.
- **Copy.** The page's own line: "Nothing stays too small to read."

**Mobbin** — https://mobbin.com
- **Behaviour.**
  - Hero video 1045×641 (72.6%) from a 3518 px wide, 10 s loop with a webp poster.
  - A 7,360 px strip of screens drifts with scroll at about −0.075 px per px.
  - A "slot" holds stacked videos (shopify-editions / luma / aside): one plays while the others wait paused.

**Mercury** — the push-in from desk to laptop to UI, scrub video (prior notes).

**Rule.** The camera moves only via `transform` on one container. The prior notes cover CSS scroll-driven animations (Safari 26 and Chrome 115+) as the off-main-thread option.

### P9 — Marquee of real-size fragments

| Site | Speed (ms per loop) | Track width |
|---|---|---|
| Cosmos | 56,000, linear, infinite; two rows in opposite directions | 5,184 px |
| Clerk (mobile) | 44,000 / 57,000 / 100,000 | |
| Akiflow | 40,000 | |
| Fantastical | rows of real widgets (Today, month, weather), scroll-driven | |

- **WCAG 2.2.2.** Anything that moves for more than 5 s beside other content needs a pause control. Mercury and Notion expose one (prior notes).

### P10 — Infinite canvas or pan

- **tldraw.dev** — a live, operable tldraw canvas embedded in the hero (651×347), with its real toolbar at `scale(0.8)`.
- **Cosmos hero** — a WebGL canvas (1440×900) field of floating image tiles around the headline.
- **Heptabase** — a 3943×3831 canvas layer.
- **Milanote** — the hero board, behind it a giant skewed board composite at `matrix(1.97,−0.25,0.33,1.48)`, 3143×1714.
- **Assessment.** Used by canvas products to show the canvas itself. Sapling's canvas is the knowledge graph, which the landing already shows.

### P11 — Contact sheet that expands

- **Heptabase essentials grid** — a grid of crops (see P3).
- **Linear features index** — the "Projects +", "Pulse +" lists (prior notes).
- **Sapling's own `landing-v5/Gallery.tsx`** — marquee rails of 8 bespoke cards that FLIP open into a feature lab. Given the owner's "too many cards" reaction, this is a pattern to avoid repeating.

---

## 3. How the best sites avoid the "small unreadable screenshot"

| Site | Method | Effective text size |
|---|---|---|
| Linear desktop | DOM at 1:1, cropped by the window edge | 13 px |
| Linear mobile | same frame at `scale(0.5)`, cropped | about 6.5 px (avoid) |
| Notion desktop / mobile | DOM stage at `scale(0.9)` / `scale(0.75)` plus crop | about 11.7 / 9.75 px |
| Apple | exact-size JPEG crops per breakpoint; one detail per tile | native |
| Capacities | 900 px screenshot at 922 px; window bleeds off the edge | about 1.02× |
| Pitch | about 2× zoom on one toolbar or headline | about 28 px |
| Heptabase grid | one tiny component per tile | about 12–14 px |
| Shopify Editions | one component (a prompt bar) over an image | real size |
| Granola (prior notes) | simplified window, title enlarged | 24 px title |

**Rules distilled**
1. Crop, don't shrink. Show about 30–60% of a page at 1:1 rather than 100% at 60%.
2. Show chrome (sidebar, tab bar) at most once on the whole section, and only when it is the control.
3. Enlarge only single components (1.5–2×); never enlarge a whole page.
4. Art-direct mobile: separate portrait crops (Apple 420×480 and 260×316), or render the component's real mobile layout. Never scale the desktop frame below about 0.75.
5. Use mixed sizes and bleed. Tiles in 2 widths, crops running off tile edges, the rail running off the viewport edge.
6. Annotate by focus, not arrows. Across 33 sites I saw no arrows or callouts on UI. Focus comes from crop choice, one bright component over a dim or painted field (Shopify), or a cursor (Pitch, Mercury).
7. Captions: a bold lead-in sentence plus one grey sentence (Apple 17/21 px). Shopify Editions uses the same with a "Read help doc" chip.
8. Plausible, specific invented data (prior notes: Granola "Northwind Sync", Linear "Faster app launch").

**Supporting sources**
- SSW rule: "If people can't see what you're showing, your message gets lost"; crop to what is relevant. https://ssw.com.au/rules/do-you-avoid-having-unreadable-screenshot-galleries-aka-thumbnails/
- Shopify Engineering, Ilana Beer, 2020-10-07, "Images as Code":
  - moved marketing UI from screenshots to simplified HTML "UI illustrations" because screenshots were "outdated" and re-capturing them per domain was "extremely inefficient";
  - fixed design width scaled with a `ScaleContentAsImage` helper using `transform: scale()`, with a placeholder holding the layout;
  - `role="img"` + `aria-label` on the container, `aria-hidden` on the scaled DOM;
  - served 35+ localised domains.
  - https://shopify.engineering/images-code-representing-localized-evolving-products-marketing-pages
- Freshvanroot / TechSmith on simplified UI (SUI). Vendor sources, so weak evidence. https://freshvanroot.com/blog/create-simplified-screenshots-for-your-landing-page/ ; https://www.techsmith.com/blog/simplified-user-interface/

---

## 4. Live DOM vs images vs video: when, and what it costs

| Medium | Who | When they use it | Measured cost (rough) |
|---|---|---|---|
| Live DOM app shell | Linear, Notion, Clerk, Tana, tldraw.dev, Heptabase | the UI must change state, be clicked, or stay current with the product | Linear: 5,035 nodes, 0 video, about 0.77 MB. Heptabase: 11,840 nodes, 24 canvases. |
| Exact-size images | Apple, Notion Calendar, Capacities, Brilliant, Things, Craft | static crops, compositions, the cheapest multi-page cross-fade | Capacities: about 1.12 MB, 24 images. Apple: about 3.5 MB, 2.45 MB of it JPEG. |
| Video loops | Shopify Editions, Gamma, Mobbin, Screen Studio, Tana (people tiles) | physical or camera motion, screen recordings, long feature lists | Editions Summer '24: 15+ webm loops at 1920 px. Gamma: 4 loops of 20–25 s at 1178 px. Mobbin: hero video 3518 px wide. |

**Practices observed**
- **Video.**
  - Mobbin, Screen Studio and Editions keep non-current videos `paused` with `videoWidth 0` until near view (lazy).
  - Apple pairs each video with start-frame and end-frame stills, so reduced motion and loading states show a frame.
- **DOM showcases.**
  - Linear's is not `aria-hidden`. Attio, Granola, Cursor and Raycast hide theirs (prior notes).
  - Shopify's 2020 method (role=img label plus aria-hidden on the inner tree) is the documented pattern for a decorative stage.
- **Sapling rule.** Real components on fixture data is the owner's rule. That matches the DOM column.
  - Mount only the visible page plus the next.
  - Reserve the box with a fixed aspect ratio.
  - Wrap inactive pages in React 19.2 `<Activity mode="hidden">` or unmount them.
  - Use exact-size image snapshots only for reduced-motion or no-JS posters, and for mobile if a component's mobile layout is not presentable.

---

## 5. Which patterns fit Sapling, ranked, with layouts

**Constraints.**
- Real components on fixture data.
- Solid surfaces, no glass or glow (so no Shopify halos, Reflect glow or Gamma sky).
- Slow, purposeful motion.
- Sentence case.
- No logo walls.
- The page already has one pinned stage (graph → tutor → quiz → grown graph), so another pinned stage risks repetition.
- 8 pages: Dashboard, Study guide, Flashcards, Notetaker, Calendar, Grades, Study rooms (Social), Library.
- SideNav is 200 px expanded / 64 px collapsed.
- Shared motion tokens (from the references and the emil-design-eng skill):
  - entrance 600–900 ms, `cubic-bezier(0.16,1,0.3,1)`;
  - swap cross-fade 200 ms out / 320 ms in;
  - stagger 60 ms;
  - auto-advance dwell 6–7 s (Apple measured 6.15 s; Capacities' 3.5 s felt fast in review);
  - only `transform` and `opacity` animate.

### Rank 1 — "One window, the real nav is the picker" (P1, with a P7 entrance)
**Why.**
- It answers every failure of the rejected rail: the sidebar appears once and does the navigating; pages render at 1:1; one large frame; it is interactive and the motion tells a story.
- It is the same move as Linear's hero, which is built the way the owner prefers (DOM, not screenshots).
- It does not pin.

**1440×900**
- **Heading.** Section padding 120 px top. A sentence-case h2 (40–48 px, 1–2 lines) at x=80, then a 40 px gap.
- **Window.** x=80→1360 (1280 wide = 88.9%), height 720, radius 14, 1 px solid border token, solid surface, no blur shadow.
- **Inside the window.**
  - The real SideNav at 200 px, listing only the 8 showcased pages.
  - The main pane, 1080×720, renders the active page at app density (13–15 px) with fixture data, clipped by the window's bottom edge. No fade is needed on a solid surface; a 48 px fade to the page colour is optional.
- **Below the window** (24 px gap).
  - A 16 px caption: page name in semibold plus one muted sentence. It changes with the page and cross-fades 200 ms.
  - A right-aligned 14 px "Pause" / "Play" text button.

**Behaviour**
- At 50% in view, the window enters as Linear 2023 did, softened: parent `perspective:2000px`, `rotateX(18deg) scale(0.96)` → `none`, 1200 ms `cubic-bezier(0.16,1,0.3,1)`, opacity 0→1 over the first 300 ms. It runs once.
- Then autoplay: 6.5 s per page. A 2 px progress hairline under the active nav item fills linearly.
- Swap: the outgoing pane goes opacity 1→0 over 200 ms; the incoming pane goes opacity 0→1 with translateY 8→0 over 320 ms ease-out; the active nav pill slides (FLIP) over 280 ms.
- Any click, keypress or hover-dwell over 1 s on a nav item jumps there and stops autoplay ("click takes over", Fern in the prior notes).
- Out of view, it pauses; on return it resumes on the same page.
- Reduced motion: no tilt and no autoplay; clicks cross-fade in 150 ms.

**390×844**
- **Heading.** 28–32 px at x=16, then a 20 px gap.
- **Chip row.** A horizontally scrolling row of 8 page chips: height 36 px, 14 px text, 8 px gaps, scroll-snap, 16 px side gutters, active chip filled. This replaces the sidebar.
- **Pane.** 358×600, radius 12, rendering each page's own mobile layout at 1:1. Do not scale the desktop frame down (Linear 0.5 → 6.5 px; Notion 0.75 → about 9.75 px).
- **Input.** Swipe on the pane changes page (30% threshold). Autoplay is off by default on mobile; there is a Play button.
- **Caption.** 15 px, below the pane.

**Risks**
- The real pages need presentable fixture data at 1080×720 and at 358×600.
- Mounting cost: lazy-mount the active page plus the next, wrap the rest in `<Activity mode="hidden">`, and reserve the box.

### Rank 2 — "Desk composition: all pages in one picture" (P5 + P6)
**Why.**
- It is the literal reading of "the pages we had, shown in a picture": one composed tableau, each page a different size, the most important in front.
- It gives the visual variety the rail lacked.

**1440×900**
- **Stage.** 1280×760 at x=80. Eight windows, each a 1:1 crop of one page's main region with no sidebar: solid surface, 1 px border, radius 10, no blur shadow (a 1 px offset border at most).
- **Example layout** (each window keeps at least 60% visible; overlaps 15–30%):
  - Dashboard 600×400, front centre (x≈340, y≈180).
  - Study guide 360×520 portrait, left (x≈40, y≈60).
  - Calendar 460×300, top right (x≈800, y≈40).
  - Flashcards 340×220 (one card plus controls), right (x≈960, y≈380).
  - Notetaker 420×320, lower left (x≈120, y≈440).
  - Grades 420×240, lower right (x≈760, y≈520).
  - Study rooms 300×380 (4 chat lines), far right (x≈1100, y≈200).
  - Library 380×260 (one shelf row), bottom centre (x≈440, y≈560).
- **Labels.** Each window carries a 12–13 px page-name tab on its top edge.

**Behaviour**
- Pinned for 100 vh only.
- At entry, all 8 are a tidy centred stack (8 px offsets, rotations −1.5° to +1.5°).
- Over the first 60% of the pin, each moves to its slot (translate plus rotate→0) on a scroll-scrubbed progress eased with `cubic-bezier(0.33,1,0.68,1)`. Each window's progress range is offset by 4% (stagger).
- The remaining 40% holds the picture still.
- Hover or focus raises a window to the front: z-index plus translateY −4 px, 180 ms ease-out. No dimming of the others.
- Optional: click opens Rank 1's window on that page.
- Reduced motion: the final composition, static.

**390×844**
- **Stack.** A sticky card stack, one card per page: 358×480 cards, each a 1:1 crop of the page's mobile layout with a 13 px page-name top bar.
- **Scroll.** Cards stick at `top: 72px + i×10px`; the next card slides over the previous one. About 50 vh of scroll per card, so roughly 3,400 px for 8.
- Alternatively, cut to 5 cards and list the other 3 as a single text line.

**Risks.** Layering can tip into "collage clutter". Keep exactly one front window, and keep the others at 60–90% of its size.

### Rank 3 — "Crop rail, done the Apple way" (P3)
**Why.**
- The lightest build and the closest to what was there, with the root causes fixed.
- The owner may recognise it as "the rail again", so present it as a contrast, not a default.

**1440×900**
- **Heading** at x=80, then a 40 px gap.
- **Rail.** Starts at x=80 and bleeds past the right viewport edge. Tiles alternate 696×452 and 372×452, with a 20 px gap.
- **Tiles.** Radius 20. Each tile is a solid surface tinted per page, from the brand palette.
- **Crops.** Each tile holds ONE live component crop at 1:1, either bleeding off the tile's right or bottom edge or centred alone. Examples:
  - Dashboard: the mastery-this-week panel;
  - Study guide: one section with a check question;
  - Flashcards: one card mid-flip;
  - Notetaker: a note with a linked concept chip;
  - Calendar: three day columns;
  - Grades: a weighted-category breakdown;
  - Study rooms: four messages;
  - Library: one shelf of documents.
- **Caption** under each tile: 17/22 px, a bold lead-in sentence plus a muted continuation, at most 3 lines.

**Navigation**
- Native horizontal scroll (trackpad, shift-wheel, drag), with `scroll-snap-type:x proximity` and `scroll-padding-left:80px`.
- A 2 px scroll-progress line under the rail instead of arrows. Paddles are optional; the owner disliked them.

**Motion**
- Tiles stagger in on vertical scroll: opacity 0→1, translateY 30→0, 60 ms apart, 600 ms.
- Each live component plays one beat (4 s or less) when its tile is at least 60% visible, then holds. No loops.

**390×844**
- Tiles 300×380 (Apple uses 260×316 and 420×480), 16 px gutter, 42 px of the next tile peeking.
- Art-directed mobile crops; 15 px captions.

### Rank 4 — "Chapter index + vignettes" (P4, after Shopify Editions Summer '24, SOTD)
**Why.**
- It treats 8 pages as chapters of one semester and scales to more pages later.
- Award-backed for "many features on one page".
- It is long, so use it only if the section should carry real explanation.

**1440×900**
- **Index.** Sticky left at x=40, `top:120`, 220 wide. Eight 20 px sentence-case page names, 30 px line height. The active name is ink; the rest are muted, with a 2 px tick beside the active one. No numerals: the pages are not a sequence.
- **Content column** x=300→1360 (1060).
  - Per page, one vignette group: a primary tile 640×440 plus an optional secondary tile 400×300 whose top is offset 60 px (staggered tops, as on Editions Winter '26).
  - Each tile is a 1:1 live crop on a solid tinted surface, with a bold title plus one sentence below.
  - Groups are spaced by 120 px.
- **Length.** About 600–700 px per page, so about 5,000 px for 8. With a single tile per page, about 4,000 px.
- **Motion.** Tile entrance opacity 0→1 and translateY 24→0 over 600 ms, once (Editions `stagger-fade-in` 600 ms). The index highlight cross-fades over 200 ms.

**390×844**
- The index becomes a 48 px sticky top bar showing the current page name plus "n of 8", with a dropdown to jump.
- Tiles are 358 wide in each page's mobile layout; 15 px captions.

### Rank 5 — "Camera over one study map" (P8)
**Why.**
- The boldest and most "award-like": every page lives on one large surface and a camera travels between them.
- But it adds a second long pinned section and is the heaviest build. Keep it in reserve.

**1440×900**
- **Stage.** A pinned 100 vh stage. One canvas of 3840×2400 in the page colour. Eight page regions, 1100×700 each (main content only, at 1:1), placed in a 3×3 grid with gaps of 120 px. The centre cell holds the grown knowledge graph or the tree, tying back to the hero.
- **Scroll length.** 8 stops × 50 vh, plus a 100 vh overview: about 500 vh (about 4,500 px).
- **Camera.** Only `translate3d` and `scale` on the canvas container.
  - Each stop frames one page at scale 1, centred (170 px side margins, 100 px top and bottom).
  - Between stops, scale dips to 0.6 at the midpoint and returns to 1: zoom out, pan, zoom in. Each segment is eased with `cubic-bezier(0.65,0,0.35,1)` on the scrubbed progress, with light smoothing (lerp 0.12).
  - The last stop zooms out to scale 0.33, the whole map: 3840 → 1267 px wide.
- **Caption.** Fixed at stage bottom-left (x=80, y≈820): page name 18 px plus one sentence. It cross-fades over 200 ms at each stop.
- **Mounting.** Only the framed page and its neighbours are live; the rest are skeletons or snapshots.
- **Reduced motion.** The static overview, with click-to-open each page at 1:1.

**390×844**
- No camera.
- A vertical scroll-snap sequence of full-height page slides, 358×640, each in its mobile layout, labelled above. It ends on the map overview as a static image.

### Low fit for Sapling
- **Tilted screen wall or hero parallax (P7 as a grid).**
  - Illegible while tilted.
  - The Aceternity values (rotateX 15–20°, rotateZ 20°, `h-[300vh]`) read as template defaults.
  - Shadows and depth fight "solid surfaces".
  - Keep only the single-window entrance in Rank 1.
- **Endless marquee (P9).** Perpetual motion conflicts with "slow, purposeful" and carries a WCAG 2.2.2 pause duty. At most a thin, real-size strip under another pattern.
- **Infinite canvas pan (P10).** Competes with the knowledge graph, which is already the product's canvas moment.
- **Contact sheet that expands (P11).** It is cards plus a click before anything can be read, and Sapling already tried it (Gallery.tsx FLIP).

---

## 6. Gaps and uncertainty

- **Awards.** Awwwards blocks headless browsers, and slug guesses 404, so most of the strongest product references here are unverified. Only Shopify Editions (Summer '24 SOTD, Winter '24 HM, Summer '23 Webby Honoree), Cosmos (SOTD 2023), Reflect (HM 2023) and Opal (Nominee 2025) are verified. FWA and CSS Design Awards turned up no matches for these sites. I did not check Godly.
- **Linear.** Its hero swap looked instant, but I did not record video, so a sub-120 ms transition is possible. Its 2023 tilt values come from the archived CSS; how it looked live is inferred.
- **Not measured.**
  - Contrast of captions over photo backdrops.
  - Real-device frame rates. Weights are content-length sums from one unthrottled run.
- **Dwell times.** The 6.5 s autoplay dwell, the 50 vh per stop and the window sizes in §5 are design judgements drawn from the measured references (Apple 6.15 s, Capacities about 3.5 s; Apple tiles 696/372×452; Linear window 1320×720), not tested with Sapling users.
- **Mobile layouts.** I did not check whether each Sapling page's real mobile layout is presentable at 358 px. That is a prerequisite for Ranks 1–4 on mobile.

## Sources (URLs visited or fetched)
- Live sites:
  - Product homepages: https://linear.app · https://capacities.io · https://www.notion.com · https://heptabase.com · https://clerk.com · https://www.framer.com · https://www.craft.do · https://culturedcode.com/things/ · https://readwise.io/read · https://pitch.com · https://gamma.app · https://brilliant.org
  - Apple OS pages: https://www.apple.com/macos/ · https://www.apple.com/ipados/
  - Shopify Editions: https://www.shopify.com/editions/summer2024 · https://www.shopify.com/editions/winter2026
  - Other product pages: https://www.notion.com/product/calendar · https://screen.studio · https://mobbin.com · https://www.cosmos.so · https://tldraw.dev · https://milanote.com · https://flexibits.com/fantastical · https://cleanshot.com
  - Productivity apps: https://www.sunsama.com · https://www.akiflow.com · https://tana.inc · https://reflect.app · https://www.superlist.com · https://amie.so · https://arc.net · https://www.opal.so · https://www.relume.io · https://www.kosmik.app
- Archive: https://web.archive.org/web/20230615000000/https://linear.app/
- Award pages: listed in §0.
- Components: https://ui.aceternity.com/components/hero-parallax · https://ui.aceternity.com/components/container-scroll-animation (values read from public copies via `gh search code`: github.com/cameronking4/ReplyGuy-clone `components/ui/hero-parallax.tsx`; github.com/subhadeeproy3902/mvpblocks `components/ui/container-scroll-animation.tsx`)
- Writing:
  - Shopify Engineering, "Images as Code" (2020): https://shopify.engineering/images-code-representing-localized-evolving-products-marketing-pages
  - Shopify, "How we built the Boring Edition": https://www.shopify.com/news/how-we-built-boring-edition
  - SSW readable-screenshots rule: https://ssw.com.au/rules/do-you-avoid-having-unreadable-screenshot-galleries-aka-thumbnails/
  - Prior Sapling notes: `../Award landing pages below the hero/product_ui_showcase.md`
