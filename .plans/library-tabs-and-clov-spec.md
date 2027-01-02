# Library workspace: tabs, originals and floating Clov

**Status:** draft for owner approval, 2026-12-29. No code is written.
**Builds on:** PR #929 (`feat/library-notes`). Delivered as new, smaller PRs on top of it.

## 1. What changes

The Library becomes a workspace with tabs.

- A click on a document opens its **original file** in a tab.
- A **Create Notes** button writes AI notes for that document in a new tab.
- Several documents can be open at once, each of them once.
- Two tabs can sit side by side.
- The Clov sidebar is removed. A round Clov icon opens a conversation that floats over the page.

### Terms

| Term | Meaning |
|---|---|
| Original | The file the student uploaded (PDF, Word, PowerPoint or Excel). |
| Notes | The editable page that belongs to a document. One set per document. |
| Tab | One open view of the Library, an original or a set of notes. |
| Split | Two tabs shown side by side. |
| Thread | One conversation with Clov. |

## 2. Decisions

"Owner" means chosen in the interview. "Proposed" means chosen by Claude, and open to change.

| Topic | Decision | By |
|---|---|---|
| Click on a document | Opens the original, always | Owner |
| AI notes | Written only when the student presses Create Notes | Owner |
| Where new notes open | A new tab, in front | Owner |
| Notes already exist | The button reads Open Notes. The Library row shows a notes mark that opens them directly | Owner |
| Sets of notes | One per document | Owner |
| Writing notes | Starts at once with no form, and appears section by section | Owner |
| No original | Blank documents open in the editor. Older uploads open as extracted text | Owner |
| Office files | Download only, on Andres's document page (first: converted to PDF on the server) | Owner, 2026-12-30 |
| Reading tools | Ask Clov about a selection, send a passage to notes, find, zoom, page list | Owner |
| Saved highlights on originals | Not included | Owner |
| Same document twice | Not possible: opening it again goes to its open tab (changed 2026-12-29; was two live views) | Owner |
| Split | Included, by dragging a tab to an edge | Owner |
| Tab position | A slim row above the tools | Owner |
| Library | A fixed first tab, which replaces the back arrow | Owner |
| Click on a document that is already open | Goes to its open tab | Owner |
| Tab memory | Kept in this browser | Owner |
| Clov form | Floating messages with no panel | Owner |
| Clov surface | Solid bubbles, with clear space between them | Proposed, at the owner's request |
| Clov scope | One thread that follows the active tab | Owner |
| Clov while typing | Fades back to its latest message | Owner |
| Clov reach | The Library list and its documents | Owner |
| Clov abilities | Show me where, edit with preview, drag into notes, answers as blocks | Owner |
| Clov history | Past chats are saved to the account | Owner |
| Long documents | Clov gets only the pages that match the question | Owner |
| Small screens | Laptop first. Phones show one document with no tabs | Owner |

### Why the bubbles are solid

The brand guide (`.impeccable.md`) says "No glassmorphism, completely off the table" and
asks for surfaces that feel "solid and real". It also says that depth should come from what
is behind the interface. The design follows that: there is no panel, so the student's own
page shows between the messages. Text stays readable over charts and code, and no brand
rule changes.

## 3. Layout

```
┌──────────────────────────────────────────────────────────────────────┐
│ ▣ Library │ Lecture 4.pdf × │ ✎ Lecture 4 × │ Syllabus × │ +         │  tab row, 36px
├──────────────────────────────────────────────────────────────────────┤
│        undo  style  B I U  list  insert …             ✓  ⋯  Finalize │  tool row, 60px
├──────────────────────────────────────────────────────────────────────┤
│                                                      ┌─────────────┐ │
│   the document, at full width                        │ your words  │ │
│                                            ┌─────────┴───────────┐ │ │
│                                            │ Clov's reply  [p. 7]│ │ │
│                                            └─────────────────────┘   │
│                                            [ Ask Clov…         ] (♣) │
└──────────────────────────────────────────────────────────────────────┘
```

### Tab row

- The Library tab is first, has no close button and cannot be moved.
- Each document tab shows an icon for its kind (original or notes), its name and a close button.
- Tabs shrink to 120px, and then the row scrolls sideways. The active tab is always visible.
- `+` opens a quick search over the student's documents.
- Drag a tab to reorder it.
- The tab menu has Open Beside, Close, Close Others and Reopen Closed Tab.
- A tab shows a small dot while Clov writes its notes, and a warning mark if its save failed.
- The most tabs that can be open is 20. Beyond that, Sapling asks the student to close one.

