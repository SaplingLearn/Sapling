# Screenshots in a tutor message

A student can attach a screenshot to a message for the tutor — a photograph of
their working, a problem on a slide, an error in a code editor, a graph they
cannot read. This page is why it is built the way it is; the code is
`backend/services/tutor_screenshots.py`, `backend/agents/screenshot_note.py`,
`backend/services/loop/images.py` and
`frontend/src/components/chat/Screenshots.tsx`.

## The convention

Images are handled the way Claude handles them, which is **two things, not
one**, and the whole design falls out of keeping them apart.

### In context: the turn that owns the image

An image is a content block of the ONE turn that carries it, placed **before**
that turn's text. That is what Claude's Messages API takes and the order it
reads best in, and it is literally what the turn sends: `_LoopTurn.prompt` is
`[*image_parts, assembled]` rather than the bare `assembled` string, and the
framing that goes with the pictures (`IMAGE_HEADER`) is one more context block
inside the text.

The bounds are the API's own, and they are enforced on the way IN so a stored
screenshot is always sendable as it is:

| Bound | Value | Why |
|---|---|---|
| Media types | `image/png`, `image/jpeg`, `image/webp`, `image/gif` | the four an image block may be |
| Size | 5 MB on the wire | the per-image ceiling |
| Long edge | scaled down to 1568 px | past this the API resizes anyway, so more only costs tokens |
| Cost | ≈ `width × height / 750` tokens | ~3.3k at 1568 square — four of them is ~13k, which is why `ATTACHED_SCREENSHOTS_MAX` is 4, lower than the 5 for files |

Those tokens are spent on EVERY request of the turn, not once. The prompt
goes to a tool-using agent run (`LOOP_LIMITS`: up to four requests, three tool
calls), each round trip resends the whole message list, and the loop tutor's
prompt cache breaks at the end of its static system prefix
(`_ANTHROPIC_CACHED_PREFIX_TASKS`) — before the user prompt the images live
in. `UsageLimits.total_tokens_limit` is checked against the run's CUMULATIVE
usage before each request, so a ceiling sized for text alone would be spent by
the pictures: four at the cap reach ~19k on the first request and ~38k by the
second, and the third would be refused. `agents.loop_limits_for_images` gives
the images their own room, `request_limit` times over because that is how often
they are sent, leaving the text budget exactly what it was. The #646 rescue
resends them too and gets the same treatment
(`services/loop/continuation.py::_continuation_limits`). This is a backstop,
not a spend control — what a turn may cost is still bounded by the request and
tool limits and by the student's AI budget.

The stored bytes are re-encoded from the decoded pixels rather than passed
through. That costs one decode and buys three things: the long edge comes
down, everything that is not pixels — EXIF, GPS, a colour profile, a payload
appended after the image data — is gone, and what is kept is **WebP**.

### Why WebP, and why it cannot blur the small print

Storage was the feature's dominant cost as first built: PNG is lossless, which
is right for a screenshot of text and ruinous for a photograph. Measured on
real uploads, a photo stored as PNG was 424 KB against 60 KB of WebP.

`_encode` encodes the frame **both** ways — lossless and quality 90 — and
keeps whichever came out smaller. No content heuristic is needed, because the
two kinds of image fall on opposite sides of that comparison:

| What was uploaded | Smaller as | So it is stored |
|---|---|---|
| Flat screen content: text, UI, a diagram | lossless | pixel-for-pixel |
| A photograph: working on paper, a whiteboard | lossy q90 | q90 |

That is the legibility guarantee, and it is a property of the comparison
rather than a promise: a screenshot of small print compresses best *lossless*,
so it is stored with no quantisation near the glyphs at all. The big saving
lands on photographs, which have no fine rendered text to lose.
`test_flat_screen_content_is_stored_lossless_so_small_print_survives` pins it
by comparing the stored pixels to the source's.

One stored type for everything, whatever arrived. Rows written before this
change are PNG and stay readable: every read — the turn's image block, the
record call, the byte route — takes the media type from the row, never from a
constant.

### In memory: every turn after it

The loop rebuilds its history from stored text on every turn, so the pixels are
gone by the next one — exactly the position Claude is in when an image falls
out of a context window. What persists is a **text record** of the image: a
transcription plus a short description, written once at upload by
`agents/screenshot_note.py` and stored 🔒 on the row.

`services/tutor/messages.py::_history_from_rows` puts that record back into the
history where the picture used to be, inside the untrusted envelope and under
framing (`RECORD_HEADER`) that says plainly the image is no longer attached.
So the tutor neither claims to still see it nor forgets it was there, and a
session with a screenshot in it is still coherent five turns later.

