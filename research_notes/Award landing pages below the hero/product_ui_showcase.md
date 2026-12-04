# Showing the real product UI below the hero: treatments, legibility, pacing and build (2024–2026)

Method note. Most of the evidence below comes from looking at the live sites. On 2026-12-03 I took headless Chromium screenshots at 1440×900 while scrolling 19 product landing pages: Linear, Granola, Attio, Raycast, Cursor, Mercury, Superhuman, Stripe, Notion, Family, Vercel, v0, Lovable, Claude, Duolingo, Perplexity, Dia, Framer and Rive. The per-viewport PNGs and one contact sheet per site (`<site>__sheet.png`) are in `shots/product_ui/` next to this file. I then ran three DOM probes with Playwright and saved the raw output beside the shots. The first (`_probe.json`) checked whether a showcase is live DOM text and how it is exposed to assistive technology, with and without `prefers-reduced-motion`. The second listed pause and replay controls and whether videos pause once they leave the viewport. The third measured script and media weight, long tasks and layout shift. Page-level DOM facts are in `_facts.json`. A screenshot or probe result describes a site as it stood on that date, not when its design launched. Where an article gives a launch date, I quote it. Lovable returned a Cloudflare challenge page, and Perplexity and v0 rendered app shells with no marketing scroll, so those three add little. I did not capture Arc, Height or Campsite.

## Which treatments do leading sites use to show real UI, with examples?

### Takeaway
The leading pages in late 2026 mostly show their UI as live DOM rebuilds of the product, running on invented data at the product's own type size. The usual frames are a sticky narrative rail with one product canvas beside it, or short scripted replays inside lightly framed windows. Video is used for physical or cinematic moments (Mercury, Family, Notion). Fully operable sandboxes are rarer and usually sit one click away from the page (Mercury's ungated demo) rather than inline. Bento grids survive at big brands (Stripe, Superhuman), but now with real UI inside the tiles.

### Cited Findings