### Tool row

The tool row belongs to the active tab.

| Tab | Tools |
|---|---|
| Library | The Library's own header. No change to its controls |
| Original | Page list, page number, zoom, find, Download, **Create Notes** or **Open Notes** |
| Notes | The current bar, without the back arrow. Adds Open Original |

### Split

- Drag a tab to the left or right edge of the page. A shaded area shows where it will land.
- The two tabs join into one paired tab in the row. Clicking another tab shows that tab alone, and clicking the pair brings both back.
- Drag the divider to resize. Each side stays at least 420px wide. A double click makes the sides equal.
- The tool row follows the side that was last clicked or typed in. That side has a green top edge.
- Below 1000px of window width, the pair is shown as two ordinary tabs.

### Small screens

- 1000px and wider: everything.
- 768px to 999px: tabs, but no split.
- Below 768px: one document at a time with a back arrow and no tab row. Clov opens as a full-height sheet.

## 4. Behavior

### Opening a document

| Document | What a click opens |
|---|---|
| PDF or image | The file |
| Word, PowerPoint, Excel | The converted PDF. If it is not ready, the extracted text with "Preparing the original view", which changes over when the PDF arrives |
| Conversion failed | The extracted text, with a Download button |
| Upload with no kept file | The extracted text, with "The original file was not kept" |
| Blank document made in Sapling | The notes editor |
| Scan with no readable text | The file. Selection tools and find are off, and the bar says why |

### Create Notes

1. The student presses Create Notes on an original.
2. A notes tab opens in front, with the title in place.
3. Clov writes one section at a time. Each finished section fades in.
4. The page is read only during writing. A **Stop** button keeps what is already there.
5. When writing ends, the page unlocks and the button on the original reads Open Notes.

Other cases:

- Switching to another tab does not stop the writing.
- Closing the tab or the browser stops it. Finished sections are kept, and the page offers **Continue Writing**.
- If the model is unavailable, the tab says so and offers Try Again and Write My Own. The original keeps working.
- Notes that already exist are never replaced by this button. Regenerate stays in the "⋯" menu.

### The same document again

- **Changed (owner, 2026-12-29):** the same notes cannot be open in two windows. A document has at most one tab for its original and one for its notes, and opening either again goes to that tab.
- Two browser windows, or two computers, cannot be stopped from opening the same notes. A save says which version it started from. If a newer version exists, the server refuses the save, and the page offers **Load Newer Notes** or **Keep Mine**. The version that is not chosen is kept as an earlier version.

### Tab memory

- The browser keeps the tabs, their order, the active tab, the split and each scroll position.
- Memory is separate for each Sapling account on that browser.
- Tabs for deleted documents are dropped on return, with one short message.
- Links keep working. `/library/{id}` opens the original and `/library/{id}/notes` opens the notes, each in a tab beside the ones already open.
- The browser's Back button returns to the previously active tab.

### Keyboard

Browsers keep Ctrl+T, Ctrl+W and Ctrl+Tab for themselves, so Sapling uses Alt.

| Key | Action |
|---|---|
| Alt+1 to Alt+9 | Go to that tab |
| Alt+T | Open the document search |
| Alt+W | Close the tab |
| Alt+C | Open Clov, or return to the page |
| Escape | Fade Clov back |
| Arrow keys, Delete | Move between tabs and close one, when the row has focus |

Everything that can be dragged also has a menu command.

## 5. Clov

### How it looks

- A 48px round Clov icon sits in the bottom right corner.
- Click it and the input slides out beside the icon. Messages rise above it, up to 400px wide and 60% of the page height.
- There is no panel, no dimmed background and no blur. The space between bubbles is live: the student can click and select the page through it.
- Bubbles are solid, with the standard border and shadow.
- Messages near the top edge fade as they leave. Scrolling or focusing the thread shows them at full strength, so faded text is never the only way to read something.
- In a split, Clov stays in the corner of the whole page.

### How it moves

| State | What shows |
|---|---|
| Resting | The icon only |
| Open | The input and the thread |
| Faded back | The icon and the latest message, cut to two lines |
| Thinking | Three dots in a small bubble at the icon |
| New answer while faded back | The message rises once, then settles to two lines |

