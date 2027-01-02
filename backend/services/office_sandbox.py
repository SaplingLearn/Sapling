"""The child process that becomes LibreOffice.

``python -m services.office_sandbox <work dir> <memory bytes> <cpu seconds>
<program> <argument>...`` gives up everything a converter has no use for, then
replaces itself with the program. Whatever an uploaded file can make
LibreOffice do stays inside that.

* Files: Landlock (Linux 5.13+) leaves it the system's own folders to read and
  ``work dir`` to write. The app's code and ``/proc`` are out of reach, and with
  ``/proc`` the server's environment, which holds its keys. Without Landlock
  nothing is converted: the child exits :data:`UNCONFINED`.
  One exception: LibreOffice will not start without a socket in ``/tmp``, so it
  may make one there, and nothing else. It cannot remove it; the parent does.
* Network: no TCP where Landlock knows it (Linux 6.7+). The parent strips every
  link to the outside from the file first (office_pdf.py).
* Memory, processor time, file size and core dumps: ``setrlimit``.

Standard library only and nothing of the app's: it starts on every conversion.
"""
from __future__ import annotations

import ctypes
import os
import struct
import sys

#: Exit code: this system cannot confine the converter.
UNCONFINED = 97

#: Read and run from: programs, libraries, fonts, their settings and caches.
_READABLE = ("/usr", "/lib", "/lib64", "/bin", "/etc", "/var/lib/libreoffice",
             "/var/cache/fontconfig")
_DEVICES = ("/dev/null", "/dev/zero", "/dev/urandom", "/dev/random")
_MAX_FILE_BYTES = 512 * 1024 * 1024

# linux/landlock.h. The three system calls have one number on every architecture.
_CREATE, _ADD_RULE, _RESTRICT = 444, 445, 446
_ASK_VERSION = 1
_RULE_PATH = 1
_EXECUTE, _WRITE, _READ, _READ_DIR = 1 << 0, 1 << 1, 1 << 2, 1 << 3
_MAKE_SOCKET = 1 << 9
_SOCKET_DIR = "/tmp"
_TCP = (1 << 0) | (1 << 1)  # bind, connect
_TCP_SINCE = 4
_NO_NEW_PRIVS = 38


def _file_rights(version: int) -> int:
    """Every file right this kernel's Landlock can take away: 13 in the first
    version, then moving between folders (2) and truncating (3)."""
    return (1 << (13 + (version >= 2) + (version >= 3))) - 1


def confine(work_dir: str) -> bool:
    """Take away every file but the system's and ``work_dir``'s, and the
    network. False where the kernel cannot."""
    libc = ctypes.CDLL(None, use_errno=True)
    call = libc.syscall
    call.restype = ctypes.c_long
    version = call(ctypes.c_long(_CREATE), None, ctypes.c_size_t(0), ctypes.c_uint32(_ASK_VERSION))
    if version < 1:
        return False
    rights = _file_rights(version)
    handled = struct.pack("=QQ", rights, _TCP) if version >= _TCP_SINCE else struct.pack("=Q", rights)
    ruleset = call(ctypes.c_long(_CREATE), handled, ctypes.c_size_t(len(handled)), ctypes.c_uint32(0))
    if ruleset < 0:
        return False

    def allow(path: str, granted: int) -> None:
        try:
            fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
        except FileNotFoundError:
            return
        try:
            rule = struct.pack("=Qi", granted, fd)
            if call(ctypes.c_long(_ADD_RULE), ctypes.c_int(ruleset), ctypes.c_int(_RULE_PATH),
                    rule, ctypes.c_uint32(0)):
                raise OSError(ctypes.get_errno(), f"landlock refused {path}")
        finally:
            os.close(fd)

    for path in _READABLE:
        allow(path, _EXECUTE | _READ | _READ_DIR)
    for path in _DEVICES:
        allow(path, _READ | _WRITE)
    allow(_SOCKET_DIR, _MAKE_SOCKET)
    allow(work_dir, rights & ~_EXECUTE)
    if libc.prctl(_NO_NEW_PRIVS, 1, 0, 0, 0):
        return False
    return call(ctypes.c_long(_RESTRICT), ctypes.c_int(ruleset), ctypes.c_uint32(0)) == 0


def main(argv: list[str]) -> int:
    work_dir, memory, cpu, program, *arguments = argv
    try:
        import resource
    except ImportError:  # not POSIX
        return UNCONFINED
    for limit, most in ((resource.RLIMIT_AS, int(memory)), (resource.RLIMIT_CPU, int(cpu)),
                        (resource.RLIMIT_FSIZE, _MAX_FILE_BYTES), (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(limit, (most, most))
    if not confine(work_dir):
        return UNCONFINED
    os.execv(program, [program, *arguments])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