**1. Live DOM replicas of the product UI on invented data.** This is the dominant treatment among the design-led sites.
- Linear's hero and all four feature sections ("Intake and integrations", "Planning and monitoring", "AI and automations", "Build, review, and ship") are rendered UI: an issue view with an agent side panel, a Slack-style thread over a board, a roadmap with a cycle-time scatter chart, agent windows, and a review queue next to a code diff. The probe found the UI text (for example "isFullySynced" in the diff and "Faster app launch" in the hero issue) as DOM spans at 13px. The page has no `<video>` and only one large image. — [linear.app](https://linear.app); [contact sheet](shots/product_ui/linear__sheet.png); [probe output](shots/product_ui/_probe.json)
- Department of Product (Rich Holmes, March 9, 2026) describes Linear's homepage as "embedding live widgets that bring each step of the process to life". It also lists "Linear's embedded product demo that works without signing up" and Stripe's "live expandable modals" as notable components. The rest of the article is paywalled. — [Department of Product](https://departmentofproduct.substack.com/p/deep-homepage-ux-explored)
- Attio's showcases (a companies table with ICP scores, an email draft, a workflow graph, a deal pipeline, a forecast chat, account-health charts) are DOM. The marker text "Companies to work" sits in a 14px span. The page has no videos and no large images. — [attio.com](https://attio.com); [contact sheet](shots/product_ui/attio__sheet.png)
- Granola's note windows ("Q3 GTM sync", "Northwind Sync") are DOM sitting on photographic backgrounds, which are the page's six large `.webp` images. — [granola.ai](https://www.granola.ai); [contact sheet](shots/product_ui/granola__sheet.png)
- Cursor's windows (desktop app, CLI, Slack thread, an agent inbox) are DOM. "Mission Control Interface" is an `<h2>` inside a demo window. They sit on painted landscape backgrounds served as images. — [cursor.com](https://cursor.com); [contact sheet](shots/product_ui/cursor__sheet.png)
- Raycast's clipboard-history window, AI chat and snippet expansion are DOM inside a dark macOS-desktop frame. — [raycast.com](https://www.raycast.com); [contact sheet](shots/product_ui/raycast__sheet.png)
- Blutui (Ruslan Courtman, 6 October 2026) rebuilt its real screens as HTML/CSS "cutouts" for its marketing site. The reasons given: "A static image only shows one moment", and with several cutouts on one page, code "kept the page faster and lighter" than video. — [Blutui](https://www.blutui.com/articles/how-we-created-our-cutouts)
- Rauno Freiberg's write-up of Vercel's October 2023 homepage describes a "Conformance" widget (score 9.5, 34 issues) and analytics graphs built as product demos in code. The hero is CSS grid lines, SVG and a gradient, with no client-side code. — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)

**2. Interactive sandboxes the visitor can operate.**
- Mercury puts a "Launch demo" button in its header and at the foot of its feature list. Jonathan Simcoe's post "Designing in the open" (March 16, 2026) describes it as a "fully public demo" needing no contact details or signup. It grew out of an internal environment called Mock, "where engineers tested live experiences by adding variables to a URL to simulate user states", so it always reflects the current product. The demo lives at demo.mercury.com/home. — [Mercury blog](https://mercury.com/blog/designing-in-the-open); [mercury.com](https://mercury.com); [contact sheet](shots/product_ui/mercury__sheet.png)
- Fern rebuilt its hero demo four times in 81 commits. In the version that shipped, "Clicking takes over from the auto-play", and a brand picker rethemes a live docs site with the visitor's own logo and colours "in about three seconds". The team says this version "finally answered 'what do I actually get?' before signup". — [Fern](https://buildwithfern.com/post/building-fern-site.md)
- Claude's product overview page has a sentence configurator: "I'm in [Marketing] and I need to make the [Campaign readout]", with a role list (Marketing, Sales, Finance…) and a task list (Asset creation, QBR deck, Month-end close…). Choosing an option swaps in a real output. Four of those outputs are HTML artifacts embedded as iframes from `assets.claude.ai/brand/artifacts/product/overview/*.html`, for example `feedback-digest.html` and `h2-reforecast.html`. — [claude.com/product/overview](https://claude.com/product/overview); [contact sheet](shots/product_ui/claude__sheet.png); [DOM facts](shots/product_ui/_facts.json)

**3. Scripted replays that run when scrolled into view.**
- Claude pairs a time-of-day rail (8 AM, 12 PM, 4 PM) with one composer that types a task prompt over a coloured, contour-patterned panel ("After each of my meetings this week, read the transcript and pull out action items…"). Under the panel sit "Modify prompt" and "Replay" buttons and a dock of connector icons. The probe found the accessible name "Replay the demo". — [claude.com/product/overview](https://claude.com/product/overview); [contact sheet](shots/product_ui/claude__sheet.png)
- Granola types into its chat composer on screen ("What did I promise to do in my m|"), and its meeting window fills in notes as you scroll through the phases. — [granola.ai](https://www.granola.ai); [contact sheet](shots/product_ui/granola__sheet.png)
- Linear's agent panels show staged states ("Thinking…", "Worked for 12 sec", "Setting up DRV/rideshare-app…"), which read as a replay of an agent working. — [linear.app](https://linear.app); [contact sheet](shots/product_ui/linear__sheet.png)
- Fern's second version had an auto-playing cursor walk through each tab inside real window chrome (a Mac terminal, Slack, a GitHub PR). It "still felt like a slideshow", so they cut it. — [Fern](https://buildwithfern.com/post/building-fern-site.md)

**4. Scroll-scrubbed walkthroughs.**
- Mercury's hero is driven by scroll. A desk on a misty ridge pushes in to a laptop showing the dashboard, and then the page moves into real-looking account UI. The videos are `hero-scrub-lg.mp4` and `flow_1…4.mp4`, all with `autoplay` off, with `hero_start_frame_xl.jpg` and `hero_end_frame_xl.jpg` stills served beside them. — [mercury.com](https://mercury.com); [DOM facts](shots/product_ui/_facts.json); [contact sheet](shots/product_ui/mercury__sheet.png)
- Codrops published "Sticky Grid Scroll" in March 2026, which builds a scroll-driven grid inside a sticky stage with GSAP ScrollTrigger. — [Codrops](https://tympanus.net/codrops/2026/03/02/sticky-grid-scroll-building-a-scroll-driven-animated-grid/)
- CSS scroll-driven animations (`animation-timeline: view()`) shipped in Safari 26.0 (September 15, 2025). WebKit notes that `animation-timeline` must be declared after the `animation` shorthand or it is reset. — [WebKit guide](https://webkit.org/blog/17101/a-guide-to-scroll-driven-animations-with-just-css/); [Safari 26.0 features](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/)

**5. Sticky feature switchers (a text list on one side, the UI on the other).**
- Attio keeps a five-step left rail fixed ("Build pipeline", "Convert leads", "Run sales motions", "Forecast revenue", "Retain and expand"), highlights the active step, and scrolls the matching UI panels past it on the right. — [attio.com](https://attio.com); [contact sheet](shots/product_ui/attio__sheet.png)
- Granola's rail is "Before the meeting / In the meeting / After the meeting", each with one window. — [granola.ai](https://www.granola.ai)
- Dia's rail is numbered 01–03 ("Start your day two steps ahead", "Synthesis you'll actually use", "Find the answer without hunting it down"), with browser windows crossfading on the right. — [diabrowser.com](https://www.diabrowser.com); [contact sheet](shots/product_ui/dia__sheet.png)
- Mercury uses an accordion: "Business banking & more", "Cards & expense management", "Payments & invoicing", "Accounting". The open item has a sentence of copy, and a zoomed accounts list with a moving cursor sits on the right. — [mercury.com](https://mercury.com)
- Claude's time-of-day rail works the same way. — [claude.com/product/overview](https://claude.com/product/overview)

**6. Tabbed demos.**
- Superhuman sets tabs ("Featured", "Prep for meetings", "Write and edit", "Automate your emails", "Build agents") under a bento of UI tiles. — [superhuman.com](https://superhuman.com); [contact sheet](shots/product_ui/superhuman__sheet.png)
- Raycast uses category pills ("Productivity", "Engineering", "Design", "Writing") over an extension carousel, and a dock-like row of feature icons ("Clipboard History") under its desktop window. — [raycast.com](https://www.raycast.com)
- Fern's first version, tabs of frozen screenshots, "explained the system but did not show the value" and was cut. — [Fern](https://buildwithfern.com/post/building-fern-site.md)

**7. Video.**
- Family shows phone-framed videos (`send.mp4`, `receive.mp4`, `swap.mp4`, `nft.mp4`) that play in view and stop out of view. — [family.co](https://family.co); [contact sheet](shots/product_ui/family__sheet.png)
- Notion shows product windows over painterly green artwork and a "Brain" video. Both have visible pause buttons. — [notion.com](https://www.notion.com); [contact sheet](shots/product_ui/notion__sheet.png)
- Other video users: Framer has one autoplaying looped hero video plus large screenshots, Dia has four looped videos, v0 has eleven template videos, and Rive has 31 visible canvases (its own runtime) plus ten videos. — [DOM facts](shots/product_ui/_facts.json)

**8. Cropped or zoomed static UI.**
- Family's "Details that matter" section uses tiny crops, each beside a paragraph: a pending-transaction row, a swap row, a "Transaction Safe" pill, a token list. — [family.co](https://family.co)
- Vercel shows desktop screenshots of customer sites (Notion, Zapier, Mintlify). — [vercel.com](https://vercel.com); [DOM facts](shots/product_ui/_facts.json)

**9. Bento grids.**
- Stripe's "Flexible solutions for every business model" grid holds real checkout, billing-meter and card-issuing UI on gradient washes, with an expand button on each tile. — [stripe.com](https://stripe.com); [contact sheet](shots/product_ui/stripe__sheet.png)
- Superhuman, Dia's lower grid, Raycast's feature tiles and Family's "Easy / Secure / Fast / Powerful / Fun" tiles are the same pattern. — [superhuman.com](https://superhuman.com); [diabrowser.com](https://www.diabrowser.com); [raycast.com](https://www.raycast.com); [family.co](https://family.co)

**10. Illustration instead of UI.** Duolingo, the closest consumer-education comparison, shows no product UI on its homepage. It has four value pillars ("free. fun. effective.", "backed by science", "stay motivated", "personalized learning"), each a short headline with Lottie-animated character art. — [duolingo.com](https://www.duolingo.com); [contact sheet](shots/product_ui/duolingo__sheet.png)

**Trade press.** SaaSFrame's trend list (published 2025-10-22, updated 2026-11-12) says static screenshots are "evolving into interactive components". It names Amplitude (an interactive demo embedded in the landing page) and Forest Admin and Zendesk (Guideflow-built demos) as examples. — [SaaSFrame](https://www.saasframe.io/blog/10-saas-landing-page-trends-for-2026-with-real-examples)

### Inferences
- Among the sites known for craft (Linear, Attio, Granola, Cursor, Raycast, Claude), the live DOM rebuild has displaced screenshots and video. Video is kept for camera moves and physical scenes (Mercury's push into a laptop, Family's phone gestures), not for showing interface states.
- The most convincing pages pair one live surface with one thread of narrative: Attio's funnel, Granola's meeting phases, Claude's working day. They do not give each feature its own module. That matches Sapling's situation: three separate sections (graph, tutor, quiz) read as three products, while one rail could read as one study session.
- Full sandboxes are worth building only when the product can actually run safely on fake data. Mercury could do this because it already had Mock. For a landing page, the common compromise is a replay the visitor can interrupt, as in Fern's "click takes over" and Claude's "Replay" and "Modify prompt".

### Gaps
- None of Linear, Attio, Granola or Cursor has published how its showcase is built, so I cannot say whether they import their product's own components or write marketing-only replicas. The DOM probe shows only that the UI is HTML at product type sizes.
- I could not review Lovable (blocked by a Cloudflare challenge). Perplexity and v0 rendered app shells. I did not capture Arc, Height or Campsite, and I did not survey Awwwards, Godly or Land-book.
- The Department of Product analysis is mostly paywalled. A third-party Linear teardown (UIRip, March 2026) claims sections on "Issues, Cycles, and Projects" and a pricing teaser, which do not match the live page I captured, so I treated it as unreliable. — [UIRip](https://uirip.pages.dev/blog/teardowns/linear)

## How do they keep a full app UI readable at landing-page scale?

### Takeaway
None of the strong sites scales a whole app screen down. They rebuild the UI at roughly native density (12–14px text) and then crop to one region. The rest of the screen fades into the page or is dimmed, or the UI is cut down to a single component, such as Claude's composer, enlarged on a plain or art-backed panel. Device frames have largely disappeared. What remains is light window chrome (traffic lights) or no chrome at all, often over a painting or photograph instead of a gradient.

### Cited Findings
- **Native density, not scaled.** The probe found no CSS scale transform on any ancestor of the marker text. The text renders at 13px on Linear, 14px on Attio and 12px on Raycast, which is product-UI size. — [probe output](shots/product_ui/_probe.json)
- **Enlarged, simplified windows.** Granola's note title "Northwind Sync" renders at 24px, so its window is enlarged and simplified rather than shown at app density. — [probe output](shots/product_ui/_probe.json); [granola.ai](https://www.granola.ai)
- **Crop to a region and fade the rest.** Linear's board columns, roadmap and diff run off the right edge and fade into the near-black page. Each section shows one region of the app (a thread, a roadmap strip, a review queue next to a diff), never the full window. — [linear.app](https://linear.app); [contact sheet](shots/product_ui/linear__sheet.png)
- **Cells as crops.** Attio crops its panels inside a bordered grid, so each cell is a frame onto part of a table, pipeline or chart. — [attio.com](https://attio.com)
- **Dimming everything but the focus.**
  - Linear places a bright Slack-style thread ("@Linear create issues and assign to me") over a dimmed board. — [linear.app](https://linear.app)
  - Raycast lights its window against a dark desktop. — [raycast.com](https://www.raycast.com)
  - Mercury moves a cursor over one highlighted row ("Ops / Payroll") in a zoomed accounts list. — [mercury.com](https://mercury.com)
- **Reduction to one component.** Claude shows only the prompt composer, centred on a coloured panel, and lists the connected apps as a dock underneath. The output artifact appears later and separately. — [claude.com/product/overview](https://claude.com/product/overview)
- **Simplified representation.** Blutui's first AI-generated rebuilds of screenshots "looked nothing like the UI". The team moved to "a simpler visual representation" of lines and text on a solid background, built one reusable console background, and changed only the highlighted tab and its content for each variant. — [Blutui](https://www.blutui.com/articles/how-we-created-our-cutouts)
- **Container queries.**
  - Blutui's cutouts use container queries "so the same one fits well in lots of different shapes and sizes". — [Blutui](https://www.blutui.com/articles/how-we-created-our-cutouts)
  - Vercel's 2023 widgets used container queries to respond to their own space rather than the window width. — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)
- **Frames.**
  - No chrome at all: Linear and Attio.
  - Traffic-light window chrome: Granola, Cursor, Dia, Notion.
  - A thin macOS menubar strip: Raycast.
  - Phone frames, because the product is an iOS app: Family.
  - Mercury shows a laptop only inside the cinematic hero and drops it once the UI fills the screen.
  — [contact sheets](shots/product_ui/)
- **Art and photo backdrops.**
  - Cursor sets its windows on painted landscapes.
  - Granola sets its windows on landscape and sea photographs.
  - Notion puts its window on a painterly green abstract.
  - Superhuman layers glassy UI cards over a portrait photo.
  - Dia uses a yellow leaf-shadow field.
  - Claude uses flat pastel panels with contour lines.
  — [cursor.com](https://cursor.com); [granola.ai](https://www.granola.ai); [notion.com](https://www.notion.com); [superhuman.com](https://superhuman.com); [diabrowser.com](https://www.diabrowser.com); [claude.com/product/overview](https://claude.com/product/overview)
- A third-party analysis also describes Cursor's hero as "a wide painted landscape that holds live windows for the desktop app, editor, and terminal". I saw this only in a search summary and did not open the page. — [SaaSFrame Cursor example](https://www.saasframe.io/examples/cursor-landing-page)
- basement.studio lists a 2025 Cursor website project but gives no detail on the showcase. — [basement.studio](https://basement.studio/showcase/cursor-ai-powered-growth)
- **Annotations are almost absent.** Across the 19 pages I saw no arrows or callout bubbles on product UI. The nearest equivalents are:
  - Linear's "FIG 0.1 / 0.2 / 0.3" captions on line illustrations.
  - Claude's "Modify prompt" and "Replay" buttons under the canvas.
  - Each sticky rail's active item, which works as the caption for the UI beside it.
  — [contact sheets](shots/product_ui/)
- **Invented but plausible data.**
  - Granola uses a made-up "Northwind Sync" meeting.
  - Mercury shows round balances ("$200,000.07", "$2,023,267.12").
  - Attio's sample table lists real company names (OpenAI, Harvey, Notion, Granola, Ramp) with ICP scores.
  - Linear's issues read like real engineering work ("Reduce ETA jitter", "Handle GPS dropouts gracefully").
  — [granola.ai](https://www.granola.ai); [mercury.com](https://mercury.com); [attio.com](https://attio.com); [linear.app](https://linear.app)

### Inferences
- The legibility rule these pages share is to crop rather than shrink. A KnowledgeGraph or ChatPanel shown at app density, but cropped to one cluster of nodes or three chat turns, would read better than a whole workspace scaled to fit.
- Dimming or fading everything except the region being described stands in for annotation. It explains the UI without extra words, which suits an owner who wants fewer words.
- The art and photo backdrops do two jobs. They separate a light UI from a light page without drop shadows, and they give each section its own colour or texture, so the page does not depend on card borders. A three.js tree hero already gives Sapling a natural motif to carry into these backdrops (inference).

### Gaps
- No site documents a rule for when to fade versus crop versus dim. These are my observations from screenshots.
- I did not measure contrast of UI text over the art backdrops. Several secondary blogs argue that glass and translucency treatments fail contrast, but I did not verify those claims.

## How many features do the best pages show, and how do they group them?

### Takeaway
The best pages show three to five top-level groups. They are organised along an axis the visitor already understands: time of day, the phases of a meeting, the stages of a funnel, the lifecycle of a product. They are not organised as a list of feature names. Further features appear as a plain text index under each group (Linear) or in one small grid at the end (Dia), never as one card per feature.

### Cited Findings
- **Linear: four groups, each with a text index.** Its four groups each pair a two-line heading, one paragraph and one UI crop. Under each, a plain-text "Features" index lists four to six sub-features as expandable links. For example: "Projects +", "Pulse +", "Visual planning +", "Documents +", "Initiatives +", "Insights +". Further down: "Issues +", "Guided reviews +", "Diffs +", "Git automations +", "Cycles +", "Releases +". — [linear.app](https://linear.app); [contact sheet](shots/product_ui/linear__sheet.png)
- **Granola: three phases.** "Granola helps you before, during and after your meetings" holds three phases with one window each, then a chat moment ("Perfect meeting memory") and "Works everywhere". — [granola.ai](https://www.granola.ai)
- **Attio: five funnel stages** in one sticky rail. — [attio.com](https://attio.com)
- **Claude: a working day, then a capability map.** It walks a working day with three or four tasks on the time rail. It then summarises the rest as a typographic map ("See what Claude can do": "Get it done", "Access tools", "Don't start over", "Work where you want", "Stay in control") instead of a card grid. — [claude.com/product/overview](https://claude.com/product/overview); [contact sheet](shots/product_ui/claude__sheet.png)
- **Notion: three statements.** Its whole homepage has five `<h2>` headings, and below the hero three short statements carry the product. — [notion.com](https://www.notion.com); [DOM facts](shots/product_ui/_facts.json)
- **Others:**
  - Dia: three numbered steps of a day, then six small feature boxes.
  - Mercury: a four-item accordion.
  - Cursor: four alternating text-and-window panels.
  - Duolingo: four pillars.
  — [contact sheets](shots/product_ui/)
- **Rauno on motion budget.** On Vercel's 2023 homepage, animations were cut if they "didn't perform well, felt pompous, or out of rhythm". The team mapped high- and low-novelty motion so that high-novelty animations do not cluster. — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)
- **The bento problem.** The "Bento Box Sprawl" critique argues that "when every idea becomes a card", the page reads as an inventory, and the answer to "what matters most" becomes "everything, equally". — [aismells](https://aismells.pages.dev/bento-box-sprawl.html)
- **frontend-design skill.** It advises "spend your boldness in one place" and says "a single orchestrated moment … lands better than scattered effects". It also says numbered markers are only appropriate when the content really is a sequence. — [frontend-design SKILL.md](/Users/cjxsez/.claude/skills/frontend-design/SKILL.md)

### Inferences
- Three to five groups on a narrative axis is the common shape. Sapling has a natural axis in its own study loop: upload material, see the concept graph, learn with the tutor, check with a quiz, watch mastery change. One rail along that loop, with the real components swapping in a single stage, would answer "too many components, too many cards" more directly than trimming each separate section.
- Study guides, flashcards and notes could become a Linear-style text index under the rail rather than more modules.
- Numbered steps (Dia's 01–03) suit Sapling only if the rail really is a sequence, and a study loop is one. That satisfies the frontend-design skill's test for when numbering is earned.

### Gaps
- I found no study or A/B data linking the number of features shown, or how they are grouped, to conversion.

## How are scripted interactions paced?

### Takeaway
The pattern across the leading sites is to play when in view, pause when out of view, keep each replay short, and offer a visible control. Claude gives a "Replay the demo" button. Notion and Mercury give "Pause" buttons. Fern hands control to the visitor on first click. Video-led sites pause offscreen media reliably. The DOM-replay sites (Linear, Attio, Granola) expose no pause control at all, although all of them reduce animation under `prefers-reduced-motion`. WCAG 2.2.2 expects a pause, stop or hide mechanism for anything that starts on its own, moves for more than five seconds and sits beside other content.

### Cited Findings
- **Play in view, pause out of view.**
  - Claude: after a full scroll, its looping videos sat paused at 2.8–3.7 seconds, so they played on entry and paused on exit.
  - Family: mixes looping and play-once videos (`loop` true on some, false on others), all paused once offscreen.
  - Dia and Notion: videos were also paused once out of view.
  — [controls probe, run 2026-12-03; sites: claude.com](https://claude.com/product/overview), [family.co](https://family.co), [diabrowser.com](https://www.diabrowser.com), [notion.com](https://www.notion.com)
- **Explicit controls.**
  - Notion exposes "Pause animation" and "Pause Brain animation" buttons.
  - Mercury exposes "Pause scrolling" (for a marquee) and "Play", plus small pause buttons on its feature videos.
  - Claude exposes "Replay the demo", "Play: Claude product overview" and "Play testimonial audio".
  - Linear, Attio and Granola expose no pause, play or replay control.
  — [notion.com](https://www.notion.com); [mercury.com](https://mercury.com); [claude.com/product/overview](https://claude.com/product/overview); [linear.app](https://linear.app); [attio.com](https://attio.com); [granola.ai](https://www.granola.ai)
- **Reduced motion, measured.** I counted `document.getAnimations()` after scrolling with `prefers-reduced-motion: reduce` emulated. Linear fell from 522 running animations to 100. The others fell less: Attio 87 to 63, Granola 69 to 59, Cursor 43 to 36, Raycast 29 to 23. These counts are a single-run signal, not a full audit. — [probe output](shots/product_ui/_probe.json)
- **Interrupt to take over.** Fern's shipped hero lets "Clicking take over from the auto-play". The earlier auto-cursor version without that "still felt like a slideshow". — [Fern](https://buildwithfern.com/post/building-fern-site.md)
- **Rauno on reduced motion (Vercel 2023).** Looping animations pause under `prefers-reduced-motion` through `animation-play-state`, and the caret stays visible. — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)
- **WCAG 2.2.2 Pause, Stop, Hide (Level A).**
  - The rule covers moving content that starts automatically, lasts more than five seconds and is presented alongside other content.
  - Five seconds was chosen as long enough to catch attention but short enough to wait out.
  - One page-wide control is better than one per element.
  - Resuming should pick up where the content stopped.
  — [W3C Understanding 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide)
- **emil-design-eng skill.**
  - Marketing and explanatory animation "can be longer" than the 300ms UI limit.
  - Ease-out for entrances.
  - Stagger delays of 30–80ms that "never block interaction".
  - Reduced motion "means fewer and gentler animations, not zero": keep opacity changes and remove movement.
  - Use CSS transitions rather than keyframes where a state can be interrupted.
  — [emil-design-eng SKILL.md](/Users/cjxsez/.claude/skills/emil-design-eng/SKILL.md)
- **frontend-design skill.** It warns that a "fade-and-slide-up entrance on each section … read[s] as AI-generated". — [frontend-design SKILL.md](/Users/cjxsez/.claude/skills/frontend-design/SKILL.md)

### Inferences
- A sound default for Sapling's tutor replay and quiz demo:
  - Start once when about half of the stage is in view.
  - Run one beat of roughly 6–12 seconds, then hold on the end state rather than looping.
  - Put a quiet "Replay" next to it, as Claude does.
  - Let any click or keypress hand the component to the visitor, as Fern does.
  - Under reduced motion, render the end state with an opacity crossfade only.
- Ending on a held frame avoids the WCAG 2.2.2 duty for a pause control. Any ambient loop that runs longer than five seconds, such as a slowly breathing graph or a three.js tree, needs one page-wide pause control.
- Linear, Attio and Granola show that leading sites often skip pause controls. Copying that would be copying a gap, not a best practice.

### Gaps
- I did not time individual replays frame by frame, so I cannot give typical beat lengths. The 6–12 second figure is a judgement, not a measurement.
- I could not confirm whether the DOM replays on Linear, Attio and Granola replay on re-entry or play only once. The probe saw ongoing animations but did not track their timelines.

## Implementation: real components, replicas or video; lazy mounting; the main thread; weight; CLS; accessibility

### Takeaway
These sites ship their showcases as code rather than media, but most hide them from assistive technology as decoration. Attio, Granola, Cursor and Raycast wrap the showcase in `aria-hidden="true"`. Vercel used `role="img"` with an `aria-label` and a hidden inner tree. Linear exposes its showcase DOM to screen readers. Video is loaded lazily (`preload="none"` or `"metadata"`) and paused offscreen. The useful platform tools are:
- `content-visibility: auto` with `contain-intrinsic-size`, to skip rendering offscreen sections without layout jumps.
- React 19.2's `<Activity mode="hidden">`, which tears down a hidden tree's effects and timers but keeps its state.
- CSS scroll-driven animations, now in Safari 26 and Chrome.

### Cited Findings
- **Exposure to assistive technology.**
  - The probe found these showcases inside `aria-hidden="true"` containers: Attio (around "Companies to work"), Granola (around "Northwind Sync"), Cursor (around "Mission Control Interface") and Raycast (around "Clipboard History"). The Granola and Raycast sections contained no focusable elements.
  - Linear's showcase text has no hidden ancestor.
  - Mercury's and Superhuman's showcase text was not in the DOM, so those showcases are media.
  — [probe output](shots/product_ui/_probe.json)
- **Vercel 2023 accessibility practice (Rauno).**
  - Visuals were labelled with `role="img"` and their inner trees hidden.
  - The team "went over the page with VoiceOver dozens of times".
  - The decorative file icon in code blocks is hidden, the copy button is labelled, and an `aria-live="polite"` message announces a successful copy.
  - Line numbers use `content: counter(line) / ""` so screen readers skip them.
  — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)
- **Vercel 2023 performance practice (Rauno).**
  - The hero paints without JavaScript.
  - Pixel-icon matrices draw to a `<canvas>` to keep the DOM small.
  - A GLSL shader is code-split, fades in after load and is skipped on low-powered devices.
  - The Grid component is server-rendered and uses `display: contents`.
  — [rauno.me/craft/vercel](https://rauno.me/craft/vercel)
- **Why code beat screenshots and video.**
  - Blutui chose code because screenshots "went out of date every time [they] shipped a change". Updating a cutout means editing an HTML file, while media means recapturing everything. With several cutouts on one page, code was lighter than video.
  — [Blutui](https://www.blutui.com/articles/how-we-created-our-cutouts); [summary](https://digitalagencynetwork.com/how-we-turned-our-ui-into-interactive-cutouts-for-the-new-blutui-website/)
  - Mercury's demo was built from its internal Mock environment, so it "always reflects the product's current state". The team accepted the risk of exposing unfinished features and of people copying the interface.
  — [Mercury blog](https://mercury.com/blog/designing-in-the-open)
- **Lazy media.** Claude has 18 videos. The ten I sampled all loop, and nine of the ten are `preload="none"` (one is `metadata`). Dia's are `preload="metadata"`. v0 mixes `metadata` and `none`. Mercury preloads the hero scrub video and the first flow video (`auto`) and holds the later flow videos at `metadata`. — [DOM facts](shots/product_ui/_facts.json)
- **Page weight, measured.** One unthrottled headless run on 2026-12-03, scrolling to roughly 14,000px:

  | Site | Script transfer | DOM nodes | Media | Long tasks | Approx. CLS | Notes |
  | --- | --- | --- | --- | --- | --- | --- |
  | Attio | 2.7 MB | 4,086 | 0.45 MB | 10 tasks, 677 ms | 0.006 | |
  | Cursor | 2.7 MB | 2,559 | 0.11 MB, plus 1.9 MB of images | 0 | 0.003 | |
  | Granola | 0.97 MB | 1,889 | | 2 tasks, 134 ms | 0 | |
  | Claude | 0.5 MB | 4,748 | | 2 tasks, 202 ms | 0 | |
  | Notion | 1.4 MB | | | 6 tasks, 453 ms | 0.028 | |
  | Mercury | 2.0 MB | | 5.8 MB of video | 5 tasks, 378 ms | | CLS read 1.6, probably an artefact of scripted scrolling through the pinned, scrubbed hero |
  | Linear | not measurable | 5,139 | | 10 tasks, 750 ms | 0 | Cross-origin resources reported zero transfer size |
  | Stripe | | | | 20 s | | Canvas-heavy; long-task totals inflated by headless software rendering |
  | Raycast | | | | 24 s | | Same caveat as Stripe |

  Treat these as indicative only. — [weight probe, scripts in the session scratchpad; sites as listed]
- **Skipping offscreen rendering.**
  - `content-visibility: auto` applies layout, style and paint containment so the browser can skip offscreen sections.
  - Pair it with `contain-intrinsic-size: auto <size>`, or the page jumps as sections render.
  - Chrome's guidance says you "MUST" pair the two and warns against applying `auto` above the fold.
  — [web.dev](https://web.dev/articles/content-visibility); [Chrome guidance](https://developer.chrome.com/docs/modern-web-guidance/guides/performance/defer-rendering-heavy-content)
- **React 19.2 `<Activity>`.** When hidden, it sets the children to `display: none`, destroys their effects (cleaning up subscriptions) and defers their updates, but keeps their state. Effects are recreated when it becomes visible. A tree that starts hidden mounts no effects until shown. — [React 19.2](https://react.dev/blog/2025/10/01/react-19-2); [Activity reference](https://react.dev/reference/react/Activity)
- **Scroll-driven CSS animations.** Safari 26 and Chrome 115+ support them. A secondary guide says Firefox still had them behind a flag in early 2026 and recommends `@supports`. — [WebKit](https://webkit.org/blog/17101/a-guide-to-scroll-driven-animations-with-just-css/); [secondary guide](https://camoa.github.io/dev-guides/css/modern-css/scroll-driven-animations)
- **emil-design-eng skill on performance.**
  - Animate only `transform` and `opacity`.
  - CSS animations keep running on the compositor while JavaScript is busy loading the page, whereas `requestAnimationFrame` and Motion layout animations drop frames. At Vercel, a tab animation built on shared layout animations dropped frames during page loads until it was moved to CSS.
  - Use the Web Animations API for programmatic animations that still need compositor performance.
  — [emil-design-eng SKILL.md](/Users/cjxsez/.claude/skills/emil-design-eng/SKILL.md)

### Inferences
- **Mounting.** For Sapling's real components on fixture data:
  - Mount each heavy stage (the three.js or canvas KnowledgeGraph above all) only when it nears the viewport, using an IntersectionObserver with a generous `rootMargin`.
  - Reserve its box with fixed aspect-ratio dimensions so nothing shifts.
  - Wrap stages that are not on screen in `<Activity mode="hidden">`, or tear down their timers, so offscreen replays stop.
  - Leave the hero alone: Chrome's guidance warns against deferring above-the-fold content.
- **Accessibility, decorative stages.** Leading sites decide per stage whether it is decorative or operable. A replay that only illustrates should get `aria-hidden` and `inert`, so it cannot trap the keyboard, plus a one-sentence text alternative nearby (a `role="img"` label, as Vercel did).
- **Accessibility, operable stages.** A stage the visitor can drive (a quiz they can answer, a graph they can pan) should stay in the accessibility tree with real focus handling and a clear boundary. Sapling's WCAG 2.1 AA commitment for student surfaces argues for holding the landing page's live demos to the same bar (inference).
- **Weight.** Real components bring their product dependencies with them. Attio's and Cursor's roughly 2.7 MB of script shows the cost. Split each stage into its own dynamically imported chunk so the hero does not pay for the quiz.

### Gaps
- I found no first-party source on how Linear, Attio or Granola mount or hydrate their showcases (lazy hydration, islands, server components).
- My weight measurements are single, unthrottled, headless runs. They are not field data, and some numbers (Linear's script size, Mercury's CLS, Stripe's and Raycast's long tasks) are unreliable for the reasons given above.

## Which treatments now read as cliché, and what replaced them?

### Takeaway
The bento grid peaked around 2024–2025 and is now widely called a tell when it holds generic icon tiles. It survives where the tiles hold real UI (Stripe, Superhuman). Other default tells:
- floating glassy UI shards over a stock-style photo;
- device mockups;
- a fade-up entrance on every section;
- gradient headlines with "New" pills;
- rows of three icon cards;
- stat strips such as "99.9% · 10k+ · 24/7";
- an eyebrow label above every heading.

What replaced them on the stronger 2025–2026 pages: one live product stage driven by a narrative rail; UI on paintings, photographs or flat art fields instead of gradients and shadows; plain text feature indexes instead of cards; and real, ungated demos.

### Cited Findings
- **The bento's history.** Visual Movements traces the modern bento to Apple's 2022 iPad Pro and Mac Studio pages. By 2023 it was "the dominant pattern for SaaS landing pages", adopted by Vercel and Linear, with "every SaaS launching that year" building one. By 2025, design discussion had moved to "lightly mocking the Bento layout for its ubiquity". The page names no successor. — [Visual Movements](https://visual-movements.pages.dev/movements/bento/)
- **The bento as a tell.** The "Bento Box Sprawl" critique concedes "bento grids are often good, but AI over-applies them". It names the "universal tile recipe" of eyebrow, small icon, sentence and optional stat. — [aismells](https://aismells.pages.dev/bento-box-sprawl.html)
- **Tilda.** A Tilda post on web design anti-trends reportedly lists the bento grid style first. I saw this only in a search summary and did not open the page. — [Tilda](https://blog-en.tilda.cc/tpost/p515npkuk1-web-design-anti-trends-that-should-be-l)
- **SaaSFrame's list of generic AI-made page traits.** "Gradient headline", "'New' pill above the title", "Three icon cards", "99.9% · 10k+ · 24/7", "Everything centred". — [SaaSFrame atelier](https://www.saasframe.io/agents/atelier)
- **SaaSFrame's 2026 trend list (updated 2026-11-12).** It names as fading: abstract 3D shapes and flat illustrations, which are giving way to real screenshots and scenarios; static screenshots, now "evolving into interactive components"; and decorative animation that adds no meaning. — [SaaSFrame](https://www.saasframe.io/blog/10-saas-landing-page-trends-for-2026-with-real-examples)
- **The frontend-design skill's catalogue of generated-page defaults:**
  - "the SaaS-card kit: content chopped into identical rounded cards, one border-radius on everything … the same soft grey shadow";
  - "gradient washes as decoration";
  - "a tracked-out ALL-CAPS eyebrow label above every heading";
  - 01/02/03 markers on content that is not a sequence;
  - fade-and-slide-up entrances on each section.
  — [frontend-design SKILL.md](/Users/cjxsez/.claude/skills/frontend-design/SKILL.md)
- **Floating shards and glass in current use.**
  - Superhuman's 2026 hero still uses floating glass UI cards around a portrait photo, followed by a tabbed bento.
  - Stripe's "Flexible solutions" grid is a bento of real UI on gradient washes.
  — [superhuman.com](https://superhuman.com); [stripe.com](https://stripe.com); [contact sheets](shots/product_ui/)
  - Secondary 2026 trend blogs disagree about glass. Some describe a "refined and restrained" revival, others call it a contrast regression. I treat those as opinion and did not open them. — [Muzli 2026](https://store.muz.li/articles/landing-page-design-trends-2026); [SaaS Hero 2026](https://www.saashero.net/design/top-landing-page-design-trends/)
- **Replacements observed on the live sites.**
  - Narrative sticky rails with one stage: Attio, Granola, Claude, Dia, Mercury.
  - UI on art and photography: Cursor, Granola, Notion, Mercury's hero, Dia.
  - Plain text feature indexes: Linear's "Features" lists, and Claude's typographic capability map instead of a card grid.
  - Ungated product demos: Mercury, which credits theirs with a founder who "signed up, and deposited $50 million without sales involvement".
  — [contact sheets](shots/product_ui/); [Mercury blog](https://mercury.com/blog/designing-in-the-open)

### Inferences
- The owner's reaction ("too many words, too many components, too many cards") matches the documented tells: inventory structure (one card or section per feature), labels and copy around each module, and a uniform frame around everything.
- The better-regarded 2025–2026 answer is one product stage, a short narrative rail, crops instead of frames, and a single bold moment, which for Sapling is probably the tree or the knowledge graph.
- Device mockups and floating shards are poor fits for Sapling in particular. Its core artefacts (a mastery graph, a tutor conversation, a quiz item) read best at product density on a quiet field, not tilted in perspective with drop shadows.
- Duolingo's illustration-only homepage shows that a consumer learning brand can skip UI entirely. For a university study tool, showing the real graph and tutor is the differentiator, provided each sits on one stage rather than a gallery of cards.

### Gaps
- Calling something "cliché" rests on practitioner opinion and trend posts, not on audience research. I found no study showing that bento grids or device mockups reduce conversion.
- I found no written source explaining why Cursor, Granola and Notion moved to art and photo backdrops. The trend is my observation across their live pages, plus one third-party description of Cursor.