Typing in the notes or scrolling the document fades Clov back. Hovering the short message,
clicking the icon or pressing Alt+C brings the thread back. With reduced motion turned on in
the system, states change without movement.

### What it knows

- Each question goes with the active tab: the notes as shown, or the matching pages of the original.
- A chip above the input names that document. **Add** includes other open tabs, up to 4 in total.
- Each question in the thread keeps its chip, so it is clear what an answer was about.
- On the Library tab, Clov knows document names, courses and summaries, but not full contents.

### What it can do

**Show me where.** An answer carries small links such as "p. 7". A click opens or switches to
the right tab, scrolls to the passage and highlights it briefly. The server checks that the
quoted words exist on that page. A link that fails the check is removed, not shown.

**Edit with preview.** The student asks for a change. The affected blocks show the old text
struck through and the new text in green, with Accept and Reject on each one and Accept All
in the thread. A suggestion is not saved until it is accepted. Accepting is one Undo step. If
the student changed that block in the meantime, the suggestion says so and cannot be applied.

**Drag into notes.** Drag a message onto a notes page. A line shows where it will land. The
"Add to Notes" button stays, for keyboard use.

**Answers as blocks.** Clov can reply with a flashcard deck, a table, a chart or a practice
question. It appears as a small preview with Add to Notes. It uses the same blocks as the
Insert menu, so it can be edited afterwards.

### From an original

Selecting text shows a small bar with **Ask Clov** and **Add to Notes**. Add to Notes puts the
passage in the document's notes as a quote with a page link, such as "Lecture 4, p. 7". If
there are no notes yet, it creates an empty notes page with only that quote. It does not start
AI writing.

### Saved chats

- A clock icon beside the input lists past chats by first question and date. A chat can be opened, renamed or deleted.
- New Chat starts another one.
- Chats are encrypted, included in the account data export, and removed when the account is deleted.
- Deleting a document does not delete the chat. Its links to that document say "Document deleted".

## 6. Technical design

### What the code does today

- Opening a document always goes to `/library/{id}/notes`.
- `GET …/notes` writes the AI draft on the first read, so the model's speed decides how fast the page opens.
- `PUT …/notes` replaces the whole body with no version check.
- The Clov chat lives only in page memory. The server receives the notes text, not the original.
- AI drafting reads at most 24,000 characters of a document (`MAX_SOURCE_CHARS`).
- Originals are served by `GET …/original`. PDFs and images are shown inline. Every other type is a download.
- Stored text and stored chunks carry no page numbers.

### Frontend

| Unit | Job |
|---|---|
| `workspace/workspaceModel.ts` | Pure functions for tabs, order, active tab and split. No React |
| `workspace/useWorkspace.ts` | Holds that state, saves it in the browser and matches it to the URL |
| `workspace/TabRow`, `SplitView` | Drawing, dragging and keyboard use |
| `notes/noteStore.ts` | One per open document: body, version and save queue |
| `original/OriginalView` | The PDF viewer, with a text layer for selection and find |
| `clov/clovStore.ts` | The thread, its context chips and its requests |
| `clov/ClovThread`, `ClovButton` | The floating view |

- The workspace lives in a layout for `/library`, so changing tabs does not reload the page.
- The active tab, its split partner and the 4 most recent tabs stay in the page. Older ones are removed and rebuilt from their store when opened, which limits memory use.
- `Notes.tsx` splits in two. The document state moves to `noteStore`, and the view keeps only the caret, scroll position and menus. Listeners on `document` act only for the focused view.
- **PDF viewer:** `pdfjs-dist`, a new dependency, loaded only when an original opens. An embedded frame is not possible, because Sapling's security policy sets `object-src 'none'` and `frame-ancestors 'none'`. Only pages near the visible area are drawn.

### Backend

| Change | Detail |
|---|---|
| `GET …/notes` | Never writes notes. Answers `exists: false` when there are none |
| `POST …/notes/create` | Writes notes as a stream of finished sections. Each one is cleaned and stored before it is sent. Refuses if notes exist |
| `PUT …/notes` | Takes `base_version`. Answers 409 with the current version when it is out of date |
| Library list | Adds `has_notes` for each document |
| `GET …/view` | How to show the document: a file, its text or a page made in Sapling, and how far its notes are. The bytes stay on `GET …/original` |
| `GET …/pages` | The extracted text by page, for documents with no file to show |
| `POST /api/clov/ask` | Message, thread, active document, added documents and selection. Returns the reply, links, suggestions and blocks |
| `/api/clov/threads` | List, read, rename and delete |

