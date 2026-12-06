"""Put the playable prototype, every screenshot and a download of this folder into the spec.

    python3 docs/design/graph-mode-prototype/bundle_into_spec.py

After it runs, ``docs/design/graph-mode-spec.html`` works as one file, even offline:

- "Play the prototype" (in the spec's "The prototype" section) opens any of the four boards inside
  the page, full window, or in a new tab. React, ReactDOM, Babel, support.js and both fonts travel
  inside the HTML as base64 and are handed to the board as data: URLs, so nothing is fetched.
- "Appendix C. Every screenshot" shows every image in ``docs/design/graph-mode-screens/``; click one
  to see it full size.
- "Download the prototype folder" saves this folder as a .zip (shoot.cjs, README, _runtime, all).
- The page's own fonts are the same Aleo and SUSE files, inline, so the page fetches nothing.

Run it again after any change to the prototype or the screenshots: it replaces what it added last
time (everything between its ``gm-bundle`` markers) and touches nothing else in the spec.
"""
import base64
import html
import io
import os
import re
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
DESIGN = os.path.dirname(HERE)
SPEC = os.path.join(DESIGN, "graph-mode-spec.html")
SCREENS = os.path.join(DESIGN, "graph-mode-screens")
RT = os.path.join(HERE, "_runtime")

BOARDS = [  # (key, file, button label, what it is)
    ("any", "Main-any-size.dc.html", "Play Graph Mode (fills the window)",
     "Opens straight into Graph Mode at the size of your window. Resize the window to see the Screen sizes layout."),
    ("main", "Main.dc.html", "Play the original board (1440×900, with the transition)",
     "Opens on the stand-in dashboard (don't build it). Press Hide panels (bottom right) to play the transition in, and Show panels to play it back."),
    ("signals", "Signals.dc.html", "Signals board", "Each signal's rule, motion and data (spec 7.4)."),
    ("voice", "Voice.dc.html", "Clov's board", "Clov's states, its five kinds of note and its rules (spec 7.5)."),
]

GALLERY = [  # (folder under graph-mode-screens, heading, note)
    ("", "The states (section 1)", "The real dashboard (00a), today's Graph Mode (00b) and the 22 target states, all at 1440×900."),
    ("sizes", "Screen sizes", "The prototype's any-size page at each desktop size (spec: Screen sizes)."),
    ("transition", "The transition, frame by frame", "<code>in-*</code> going into Graph Mode, <code>out-*</code> coming back, named by milliseconds after the click (spec: The transition)."),
    ("boards", "The other boards", "The stand-in dashboard (don't build it), the Signals board and Clov's board, whole. The Signals board's \"What the build needs\" box is older than the spec: where they differ (the week digest and replay are not built), the spec wins."),
]

S, E = "<!-- gm-bundle:{}:start -->", "<!-- gm-bundle:{}:end -->"


def b64(data):
    return base64.b64encode(data).decode()


def read(path, mode="rb"):
    with open(path, mode) as f:
        return f.read()


def fonts_css():
    css = read(os.path.join(RT, "fonts", "fonts.css"), "r")
    return re.sub(r"url\(\./([^)]+\.woff2)\)",
                  lambda m: "url(data:font/woff2;base64," + b64(read(os.path.join(RT, "fonts", m[1]))) + ")", css)


def board_text(name, css):
    t = read(os.path.join(HERE, name), "r")
    for old, new in [
        ('<script src="./_runtime/offline.js"></script>', "<script>window.__resources=__GM_RESOURCES__;</script>"),
        ('<script src="./support.js"></script>', '<script src="__GM_SUPPORT__"></script>'),
        ('<link href="./_runtime/fonts/fonts.css" rel="stylesheet">', "<style>" + css + "</style>"),
    ]:
        assert t.count(old) == 1, (name, old)
        t = t.replace(old, new)
    return t


def folder_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for root, _, files in os.walk(HERE):
            for f in sorted(files):
                if f.endswith(".pyc"):
                    continue
                p = os.path.join(root, f)
                z.write(p, os.path.join("graph-mode-prototype", os.path.relpath(p, HERE)))
    return buf.getvalue()


def payload(pid, data):
    return f'<script type="text/plain" id="{pid}">{b64(data)}</script>\n'


def block(key, body):
    return S.format(key) + "\n" + body + E.format(key)


def strip(t, key):
    return re.sub(re.escape(S.format(key)) + r".*?" + re.escape(E.format(key)) + r"\n?", "", t, flags=re.S)


