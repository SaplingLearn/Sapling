"""Email bodies. Pure functions returning `(subject, html, text)`.

The look: one flat white column (no outer background, no card border, no
boxed sections) topped with the landing page's hero, frozen into an image (the
pale ground, the point cloud and the wordmark) with rounded top corners that
fades into the page, then Aleo headlines and SUSE body text, left-aligned, with
buttons centred. Nested frames read
as boxes inside boxes on a phone, where the mail client already frames the
message, so there is one column and nothing else. On a desktop the text runs
flush with the header's edges; on a phone it sits 20px in. The 20px is the
inline default and a min-width media query removes it on wide screens, not
the other way round: the Gmail phone app ignores media queries, and a missed
rule there must leave the padding, not text against the screen edge. The
waitlist and approval emails carry a progress line (Signed up, Approved, Signed in) so a student can
see where they are; the welcome email drops it, since signing in is the very
thing that sent it. Broadcasts have no progress line either.

Every colour, type size and the button come from the app's design system
(frontend/src/styles/tokens.css, the `.btn--xl` button), copied into TOKENS
and the _FS_* sizes below because email clients can't read CSS variables;
tests/test_email_tokens.py fails when a copy drifts. Spacing runs on the
app's 4px grid.

Built for email clients, not browsers: nested tables, inline styles, `bgcolor`
attributes for Outlook, and one JPEG (Gmail won't render SVG or run canvas):
the hero header, rendered by frontend/scripts/build-email-header.mjs and
served from {EMAIL_ASSET_BASE_URL or FRONTEND_URL}/email/. Aleo and SUSE load from Google
Fonts where the client allows it (Apple Mail, iOS) and fall back to Georgia /
system sans elsewhere (Gmail, Outlook).

Every template carries the recipient's one-click unsubscribe link in its footer
(the same URL rides the List-Unsubscribe header). Nothing here interpolates
unescaped input. Broadcast bodies are admin-written PLAIN TEXT: they are
HTML-escaped, blank-line paragraphs become <p>, and bare http(s) URLs become
links. Raw admin HTML is never injected.
"""

from __future__ import annotations

import re
from html import escape

import config
from services.mail import variables as email_variables

# The app's design tokens (frontend/src/styles/tokens.css), as email-safe hex.
# Email clients can't read CSS variables, so the values are copied here, and
# tests/test_email_tokens.py fails when one drifts from tokens.css. An rgba
# token is flattened onto the white page (Outlook ignores rgba backgrounds).
TOKENS = {
    "brand-forest": "#445D22",   # buttons, links, progress
    "text": "#1a1814",           # headings, emphasis
    "text-dim": "#3f3b31",       # body copy
    "text-muted": "#696252",     # footer, upcoming steps
    "border": "#eae9e9",         # rules (rgba(42,39,31,.10) on white)
    "ink-300": "#b9b1a0",        # an unreached step's ring
}
# The type scale (--fs-*) and radius (--r-*) the emails use.
_FS_MD = 13    # --fs-md: footer, progress labels
_FS_LG = 16    # --fs-lg: body copy, buttons
_FS_XL = 18    # --fs-xl: lead paragraph, item titles
_FS_2XL = 22   # --fs-2xl: section headings
_FS_4XL = 30   # --fs-4xl: the headline on a phone
_FS_5XL = 32   # --fs-5xl: the headline
R_SM = 6       # --r-sm: the app's button radius
R_LG = 16      # --r-lg: the header banner's top corners

BRAND = TOKENS["brand-forest"]
_PAPER = "#ffffff"    # the page and the column: one surface, no card
_RULE = TOKENS["border"]
_INK = TOKENS["text"]
_BODY = TOKENS["text-dim"]
_MUTED = TOKENS["text-muted"]

_SERIF = "Aleo,Georgia,'Times New Roman',serif"
_SANS = "SUSE,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
_FONTS_CSS = "https://fonts.googleapis.com/css2?family=Aleo:wght@500;600&family=SUSE:wght@400;600&display=swap"