New tables, all with encrypted text, row access limited to the owner, and entries in the
account export and account deletion code:

- `document_pages`: document, page number, text.
- `clov_threads`: owner, title, dates.
- `clov_messages`: thread, role, text, quote, document references, links, suggestions.

**Finding pages.** Sapling ranks the pages of the chosen documents by keyword match and sends
the best 6 to 8. This needs no outside service. Meaning-based search uses the Gemini embedding
service, whose key was last known to be out of credit, so it is not required here and can be
added later.

**Long drafts.** Create Notes splits the text by page into parts and writes one section for
each. One press counts as one use of the daily limit. The number of parts is capped, and the
page says so when a very long file is only partly covered.

**Office conversion.** LibreOffice is added to the `full` server image. It runs after the
upload answer is sent, one file at a time, with a 60 second limit, macros off and no network
access. Uploaded files are untrusted, so it runs in a temporary folder with limited memory.
The PDF is encrypted and stored like the original. Files uploaded earlier are converted the
first time they are opened.

### Repository rules that apply

- The new screens sit behind one feature flag, `library_workspace`, so each PR can merge before the whole redesign is ready. With the flag off, the Library works as it does after #929.
- The Clov agents get model slots in `agents/_providers.py` and fixed replies for browser tests.
- Page search is a new profile in `services/grounding/`, not a separate reader.
- Route files stay thin. The Clov code lives in its own `services/clov/` package.
- Each new table is added to the encrypted column list, and to the account copy, wipe and purge code.
- Every migration is a new file with a UTC timestamp name.

### Safety rules that must keep working

- The crisis-support check runs on every typed message before any limit. Its card appears in the thread at full strength and never fades back.
- The open-learning-check guard screens the complete reply before the student sees it. Clov replies therefore arrive whole, not word by word. Suggestions and blocks pass the same guard.
- Text from originals is screened as content, not as the student's own message.
- Whether crisis messages may be stored in a saved chat must be checked against `docs/safety/crisis-support.md`. Until then, the design does **not** store them.
- Text inside a document is data. It cannot make Clov change notes, because every change needs Accept.

## 7. Delivery

Each PR works alone and includes its tests, its design-system update and its docs.

| # | PR | Result for the student |
|---|---|---|
| 1 | Originals and Create Notes | A click opens the PDF at once. Notes are written on request, live |
| 2 | Tabs | Library tab, document tabs, memory, search, shortcuts, version check on save |
| 3 | Windows | Up to four side by side, each with its own tabs |
| 4 | Office files | Dropped (see "Originals") |
| 5 | Floating Clov | The sidebar is gone. One thread follows the tabs |
| 6 | Clov memory and sources | Saved chats, answers from the right pages, Show me where |
| 7 | Clov on the page | Edit with preview, drag into notes, answers as blocks |

PR 4 depends only on PR 1, so it can be built at any time after it.

### PR 1 as built

Everything is behind the flag `library_workspace`, which is off until it is turned on in Admin.

- One click opens a folder too, so that every row behaves the same. The Trash keeps select on click.
- A row or card with notes has a **Notes** button that opens them directly.
- Until the tab row exists (PR 2), leaving the notes page stops the writing. Finished sections are kept, and Continue Writing picks up from them.
- Create Notes reads up to six parts of 24,000 characters. Regenerate still reads only the first part.
- `document_notes.draft_part` remembers the part that writing stopped in.
- The extracted text has no page numbers yet. They come with `document_pages` in PR 6.
- Ask Clov and Add to Notes on a selection in an original are not in PR 1. They come with PR 6.
- **Added by the owner on 2026-12-29:** the same Ask Clov button and panel sit beside every original. The panel starts closed, beside notes too. The server reads the document's text, up to its first 24,000 characters, and tells Clov when it was cut. PR 5 replaces this panel with the floating Clov, and PR 6 sends the matching pages instead.

### PR 2 as built

Built as commits on PR 1's branch, behind the same flag.