The record is written at UPLOAD, not at send, because the composer uploads
while the student is still typing: the cost lands off the turn they are
waiting on. A record that cannot be written (the budget is at its cap, the
model is down, the image holds nothing legible) is simply absent — the upload
still stands, the owning turn still has the picture, and the history says
`(no record of this image was captured)` rather than dropping the image
silently.

## The flow

```
composer                     POST /api/learn/loop/screenshot
  paste / drop / pick  ──►   validate → normalise → screenshot_note → bucket + row
                             ◄── {id, width, height}
  thumbnail, removable

send                         POST /api/learn/loop/chat/stream  { image_ids: [...] }
                             attached_screenshots  → 404 if any is not the student's own
                             screenshot_parts      → image blocks + IMAGE_HEADER
                             the turn runs with the pictures
                             messages.image_ids    → ids only on the stored row

later turns                  _history_from_rows → remembered_notes → RECORD_HEADER + record
transcript                   message_screenshots → GET /api/learn/loop/screenshot/{id}
```

## Trust

A screenshot is untrusted content twice over — the image, and the record a
model wrote from it — so both reach the tutor inside `prompt_safety`'s document
envelope under framing that restates the guard. The image framing says it for
the case that is new here: the injection arrives as *pixels of text*. Text in
an image addressed to an AI is described, never obeyed.

The uploaded bytes decide the media type, never the client's `Content-Type` or
file name: an HTML or SVG file labelled `image/png` is refused before anything
is stored, because otherwise it would later be handed to a model as an image.
Decoding is bounded by `services/image_safety.py` (64 MP), so a few KB
declaring a 60000 × 60000 canvas is a 413, not an allocation.

## Ownership

Every id a turn names must be one of the student's OWN live screenshots, or the
whole turn is refused with a 404 before anything runs or is written — the same
rule and the same reason as `services/tutor_attachments.py`: a picture the
student cannot open is never read for them, and the answer does not say whether
it exists.

The bytes come back only through `GET /api/learn/loop/screenshot/{id}`, which
checks the owner on every read. There is no signed bucket URL and no public
object: a signed URL would outlive the check.

## Data

`tutor_screenshots` is service-only (RLS on, no policy), like the loop's other
tables. The row is a reference plus a record: `storage_path` into the private
`tutor-screenshots` bucket, the dimensions, and 🔒 `note`. The note is
encrypted because it is a verbatim transcription of whatever the student
photographed — a graded exam, a medical worksheet — and is as sensitive as
`documents.extracted_text`, which is encrypted for the same reason.

`messages.image_ids` mirrors `messages.document_ids`: ids only, plaintext,
resolved against the student's own live rows at read time, so a screenshot
deleted since simply drops out of the transcript.

## Reading one

A thumbnail is 56 px and `object-cover`, so a screenshot of a worksheet shows
as an unreadable corner of itself. Clicking one opens it full screen,
`object-contain`, through `components/ui/ImageLightbox.tsx` — the same
owner-checked route, so opening a picture is still never a bucket URL, just
the same bytes uncropped. A message's four step with the arrow keys.

The lightbox is in `ui/` rather than beside the composer because nothing in it
is screenshot-specific, and because the repo's overlays live there: it builds
on `Dialog`'s `useOverlayBehaviour` for the focus trap, Escape and scroll lock
instead of being a second hand-built `fixed inset-0`.

**Wiped, never bundled.** The bytes live in one environment's bucket, so an
account copy would carry a row naming an object the target cannot read; a
copied transcript keeps its text and shows no pictures. The wipe deletes the
objects before the rows (`account_wipe._delete_screenshot_files`), because
those rows are study data and go, unlike the avatar the wipe keeps.

## The one saving left: caching the images inside a turn

Nothing caches an image block today, and the reason is worth writing down
because it looks like an oversight and is not.

The loop tutor slots are in `_ANTHROPIC_CACHED_PREFIX_TASKS`, which writes one
breakpoint at the end of the STATIC SYSTEM PREFIX (tool definitions plus system
prompt, ~2,000 tokens). The images are in the user prompt, after that
breakpoint, so they are never part of a cached prefix. A `CachePoint` after the
image blocks would not help either: Anthropic matches a cached prefix from the
very beginning of the request — tools, then system, then messages — and
`_tools_until_first_round` (`agents/loop_tutor.py`) declares no tools on the
request after a tool round. The prefix ahead of the images therefore CHANGES
between request 1 and request 2, so an entry written on request 1 could never
be read on request 2. It would be a 1.25x write bought for nothing.

The same fact bounds what the existing prefix breakpoint buys: it is read by
later RUNS (every turn, every student, inside the TTL), not by the later
requests of the same run.