_URL_RE = re.compile(r"https?://[^\s<>\"'\x00]+", re.IGNORECASE)
_TRAILING_PUNCT = ".,;:!?)]}'\""

#: The lifecycle, in order.
_STAGES = ("Signed up", "Approved", "Signed in")


def _e(value: str) -> str:
    return escape(value or "", quote=True)


def _site() -> str:
    return (getattr(config, "FRONTEND_URL", "") or "").rstrip("/") or "https://saplinglearn.com"


def _asset(name: str) -> str:
    base = (getattr(config, "EMAIL_ASSET_BASE_URL", "") or "").rstrip("/") or _site()
    return f"{base}/email/{name}"


# ── Building blocks ─────────────────────────────────────────────────────────


def _row(inner: str, *, pad: str = "0 20px") -> str:
    """One row of the card. `inner` must already be safe HTML."""
    return (
        f'<tr><td class="px" bgcolor="{_PAPER}" align="left" '
        f'style="background:{_PAPER};padding:{pad};">{inner}</td></tr>'
    )


def _spacer(px: int) -> str:
    return (
        f'<tr><td bgcolor="{_PAPER}" height="{px}" style="background:{_PAPER};height:{px}px;'
        f'line-height:{px}px;font-size:0;">&nbsp;</td></tr>'
    )


def _rule() -> str:
    return _row(f'<div style="height:1px;line-height:1px;font-size:0;background:{_RULE};">&nbsp;</div>')


def _headline(text: str) -> str:
    return (
        f'<h1 class="h1" style="margin:0;font-family:{_SERIF};font-size:{_FS_5XL}px;line-height:1.15;'
        f'font-weight:500;letter-spacing:-0.4px;color:{_INK};">{_e(text)}</h1>'
    )


def _lede(text: str) -> str:
    return (
        f'<p style="margin:12px 0 0 0;font-family:{_SANS};font-size:{_FS_XL}px;line-height:1.6;'
        f'color:{_BODY};">{_e(text)}</p>'
    )


def _p(inner_html: str) -> str:
    return (
        f'<p style="margin:0 0 16px 0;font-family:{_SANS};font-size:{_FS_LG}px;'
        f'line-height:1.65;color:{_BODY};">{inner_html}</p>'
    )


def _button(href: str, label: str, *, margin: str = "24px 0 0 0") -> str:
    return (
        '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0" '
        f'style="margin:{margin};margin-left:auto;margin-right:auto;"><tr>'
        f'<td bgcolor="{BRAND}" style="border-radius:{R_SM}px;background:{BRAND};">'
        f'<a href="{_e(href)}" target="_blank" '
        f'style="display:inline-block;padding:14px 32px;font-family:{_SANS};font-size:{_FS_LG}px;'
        f'font-weight:600;line-height:1;color:#ffffff;text-decoration:none;border-radius:{R_SM}px;">'
        f"{_e(label)}</a></td></tr></table>"
    )


def _section_title(text: str) -> str:
    return (
        f'<h2 style="margin:0 0 16px 0;font-family:{_SERIF};font-size:{_FS_2XL}px;line-height:1.3;'
        f'font-weight:500;color:{_INK};">{_e(text)}</h2>'
    )


