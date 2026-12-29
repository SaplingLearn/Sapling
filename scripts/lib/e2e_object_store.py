"""The E2E stack's object store: just enough of S3 (PUT, GET, DELETE on one
object) for backend/services/blob_store.py, over a directory.

    python scripts/lib/e2e_object_store.py PORT DIRECTORY

Started by scripts/e2e-up.sh on 127.0.0.1, so uploads keep their originals and
the Library's previews, readings and added files are the real thing. It checks
no signature: LOCAL TEST STACKS ONLY.
"""
from __future__ import annotations

import hashlib
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def serve(port: int, root: Path) -> None:
    root.mkdir(parents=True, exist_ok=True)

    class Handler(BaseHTTPRequestHandler):
        def _file(self) -> Path:
            # Named by hash, so no key can reach outside the directory.
            return root / hashlib.sha256(self.path.encode()).hexdigest()

        def _answer(self, status: int, body: bytes = b"") -> None:
            self.send_response(status)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_PUT(self) -> None:  # noqa: N802  (http.server's names)
            data = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            partial = self._file().with_suffix(f".{id(self)}")
            partial.write_bytes(data)
            partial.replace(self._file())
            self._answer(200)

        def do_GET(self) -> None:  # noqa: N802
            if self.path == "/":
                return self._answer(200)  # the boot's health check
            try:
                self._answer(200, self._file().read_bytes())
            except FileNotFoundError:
                self._answer(404)

        def do_DELETE(self) -> None:  # noqa: N802
            self._file().unlink(missing_ok=True)
            self._answer(204)

    ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()


if __name__ == "__main__":
    serve(int(sys.argv[1]), Path(sys.argv[2]))
