# Phase 5: uploads and parsers (range)

Run 2026-12-03 16:46 to about 18:15 UTC on the held range (sandbox
`sec-audit-1203`, default sec profile, `db_user_scope=enforce`, function
mode, job worker on). An earlier attempt at this phase was cut off by a spend
limit before it saved anything; everything here is from the second run.
Captures are in `evidence/phase-5/`. Tests are in
`backend/tests/test_aud1203_p5_uploads.py`.

Sections: 1 upload routes, 2 SVG icons, 3 parser limits, 4 restore and
re-queue, 5 findings, 6 maybe list, 7 not covered.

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