def _progress(current: int) -> str:
    """Signed up, Approved, Signed in. Stages up to `current` (0-based) are
    filled; later ones are outlined. A real sequence, so the line earns its place.

    Three equal columns, each a dot over its centred label. The connecting
    line is drawn as half-lines either side of each dot, so it runs dot to dot
    without breaking and every label stays centred under its own dot."""
    n = len(_STAGES)

    def half(lit: bool | None) -> str:
        if lit is None:  # outside the first or last dot: no line
            return '<td width="50%" style="font-size:0;line-height:0;">&nbsp;</td>'
        colour = BRAND if lit else _RULE
        return (
            '<td width="50%" valign="middle" style="font-size:0;line-height:0;">'
            f'<div style="height:2px;line-height:2px;font-size:0;background:{colour};">&nbsp;</div></td>'
        )

    dots: list[str] = []
    labels: list[str] = []
    for i, stage in enumerate(_STAGES):
        done = i <= current
        here = i == current
        fill = BRAND if done else _PAPER
        ring = BRAND if done else TOKENS["ink-300"]
        left = None if i == 0 else i <= current
        right = None if i == n - 1 else i + 1 <= current
        dots.append(
            '<td width="33%" valign="middle" style="width:33.33%;">'
            '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
            + half(left)
            + '<td width="14" style="width:14px;font-size:0;line-height:0;">'
            f'<div style="width:10px;height:10px;border-radius:7px;background:{fill};'
            f'border:2px solid {ring};font-size:0;line-height:0;">&nbsp;</div></td>'
            + half(right)
            + "</tr></table></td>"
        )
        labels.append(
            f'<td width="33%" align="center" valign="top" style="width:33.33%;padding-top:8px;'
            f'font-family:{_SANS};font-size:{_FS_MD}px;line-height:1.3;text-align:center;'
            f'color:{_INK if here else (_BODY if done else _MUTED)};'
            f'font-weight:{600 if here else 400};">{_e(stage)}</td>'
        )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        "<tr>" + "".join(dots) + "</tr><tr>" + "".join(labels) + "</tr>"
        "</table>"
    )


def _steps(items: list[tuple[str, str]]) -> str:
    """A numbered sequence: (bold lead, rest of the sentence)."""
    rows = []
    for n, (lead, rest) in enumerate(items, start=1):
        rows.append(
            "<tr>"
            f'<td width="32" valign="top" style="width:32px;padding:1px 0 16px 0;font-family:{_SERIF};'
            f'font-size:{_FS_XL}px;line-height:1.45;font-weight:600;color:{BRAND};">{n}.</td>'
            f'<td valign="top" style="padding:0 0 16px 0;font-family:{_SANS};font-size:{_FS_LG}px;'
            f'line-height:1.6;color:{_BODY};">'
            f'<strong style="color:{_INK};font-weight:600;">{_e(lead)}</strong> {_e(rest)}</td>'
            "</tr>"
        )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        + "".join(rows)
        + "</table>"
    )


def _points(items: list[tuple[str, str]]) -> str:
    """Unordered points, each a short title over a line of detail, separated by rules."""
    rows = []
    for i, (title, text) in enumerate(items):
        top = f"border-top:1px solid {_RULE};" if i else ""
        rows.append(
            f'<tr><td style="{top}padding:{16 if i else 0}px 0 16px 0;font-family:{_SANS};'
            f'font-size:{_FS_LG}px;line-height:1.6;color:{_BODY};">'
            f'<div style="font-family:{_SERIF};font-size:{_FS_XL}px;line-height:1.35;font-weight:500;'
            f'color:{_INK};margin:0 0 4px 0;">{_e(title)}</div>{_e(text)}</td></tr>'
        )
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
        + "".join(rows)
        + "</table>"
    )


def _signoff(closing: str) -> str:
    return (
        f'<p style="margin:0;font-family:{_SANS};font-size:{_FS_LG}px;line-height:1.6;color:{_BODY};">'
        f'{_e(closing)}<br><strong style="color:{_INK};font-weight:600;">The Sapling team</strong></p>'
    )


