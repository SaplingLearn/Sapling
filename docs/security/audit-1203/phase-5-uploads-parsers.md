# Phase 5: uploads and parsers (range)

Run 2026-12-03 16:46 to 17:35 UTC on the held range (sandbox
`sec-audit-1203`, default sec profile, `db_user_scope=enforce`, function
mode, job worker on). An earlier attempt at this phase was cut off by a spend
limit before it saved anything; everything here is from the second run.
Captures are in `evidence/phase-5/`. Tests are in
`backend/tests/test_aud1203_p5_uploads.py`.

Sections: 1 upload routes, 2 SVG icons, 3 parser limits, 4 restore and
re-queue, 5 findings, 6 maybe list, 7 not covered.

**Corrected 18:05 to 18:35 UTC, after the lead session checked the deployed
interpreter.** The range runs a uv-built CPython 3.13.11; the image
(`python:3.13-slim`) and CI run 3.13.18. AUD-P5-10 exists only on the older
patch release, so it is now **low (high on an affected runtime)** and every
sentence that said "production" for it has been rewritten. AUD-P5-07, -08 and
-09 were re-measured on 3.13.18 and stand (section 3, "Re-check on the
deployed interpreter"). The range captures are unchanged and say which
interpreter they are from.

## 1. Upload routes

Every route that takes a file, a base64 file or a URL to fetch (from
`git grep "UploadFile\|File(\|b64decode"` over `backend/routes` and
`backend/services`, and `body_limit.UPLOAD_PATHS`). Rooms and chat images are
out of scope (`hide_social`). All of it was sent on the range; the capture is
`evidence/phase-5/upload-inventory.txt`.

Two request-size layers sit in front of every row: `BodySizeLimitMiddleware`
(`services/body_limit.py`: 12 MB for JSON, 120 MB for multipart on the seven
upload paths with a valid session, 12 MB for multipart without one) refuses on
`Content-Length` before reading and counts a chunked body as it streams (both
confirmed: 13 MB with a length and 14 MB chunked both answer 413); then each
route's own cap, enforced by `read_within_limit` one 1 MB chunk at a time.

| Route | Guard | Cap, and where | What decides the type | Stored as | Object path | Upsert | Bucket |
|---|---|---|---|---|---|---|---|
| `POST /api/profile/{user_id}/avatar` (JSON base64) | `require_self` | 10 M base64 chars (model), 5 MB decoded (`routes/profile.py:288`) | declared type must be an allowed image AND magic bytes must be one; PIL header for pixel count | the sniffed type | `avatars/<user_id>/avatar.<ext of sniffed type>` | yes | `avatars`, public |
| `POST /api/issue-reports/screenshot` (multipart) | session | 5 MB while reading | declared type allowed, then magic bytes | the sniffed type | `<user_id>/<uuid4>.<ext>`; filename unused | no | `issues-media-files`, private |
| `POST /api/careers/apply` (multipart, public) | none; per-address rate limit 20/h | 5 MB while reading; 12 MB anonymous body | declared type allowed, then `%PDF-` in the first 1 KB / DOCX zip part / OLE2 magic | the sniffed type | `<uuid4>.<pdf|docx|doc>`; filename unused | no | `application_resumes`, private |
| `POST /api/admin/cosmetics/assets` (JSON base64) | `require_admin` + step-up | 8 M base64 chars, 5 MB decoded | as avatar | the sniffed type | `cosmetics/<uuid4 hex>.<ext>` | yes | `avatars`, public |
| `POST /api/admin/achievements/{achievement_id}/icon` (JSON base64) | `require_admin` + step-up | 8 M base64 chars, 512 KB decoded | **declared type only** for SVG (then the SVG filter, section 2); PNG/WebP header for 512x512 | **the declared type** | `achievement-icons/<achievement_id>.<ext>`, the id is free text from the URL | yes | `avatars`, public |
| `POST /api/documents/upload` (SSE) and `/upload/sync` | `require_self`, enrolment in the course, 30 uploads / 10 min | 100 MB while reading (`routes/documents.py:240`) | extension AND magic bytes (`%PDF-` / zip with `word/document.xml` or `ppt/presentation.xml`) | not stored in Storage: encrypted in `document_uploads.file_data` until parsed (queued path), then only the text | none | n/a | none |
| `POST /api/calendar/extract` (multipart) | session or `require_self`, 10 / 10 min | 20 MB while reading | extension AND magic bytes (pdf, docx, pptx, png, jpeg, webp, txt) | not stored | none | n/a | none |
| `POST /api/extract/pdf`, `/api/extract/image` (multipart) | session, 10 / min | 20 MB while reading | declared type, then magic bytes | not stored | none | n/a | none |
| `POST /api/flashcards/import/parse` (JSON: base64 `.apkg` / `.xlsx` / image, or a Quizlet URL) | `require_self`, import limiter | 8 M base64 chars, 5 MB decoded | by `source`; zip bounds, SQLite opened read-only with a 5 s progress deadline | not stored | none | n/a | none |

No route takes an object path, a filename or a content type from the client
and uses it for the stored object, with one exception: the achievement icon
route (declared type stored, path from a free-text URL segment).

### What the bucket serves (range Storage, storage-api v1.70.3 behind Kong)

Every public object, whatever its type:

```
HTTP/1.1 200 OK
Content-Type: <the type stored with the object>
cache-control: no-cache
x-robots-tag: none
Access-Control-Allow-Origin: *
```

No `Content-Disposition`, no `X-Content-Type-Options`, no
`Content-Security-Policy`. That is harmless for a PNG or a GIF (a GIF that is
also HTML was stored as `image/gif` and is served as `image/gif`; no browser
sniffs that into a document) and decisive for an SVG (section 2). URLs are
plain public URLs (`/storage/v1/object/public/avatars/...`), never signed, no
expiry; the two private buckets are never given a URL at all (the API returns
a path, and no route signs one).

**The range cannot vouch for production's buckets.** Only `avatars` is
created by a migration (`0011`, public since `0041`). `0029` updates
`issues-media-files` and `application_resumes` (private, 5 MB, image types)
but nothing in the repo creates them, so on a fresh database that UPDATE
matches no row: the range's `issues-media-files` (created later by the local
stack) has no size or type limit, and `application_resumes` did not exist
until I created it for this probe. `chat-images` and the retired
`cosmetic-assets` are dashboard-only too. Production's bucket list, their
public flags, limits and `storage.objects` policies are whatever was clicked
in the dashboard. AUD-P5-05.

### Cross-user

As the outsider, against the victim's objects:

