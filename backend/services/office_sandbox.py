"""The child process that becomes LibreOffice.

``python -m services.office_sandbox <work dir> <memory bytes> <cpu seconds>
<program> <argument>...`` gives up everything a converter has no use for, then
replaces itself with the program. Whatever an uploaded file can make
LibreOffice do stays inside that.

* Files: Landlock (Linux 5.13+) leaves it the system's programs, libraries and
  fonts to read and ``work dir`` to write. The app's code and ``/proc`` are out of reach, and with
  ``/proc`` the server's environment, which holds its keys. Without Landlock
  nothing is converted: the child exits :data:`UNCONFINED`.
  One exception: LibreOffice will not start without a socket in ``/tmp``, so it
  may make one there, and nothing else. It cannot remove it; the parent does.
* Network: none. A seccomp filter refuses every socket but a local one, on any
  kernel, and io_uring, which could make one without asking. An architecture
  it has no numbers for counts as one that cannot be confined.
* Memory, processor time, file size and core dumps: ``setrlimit``.

Standard library only and nothing of the app's: it starts on every conversion.
"""
from __future__ import annotations

import ctypes
import os
import platform
import struct
import sys

#: Exit code: this system cannot confine the converter.
UNCONFINED = 97

#: Read and run from: programs, libraries, fonts, their settings and caches.
#: Of /etc only these: a host may keep its secrets there.
_READABLE = ("/usr", "/lib", "/lib64", "/bin", "/var/lib/libreoffice", "/var/cache/fontconfig",
             "/etc/fonts", "/etc/libreoffice", "/etc/ld.so.cache", "/etc/localtime", "/etc/passwd")
_DEVICES = ("/dev/null", "/dev/zero", "/dev/urandom", "/dev/random")
_MAX_FILE_BYTES = 512 * 1024 * 1024

# linux/landlock.h. The three system calls have one number on every architecture.
_CREATE, _ADD_RULE, _RESTRICT = 444, 445, 446
_ASK_VERSION = 1
_RULE_PATH = 1
_EXECUTE, _WRITE, _READ, _READ_DIR = 1 << 0, 1 << 1, 1 << 2, 1 << 3
_MAKE_SOCKET = 1 << 9
_SOCKET_DIR = "/tmp"
_NO_NEW_PRIVS = 38

# linux/seccomp.h, linux/filter.h: machine -> (its audit number, socket()'s).
_MACHINES = {"x86_64": (0xC000003E, 41), "aarch64": (0xC00000B7, 198)}
_SET_SECCOMP, _FILTER_MODE = 22, 2
_LOAD, _EQUAL, _AT_LEAST, _ANSWER = 0x20, 0x15, 0x35, 0x06
_ALLOW, _REFUSE, _KILL = 0x7FFF0000, 0x00050000 | 13, 0x80000000  # 13: EACCES
_CALL, _MACHINE, _FIRST_ARGUMENT = 0, 4, 16  # offsets in struct seccomp_data
_OTHER_ABI = 0x40000000  # x32 calls have their own numbers
_IO_URING_SETUP, _LOCAL_SOCKET = 425, 1


def _file_rights(version: int) -> int:
    """Every file right this kernel's Landlock can take away: 13 in the first
    version, then moving between folders (2) and truncating (3)."""
    return (1 << (13 + (version >= 2) + (version >= 3))) - 1


class _Filter(ctypes.Structure):
    _fields_ = [("length", ctypes.c_ushort), ("program", ctypes.c_char_p)]


def _no_network(libc: ctypes.CDLL) -> bool:
    """Refuse every socket but a local one. Needs PR_SET_NO_NEW_PRIVS."""
    if platform.machine() not in _MACHINES:
        return False
    machine, socket_call = _MACHINES[platform.machine()]
    steps = (  # (what, steps to skip if true, if false, value)
        (_LOAD, 0, 0, _MACHINE), (_EQUAL, 0, 8, machine),
        (_LOAD, 0, 0, _CALL), (_AT_LEAST, 6, 0, _OTHER_ABI),
        (_EQUAL, 4, 0, _IO_URING_SETUP), (_EQUAL, 0, 2, socket_call),
        (_LOAD, 0, 0, _FIRST_ARGUMENT), (_EQUAL, 0, 1, _LOCAL_SOCKET),
        (_ANSWER, 0, 0, _ALLOW), (_ANSWER, 0, 0, _REFUSE), (_ANSWER, 0, 0, _KILL),
    )
    program = b"".join(struct.pack("=HBBI", *step) for step in steps)
    rules = _Filter(len(steps), program)
    return libc.prctl(_SET_SECCOMP, ctypes.c_ulong(_FILTER_MODE), ctypes.byref(rules), 0, 0) == 0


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
    handled = struct.pack("=Q", rights)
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
        allow(path, _EXECUTE | _READ | _READ_DIR if os.path.isdir(path) else _READ)
    for path in _DEVICES:
        allow(path, _READ | _WRITE)
    allow(_SOCKET_DIR, _MAKE_SOCKET)
    allow(work_dir, rights & ~_EXECUTE)
    if libc.prctl(_NO_NEW_PRIVS, 1, 0, 0, 0):
        return False
    if call(ctypes.c_long(_RESTRICT), ctypes.c_int(ruleset), ctypes.c_uint32(0)):
        return False
    return _no_network(libc)


def main(argv: list[str]) -> int:
    work_dir, memory, cpu, program, *arguments = argv
    try:
        import resource
    except ImportError:  # not POSIX
        return UNCONFINED
    for limit, most in ((resource.RLIMIT_AS, int(memory)), (resource.RLIMIT_CPU, int(cpu)),
                        (resource.RLIMIT_FSIZE, _MAX_FILE_BYTES), (resource.RLIMIT_CORE, 0)):
        resource.setrlimit(limit, (most, most))
    try:
        confined = confine(work_dir)
    except OSError as exc:
        print(exc, file=sys.stderr)
        confined = False
    if not confined:
        return UNCONFINED
    os.execv(program, [program, *arguments])


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