def _layout(
    *, title: str, preheader: str, rows: list[str], reason: str, unsubscribe_url: str | None,
    unsubscribe_from: str = "Sapling emails",
) -> str:
    """The shared shell. Every entry of `rows` must already be safe HTML rows.
    `unsubscribe_from` names what the footer link stops; `unsubscribe_url=None`
    renders no unsubscribe line."""
    site = _site()
    unsubscribe = (
        f'<br>\n<a href="{_e(unsubscribe_url)}" style="color:{_MUTED};text-decoration:underline;">'
        f"Unsubscribe</a> from {_e(unsubscribe_from)}."
        if unsubscribe_url else ""
    )
    return f"""<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>{_e(title)}</title>
<link href="{_e(_FONTS_CSS)}" rel="stylesheet">
<style>
  body {{ margin:0; padding:0; -webkit-text-size-adjust:100%; }}
  a {{ color:{BRAND}; }}
  @media (max-width: 620px) {{
    .h1 {{ font-size:{_FS_4XL}px !important; }}
  }}
  @media (min-width: 621px) {{
    .px {{ padding-left:0 !important; padding-right:0 !important; }}
  }}
</style>
</head>
<body bgcolor="{_PAPER}" style="margin:0;padding:0;background:{_PAPER};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">{_e(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="{_PAPER}" style="background:{_PAPER};">
<tr><td align="center" style="padding:0 0 40px 0;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:{_PAPER};">
<tr><td bgcolor="#F2F4F0" style="font-size:0;line-height:0;background:#F2F4F0;border-radius:{R_LG}px {R_LG}px 0 0;">
<a href="{_e(site)}" target="_blank"><img src="{_e(_asset("header.jpg"))}" width="600" alt="Sapling" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:{R_LG}px {R_LG}px 0 0;"></a>
</td></tr>
{_spacer(28)}
{"".join(rows)}
{_spacer(40)}
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
<tr><td class="px" align="left" style="padding:20px 20px 0 20px;font-family:{_SANS};font-size:{_FS_MD}px;line-height:1.7;color:{_MUTED};">
{_e(reason)}{unsubscribe}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>
"""


def _text(
    *blocks: str, unsubscribe_url: str | None, reason: str, unsubscribe_from: str | None = None,
) -> str:
    body = "\n\n".join(b.strip("\n") for b in blocks if b)
    label = f"Unsubscribe from {unsubscribe_from}" if unsubscribe_from else "Unsubscribe"
    unsubscribe = f"{label}: {unsubscribe_url}\n" if unsubscribe_url else ""
    return f"{body}\n\n--\n{reason}\n{unsubscribe}"


def _text_steps(items: list[tuple[str, str]]) -> str:
    return "\n".join(f"{n}. {lead} {rest}" for n, (lead, rest) in enumerate(items, start=1))


# ── Transactional ───────────────────────────────────────────────────────────

_WAITLIST_REASON = "You're getting this because you joined the Sapling waitlist with this address."


def waitlist_confirmation(*, unsubscribe_url: str) -> tuple[str, str, str]:
    subject = "You're on the Sapling waitlist"
    heading = "You're on the list!"
    lede = (
        "Thanks for signing up! Sapling turns your course materials into a tutor, "
        "practice quizzes and a map of what you know, and we're opening it to "
        "students a few at a time."
    )
    steps = [
        ("We open spots in small groups,", "so every new student gets a good first week."),
        ("When yours opens, you'll get an email", "with a link to sign in."),
        ("Sign in with your school Google account", "and add your courses. That's all the setup there is."),
    ]
    rows = [
        _row(_headline(heading) + _lede(lede)),
        _spacer(28),
        _row(_progress(0)),
        _spacer(32),
        _row(_section_title("What happens next") + _steps(steps)),
        _spacer(8),
        _rule(),
        _spacer(24),
        _row(_signoff("See you soon!")),
    ]
    html = _layout(
        title=subject, preheader="We'll email you the moment your spot opens.",
        rows=rows, reason=_WAITLIST_REASON, unsubscribe_url=unsubscribe_url,
    )
    text = _text(
        heading, lede, "What happens next\n" + _text_steps(steps), "See you soon!\nThe Sapling team",
        unsubscribe_url=unsubscribe_url, reason=_WAITLIST_REASON,
    )
    return subject, html, text