- **Changed by the owner on 2026-12-29:** there is no fixed Library tab and no quick search. The plus, or Alt+T, opens a Library tab, and any number can be open. A document picked in one takes its place. If the document is already open, its tab comes to the front and the Library tab closes. One Library tab is left when everything is closed. This replaces what sections 3 and 4 say about the Library tab, `+` and Alt+T.
- One tab for each view of a document. Windows come with PR 3.
- A tab dragged past the end of the row takes the plus with it.
- Back from a document opened in a Library tab opens the Library again beside it. The document stays open, so nothing being written is lost.
- The tab menu also has Move Left and Move Right, so that reordering does not need a drag.
- The address says which tab is in front. A reload stays on it. Library in the sidebar goes to a Library tab, with the other tabs still in the row. Library tabs themselves are not remembered after a reload.
- Five tabs stay loaded: the one in front and the last four used. One that Clov is writing in, or that has an unsaved edit, stays as well. The rest are loaded again at the place they were scrolled to.
- The browser keeps document ids, order and scroll positions. It keeps no names, and signing out clears it.
- Closing a tab whose notes could not be saved asks first. So does closing the browser window.
- The version a save names is the row's `updated_at`, so there is no migration. Saves without it behave as before.
- On a phone the oldest tab closes by itself at the limit of 20, because there is no row to close one in.

### PR 3 as built

Built as commits on PR 1's branch.

- **Changed from section 3 (owner, 2026-12-29):** the sides are real windows. Each has its own row of tabs, its own plus and its own tab on the page. There can be up to four: one or two columns, with one or two windows in each. A thin line is between them, with a grip to resize them, and the whole stays one panel.
- A tab dropped at an edge of a window splits it there: left or right makes the second column, top or bottom splits that column. Where it will go is shown before it is let go. Escape, or back into the row, cancels it. A tab that is alone leaves a Library in the other half, to pick a document in.
- A tab goes to another window when it is dropped in its row, at the place shown, or in the middle of its page, where it goes last. The page is not loaded again, so writing and unsaved edits carry on.
- A window goes when its last tab is closed or moved out, and the others take its room.
- The plus, and a document picked in a Library, open in their own window. The keys act on the window in use, which has a green line over its tab.
- The tab menu does all of this without a drag: New Window on the Left, on the Right, Above and Below, Move to (name) Window, and Merge Windows.
- **Changed from section 3:** each window keeps its own bar, instead of one bar that follows the window in use.
- Clicking or typing in a window brings it to the front. This is not a step for Back.
- In half of the width, the Library lists names and dates only, the notes tools take a row of their own under 760px, and Clov opens over its window and starts closed.
- More than one window needs 1000px of width, and one on top of another 560px of height. Without that all the tabs are in one row, and the windows are back when there is room.
- The browser remembers the windows and their sizes. A Library is remembered only on the page of one of several windows.

### PR 5 as built

Built before PR 4, as commits on PR 1's branch (owner, 2026-12-29: one Clov for the whole screen, for an original in one half and its notes in the other).

- One Clov, in the bottom right corner of the workspace. The panel beside each document is gone. The conversation stays while the student changes tabs and windows; it is not saved yet (PR 6).
- **Added to section 5:** a question reads everything that is on the screen, the window in use first. So with the original and its notes side by side, "What's missing from my notes?" compares them. Labels over the box name what is read. Each can be left out, and another open document can be added, up to four. With only the Library on the screen, Clov gets the list of documents.
- Notes are sent as they are on the page, with edits that are not saved. The server reads the originals.
- Add to Notes goes into the notes on the page, also when the original is the window in use. Without notes on the page only Copy is offered.
- Clov makes room when the student types in the page or scrolls it by hand: the latest answer stays, in two lines. It does not when a question is half written, or when a support card is the last answer.
- A new answer that comes while Clov is out of the way shows up to six lines for 6 seconds, then two.
- Alt+C opens Clov, and goes back to the page from it. Escape does the second.
- Below 768px Clov is a sheet. Without the flag it is on the notes page only.
- `POST /api/clov/ask` replaces the question endpoint of one document.

### PR 6 as built

Commits on PR 1's branch.

