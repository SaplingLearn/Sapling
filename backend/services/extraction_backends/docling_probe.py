"""`python -m services.extraction_backends.docling_probe`: the boot probe's child.

Exit 0 when Docling's PDF pipeline loads, 1 with the traceback on stderr when it
does not. Run only by ``docling_backend.probe_docling_in_child``.
"""
from services.extraction_backends.docling_backend import probe_converter

if __name__ == "__main__":
    probe_converter()