def waitlist_approved(
    first_name: str | None = None, *, signin_url: str, unsubscribe_url: str,
) -> tuple[str, str, str]:
    """`first_name` is known only for someone who joined from /pending after
    trying to sign in; landing-form signups gave an email alone."""
    name = " ".join((first_name or "").split())
    subject = "Your Sapling spot is ready"
    heading = f"Your spot is ready, {name}!" if name else "Your spot is ready!"
    lede = (
        "You're off the waitlist! Sign in with your school Google account and "
        "Sapling will walk you through setting up your courses."
    )
    steps = [
        ("Sign in and pick your courses.", "Onboarding takes about two minutes."),
        ("Upload a syllabus or lecture notes.", "Sapling pulls out the concepts for the whole term."),
        ("Ask the tutor about what's coming up next.", "It works from your course materials."),
    ]
    rows = [
        _row(_headline(heading) + _lede(lede) + _button(signin_url, "Sign in to Sapling")),
        _spacer(32),
        _row(_progress(1)),
        _spacer(32),
        _row(_section_title("Your first ten minutes") + _steps(steps)),
        _spacer(8),
        _rule(),
        _spacer(24),
        _row(_signoff("Happy studying!")),
    ]
    html = _layout(
        title=subject, preheader="You're off the waitlist. Sign in to get started.",
        rows=rows, reason=_WAITLIST_REASON, unsubscribe_url=unsubscribe_url,
    )
    text = _text(
        heading, lede, f"Sign in to Sapling: {signin_url}",
        "Your first ten minutes\n" + _text_steps(steps), "Happy studying!\nThe Sapling team",
        unsubscribe_url=unsubscribe_url, reason=_WAITLIST_REASON,
    )
    return subject, html, text


def welcome(first_name: str | None, *, app_url: str, unsubscribe_url: str) -> tuple[str, str, str]:
    name = " ".join((first_name or "").split())
    subject = "Welcome to Sapling"
    heading = f"Welcome, {name}!" if name else "Welcome to Sapling!"
    lede = (
        "Your account is set up! Here's how students get the most out of their "
        "first week with Sapling."
    )
    tips = [
        ("Start with a syllabus",
         "Upload it in Library and Sapling maps the concepts for the whole term, "
         "so the tutor and quizzes know what's coming."),
        ("Ask the tutor anything",
         "It reads your course materials, so its answers line up with what your "
         "professor covers."),
        ("Quiz yourself before the exam",
         "Short quizzes go after what you're shakiest on and update your tree as you answer."),
        ("Watch your tree fill in",
         "Green is mastered, orange is getting there, red is worth another look. "
         "Grey is still to explore."),
    ]
    reason = "You're getting this because you just signed in to Sapling for the first time."
    rows = [
        _row(_headline(heading) + _lede(lede) + _button(app_url, "Open Sapling")),
        _spacer(40),
        _row(_section_title("Four things to try this week") + _points(tips)),
        _spacer(8),
        _rule(),
        _spacer(24),
        _row(_signoff("Happy studying!")),
    ]
    html = _layout(
        title=subject, preheader="How to get the most out of your first week.",
        rows=rows, reason=reason, unsubscribe_url=unsubscribe_url,
    )
    text = _text(
        heading, lede, f"Open Sapling: {app_url}",
        "Four things to try this week\n" + "\n".join(f"- {t}: {d}" for t, d in tips),
        "Happy studying!\nThe Sapling team",
        unsubscribe_url=unsubscribe_url, reason=reason,
    )
    return subject, html, text


# ── Broadcast ───────────────────────────────────────────────────────────────


def _linkify_escaped(text: str) -> str:
    """HTML-escape `text`, turning bare http(s) URLs into links.

    Matches on the RAW text and escapes each segment separately, so an escaped
    entity can never end up inside (or terminate) a URL."""
    out: list[str] = []
    pos = 0
    for m in _URL_RE.finditer(text):
        url = m.group(0)
        trimmed = url
        while trimmed and trimmed[-1] in _TRAILING_PUNCT:
            # Keep a closing paren that belongs to the URL, e.g. wiki links.
            if trimmed[-1] == ")" and trimmed.count("(") >= trimmed.count(")"):
                break
            trimmed = trimmed[:-1]
        out.append(_e(text[pos:m.start()]))
        out.append(
            f'<a href="{_e(trimmed)}" target="_blank" '
            f'style="color:{BRAND};text-decoration:underline;">{_e(trimmed)}</a>'
        )
        pos = m.start() + len(trimmed)
    out.append(_e(text[pos:]))
    return "".join(out)