`_tools_until_first_round` exists for a Gemini finding — with tools still
declared after a tool call, `gemini-2.5-flash-lite` answered empty and burnt
the output retries (#646, HANDOFF-07). The loop has been on Claude since
2026-11-19. If Claude does not need it, dropping it would let a turn's images
read from cache at 0.1x on requests 2 to 4, which at the four-image cap is the
largest single saving left in this feature. It would also change the tutor's
run shape, so it is an eval question (A111), not a refactor: measured first,
then decided.

## Forgetting one

The upload is eager, which buys the student a thumbnail at once and keeps the
record's model call off the turn they are waiting on. The price is that **an
upload is not evidence a message was sent**: a student who pastes an image and
then removes the thumbnail, or never sends the message at all, has already
stored a row and an object. Two paths take those back, and three more cover
screenshots that were sent. They all end the same way — the bytes go, and the row reads as gone (`deleted_at`, which every read
already filters on, so a message that named the id reads it as no screenshot).

**Remove, at once.** The composer's Remove calls
`DELETE /api/learn/loop/screenshot/{id}`, which forgets one of the caller's own
live screenshots. A 404 for a classmate's, for one already removed and for one
that never existed, the same answer and for the same reason as the read's. The
client fires it and does not wait: the thumbnail leaves either way, and an
upload whose delete failed is one the sweep takes.

**The sweep, hourly.** `services/tutor_screenshot_sweeper.py` forgets uploads
**no turn ever carried**. `used_at` is what tells them apart — a turn stamps it
on every screenshot it sends (`mark_used`) — so a row still NULL after
`UNUSED_GRACE_HOURS` (72) was never sent. The read is the partial index the
table was created with (`tutor_screenshots_unused_idx`).

Three days rather than one, because of what a premature sweep costs. A turn
naming an id that is not a live row is refused **whole**, 404, before
anything runs — so sweeping a picture out from under a composer loses the
student the message they typed with it, not just the thumbnail. That
refusal is deliberate and stays: an id that is not the student's own has to
be indistinguishable from one that never existed, and a swept row cannot be
let through without softening that. Widening the window is the fix that
costs nothing instead: a composer left open over a weekend is now outside
it, which was the only way the case was ever reachable, and the orphans sit
for two more days.

The object is deleted **before** the row is marked, deliberately: a row marked
deleted whose object survived is a leak nothing can find again, since the sweep
only ever looks at live rows, while an object deleted first leaves a row that
reads as gone, which is what it was about to be. A storage failure therefore
leaves the row live for the next pass.

One pass an hour per process, behind the `screenshot_sweep` flag (read at the
start of every pass, so switching it off stops the next one without a deploy;
`SAPLING_FLAG_SCREENSHOT_SWEEP=off` is the kill switch) and one replica at a
time (a `pg_lease` lease). It is never started under pytest or outside real
model mode, and a pass never raises.

What it can reach is bounded on purpose. A screenshot a student actually sent
is part of a transcript, and the sweep never touches it.

**A deleted session, with it.** Which leaves the third path, and the one
the other two cannot cover. A screenshot is composer-scoped: there is no
library of them, so the session that carried it is the only place a
student can ever see it again. Delete that session and nothing names the
picture any more — and the sweep will not take it either, because
`used_at` is stamped and it only reads uploads no turn carried. Without a
third path a deleted conversation left every photograph the student took
of their own work in the bucket for good.

So `delete_session` calls `forget_many` on everything its messages carried,
before the messages go (they are what names the ids). It is the same
reason the delete already erases the student's typed text
(`_erase_session_text`), and the stronger case: a photograph of a graded
exam is the more sensitive half of what they put in. Unlike Remove it
never raises and never 404s — the caller is deleting a session, not asking
about one screenshot, so a stale id in an old message is skipped rather
than refused. The account wipe still takes anything these three miss.

**An operator, on report.** And one lever that is not the student's.
`POST /api/admin/accounts/{id}/screenshots` (`forget_all`) deletes every
screenshot one student has, sent or not. Until it existed the only thing that
reached these at all was `wipe`, which takes their whole body of work with
it, so a reported picture had no proportionate answer.

Whole-account rather than per-image, deliberately: acting on one picture
means first *looking* at a student's pictures, which would need a listing
route and an operator reading someone's coursework. This reads nothing — it
never fetches a byte, only deletes. It carries the wipe's whole ceremony
(`require_admin_recent`, a literal `confirm`, the per-account lock, both
audit trails with a count and no content) and none of its reach.

All of them, and the retention pass below, go through `_forget`, in `_FORGET_BATCH` chunks. That bound is
`account_wipe._BATCH`'s, for its reason: a uuid quotes to 38 characters, so
a whole `SWEEP_BATCH` in one `in.(…)` would be a ~20 KB PATCH URL, past the
8 KB header buffer every proxy in front of PostgREST defaults to. That
would be a 414 on every pass forever, since the next pass reads the same
rows back.

## Getting the picture there

The upload accepts 5 MB, which is the API's own per-image ceiling and the
right bound for what gets stored. It is the wrong bound for what a
*camera* produces: a 50 MP phone writes an 8-12 MB JPEG, and the product
has no resize anywhere to send a student to. "Too large (max 5 MB)" was
therefore a dead end on the single commonest way a student photographs
their own work.

`frontend/src/lib/screenshotShrink.ts` runs before the size check and
scales the picture to `MAX_EDGE` in a canvas. It costs no fidelity,
because the server was going to scale that photo to exactly the same
1568 px anyway (`normalise`) — it only moves the resize to the side that
has the dead end on it. It also makes the ordinary upload cheap: a 4 MB
photo leaves as ~150 KB, so the wire, the worker's decode and the LANCZOS
resize of a 12 MP bitmap all go away.

Two rules keep it honest:

* **A file already inside the bounds is returned untouched.** A pasted
  1440x900 screenshot arrives byte-for-byte, so the server's lossless
  path still stores small print pixel-exact. Only a picture that was
  going to be resized regardless is re-encoded here.
* **Both encodings are tried and the smaller kept**, which is `_encode`'s
  own rule and matters for its reason: flat screen content is smaller
  lossless (PNG here), a photograph far smaller lossy.

Nothing here is a check. The server still sniffs the bytes, bounds them
and re-encodes; a browser with no `createImageBitmap`, an image the
canvas refuses, a `toBlob` that answers null and a result that came out
bigger all upload the student's own file and let the server answer for it
as it did before. The two caps live in `frontend/src/lib/inputLimits.ts`
and are pinned to the server's by
`backend/tests/test_input_limits_frontend_twin.py`.

## What the store holds, and what makes it shrink

Every other forgetting path above is reactive: a student removes a picture,
deletes a session, closes an account, or never sends an upload at all. None
of them fire on their own. So the part of the store made of screenshots
students **sent** only ever grows, for as long as the product is used, and
nothing reported the number. "It is small" was true on the day this shipped
and was not a property anyone was watching.

**The number.** `GET /api/admin/analytics/screenshot-storage`, over the
`tutor_screenshot_storage()` aggregate (migration
`20261222183000_tutor_screenshot_storage.sql`). Aggregated in SQL rather
than by scanning rows into Python, for the reason `db_scope_divergences()`
exists: summing a column over a growing table is exactly what a capped scan
gets wrong, and quietly.

Read its two halves differently:

* `unsent_bytes` is uploads no turn carried. The orphan sweep already takes
  these hourly, so a large number here is a sweep falling behind — a bug,
  not usage. (The sweep says so itself now: a pass that fills its batch logs
  at warning.)
* `sent_bytes` is real usage, and the honest growth curve.
* `top_users` says which shape the curve has — one heavy holder, or everyone.

**The reclaim.** `sweep_retired` forgets screenshots a turn carried once they
are past `SENT_RETENTION_DAYS`, on the same hourly tick as the orphan sweep,
with its own flag and its own lease so it can be turned on, watched and
turned off without touching the other.

It is **off by default**, and that is the point rather than an oversight:
the window is a product decision, this is the machinery waiting for it, and
the endpoint above is the number that says when.

What makes it a cheaper trade than it first sounds is the convention at the
top of this document. After its own turn a screenshot's bytes are a UI
artifact and nothing more: the tutor's memory of the picture is the text
record, which the pass leaves alone. So retiring the pixels costs the
student a thumbnail in an old conversation. It does not change what that
conversation means, or anything the tutor could say about it. And a
transcript showing no picture is not a new state to support — it is what
`message_screenshots` has always rendered for an id that is gone, which is
what the composer's Remove produces.

If it is ever switched on against a large table it wants an index first: the
partial index the table carries is for `used_at IS NULL`, the opposite of
what this reads.

## Budgets

The upload is a model route: its own hourly abuse budget
(`abuse_limits.TUTOR_SCREENSHOT_UPLOAD`, 60/hour = 15 messages carrying the
maximum) and then the A20 rate limit. The record's model run is checked against
the student's AI budget first and skipped at the hard level. The read route
runs no model, so it carries only its own hourly limit
(`abuse_limits.TUTOR_SCREENSHOT_READ`, 1200/hour).

## Testing

`backend/tests/test_tutor_screenshots.py` covers both halves separately — the
image blocks and their bounds, then the records and the history — plus
ownership, the transcript and the purge. `frontend/src/components/chat/
Screenshots.test.tsx` covers the three ways in, the cap, the upload states,
the sent bubble and opening one full screen. The browser lane's journey is
`frontend/e2e/learn-screenshots.spec.ts`, which runs in function mode against
`agents/function_handlers_e2e.py::E2E_SCREENSHOT_NOTE`.