- **Past chats** are behind a clock beside the box, by first question and date. The open one can be renamed and deleted. New Chat starts another. A chat deleted in another window does not lose the question: it starts a new chat.
- One table, `clov_chats`, holds a chat with its turns, encrypted. Section 6 planned two tables.
- A turn that drew a support card, or a notice about an open check, is not saved.
- **Show me where:** under an answer are the words of the originals it rests on, as many as four. The server keeps a quote only when it is really in the document. A click opens the original and marks the words for a few seconds.
- **Changed from section 5:** the link shows the words, not a page number. The stored text of a document has no page numbers.
- In a PDF the words are looked for as a whole, then by their first and last five words. If none is found, the student is told so.
- A long document is read by the parts the question is about (keyword ranking), and Clov is told that it has only parts.
- **From an original:** select text for Ask Clov, Explain and Add to Notes. A passage from a PDF keeps its page number. Without notes, Add to Notes makes a page with only that passage. Finalized notes are not changed.

### PR 7 as built

Commits on PR 1's branch.

- **Suggested changes** are drawn under their line, with the old words struck through, and Accept and Reject. The chat has Accept All and Reject All. A suggestion is never part of what is saved: it is drawn beside the editor, not in it. One Undo takes back what was accepted, all of it when it was Accept All.
- The server keeps a suggestion only when its line is really in the notes. If the student changes that line first, the suggestion says so and can only be dismissed. A change that would write over an equation is refused.
- **Blocks:** Clov can make flashcards, a table, a chart or a practice question. The chat shows each one small, with Add to Notes.
- **Drag:** the same button can be dragged to a place in the notes, with a line where it will land. Escape puts it back. Not on a phone, where the chat covers the notes. A click adds it below the cursor, so the keyboard can do it too.

### Originals: Andres's document page (owner, 2026-12-30)

The original tab shows the document page of #1130, #1131 and #1133 (`components/library/document/`). The viewer built in PR 1 is removed, with `GET /doc/{id}/view`.

- **It adds** the summary and key concepts beside the pages, going to the page that names a concept, Read again, and adding a missing file.
- **In a tab it also has** Create, Continue or Open Notes, words that can be selected (Ask Clov, Explain, Add to Notes), and the words an answer of Clov's rests on marked on the page.
- **Added to it in a tab** (owner, 2026-12-30), because the first viewer had them: zoom (Fit Width, Fit Page, 50% to 300%), find in the file (the button or Ctrl+F), pictures shown as a page, and the text of a file that has no pages (not saved, or Word, PowerPoint and Excel), with Add the file or the download above it. `GET /doc/{id}/text` serves that text to its owner only. A takedown clears it.
- **PR 4 is dropped.** Word, PowerPoint and Excel files have a download there, and their text, not pages, so nothing is converted on the server.

## 8. Checks

- **Unit:** the workspace model, note store (views, undo, save order, version conflict), page ranking, link checking and suggestion conflicts.
- **Browser tests:** open, switch, reload and return; split and resize; Create Notes with stop, tab switch and model failure; Clov fade, links across tabs, and accept or reject.
- **Existing notes tests:** all must pass. Tests that expect a click to open notes, notes to be written on first open, or the Clov sidebar are changed on purpose, and each change is named in its PR.
- **Accessibility (WCAG AA):** the tab row works by keyboard and screen reader. New Clov replies are announced once. Bubbles meet contrast rules over any page.
- **Targets, to be measured:** a tab switch in under 100ms, the first PDF page in under 1.5 seconds on a local 5MB file.

## 9. Risks

| Risk | What limits it |
|---|---|
| Two documents open side by side use many page-wide listeners | Listeners check for the focused view |
| Floating Clov covers text being read | It fades back on typing and scrolling. The page keeps space at the end so the last lines can scroll clear |
| LibreOffice makes the server image larger and handles untrusted files | Limits above. Image size and memory are measured before merging PR 4 |
| Excel files make poor PDFs | Sheets are scaled to page width. Download is always offered |
| Many open PDFs use a lot of memory | Only nearby pages and recent tabs stay loaded |

## 10. Must be confirmed

1. **File storage.** Originals are kept only where an object store is configured (the four `ORIGINALS_R2_*` settings). Development has none, so no original can open there today. PR 1 adds a local folder store for development and tests. Staging and production have not been checked.
2. **A working AI key on the development server.** The last one tried was rejected, so real AI writing and Clov replies could not be tested.
3. **Crisis messages in saved chats**, as described in section 6.
4. **Server memory for LibreOffice** on the current hosting plan.

## 11. Not included

Several sets of notes per document, saved highlights on originals, study tools in tabs, tabs
that follow the account to other devices, editing with other people, Clov outside the
Library, and tabs on phones.