def render_plain_text_body(body: str, links: list[tuple[str, str]] | None = None) -> str:
    """Admin plain text → safe HTML paragraphs.

    `links` resolves the link tokens email_variables.fill_for_html left in
    `body`: a paragraph that is nothing but one token becomes a button, a token
    inside text becomes a link on its label. Both are escaped here."""
    links = links or []

    def link(m: re.Match) -> str:
        url, label = links[int(m.group(1))]
        return (
            f'<a href="{_e(url)}" target="_blank" '
            f'style="color:{BRAND};text-decoration:underline;font-weight:600;">{_e(label)}</a>'
        )

    normalized = (body or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    paragraphs = [p for p in re.split(r"\n\s*\n", normalized) if p.strip()]
    out = []
    for para in paragraphs:
        alone = email_variables.LINK_TOKEN_RE.fullmatch(para.strip())
        if alone:
            url, label = links[int(alone.group(1))]
            out.append(_button(url, label, margin="4px 0 20px 0"))
            continue
        html = "<br>".join(_linkify_escaped(line) for line in para.strip().split("\n"))
        out.append(_p(email_variables.LINK_TOKEN_RE.sub(link, html)))
    return "".join(out)


def broadcast(
    subject: str, body: str, *, unsubscribe_url: str, values: dict | None = None,
) -> tuple[str, str, str]:
    """`values` fills the personalization variables (services/mail/variables)
    for this recipient; link variables render as buttons or labelled links."""
    values = values or {}
    clean_subject = " ".join(email_variables.fill(subject, values).split())
    html_body, links = email_variables.fill_for_html(body, values)
    body = email_variables.fill(body, values)
    first_line = next((ln.strip() for ln in (body or "").splitlines() if ln.strip()), "")
    reason = "You're getting this because you signed up for Sapling."
    rows = [
        _row(_headline(clean_subject)),
        _spacer(24),
        _row(render_plain_text_body(html_body, links)),
        _spacer(8),
        _row(_signoff("Thanks!")),
    ]
    html = _layout(
        title=clean_subject, preheader=first_line[:140],
        rows=rows, reason=reason, unsubscribe_url=unsubscribe_url,
    )
    text = (body or "").replace("\r\n", "\n").strip()
    text = f"{text}\n\nThanks!\nThe Sapling team\n\n--\n{reason}\nUnsubscribe: {unsubscribe_url}\n"
    return clean_subject, html, text


# ── Staff ───────────────────────────────────────────────────────────────────

_OPS_REASON = "You're getting this because you are a Sapling admin."


_OPS_UNSUBSCRIBE_FROM = "Sapling admin alerts"


def ops_alert(
    title: str, points: list[tuple[str, str]], *, dashboard_url: str, unsubscribe_url: str,
) -> tuple[str, str, str]:
    """An operational alert to admins (services/spend_alerts.py). `points` are
    (label, detail) lines of aggregate numbers only — never student content.
    `unsubscribe_url` is the ops-scoped link (email_service.unsubscribe_url
    with scope `ops_alert`): it stops these alerts only, and no other
    unsubscribe stops them."""
    subject = f"[Sapling alert] {title}"
    rows = [
        _row(_headline(title)),
        _spacer(24),
        _row(_points(points)),
        _row(_button(dashboard_url, "Open admin analytics")),
    ]
    html = _layout(
        title=subject, preheader=title[:140], rows=rows, reason=_OPS_REASON,
        unsubscribe_url=unsubscribe_url, unsubscribe_from=_OPS_UNSUBSCRIBE_FROM,
    )
    text = _text(
        title,
        "\n".join(f"- {label}: {detail}" for label, detail in points),
        f"Admin analytics: {dashboard_url}",
        unsubscribe_url=unsubscribe_url, reason=_OPS_REASON, unsubscribe_from=_OPS_UNSUBSCRIBE_FROM,
    )
    return subject, html, text
