# shellcheck shell=bash
#
# The non-blocking locks the E2E lane runs on, with a fallback for shells that
# have no `flock` (#532 blocker 6).
#
# Two locks arbitrate everything: a checkout's .e2e/cycle.lock (one cycle per
# worktree) and a slot's $E2E_LOCK_DIR/sapling-e2e-slot-N.lock (one cycle per
# slot). Both were taken with a bare `flock -n`. Git Bash does not ship flock:
# on Windows that is exit 127, `command not found`, every single time — and
# since the call sites read a non-zero exit as "the lock is free", the
# documented singleton protection silently did not exist there. Two cycles
# could take the same slot and stop each other's containers.
#
# This is the ONE place either lock is taken, probed or released, so the
# implementation is chosen once and no call site repeats it.
#
# API — all non-blocking; <path> is the lock FILE both implementations key on:
#
#   e2e_lock_take <fd> <path>    0 = taken (held until released or we die)
#   e2e_lock_drop <fd> <path>    give back one this process took
#   e2e_lock_free <path>         0 = nobody holds it (takes nothing)
#
# <fd> matters only to the flock implementation, and the caller still opens it
# itself (`exec 9>"$path"`) exactly as before — so the deliberate `8>&- 9>&-`
# fd hygiene in scripts/e2e-cycle.sh keeps meaning what it says, and a child
# still cannot inherit a lock.
#
# $E2E_LOCK_IMPL forces an implementation (`flock` | `mkdir`); the tests use it
# to exercise the fallback on Linux, where flock exists.
#
# The two implementations differ in exactly one way that matters:
#
#   flock  the lock lives on an open file description, so the kernel drops it
#          when the process dies — SIGKILL and OOM included. scripts/e2e-cycle.sh
#          depends on that: a hold killed outright must free its slot at once.
#   mkdir  `mkdir` is one atomic operation (on NTFS too), and the directory it
#          creates holds the pid of the process that created it. Nothing drops
#          it for us, so a holder that died leaves a directory naming a pid
#          that is gone, and the next taker steals it. The cost is pid reuse: a
#          dead holder's number re-issued to an unrelated live process reads as
#          a live holder. That needs a pid wrap inside one lock's lifetime, and
#          the honest repair is `rm -rf <path>.d` by hand — not a timeout that
#          would, on a slow boot, hand a live stack to a second cycle.

if [ -z "${E2E_LOCK_IMPL:-}" ]; then
  if command -v flock >/dev/null 2>&1; then
    E2E_LOCK_IMPL=flock
  else
    E2E_LOCK_IMPL=mkdir
  fi
fi

# The fallback's lock directory for a lock file. A suffix rather than the file
# itself: the call sites also `exec 9>"$path"`, so the plain file exists either
# way and the two implementations never fight over the same name.
_e2e_lock_dir() { printf '%s.d\n' "$1"; }

# free    nothing there
# nascent a taker made the directory and has not written its pid yet
# held    the pid in it is alive
# stale   the pid in it is gone — the holder died without releasing
_e2e_lock_state() { # path → free|nascent|held|stale
  local dir pid
  dir="$(_e2e_lock_dir "$1")"
  [ -d "$dir" ] || { echo free; return 0; }
  pid="$(cat "$dir/pid" 2>/dev/null)"
  if [ -z "$pid" ]; then echo nascent; return 0; fi
  if kill -0 "$pid" 2>/dev/null; then echo held; else echo stale; fi
}

_e2e_lock_take_mkdir() { # path
  local dir state stale
  dir="$(_e2e_lock_dir "$1")"
  mkdir -p "$(dirname "$dir")" 2>/dev/null
  if mkdir "$dir" 2>/dev/null; then
    echo "$$" >"$dir/pid"
    return 0
  fi
  state="$(_e2e_lock_state "$1")"
  if [ "$state" = "nascent" ]; then
    # Another taker is between its mkdir and its pid write — microseconds.
    # Wait once rather than mistake it for a dead holder; if it is STILL
    # pidless it died in that window, which is a stale lock after all.
    sleep 1
    state="$(_e2e_lock_state "$1")"
    [ "$state" = "nascent" ] && state=stale
  fi
  case "$state" in
    held) return 1 ;;
    free) mkdir "$dir" 2>/dev/null || return 1; echo "$$" >"$dir/pid"; return 0 ;;
  esac
  # Stale. Clearing it has to be ONE atomic step, or two takers both clear it
  # and both believe they took it: only one rename of a directory can win.
  stale="$dir.stale.$$"
  mv "$dir" "$stale" 2>/dev/null || return 1
  rm -rf "$stale" 2>/dev/null
  mkdir "$dir" 2>/dev/null || return 1
  echo "$$" >"$dir/pid"
  return 0
}

_e2e_lock_drop_mkdir() { # path
  local dir pid
  dir="$(_e2e_lock_dir "$1")"
  pid="$(cat "$dir/pid" 2>/dev/null)"
  # Never release a lock this process does not hold: a stale one belongs to
  # whoever steals it next, not to us.
  [ "$pid" = "$$" ] || return 1
  rm -rf "$dir" 2>/dev/null
}

# Take a lock, without waiting. 0 = ours.
e2e_lock_take() { # fd path
  case "$E2E_LOCK_IMPL" in
    flock) flock -n "$1" ;;
    *) _e2e_lock_take_mkdir "$2" ;;
  esac
}

# Give one back. flock also drops it when this process exits; the fallback has
# no kernel to do that for it, so the call sites release explicitly.
e2e_lock_drop() { # fd path
  case "$E2E_LOCK_IMPL" in
    flock) flock -u "$1" 2>/dev/null ;;
    *) _e2e_lock_drop_mkdir "$2" ;;
  esac
}

# Is the lock unheld? Takes nothing either way (the flock form takes and drops
# it inside one `flock` call).
e2e_lock_free() { # path
  case "$E2E_LOCK_IMPL" in
    flock) flock -n "$1" true 2>/dev/null ;;
    *)
      case "$(_e2e_lock_state "$1")" in
        held|nascent) return 1 ;;
        *) return 0 ;;
      esac
      ;;
  esac
}