def play_section(zip_kb):
    btns = "\n".join(
        f'<div class="gm-board"><button type="button" class="gm-btn" data-gm-play="{k}">▶ {html.escape(label)}</button>'
        f'<button type="button" class="gm-link" data-gm-tab="{k}">open in a new tab</button><small>{html.escape(what)}</small></div>'
        for k, _, label, what in BOARDS)
    return f"""<div class="gm-play">
<p><b>Play it here.</b> This page carries the whole prototype: the four boards, React, ReactDOM, Babel, the Design runtime and both fonts. It plays offline, straight from this file. A board opens over the page at full window size; press <b>Close the prototype</b> (top centre) to come back.</p>
{btns}
<p><button type="button" class="gm-btn gm-dl" data-gm-zip>⇩ Download the prototype folder (.zip, {zip_kb} KB)</button> The same files as <code>docs/design/graph-mode-prototype/</code>, including <code>shoot.cjs</code> and its README, to screenshot the states with real mouse input. Every screenshot is in <a href="#appendix-c">Appendix C</a>.</p>
</div>
"""


def gallery():
    out = ['<h2 id="appendix-c">Appendix C. Every screenshot</h2>',
           "<p>Every image in <code>docs/design/graph-mode-screens/</code>, by folder. Click one to see it full size. Each caption is the file's path in that folder.</p>"]
    total = 0
    for sub, head, note in GALLERY:
        d = os.path.join(SCREENS, sub)
        files = sorted(f for f in os.listdir(d) if f.endswith((".jpg", ".png")))
        total += len(files)
        out.append(f'<h3>{head} ({len(files)})</h3>\n<p>{note}</p>\n<div class="gm-gallery">')
        for f in files:
            mime = "image/png" if f.endswith(".png") else "image/jpeg"
            rel = (sub + "/" if sub else "") + f
            out.append(f'<figure><img loading="lazy" alt="Screenshot {html.escape(rel)}" src="data:{mime};base64,{b64(read(os.path.join(d, f)))}">'
                       f"<figcaption><code>{html.escape(rel)}</code></figcaption></figure>")
        out.append("</div>")
    out.insert(2, f"<p>{total} screenshots in all.</p>")
    return "\n".join(out) + "\n"


CSS = """<style>
.gm-play{border:1px solid var(--line);background:var(--paper);border-radius:14px;padding:16px 18px;margin:14px 0 18px}
.gm-board{display:grid;grid-template-columns:auto auto minmax(0,1fr);gap:4px 12px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}
.gm-board small{color:var(--mut);font-size:13px;line-height:1.4}
.gm-btn{font:600 14px/1 'SUSE',system-ui,sans-serif;background:var(--forest);color:#fff;border:0;border-radius:999px;padding:10px 16px;cursor:pointer}
.gm-btn:hover{background:var(--forest-b)}
.gm-dl{margin-right:8px}
.gm-link{font:13px 'SUSE',system-ui,sans-serif;background:none;border:0;color:var(--forest-b);text-decoration:underline;cursor:pointer;padding:4px}
@media (max-width:760px){.gm-board{grid-template-columns:1fr}}
#gm-stage{position:fixed;inset:0;z-index:1000;background:#faf8f3}
#gm-stage[hidden]{display:none}
#gm-stage iframe{width:100%;height:100%;border:0;display:block}
#gm-close{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:1001;font:600 12.5px/1 'SUSE',system-ui,sans-serif;background:rgba(26,24,20,.82);color:#fff;border:0;border-radius:999px;padding:8px 14px;cursor:pointer}
.gm-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;margin:10px 0 22px}
.gm-gallery figure{margin:0}
.gm-gallery img{width:100%;height:auto;display:block;border:1px solid var(--line);border-radius:8px;cursor:zoom-in;background:#fff}
.gm-gallery figcaption{font-size:12px;margin-top:4px;word-break:break-all}
#gm-lightbox{position:fixed;inset:0;z-index:1002;background:rgba(10,10,8,.88);display:flex;align-items:center;justify-content:center;padding:20px;cursor:zoom-out}
#gm-lightbox[hidden]{display:none}
#gm-lightbox img{max-width:100%;max-height:100%;box-shadow:0 10px 40px rgba(0,0,0,.5)}
</style>
"""

