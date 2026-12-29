"""pillow's ImageMath stays unused while CVE-2026-137940 has no fixed release.

.github/workflows/security.yml ignores that advisory because its crash needs
an ImageMath divide or modulo on a crafted image. This is what makes the
ignore true; delete both together when pillow ships a fix.
"""
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]
WORKFLOW = BACKEND.parent / ".github" / "workflows" / "security.yml"


def test_nothing_in_the_backend_uses_imagemath():
    skip = {"venv", ".venv", "node_modules", "__pycache__"}
    users = [
        str(path.relative_to(BACKEND))
        for path in BACKEND.rglob("*.py")
        if not skip & set(path.relative_to(BACKEND).parts)
        and path != Path(__file__).resolve()
        and "ImageMath" in path.read_text(encoding="utf-8", errors="replace")
    ]
    assert users == []


def test_the_ignore_and_this_pin_go_together():
    assert "--ignore-vuln CVE-2026-137940" in WORKFLOW.read_text(encoding="utf-8")