| Attempt | Result |
|---|---|
| `POST /api/profile/<victim>/avatar` | 403 |
| `POST /api/profile/..%2F<victim>/avatar` | 404 |
| Storage PUT with `x-upsert` on the victim's avatar, anon key | 403 (RLS, no policy) |
| Storage POST of a new object, DELETE of the victim's avatar, anon key | 403 |
| Storage list of `avatars/`, list of buckets, anon key | 200 `[]` |
| GET of the victim's avatar with no key | 200: public by design, the URL is `avatars/<user id>/avatar.<ext>` |
| GET / sign / delete / list of the victim's issue screenshot, anon key | 404 / 404 / 403 / `[]` |
| `POST /api/issue-reports` naming the victim's screenshot path | 422 "must be one you uploaded" |
| the same with `<own id>/../<victim path>`, or `javascript:alert(1)` | 422 (pattern) |
| résumé objects | no route reads, lists or names one; `<uuid4>.pdf` in a private bucket |
| student on either admin upload route | 403 |

Nothing crossed. A student cannot read, overwrite or delete another student's
object through any route or with the browser's key.

Smaller things the probe showed:

- **The icon route's id is free text and the object is written first**
  (AUD-P5-04). `audp5-benign` stored `achievement-icons/audp5-benign.svg`
  and then answered 500 from the row update; `x%3Fy` stored
  `achievement-icons/x` (the `?` split the Storage URL); a double-encoded
  `../avatars/<victim>/avatar` reached Storage and was refused there
  ("InvalidKey"), by Storage's key rules and not by the route. Admin only.
- **A replaced avatar stays public** (AUD-P5-06). Uploading a GIF after a PNG
  leaves both `avatar.png` and `avatar.gif` stored and served.
- `linkedin_url` and `portfolio_link` on the careers form take any string up
  to 500 characters, `javascript:alert(1)` included. Nothing in
  `frontend/src` renders a job application, so this is on the maybe list.

### How the frontend renders these URLs

App origin and Storage origin are different hosts (`saplinglearn.com` and the
Supabase project host; `127.0.0.1:3101` and `:54421` on the range). Avatars
and cosmetics are `<img src>` / CSS backgrounds; achievement icons are SVG
`<image href>` (`components/growth/BadgeArt.tsx:113`). Issue screenshots and
résumés are not rendered anywhere in the app (reviewed in the Supabase
dashboard). No stored URL is put in an iframe, `<object>`,
`dangerouslySetInnerHTML` or opened top-level, so an active object is only
reachable by someone following the raw Storage URL.

## 2. SVG achievement icons

Code: `backend/services/storage_service.py:412-493` (`_SVG_ACTIVE_CONTENT`,
`_svg_char_refs_are_safe`, `_SVG_EXTERNAL_HREF`, `_svg_has_active_content`,
`_svg_is_square`, `validate_icon`). One caller:
`services/admin/achievements.py:83` (`upload_icon`), behind
`POST /api/admin/achievements/{achievement_id}/icon`
(`routes/admin.py:202`, `require_admin`, fresh-session step-up). The object
goes to the PUBLIC `avatars` bucket as
`achievement-icons/<achievement_id>.svg` with `x-upsert: true` and the
declared `image/svg+xml`.