JS = """<div id="gm-stage" hidden><button type="button" id="gm-close">Close the prototype</button><iframe title="Graph Mode prototype"></iframe></div>
<div id="gm-lightbox" hidden><img alt=""></div>
<script>
(function () {
  var BOARDS = __GM_BOARDS__;
  var raw = function (id) { return document.getElementById(id).textContent.trim(); };
  var utf8 = function (s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new TextDecoder().decode(a); };
  var bytes = function (s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  var js = function (id) { return "data:text/javascript;base64," + raw(id); };
  var urls = {};
  function boardUrl(key) {
    if (urls[key]) return urls[key];
    var res = JSON.stringify({
      "https://unpkg.com/react@18.3.1/umd/react.production.min.js": js("gm-react"),
      "https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js": js("gm-react-dom"),
      "https://unpkg.com/@babel/standalone@7.29.0/babel.min.js": js("gm-babel")
    });
    var page = utf8(raw("gm-board-" + key)).replace("__GM_RESOURCES__", function () { return res; }).replace("__GM_SUPPORT__", function () { return js("gm-support"); });
    return (urls[key] = URL.createObjectURL(new Blob([page], { type: "text/html" })));
  }
  var stage = document.getElementById("gm-stage"), frame = stage.querySelector("iframe");
  function close() { stage.hidden = true; frame.src = "about:blank"; document.body.style.overflow = ""; }
  document.getElementById("gm-close").onclick = close;
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") { if (!stage.hidden) close(); lb.hidden = true; } });
  document.querySelectorAll("[data-gm-play]").forEach(function (b) {
    b.onclick = function () { frame.src = boardUrl(b.dataset.gmPlay); stage.hidden = false; document.body.style.overflow = "hidden"; frame.focus(); };
  });
  document.querySelectorAll("[data-gm-tab]").forEach(function (b) {
    b.onclick = function () { window.open(boardUrl(b.dataset.gmTab), "_blank"); };
  });
  document.querySelectorAll("[data-gm-zip]").forEach(function (b) {
    b.onclick = function () {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes(raw("gm-zip"))], { type: "application/zip" }));
      a.download = "graph-mode-prototype.zip"; document.body.appendChild(a); a.click(); a.remove();
    };
  });
  var lb = document.getElementById("gm-lightbox");
  lb.onclick = function () { lb.hidden = true; };
  document.querySelectorAll(".gm-gallery img").forEach(function (im) {
    im.onclick = function () { lb.querySelector("img").src = im.src; lb.querySelector("img").alt = im.alt; lb.hidden = false; };
  });
})();
</script>
"""


def main():
    t = read(SPEC, "r")
    for k in ("css", "nav", "play", "gallery", "payload"):
        t = strip(t, k)

    css = fonts_css()
    # The page's own fonts: the same open-licence Aleo and SUSE, inline, instead of Google Fonts.
    for old in ('<link rel="preconnect" href="https://fonts.googleapis.com">\n',
                '<link href="https://fonts.googleapis.com/css2?family=Aleo:ital,wght@0,400;0,600;1,400&family=SUSE:wght@400;500;600;700&display=swap" rel="stylesheet">\n'):
        t = t.replace(old, "", 1)
    zipped = folder_zip()
    payloads = (payload("gm-react", read(os.path.join(RT, "react.js")))
                + payload("gm-react-dom", read(os.path.join(RT, "react-dom.js")))
                + payload("gm-babel", read(os.path.join(RT, "babel.min.js")))
                + payload("gm-support", read(os.path.join(HERE, "support.js")))
                + "".join(payload("gm-board-" + k, board_text(f, css).encode()) for k, f, _, _ in BOARDS)
                + payload("gm-zip", zipped))
    js = JS.replace("__GM_BOARDS__", repr([k for k, *_ in BOARDS]))

    def put(anchor, text, before=True):
        nonlocal t
        assert t.count(anchor) == 1, anchor
        t = t.replace(anchor, text + anchor if before else anchor + text)

    put("</head>", block("css", "<style>" + css + "</style>\n" + CSS))
    put('<a href="#appendix-b">B. Prototype source, complete</a>\n',
        block("nav", '<a href="#appendix-c">C. Every screenshot</a>\n'), before=False)
    put('<h3 id="pr995">', block("play", play_section(len(zipped) // 1024)))
    put("</main>", block("gallery", gallery()))
    put("</body>", block("payload", payloads + js))
    with open(SPEC, "w", encoding="utf-8") as f:
        f.write(t)
    print(f"ok: {SPEC} is {len(t.encode()) / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