The filter is a blocklist of byte patterns run over the raw upload. Neither
check parses XML: no parser is involved, so there is no entity expansion and
no network access at upload time (billion laughs and XXE do not apply to the
server; the DOCTYPE pattern refuses them for the browser's sake).

### What each case does

"Check" names what refuses it. "Browser" is Chromium 151 inside the sandbox
opening the stored object URL directly; inside `<img>` or SVG `<image href>`
(how `frontend/src/components/growth/BadgeArt.tsx:113` draws an icon, the
only place the app renders one) every case was inert: no script, no request.

| Case | Validator | Check | Browser, direct navigation |
|---|---|---|---|
| `<script>` | refused | active content | |
| `<foreignObject>`, `on…=` (space, newline, `/`, form feed, mixed case, after a `">"`), `javascript:` with `&Tab;` / `&NewLine;` / `&colon;` / literal tab or newline, `&#x6A;avascript:` | refused | active content | |
| `<use href>` / `<image href>` / `<a xlink:href>` to another host, `data:text/html`, `data:image/svg+xml` | refused | external href | |
| `<animate attributeName="href">`, `<set attributeName="onmouseover">` | refused | active content | |
| `<?xml-stylesheet?>` (CSS or XSL), XInclude with a quoted href | refused | external href | |
| DOCTYPE with an internal subset, billion laughs, `<! DOCTYPE` | refused | active content | |
| `<![CDATA[<script>…]]>` | refused | active content (harmless anyway: CDATA is text) | |
| UTF-16 LE/BE with a BOM, UTF-16 LE/BE with only an XML declaration, UTF-32 | refused | **square viewBox only** (AUD-P5-02) | |
| `<s:script>` with `xmlns:s` bound to the SVG namespace | **accepted** | | **script runs** on the Storage origin |
| `<h:script xmlns:h="http://www.w3.org/1999/xhtml">` | **accepted** | | **script runs** |
| `<h:iframe srcdoc="&lt;script&gt;…">` (XHTML prefix) | **accepted** | | **script runs** (srcdoc is same-origin) |
| `<?xml encoding="ISO-2022-JP"?>` + `<scr\x1b(Bipt>` | **accepted** | | **script runs** (the decoder drops the escape) |
| `<h:meta http-equiv="refresh" content="0;url=…">` | **accepted** | | **tab redirected** to the other host |
| `<h:form action="https://other">`, `<h:embed>`, `<h:object>` | **accepted** | | form renders on the Storage origin |
| `<style>@import url(…)`, `@import "…"`, `background:url(…)`, `@font-face src:url(…)` | **accepted** | | fetches the other host |
| `style="fill:url(https://…)"`, `fill="url(https://…)"` | **accepted** | | fetches the other host |
| `filter="url(https://…)"`, `mask="url(https://…)"` | **accepted** | | no request seen for filter |
| `<?xml encoding="UTF-7"?>` + `+ADw-script+AD4-` | accepted | | inert (no browser decodes UTF-7) |
| `xml:base`, `<image src=…>`, unquoted `href=https://…`, `<rect&nbsp;onclick=…>`, `<rect\0onclick=…>`, `<scr<![CDATA[]]>ipt>` | accepted | | inert: not well-formed XML, or an attribute browsers ignore |
| 500 KB of comment, 20,000 nested `<g>` | accepted | | renders (512 KB cap is the only bound) |

Known cases from the brief, both confirmed:

- **UTF-16 skips the active-content patterns.** `_svg_has_active_content`
  returns False for all five UTF-16/32 variants. The upload answers 400
  "SVG icons need a square viewBox", because `_svg_root_attrs` cannot find
  `<svg` in the bytes either. I could not build a UTF-16 file that passes
  the square check (a BOM or a UTF-16 `<?xml` at byte 0 both stop its
  regex), so this is not exploitable today. It is one refactor of the
  square check away from being a full bypass. AUD-P5-02.
- **CSS `url()` passes.** Accepted in all seven spellings tried. On direct
  navigation Chromium fetched the other host for `@import`, `style=`, and
  `background`; inside `<img>` it fetched nothing. AUD-P5-03.

New, and worse than either: **the tag-name pattern only matches a name that
follows `<` directly**, so any namespace prefix hides the element, and an
ISO-2022-JP escape sequence inside the name hides it too. Four of those run
script. AUD-P5-01.

### Is it exploitable

Only by direct navigation to the object URL, and only on the Storage origin
(`http://127.0.0.1:54421` on the range; `https://<project>.supabase.co` in a
deployment), never on the app origin:

- The app draws icons through SVG `<image href>` only. Nothing in
  `frontend/src` puts a stored URL in an iframe, `<object>`,
  `dangerouslySetInnerHTML` or a top-level navigation.
- The range's Storage serves the object as `Content-Type: image/svg+xml`
  with no `Content-Disposition`, no `X-Content-Type-Options` and no
  `Content-Security-Policy` (`evidence/phase-5/svg-icons.txt` section 3), so
  a browser that is sent to the URL treats it as a document.
- The Storage origin holds no Sapling cookie and the browser keeps no
  Supabase credential there, so the script gets a trusted-looking URL for
  phishing or a redirect, not the victim's session.
- It needs an admin (or a stolen admin session inside its 30-minute step-up
  window) to upload the file.
- On a bucket built by the migrations the upload cannot happen at all:
  `0011_avatars_bucket.sql` allows jpeg/png/webp/gif only, and
  `ensure_bucket_exists` (`storage_service.py:35`, called from
  `main.py:188`) never changes an existing bucket, so every SVG icon, a
  benign one included, answers 502 "mime type image/svg+xml is not
  supported". The range showed exactly that. To see what Storage would
  serve I widened the range's bucket to the list `main.py` asks for. Whether
  production's bucket allows SVG is a dashboard setting the repo does not
  record (AUD-P5-05).

That makes AUD-P5-01 low today. It becomes medium the day Storage is put
behind a `*.saplinglearn.com` name: script on a sibling host is the attacker
AUD-P2-02 describes.

### Which fix

Do both halves, but the serving half is the one that closes it:

1. **Stop serving SVG as a document.** Either rasterise icons to PNG at
   upload (the simplest: the badge grid draws them at 30 to 130 px, and the
   route already accepts PNG and WebP), or keep SVG and serve it from a
   route or bucket that answers `Content-Disposition: attachment` and
   `Content-Security-Policy: sandbox; default-src 'none'; style-src
   'unsafe-inline'` with `X-Content-Type-Options: nosniff`. Supabase Storage
   sets none of those itself, so "keep SVG" means proxying the read or
   putting a header rule in front of the bucket. Rasterising needs neither.
2. **If SVG stays, replace the blocklist with parse-and-allowlist.** Parse
   with a hardened XML parser (no DTD, no entities, no network), refuse any
   encoding but UTF-8, keep only SVG-namespace elements and attributes from
   a short list (shapes, paths, gradients, `defs`, `use` with `#` hrefs,
   `style` attributes with no `url(` to another host), re-serialise, and
   store the re-serialised bytes. A blocklist over raw bytes has now been
   bypassed three separate ways (prefix, encoding, CSS); the next one is a
   matter of time.

A parse-and-allowlist alone is not enough, because the next parser
differential lands on the same origin with the same headers. Serving inert
bytes alone is enough for script, but leaves the filter claiming a property
it does not have. Rasterise if nobody needs vector icons.

## 3. Parser limits

Captures: `evidence/phase-5/parser-limits.txt` (every number below) and
`parser-limits-2.txt` (the API freeze). Generator:
`evidence/phase-5/gen/gen_parser_cases.py`. Each file was first run through
`extract_text_from_file` in a throwaway child capped at 3 GiB and 90 s, and
only then sent to the real worker, mildest first, with the worker, its
children, the API and the cgroup sampled four times a second.

What the range could and could not exercise: Docling is not installed and
there is no `tesseract` binary, so **no OCR engine ran**. A PDF with no text
layer goes through the pre-flight and the sandboxed pdfium render and then
fails for want of an engine. GOT-OCR and vision OCR are off. Everything before
the engine (the route's sniff, `archive_limits`, `pdf_safety`, `pdf_sandbox`,
pypdf, mammoth, the job queue) is the real code.

### The table

`POST /api/documents/upload/sync`, an enrolled student, one worker. "Clean"
means: worker pid unchanged, API pid unchanged, no `pdf_sandbox` process left,
`document_uploads.stage=failed` with `error_code=extract_failed`, the
`document.process` job `succeeded` on attempt 1 of 5 (a refused file is an
answer, not a job failure, so nothing is retried), and the next upload works.

| Case | On disk | HTTP | Wall | Worker peak RSS (idle 200 MB) | End state |
|---|---|---|---|---|---|
| ordinary DOCX / PDF | < 1 KB | 200 | 1.1 s | 200 MB | saved |
| 0-byte `.pdf`; a DOCX named `.pdf` | 0 / 900 B | 400 | 0.0 s | n/a | refused by the route, no row, no job |
| 100 MB + 1 byte (with a length, and chunked) | 100 MB | 400 | 0.8 s | API +42 MB | refused while reading |
| 121 MB | 121 MB | 413 | 0.1 s | API +0 | refused by the body limit |
| zip bomb as DOCX, one part inflating to 250 MB | 256 KB | 422 | 1.2 s | 202 MB | clean |
| 190 MB under `word/media/` | 195 KB | 200 | 1.1 s | 204 MB | saved; the part is never inflated |
| 10,001 zip entries | 1.1 MB | 422 | 1.2 s | 205 MB | clean |
| 600,000 XML tags in `word/document.xml` | 6 KB | 422 | 1.1 s | 207 MB | clean |
| billion laughs | 1 KB | 422 | 1.0 s | 207 MB | clean (DTD refused) |
| XXE to `/etc/passwd`; XXE to a listener on 127.0.0.1:5998 | 1 KB | 422 | 1.1 s | 207 MB | clean; the listener saw nothing |
| XML nested 200,000 deep | 4 KB | 422 | 2.1 s | 276 MB | clean (`RecursionError`, caught) |
| archive inside the archive | 1.5 KB | 200 | 1.1 s | 276 MB | saved; the inner zip is never opened |
| encrypted PDF | 1 KB | 422 | 1.1 s | 277 MB, child 23 MB | clean |
| PDF image declaring 50,000 x 50,000 px | 828 B | 422 | 1.1 s | 277 MB | clean (pre-flight) |
| PDF image declaring 15,000 x 15,000 px | 828 B | 422 | 2.1 s | 277 MB, child 37 MB | clean (no OCR engine to go further) |
| content stream inflating to 300 MB | 306 KB | 422 | 2.2 s | 343 MB | clean (pre-flight, 256 MB cap) |
| 200 x 200 inch MediaBox | 613 B | 422 | 2.1 s | 428 MB, child 174 MB | clean |
| page tree that points at itself, `/Count` 1,000,000 | 690 B | 422 | 1.1 s | 297 MB, child 36 MB | clean |
| 200,000 pages | 1.2 MB | 422 | 2.2 s | 306 MB | clean |
| array nested 100,000 deep | 200 KB | 422 | 1.1 s | 306 MB | clean |
| object stream with a giant `/N`; `/Prev` loop in the xref | < 1 KB | 200 | 1.1 s | 306 MB | saved |
| **DOCX whose main part is `word/media/document.xml`, 1.2 M tags** | **12 KB** | 200 | **25 s** | **1,267 MB** | saved. AUD-P5-07 |
| the same with a DTD and an external entity | 1.3 KB | 200 | 1.1 s | 207 MB | saved; expat did not resolve the entity, the listener saw nothing |
| the same with billion laughs | 1.3 KB | 422 | 4.1 s | 219 MB | clean (expat's own amplification limit, not ours) |
| **PDF, 16 MB of text operators in one stream** | **57 KB** | 502 | **76 s** | n/a | the worker did nothing else for 75.7 s. AUD-P5-09 |
| **PDF, no text, one Flate stream inflating past 1 MiB** (range's CPython 3.13.11 only) | **25 KB** (7 KB is enough) | client timeout | **never** | 471 MB | `stage=extracting`, job `running` attempt 1, worker at 100% CPU for good. AUD-P5-10 |

### What held

- **Size caps** are enforced before or while reading, with a length and
  chunked. A 100 MB body cost the API 42 MB.
- **The route's sniff** refuses an empty file and an extension/magic mismatch
  before a row or a job exists.
- **`archive_limits`** stopped the zip bomb, the entry count, the markup count
  and every DTD in the parts it looks at, each in about a second with no
  memory growth.
- **XXE is not reachable**, even where a DTD gets through (AUD-P5-07): mammoth
  parses with `xml.dom.minidom`, which does not load external entities, and
  python-pptx sets `resolve_entities=False`. No request reached the listener,
  no file content came back.
- **`pdf_safety`'s declared-pixel and 256 MB stream caps** worked.
- **`pdf_sandbox`** does what it says. Run on its own with the same files: a
  page that renders for longer than the timeout is refused at 60.1 s (3.1 s
  with the timeout set to 3) and the pdfium child is gone afterwards; a page
  that needs more than the address-space cap ends the child (exit 127) in
  0.7 s; no process is left behind. On the range the worker never got that
  far with a slow page of mine, because of AUD-P5-10 (below), so this is the
  module under its own entry point, not through a job.
- **Failures are clean.** Twenty refused files left twenty `failed` rows with
  a fixed error code, no retries, no orphan, and the next upload worked.
- Flashcard import: the `.apkg` SQLite hardening held (a recursive view named
  `notes` is refused, the 100 MB inflate bound applies, a slow view is never
  queried), the XLSX path shares the Office pre-flight, and the Quizlet URL
  fetch refused all ten non-Quizlet forms (loopback, `@`, port, suffix host,
  `file://`, metadata address, mapped IPv6, decimal, backslash) without a
  request leaving. Syllabus extract and OCR extract refuse the same
  mismatches. Résumés are stored and never parsed.

### What did not hold

Three things on the interpreter production runs, and a fourth only on the
range's older one. All the same shape: a parser that runs **in the worker or
API process itself, with no deadline and no memory cap**, reached by a file a
few kilobytes long. The sandbox and its limits exist only for the pdfium
render.

1. **On CPython 3.13.11 the PDF pre-flight never returns (AUD-P5-10).**
   `pdf_safety._flate` (`pdf_safety.py:237-250`) leaves its loop only when
   the decompressor's `unconsumed_tail` is empty. On the range's interpreter
   (uv-built CPython 3.13.11) a decompressor that was limited by `max_length`
   once and then reaches the end of the zlib data keeps reporting the bytes
   after it as `unconsumed_tail`, returning nothing, for ever. Every PDF has
   an end-of-line between a stream's data and `endstream`, so there **any
   Flate stream that inflates past 1 MiB hangs `check_pdf_streams`**, the
   function that was added to stop bombs. It runs for a PDF with no text
   layer (the OCR path). **CPython 3.13.18, which the deployed image and CI
   use, and 3.14 return an empty tail and the pre-flight returns** (runtime
   table in the finding). So this is not reachable in production today; it is
   reachable on the range and on any dev or E2E venv built by uv at 3.13.11.
   What it did on the range:
   - Through an upload, the worker spun at 100% CPU with the job `running`
     until I restarted the range. The runner cannot cancel a handler
     (`worker/runner.py:235`).
   - Every later upload by anyone then waited 30 s and was parsed inside the
     API process (captured).
   - Through `POST /api/extract/pdf` it ran **on the event loop** (item 2):
     one 7 KB request and the API answered nothing more. See the capture at
     the end of this section.
   - Main's own `tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight`
     hangs on the range for the same reason (the lead session's finding).
2. **`/api/extract/pdf` and `/api/extract/image` parse on the event loop
   (AUD-P5-08).** `routes/extract.py:101-180` are `async def` handlers that
   call pypdf and the OCR chain directly. A 15 KB PDF held the whole API for
   6.7 s (`GET /api/health` from another client: 44 ms before, 6.7 s during).
   The 57 KB file is 74 s (on 3.13.11, where item 1 makes it for ever).
   Re-measured through the real handler on 3.13.18: the same 15 KB file held
   the loop 9.05 s. Any approved account; the limiter is 10 a minute, where
   one a minute is enough. Production runs one uvicorn
   process on one replica.
3. **pypdf's text walk has no bound (AUD-P5-09).**
   `extract_text_from_pdf_native` (`extraction_service.py:197-203`) runs
   first, in process, for up to 50 pages, before any pre-flight. Cost grows
   faster than the size: 1 MB of operators 0.9 s, 4 MB 6 s, 16 MB 74 s. Fifty
   pages can share one stream (a 15 KB file was still running at the 90 s
   cap; by the single-page figure it is five minutes), and a 228 KB file
   holds 64 MB. Mammoth has the same gap for one large text node: a 62 KB
   DOCX under every `archive_limits` cap was still inside expat at 90 s.
4. **The Office pre-flight does not look at the part that gets parsed
   (AUD-P5-07).** `check_office_xml` skips `media/` and `.svg` parts
   (`archive_limits.py`, `_MEDIA_PART`); mammoth parses whichever part
   `_rels/.rels` names. Memory is linear, about 1 GB and 20 s per 1.2 M tags,
   10 KB of file per gigabyte: 12 KB took the worker to 1,267 MB, 22 KB took
   the capped child to 2.3 GB. I stopped there (8 GiB sandbox); a 100 KB file
   is past any container we run.

### The inline fallback: can a student make the API process do the parsing?

Yes, two ways, both by design and both worth knowing with the four above.

- **Hold the worker.** With one student's 57 KB PDF in the worker, the next
  upload (another student's) sat `queued` for 30 s
  (`PICKUP_GRACE_SECONDS`), went `inline`, and was parsed in an API thread.
  The worker's stale job for it then ended in 2 ms.
- **Send more than 20 MB** (`QUEUED_UPLOAD_MAX_BYTES`): never queued.

Inline parsing runs on a thread, so the event loop keeps answering: with two
slow PDFs parsing inline at once, `/api/health` peaked at 0.6 s (44 ms idle)
and the API grew from 278 MB to 627 MB. But a thread cannot be stopped, so
items 3 and 4 run to completion (and item 1, on 3.13.11, for ever) inside
the process that serves everyone.

### Re-check on the deployed interpreter (CPython 3.13.18)

Capture: `evidence/phase-5/recheck-py31318.txt`. Run 18:06 to 18:20 UTC in a
`python:3.13-slim` container (CPython 3.13.18, the locked dependencies), at
function level: the same functions the worker and the handler call, on the
same files, each run in its own child. The range was down. The host was
heavily loaded (load average 60 to 105, a spike to 356), so these are best
of three (two for the 16 MB file) and still a little slower than an idle
box would give. `_flate` is how often the 3.13.11 loop was entered.

| Finding | Call | File | 3.13.18: wall, peak RSS | `_flate` | 3.13.11 on the range |
|---|---|---|---|---|---|
| AUD-P5-07 | `extract_text_from_file` | `hidden_markup_600k.docx`, 6 KB | 15.0 s, 709 MB | 0 | 12.1 s, 751 MB |
| AUD-P5-07 | `extract_text_from_file` | `hidden_markup_1200k.docx`, 12 KB | 32.8 s, 1,241 MB | 0 | 25.2 s, 1,267 MB |
| AUD-P5-07 | `extract_text_from_file` | `hidden_markup_2400k.docx`, 22 KB (one run) | 53.9 s, 2,301 MB | 0 | 46.5 s, 2,302 MB (capped child) |
| control | `extract_text_from_file` | `markup_600k.docx` (usual part) | refused in 0.03 s, 190 MB | 0 | refused in 1.1 s |
| AUD-P5-09 | `extract_text_from_pdf_native` | 1 MB / 4 MB of text operators | 1.3 s / 7.7 s, 254 MB | 0 | 0.9 s / 6.0 s |
| AUD-P5-09 | `extract_text_from_pdf_native` | `text_ops_16mb_x1.pdf`, 57 KB | 106 s, 449 MB | 0 | 73.7 s |
| AUD-P5-09 | `extract_text_from_file` | the same | 92 s, 460 MB | 0 | 75.7 s (worker job) |
| AUD-P5-09 | `extract_text_from_file` | `text_ops_4mb_x50.pdf`, 15 KB, 50 pages on one stream (one run) | still running when killed at 200 s | n/a | still running at 90 s |
| AUD-P5-09 | `extract_text_from_file` | `text_node_60mb.docx`, 62 KB (one run) | 84.5 s, 424 MB, 62.9 M characters returned | 0 | still running at 90 s |
| AUD-P5-08 | `POST /api/extract/pdf`, real handler, ticker on the loop | `spin_text_4mb.pdf`, 15 KB | loop held 9.05 s (0.01 s for an ordinary PDF) | 0 | `/api/health` 6.7 s |
| AUD-P5-10 | `extract_text_from_file` | `spin_path_2mb.pdf`, 7 KB | returns in 22.6 s (no OCR engine) | 1 | never |
| AUD-P5-10 | `extract_text_from_file` | `path_ops_8mb.pdf`, 25 KB | refused at 66.7 s ("took too long to render") | 1 | never |

Verdicts:

- **AUD-P5-07 reproduces on 3.13.18**, same memory (709, 1,241 and 2,301 MB
  against 751, 1,267 and 2,302), a little slower under load. Stays medium.
- **AUD-P5-08 reproduces on 3.13.18**: the handler held the event loop for
  the whole parse, 9.05 s for a 15 KB file. Stays high: the stall is as long
  as the parse, and AUD-P5-09's 57 KB file is a minute and a half. What the
  correction removes is only "for ever": on 3.13.18 the API comes back when
  the parse ends.
- **AUD-P5-09 reproduces on 3.13.18**, and the growth is the same shape
  (1.3 s, 7.7 s, 106 s for 1, 4, 16 MB). Stays medium.
- **None of the three goes through `pdf_safety._flate`.** The counter is 0
  in every row: a DOCX never reaches it, and a PDF with a text layer returns
  from pypdf before the OCR path and its pre-flight are entered. So none of
  their earlier numbers was the 3.13.11 loop in disguise.
- **Two earlier numbers were the 3.13.11 loop** and are void outside the
  range: `path_ops_8mb.pdf` and `path_ops_64mb.pdf` "still running at 90 s"
  in the capped-child probe, and the wedged worker. On 3.13.18 the first is
  refused after 66.7 s, which is pypdf's walk plus the sandbox's full 60 s
  page timeout: bounded, though it is more than a minute of the only worker
  for a 25 KB file (it counts under AUD-P5-09, not as a hang).
- **Still tied to 3.13.11:** the second inline-fallback run (the worker was
  wedged by the loop; the first run, where the worker was simply busy with
  the 57 KB file, is the one that carries the point) and the API freeze.

Not re-run on 3.13.18: anything through a live worker or over HTTP against a
real stack. The range stayed down.

### The API freeze, as captured (range only: CPython 3.13.11)

This needs AUD-P5-10, so it does not happen on the deployed 3.13.18. It is
kept because it is what the two findings do together on an affected runtime.

`POST /api/extract/pdf` as the outsider persona (any approved account), a
6,716-byte PDF with no text layer and one Flate stream that inflates to 2 MiB:

```
before: GET /api/health -> 200 in 0.04s; api pid 50143, rss 446 MB
  t+ 3s GET /api/health -> ReadTimeout after 5.0s; api cpu over 1 s: 100 ticks of 100
  t+10s GET /api/health -> ReadTimeout after 5.0s; api cpu over 1 s: 101 ticks of 100
  t+20s GET /api/health -> ReadTimeout after 5.0s; api cpu over 1 s: 109 ticks of 100
  t+35s GET /api/health -> ReadTimeout after 5.0s; api cpu over 1 s: 103 ticks of 100
the request: ReadTimeout (client gave up) after 40.0s
10 s after the client disconnected: GET /api/health -> ReadTimeout after 5.0s; api pid same
```

The process did not crash, so nothing restarts it: it was still spinning,
answering nothing, when I tore the range down. Where it sits
(`faulthandler`, same file, own process): `pdf_safety.py:247 _flate` under
`check_pdf_streams` under `extract_text_from_pdf_ocr`. The loop in isolation,
on the range's Python: `decompress(data, 1 MiB)` then `while
d.unconsumed_tail: d.decompress(d.unconsumed_tail, 1 MiB)` runs once for 2 MiB
of data with nothing after it, and did not stop (cut at 1,000 turns,
`eof=True`, `unconsumed_tail=b"\n"`) with one newline after it. The same
script on Python 3.13.18 (the `python:3.13-slim` image) and on 3.14.10 runs
once.

## 4. Restore from trash and re-queue

Capture: `evidence/phase-5/restore-requeue.txt`. Code:
`routes/documents.py:160-200`, `services/documents/library_api.py:137-158`,
`services/documents/library.py:178-206`, `services/document_indexing.py`.

**Held.** Nothing here is a finding.

| Question | Answer | How it was shown |
|---|---|---|
| Can A trash, restore or delete-forever B's document? | No | outsider and classmate: 404 on every form; with `user_id=<victim>` in the query or body, 403. The victim's row did not change |
| Can a student reach the admin re-index? | No | `POST /api/admin/documents/{id}/reindex` and the unindexed list: 403 |
| Does the limiter bound a delete/restore loop? | Yes | 30 restores per student per 10 minutes, then 429 with `Retry-After: 590`. Delete itself has no limiter, and needs none: it does no work a restore has not paid for |
| How much work can the loop buy? | Little | 27 back-to-back restores of one document created 2 `document.index` jobs (the queue's dedupe key collapses waiting jobs). No model call is made by a restore. In real mode each job that runs re-embeds the document, so the ceiling is 30 embedding passes per student per 10 minutes, in practice far fewer |
| Does the re-queue run with the right owner scope? | Yes | the request, as the student, only clears `deleted_at` on a row filtered by `id` AND `user_id`; the index columns are reset and the job is scheduled by the service role, keyed on the document id; the indexer reads the owner, course, text, `shareability` and `share_block_reason` from the row |
| Does it use the uploader's CURRENT sharing preference? | Yes, by code; not observable on the range | `chunk_visibility.visibility_for` reads `user_settings.share_class_context` at index time; no value from the restore request reaches it. Function mode never embeds (`index_status` ends `skipped`), so the range shows the withdrawal and the re-queue but not the rewritten visibility. Phase 3/4 (P3-S11) covered the opt-out and re-index rule in the integration lane |
| What is left while the document is in the Trash? | Nothing retrievable | both shared chunks of the seeded document were deleted at the DELETE, including the one with no source row |
| A restore refused by the limiter right after a delete | Document stays in the Trash | the queued job finds it deleted and withdraws again |

Two things worth knowing, neither a defect:

- The admin re-index route has no rate limit. It is `require_admin`, runs
  synchronously, and is the tool for a stuck document; an admin can already do
  far more.
- Deleting the seeded canary document removed the range's shared canary
  chunks, and a function-mode restore cannot rebuild them. I re-ran the seed
  afterwards (section 7).

## 5. Findings

Ranked: 1 high, 2 medium, 7 low. On CPython 3.13.18 (the image's and CI's)
and on 3.14.10 the test file is 14 passed, 29 strict xfails, none passing
unexpectedly; on the range's 3.13.11 it is 13 and 30.
"Test" names are in `backend/tests/test_aud1203_p5_uploads.py`; all
are `xfail(strict=True)` and each fails on its own assertion under
`--runxfail`.

### AUD-P5-08 (high): the OCR extract routes parse on the event loop

- **Why high.** Any parse that is slow stops every request for that long, and
  one student can keep sending them: about 9 s per 15 KB file and over a
  minute per 57 KB file on the deployed interpreter (section 3, re-check),
  inside a limit of 10 a minute. The process recovers when they stop. (On a
  runtime with AUD-P5-10 it does not.)
- **Where.** `backend/routes/extract.py:99-180`: `async def extract_pdf` and
  `extract_image` call `extract_text_from_pdf_native` (:125),
  `extract_text_from_pdf_ocr` (:133) and `extract_text_from_image_bytes`
  (:179) directly. Guard: a session on an approved account. Limit: 10 a
  minute per user. One uvicorn process (`backend/Dockerfile:68`).
- **Evidence.** `parser-limits.txt` D (range, 3.13.11, over HTTP): a
  14,913-byte PDF, `GET /api/health` from a second client 44 ms before, 6.7 s
  during, 34 ms after. `recheck-py31318.txt` (3.13.18, the real handler in a
  one-route ASGI app, session check stubbed, a 50 ms ticker on the same
  loop): the loop was held 9.05 s by the same file and 0.01 s by an ordinary
  PDF. `pdf_safety._flate` was never entered in either measurement.
- **What an attacker gets.** The whole API stalled for the length of a parse
  they choose, repeatable inside the limit.
- **Tests.** `test_aud_p5_08_extract_pdf_parses_off_the_event_loop[native]`,
  `[ocr]`, `test_aud_p5_08_extract_image_parses_off_the_event_loop`.
- **Fix.** `await run_in_threadpool(...)` (or make the handlers plain `def`),
  as the upload routes already do; better, send them through the worker.
- **Confidence.** High.

### AUD-P5-07 (medium): the Office pre-flight skips the part that gets parsed

- **Why medium.** Any enrolled student can make the worker (or, inline, the
  API) allocate about 1 GB per 10 KB uploaded; the process is OOM-killed and
  restarted, so it is an interruption they can repeat, not a lasting outage.
  It also lets a DTD through, which turned out harmless.
- **Where.** `backend/services/archive_limits.py:105` (`_MEDIA_PART`) and
  `:130` (the skip in `check_office_xml`). Mammoth opens the part
  `_rels/.rels` names as the office document, wherever it is.
- **Evidence.** `parser-limits.txt` A: `hidden_markup_600k.docx` (6,485 B)
  200 in 12.1 s, worker 751 MB; `hidden_markup_1200k.docx` (11,738 B) 200 in
  25.2 s, worker 1,267 MB; capped child 22,230 B, 46.5 s, 2,302 MB. The same
  markup in `word/document.xml` is refused in 1.1 s. (Range, 3.13.11.)
  `recheck-py31318.txt`, on the deployed 3.13.18, same function: 15.0 s and
  709 MB; 32.8 s and 1,241 MB.
- **What an attacker gets.** Memory exhaustion of the worker, or of the API
  process when the upload falls back inline. Not shown past 2.3 GB: I did
  not OOM the sandbox.
- **Tests.**
  `test_aud_p5_07_the_preflight_counts_the_part_mammoth_will_parse[word/media/document.xml]`,
  `[word/document.svg]`,
  `test_aud_p5_07_the_preflight_refuses_a_dtd_in_the_part_mammoth_will_parse`.
- **Fix.** Count every part a relationship can make the parser read: resolve
  the main part from `_rels/.rels` and never skip it (or skip by content
  type, not by path).
- **Confidence.** High for the bypass and the measured growth; the OOM itself
  is extrapolated.

### AUD-P5-09 (medium): PDF and DOCX text extraction has no deadline

- **Why medium.** A file under 250 KB keeps the only worker busy for minutes
  to an hour; uploads keep working through the inline fallback, which moves
  the same cost into the API process.
- **Where.** `backend/services/extraction_service.py:197-203`
  (`extract_text_from_pdf_native`: pypdf, in process, up to 50 pages, before
  any pre-flight); the worker has no per-job timeout (`worker/runner.py:235`,
  `services/jobs.py:289`); the inline fallback is
  `services/document_jobs.py:96,102`.
- **Evidence.** `parser-limits.txt` A and E: 57,635 B, worker job
  `duration_ms=75703`; the next student's upload parsed in the API process
  after 30 s; capped-child timings 0.9 s / 6.0 s / 73.7 s for 1 / 4 / 16 MB
  of operators; a 15 KB 50-page file and a 62 KB DOCX with one 60 MB text
  node both still running at the 90 s cap (all on the range's 3.13.11).
  `recheck-py31318.txt`, on the deployed 3.13.18: 1.3 s / 7.7 s / 106 s for
  the same three files, 449 MB at 16 MB, `_flate` never entered.
- **What an attacker gets.** The document queue for everyone, for as long as
  they keep one file in it (30 uploads per 10 minutes allowed), and CPU and
  memory inside the API process.
- **Test.**
  `test_aud_p5_09_a_huge_content_stream_is_not_walked_in_the_calling_process`.
- **Fix.** Run text extraction in the same kind of capped, killable child the
  render already has, with a deadline; bound decoded content-stream bytes
  before pypdf sees them.
- **Confidence.** High for the measurements; the hour-long case is arithmetic.

### AUD-P5-10 (low; high on an affected runtime): the PDF bomb pre-flight's loop depends on the CPython patch release to end

- **Why low.** The interpreter production and CI run today (CPython 3.13.18,
  from `python:3.13-slim`) is not affected, so nothing can be done to
  production with this. On an affected interpreter it is high: one 7 KB file
  from any approved account stops the API until someone restarts it, or
  wedges the only document worker. Availability only either way.
- **Where.** `backend/services/pdf_safety.py:237-250` (`_flate`): the inner
  loop ends only when `unconsumed_tail` is empty, which older CPython 3.13
  patch releases do not guarantee at the end of a stream. Reached from
  `extraction_service.py:212` (`extract_text_from_pdf_ocr`), which
  `routes/extract.py:133` calls on the event loop and every upload path
  calls for a PDF with no text layer.
- **Which runtimes.** The same pure-zlib loop (`decompress(data, 1 MiB)` on a
  2 MiB stream followed by one byte, then loop while `unconsumed_tail`):

  | Interpreter | Where it is used | Result |
  |---|---|---|
  | CPython 3.13.11, uv build of 2026-01-14, zlib 1.3.1 | the security range; any dev or E2E venv uv built at that patch | never ends: `eof=True`, `unconsumed_tail` stays `b"\n"` |
  | CPython 3.13.18, `python:3.13-slim`, zlib 1.3.1 | every stage of `backend/Dockerfile`; CI (run 47068117782 set up 3.13.18 and is green) | ends after 1 call, tail empty |
  | CPython 3.14.10 | the laptop | ends after 1 call, tail empty |

  The fix landed somewhere after 3.13.11 and by 3.13.18; which release was
  not established. zlib is the same version in all three, so it is CPython's
  wrapper, not zlib.
- **Evidence (all on the range's 3.13.11).**
  `evidence/phase-5/parser-limits-2.txt` G (the API: health timed out at t+3,
  10, 20, 35 s and after the client left, process at 100% CPU);
  `parser-limits.txt` A and B (the worker: job `running` attempt 1 from
  17:15:39 until the restart; the stack; `check_pdf_streams` alone; the zlib
  loop). `recheck-py31318.txt`: the loop and `check_pdf_streams` return on
  3.13.18. The lead session also found main's own
  `tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight`
  hanging on the range in the same frame (`pdf_safety.py:247`).
- **What an attacker gets.** In production today, nothing. Where the runtime
  is affected: a total outage with one request for as long as nobody
  restarts the service. The exposure is a base-image or tooling change that
  brings an affected patch release back, with no test in CI that would say
  so before it shipped (CI runs the unaffected one).
- **Tests.** `test_aud_p5_10_the_inflate_loop_stops_when_the_stream_has_ended`
  (a stand-in decompressor that behaves like 3.13.11; strict xfail on every
  interpreter, 3.13.18 included);
  `test_aud_p5_10_the_preflight_returns_for_a_two_megabyte_stream` (the real
  function in a child with an 8 s limit; a strict xfail only where the
  runtime shows the behaviour: xfail on the range's 3.13.11, passes on
  3.13.18 and 3.14, checked on all three).
- **Fix.** Leave the inner loop when `d.eof` is set or a call makes no
  progress; and pin the interpreter patch release (or assert it at boot) so
  the range, dev venvs, CI and the image run the same one.
- **Confidence.** High, on both halves: reproduced four ways on 3.13.11 and
  shown absent on 3.13.18 by the lead session and again by me.

### AUD-P5-01 (low): the SVG filter misses prefixed and escape-hidden script

- **Why low.** Admin-only upload behind step-up, the script runs on the
  Storage origin (no Sapling cookie or token there), and the app draws icons
  in `<image>`, where nothing runs. Medium if Storage is ever served from a
  `saplinglearn.com` name. Details in section 2.
- **Where.** `backend/services/storage_service.py:419-464`.
- **Evidence.** `evidence/phase-5/svg-icons.txt`: accepted by the route,
  stored as `image/svg+xml`, and run by Chromium 151 on direct navigation
  (`document.title` set from script on `http://127.0.0.1:54421`).
- **Tests.** `test_aud_p5_01_an_svg_icon_with_hidden_script_is_refused` (4),
  `test_aud_p5_01_an_svg_icon_with_embedded_html_is_refused` (4).
- **Fix.** Section 2: stop serving SVG as a document (rasterise to PNG at
  upload), or parse and allowlist.
- **Confidence.** High.

### AUD-P5-02 (low): UTF-16 and UTF-32 SVG is invisible to the active-content check

- **Why low.** Refused today, but only by the unrelated square check.
- **Where.** `storage_service.py:458` (`_svg_has_active_content`), saved by
  `:395` (`_svg_is_square`).
- **Evidence / tests.** `svg-icons.txt`;
  `test_aud_p5_02_the_active_content_check_itself_sees_utf16_script` (5).
- **Fix.** Decode by BOM and declaration before checking, or refuse anything
  that is not UTF-8.
- **Confidence.** High. I could not build a UTF-16 file that passes the
  square check.

### AUD-P5-03 (low): CSS in an SVG icon can fetch from another host

- **Why low.** Fetches only on direct navigation to the Storage URL; inside
  `<img>` / `<image>` nothing is fetched. It is a view beacon, admin-planted.
- **Where.** `storage_service.py:419-464` (no rule for `url(`, `@import`).
- **Evidence / tests.** `svg-icons.txt` (Chromium fetched for `@import`, the
  style attribute and `background`; not for `filter`);
  `test_aud_p5_03_an_svg_icon_that_fetches_through_css_is_refused` (7).
- **Fix.** As AUD-P5-01.
- **Confidence.** High.

### AUD-P5-04 (low): the icon route writes the object before it checks the achievement

- **Why low.** Admin only. An admin can leave objects at arbitrary
  `achievement-icons/<text>.<ext>` keys in the public bucket and get a 500.
- **Where.** `backend/services/admin/achievements.py:83-89` (upload at :88,
  row update after); `storage_service.py:507-515`.
- **Evidence / test.** `upload-inventory.txt`;
  `test_aud_p5_04_an_icon_for_no_achievement_writes_nothing`.
- **Fix.** Type the id as a UUID and look the achievement up first.
- **Confidence.** High.

### AUD-P5-05 (low): bucket definitions are not in the repo, and the two that are disagree with the code

- **Why low.** No leak shown. It is why this phase cannot say what
  production's buckets allow.
- **Where.** `backend/db/migrations/0011_avatars_bucket.sql` (jpeg, png, webp,
  gif only), `0029_storage_lockdown_231.sql` (UPDATEs two buckets no
  migration creates), `storage_service.py:35` (`ensure_bucket_exists` never
  changes an existing bucket), `main.py:188`.
- **Evidence.** `upload-inventory.txt`, `svg-icons.txt`: on a
  migration-built database every SVG icon upload answers 502, the benign one
  included; `issues-media-files` has no size or type limit;
  `application_resumes` did not exist.
- **Fix.** One migration that creates every bucket with its public
  flag, size limit and MIME list, and a boot check that compares.
- **Confidence.** High for the range; production's settings were not seen.

### AUD-P5-06 (low): a replaced avatar of another type stays public

- **Why low.** The student's own old picture, at a URL built from their user
  id, after they replaced it. Matters for "remove my photo".
- **Where.** `storage_service.py:220-228` (the key ends in the type's
  extension and nothing removes the others).
- **Evidence.** `upload-inventory.txt`: after PNG then GIF, both
  `avatars/<user id>/avatar.png` and `avatar.gif` answer 200.
- **Fix.** One fixed key per user, or delete the other extensions on upload.
- **Confidence.** High. No test written (capture only).

## 6. Maybe list

- `linkedin_url` / `portfolio_link` on `POST /api/careers/apply`
  (`routes/careers.py:122-142`) store any string, `javascript:` included.
  Nothing renders a job application today.
- `update_achievement` accepts a free-text `icon_url`, so an admin can point
  an icon at any host. Admin only.
- Avatars are readable by anyone who knows a user id, whatever the profile's
  privacy setting. By design (public bucket), worth a product decision.
- A pdfium child whose parent is killed mid-render keeps running until its
  page finishes: there is no parent-death signal. Seen once, when I killed my
  own probe; it needs the worker itself to die.
- The 100 MB document cap answers 400 where the other routes answer 413.

## 7. Not covered, and what I broke

- **The range does not run production's interpreter.** Its bootstrap builds
  the backend venv with uv, which installed CPython 3.13.11; the image
  (`python:3.13-slim`) and CI install 3.13.18. That gap is the whole of
  AUD-P5-10, and it is why main's own parser-bomb test
  (`tests/test_parser_bombs.py::test_big_real_documents_pass_the_pre_flight`)
  hangs on the range while CI is green. Every range capture in this phase is
  from 3.13.11; AUD-P5-07, -08 and -09 were re-measured on 3.13.18 at
  function level (section 3), not through a running stack: the worker, the
  inline fallback and the HTTP stall were not re-run on 3.13.18. I first
  wrote AUD-P5-10 up as production-reachable without checking the image's
  patch release; the lead session caught it.
- **No OCR engine ran.** Docling is not installed on the range and there is
  no `tesseract` binary; GOT-OCR and vision OCR are off. The Tesseract
  backend, Docling's memory use and the image OCR path past the sniff and
  pixel checks were read, not run.
- **PPTX** went through the shared `archive_limits` checks in code only; no
  PPTX bomb was uploaded. The AUD-P5-07 skip applies to `ppt/media/` by the
  same rule, not shown.
- **Worker death and re-delivery.** I did not OOM or kill the worker, so the
  attempt count after a crash (5 attempts, then dead-letter) is unobserved.
  Every job I saw ended on attempt 1.
- **Scaling.** Memory stopped at 2.3 GB and time at 90 s per case by choice.
- **Production buckets**, their limits and policies (AUD-P5-05).
- **Chunk visibility after a real re-index** (function mode never embeds).
- **What I broke.** (1) An early probe script of mine built a 60,000 px PNG in
  memory and was OOM-killed inside the sandbox cgroup; the range was not
  affected. (2) `path_ops_8mb.pdf` wedged the worker (AUD-P5-10, 3.13.11) at 17:15,
  and the freeze capture wedged the API at 17:27. **I restarted the range**
  (`make sec-down; make sec-up`) at 17:28; it is back in the default sec
  profile with a fresh database and seed. (3) Before that, deleting the
  seeded canary document removed its shared chunks; the restart reseeded
  them. Changes I had made to the range's buckets (SVG allowed on `avatars`,
  an `application_resumes` bucket) went with the old database.
- **Rate limits.** None raised. When the upload limit (30 per 10 minutes)
  stopped the victim persona I switched personas.
