#!/usr/bin/env node
/*
 * The E2E live view: a small page that shows a local E2E run as it happens —
 * each shard's phase and current test, a frame of what its browser shows,
 * failures (where, the error, the screenshot) the moment they happen, the
 * lines of the run that matter, and backend errors tagged with the test that
 * was running. Started by scripts/lib/e2e-live.sh from scripts/e2e-cycle.sh
 * (one cycle) and scripts/e2e-shards.sh (a sharded run); zero dependencies.
 *
 *   node scripts/e2e-live/server.mjs --mode single --dir .e2e        --pid <cycle pid>  --root <checkout>
 *   node scripts/e2e-live/server.mjs --mode shards --dir .e2e/shards --pid <run pid>    --root <checkout>
 *       [--pidfile <file>]
 *
 * It only READS what a run already writes, polling by size and mtime every
 * 500 ms (no fs.watch): per unit (the one cycle, or each shard) its run log,
 * live/events.jsonl (frontend/e2e/support/live-reporter.ts), live/frame.jpg
 * (support/liveFrames.ts), backend.log and the shard marker files; for a
 * sharded run also plan.tsv, frontend-build.log and build.status; and the
 * run's `exit` file. The page gets everything over one Server-Sent Events
 * stream (/events: a snapshot, then batches of changes) and never polls.
 *
 * Binds 127.0.0.1 only, on the first free port of 3190..3199, and prints its
 * URL. /file serves failure screenshots and videos, and only those: png, jpg,
 * jpeg or webm files under the checkout's .e2e/ or frontend/test-results/.
 *
 * Lifecycle: it keeps serving the final state after the watched pid exits,
 * and exits once no page has been connected for 2 minutes after the run
 * ended, or 30 minutes after it ended, whichever comes first.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const POLL_MS = 500;
const IDLE_EXIT_MS = 2 * 60 * 1000;
const AFTER_END_EXIT_MS = 30 * 60 * 1000;
const PORTS = [3190, 3199];
const READ_CAP = 1 << 20; // the most of one file read in one poll
const HEAD_BYTES = 64;
const KEEP = { feed: 2000, failures: 300, backend: 400, raw: 600, spans: 200 };
const SNAPSHOT_RAW = 400;

// ── arguments ──────────────────────────────────────────────────────────────
const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, "")] = process.argv[i + 1];
const MODE = args.mode === "shards" ? "shards" : "single";
const DIR = path.resolve(args.dir ?? ".e2e");
const ROOT = path.resolve(args.root ?? path.join(HERE, "..", ".."));
const WATCH_PID = Number(args.pid) || 0;
const PIDFILE = args.pidfile ? path.resolve(args.pidfile) : undefined;
const ALLOWED_ROOTS = [path.join(ROOT, ".e2e"), path.join(ROOT, "frontend", "test-results")];
const MEDIA = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webm": "video/webm" };

// ── tailing ────────────────────────────────────────────────────────────────
/** New whole lines of a file since the last read; restarts on truncation. */
class Tail {
  /** skipExisting: start after what the file holds NOW (the last run's log). */
  constructor(file, { skipExisting = false } = {}) {
    this.file = file;
    this.reset();
    if (skipExisting) {
      try {
        const st = fs.statSync(file);
        this.offset = st.size;
        this.ino = st.ino;
        this.head = this.readAt(0, Math.min(HEAD_BYTES, st.size));
      } catch {
        // not there yet: all of it is this run's
      }
    }
  }

  reset() {
    this.offset = 0;
    this.ino = -1;
    this.head = null; // the file's first bytes, to tell a rewritten file from a grown one
    this.partial = "";
    this.decoder = new StringDecoder("utf8");
  }

  readAt(position, length) {
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(this.file, "r");
    try {
      const n = fs.readSync(fd, buffer, 0, length, position);
      return buffer.subarray(0, n);
    } finally {
      fs.closeSync(fd);
    }
  }

  lines() {
    let st;
    try {
      st = fs.statSync(this.file);
    } catch {
      return [];
    }
    if (st.size === this.offset && st.ino === this.ino) return [];
    let chunk;
    try {
      // Replaced, truncated, or truncated and rewritten past where we were:
      // read it from the start.
      const rewritten =
        (this.ino !== -1 && st.ino !== this.ino) ||
        st.size < this.offset ||
        (this.head !== null && !this.readAt(0, this.head.length).equals(this.head));
      if (rewritten) this.reset();
      this.ino = st.ino;
      if (this.head === null || this.head.length < HEAD_BYTES) this.head = this.readAt(0, Math.min(HEAD_BYTES, st.size));
      chunk = this.readAt(this.offset, Math.min(st.size - this.offset, READ_CAP));
    } catch {
      return [];
    }
    this.offset += chunk.length;
    const lines = (this.partial + this.decoder.write(chunk)).split("\n");
    this.partial = lines.pop() ?? "";
    return lines.map(cleanLine);
  }
}

/** A log line as a terminal would leave it: no colour codes, and only what
 * follows the last carriage return (a progress line rewrites itself). */
function cleanLine(line) {
  // eslint-disable-next-line no-control-regex
  let text = line.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
  if (text.endsWith("\r")) text = text.slice(0, -1);
  return text.slice(text.lastIndexOf("\r") + 1);
}

const readText = (file) => {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return undefined;
  }
};
const mtime = (file) => {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
};

// ── state ──────────────────────────────────────────────────────────────────
const state = {
  mode: MODE,
  root: ROOT,
  startedAt: Date.now(),
  endedAt: null,
  exit: null,
  build: MODE === "shards" ? { status: null } : null,
  order: [],
  units: {},
  feed: [],
  failures: [],
  backend: [],
  raw: {},
};
let ops = [];
let seq = 0;

const push = (list, item, cap) => {
  list.push(item);
  if (list.length > cap) list.splice(0, list.length - cap);
};
const patchUnit = (unit, patch) => {
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (JSON.stringify(unit.view[key]) !== JSON.stringify(value)) {
      unit.view[key] = value;
      changed = true;
    }
  }
  if (changed) ops.push(["unit", unit.view.id, patch]);
};
const patchRun = (patch) => {
  Object.assign(state, patch);
  ops.push(["run", patch]);
};
const addFeed = (unit, text, level = "info", t = Date.now(), extra = undefined) => {
  const item = { n: ++seq, t, unit: unit?.view.id ?? null, text, level, ...extra };
  push(state.feed, item, KEEP.feed);
  ops.push(["feed", item]);
};

const units = new Map();

function addUnit(id, label, stateDir, runLog) {
  if (units.has(id)) return units.get(id);
  const live = path.join(stateDir, "live");
  const skip = MODE === "single"; // .e2e/backend.log is the last cycle's until e2e-up rewrites it
  const unit = {
    stateDir,
    live,
    runLog: new Tail(runLog),
    events: new Tail(path.join(live, "events.jsonl")),
    backendLog: new Tail(path.join(stateDir, "backend.log"), { skipExisting: skip }),
    block: null,
    frameAt: 0,
    view: {
      id,
      label,
      slot: null,
      phase: "waiting",
      total: null,
      done: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      current: null,
      lastTestMs: null,
      firstTestAt: null,
      frameAt: 0,
      planned: null,
      testsStart: null,
      testsEnd: null,
      oraclesEnd: null,
      result: null,
      pwStatus: null,
      backendErrors: 0,
    },
  };
  units.set(id, unit);
  state.order.push(id);
  state.units[id] = unit.view;
  state.raw[id] = [];
  ops.push(["addUnit", unit.view]);
  return unit;
}

// ── what a line of a run log means ─────────────────────────────────────────
// Playwright's list reporter's own per-test lines: the events say the same.
const LIST_TEST_LINE = /^\s*(✓|✘|-|ok|x)\s+\d+\s+(\[[^\]]+\]\s+)?›/;
const MARKER = /^\s*(▶|✓|✗|✘|⚠|!|✅|…)/;
const IMPORTANT = /^(Traceback|[A-Za-z_.]*(Error|Exception)\b|\[[a-z][a-z_-]*\] |\d+ finding\(s\))/;

function levelOf(text) {
  const t = text.trim();
  if (/^(✗|✘)|Traceback|Error\b|ERROR|FAILED|\bfailed\b|^\[[a-z][a-z_-]*\] /.test(t) && !/\b0 failed/.test(t)) return "error";
  if (/^(⚠|!)|WARN/.test(t)) return "warn";
  if (/^(✓|✅)/.test(t)) return "ok";
  if (/^▶/.test(t)) return "phase";
  return "info";
}

function onRunLine(unit, line) {
  const id = unit.view.id;
  push(state.raw[id], line, KEEP.raw);
  unit.rawBatch.push(line);
  const slot = line.match(/E2E cycle in slot (\d+)/);
  if (slot) patchUnit(unit, { slot: Number(slot[1]) });
  const t = line.trim();
  if (!t || LIST_TEST_LINE.test(line)) return;
  if (t.startsWith("▶")) patchUnit(unit, { phase: t.replace(/^▶\s*/, "").replace(/…$/, "") });
  const findings = t.match(/^(\d+) finding\(s\)/);
  if (findings) {
    addFeed(unit, t, Number(findings[1]) > 0 ? "error" : "ok");
    return;
  }
  if (MARKER.test(line) || IMPORTANT.test(line) || /\[logscan\]/.test(line)) addFeed(unit, t, levelOf(t));
}

// ── what a reporter event means ────────────────────────────────────────────
// The file's time is in the URL: the next run writes the same path, and the
// browser may still hold this one's copy.
const fileUrl = (p) => (p ? `/file?p=${encodeURIComponent(p)}&v=${Math.round(mtime(p))}` : null);
const fmtS = (ms) => `${(ms / 1000).toFixed(1)}s`;

function onEvent(unit, event) {
  const v = unit.view;
  switch (event.type) {
    case "begin":
      // A command may run Playwright more than once: the totals add up. The
      // first run's total replaces the plan's.
      unit.begins = (unit.begins ?? 0) + 1;
      patchUnit(unit, { total: unit.begins === 1 ? event.total : (v.total ?? 0) + event.total, phase: "running tests", pwStatus: null });
      break;
    case "testBegin":
      push((unit.spans ??= []), { name: `${event.file}:${event.line} › ${event.title}`, from: event.t, to: Infinity }, KEEP.spans);
      patchUnit(unit, {
        current: { title: event.title, file: event.file, line: event.line, startedAt: event.t, retry: event.retry },
        // The pace the page's ETA is measured from, for a lone cycle (which
        // has no tests.start stamp) as for a shard.
        ...(v.firstTestAt === null ? { firstTestAt: event.t } : {}),
      });
      break;
    case "testEnd": {
      const span = unit.spans?.at(-1);
      if (span) span.to = event.t;
      const skipped = event.status === "skipped";
      const failed = !skipped && !event.ok;
      const patch = { done: v.done + 1, current: null, lastTestMs: event.duration };
      if (skipped) patch.skipped = v.skipped + 1;
      else if (failed) patch.failed = v.failed + 1;
      else patch.passed = v.passed + 1;
      patchUnit(unit, patch);
      const where = `${event.file}:${event.line}`;
      const mark = skipped ? "-" : failed ? "✘" : "✓";
      // `test` lets the page lay a result out as icon · title · file:line ·
      // duration; `text` is the same as one line.
      const test = { status: skipped ? "skipped" : failed ? "failed" : "passed", title: event.title, file: event.file, line: event.line, duration: event.duration, retry: event.retry ?? 0 };
      addFeed(unit, `${mark} ${where} › ${event.title} (${fmtS(event.duration)})`, skipped ? "skip" : failed ? "error" : "ok", event.t, { test });
      if (failed) {
        const shots = event.attachments.filter((a) => a.contentType.startsWith("image/"));
        const videos = event.attachments.filter((a) => a.contentType.startsWith("video/"));
        const failure = {
          n: ++seq,
          t: event.t,
          unit: v.id,
          title: event.title,
          file: event.file,
          line: event.line,
          status: event.status,
          duration: event.duration,
          errors: event.errors,
          screenshots: shots.map((a) => ({ name: a.name, url: fileUrl(a.path) })),
          videos: videos.map((a) => ({ name: a.name, url: fileUrl(a.path) })),
          trace: event.trace ?? null,
        };
        push(state.failures, failure, KEEP.failures);
        ops.push(["failure", failure]);
      }
      break;
    }
    case "error": {
      const failure = { n: ++seq, t: event.t, unit: v.id, title: "Error outside a test", file: event.error.file, line: event.error.line, status: "error", errors: [event.error], screenshots: [], videos: [], trace: null };
      push(state.failures, failure, KEEP.failures);
      ops.push(["failure", failure]);
      addFeed(unit, `✘ ${event.error.message.split("\n")[0]}`, "error", event.t);
      break;
    }
    case "end":
      patchUnit(unit, { current: null, pwStatus: event.status, phase: `tests ${event.status}` });
      break;
    default:
  }
}

// ── backend errors ─────────────────────────────────────────────────────────
const BACKEND_TRIGGER = /\[ERROR\]|\[CRITICAL\]|Traceback|Unhandled exception|db_scope\.refusal|^ERROR:/;
const NEW_RECORD = /^(\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d|(INFO|WARNING|DEBUG|ERROR|CRITICAL):\s)/;
const BLOCK_LINES = 30;
const LOG_TIME = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:[.,](\d{1,3}))?/;

/** When a record was logged (the backend stamps local time), or null. */
function loggedAt(line) {
  const m = line.match(LOG_TIME);
  const t = m ? Date.parse(`${m[1]}T${m[2]}.${(m[3] ?? "0").padEnd(3, "0")}`) : NaN;
  return Number.isNaN(t) ? null : t;
}

function flushBlock(unit) {
  if (unit.block) (unit.blocks ??= []).push(unit.block);
  unit.block = null;
}

/** Report the finished blocks. After the poll's events, so the test a stamped
 * error falls in is known even when both arrived in the same half second; one
 * with no stamp keeps the test that was running when the poll began. */
function reportBlocks(unit) {
  for (const { at, ...block } of unit.blocks ?? []) {
    if (at !== null) block.test = unit.spans?.findLast((s) => s.from <= at && at <= s.to)?.name ?? null;
    reportBlock(unit, block);
  }
  unit.blocks = [];
}

function reportBlock(unit, block) {
  const item = { n: ++seq, ...block };
  push(state.backend, item, KEEP.backend);
  ops.push(["backend", item]);
  patchUnit(unit, { backendErrors: unit.view.backendErrors + 1 });
  addFeed(unit, `! backend: ${block.lines[0].slice(0, 240)}${block.test ? `  — during ${block.test}` : ""}`, "error", block.t);
}

function onBackendLine(unit, line) {
  const now = Date.now();
  if (unit.block) {
    if (!NEW_RECORD.test(line) && unit.block.lines.length < BLOCK_LINES) {
      unit.block.lines.push(line);
      unit.block.last = now;
      return;
    }
    flushBlock(unit);
  }
  if (BACKEND_TRIGGER.test(line)) {
    const c = unit.view.current;
    unit.block = { at: loggedAt(line), t: now, last: now, unit: unit.view.id, test: c ? `${c.file}:${c.line} › ${c.title}` : null, lines: [line] };
  }
}

// ── one poll ───────────────────────────────────────────────────────────────
const PLAN = path.join(DIR, "plan.tsv");
const EXIT_FILE = MODE === "shards" ? path.join(DIR, "exit") : path.join(DIR, "live", "exit");
const BUILD_LOG = new Tail(path.join(DIR, "frontend-build.log"));
let planMtime = 0;

if (MODE === "single") addUnit("1", "cycle", DIR, path.join(DIR, "live", "run.log"));

function discoverShards() {
  const m = mtime(PLAN);
  if (m && m !== planMtime) {
    planMtime = m;
    for (const row of (readText(PLAN) ?? "").split("\n")) {
      const [shard, of, slot, files, tests, seconds] = row.split("\t");
      if (!shard) continue;
      const unit = addUnit(shard, `shard ${shard}/${of}`, path.join(DIR, `shard-${shard}`), path.join(DIR, `shard-${shard}`, "run.log"));
      patchUnit(unit, { slot: Number(slot), planned: { files: Number(files), tests: Number(tests), seconds: Number(seconds) } });
      if (unit.view.total === null) patchUnit(unit, { total: Number(tests) });
    }
  }
  let names = [];
  try {
    names = fs.readdirSync(DIR).filter((n) => /^shard-\d+$/.test(n));
  } catch {
    // not there yet
  }
  for (const name of names.sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)))) {
    const id = name.slice(6);
    if (!units.has(id) && fs.existsSync(path.join(DIR, name, "run.log"))) {
      addUnit(id, `shard ${id}`, path.join(DIR, name), path.join(DIR, name, "run.log"));
    }
  }
}

const stamp = (file) => {
  const s = readText(file);
  return s && /^\d+$/.test(s) ? Number(s) * 1000 : null;
};

function pollUnit(unit) {
  unit.rawBatch = [];
  for (const line of unit.runLog.lines()) onRunLine(unit, line);
  // The backend log before the events: an error with no time of its own is
  // put on the test that was running when this half second began (reportBlocks
  // places the ones that have one).
  for (const line of unit.backendLog.lines()) onBackendLine(unit, line);
  for (const line of unit.events.lines()) {
    if (!line.trim()) continue;
    try {
      onEvent(unit, JSON.parse(line));
    } catch {
      // a line the reporter did not finish is read again whole next time
    }
  }
  if (unit.block && Date.now() - unit.block.last > 1000) flushBlock(unit);
  reportBlocks(unit);
  const frameAt = mtime(path.join(unit.live, "frame.jpg"));
  if (frameAt && frameAt !== unit.frameAt) {
    unit.frameAt = frameAt;
    patchUnit(unit, { frameAt });
  }
  if (MODE === "shards") {
    const patch = {};
    const d = unit.stateDir;
    if (unit.view.testsStart === null) patch.testsStart = stamp(path.join(d, "tests.start"));
    if (unit.view.testsEnd === null) patch.testsEnd = stamp(path.join(d, "tests.end"));
    if (unit.view.oraclesEnd === null) patch.oraclesEnd = stamp(path.join(d, "oracles.end"));
    if (unit.view.result === null) {
      const r = readText(path.join(d, "result"));
      if (r) {
        const [pw, or] = r.split(/\s+/).map(Number);
        patch.result = { pw, or };
      }
    }
    for (const k of Object.keys(patch)) if (patch[k] === null) delete patch[k];
    if (Object.keys(patch).length) patchUnit(unit, patch);
  }
  if (unit.rawBatch.length) ops.push(["raw", unit.view.id, unit.rawBatch]);
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

let endSeen = 0;
function poll() {
  if (MODE === "shards") {
    discoverShards();
    const lines = BUILD_LOG.lines();
    const errors = lines.filter((l) => /\b(Error|error TS\d+|Failed to compile)\b/.test(l));
    for (const l of errors.slice(0, 20)) addFeed(null, `build: ${l.trim()}`, "error");
    if (state.build.status === null) {
      const s = readText(path.join(DIR, "build.status"));
      if (s !== undefined) {
        patchRun({ build: { status: Number(s) } });
        addFeed(null, s === "0" ? "✓ frontend built" : `✗ frontend build failed (exit ${s})`, s === "0" ? "ok" : "error");
      }
    }
  }
  for (const unit of units.values()) pollUnit(unit);
  if (state.endedAt === null) {
    const exitText = readText(EXIT_FILE);
    const alive = pidAlive(WATCH_PID);
    if (exitText !== undefined || !alive) {
      // One more poll after the end is seen, for what was written last.
      if (endSeen++ >= 1) {
        for (const unit of units.values()) {
          flushBlock(unit);
          reportBlocks(unit);
        }
        const code = exitText !== undefined && /^-?\d+$/.test(exitText) ? Number(exitText) : null;
        patchRun({ endedAt: Date.now(), exit: code });
        addFeed(null, code === null ? "■ the run ended (no exit code: it was killed?)" : `■ the run ended — exit ${code}`, code === 0 ? "ok" : "error");
      }
    }
  }
  if (ops.length) broadcast({ ops });
  ops = [];
  maybeExit();
}

// ── serving ────────────────────────────────────────────────────────────────
const clients = new Set();
let lastClientAt = Date.now();

function broadcast(message) {
  const data = `data: ${JSON.stringify(message)}\n\n`;
  for (const res of clients) res.write(data);
}

function snapshot() {
  const raw = {};
  for (const [id, lines] of Object.entries(state.raw)) raw[id] = lines.slice(-SNAPSHOT_RAW);
  return { ...state, raw, now: Date.now() };
}

function serveFile(res, file, type, cache = "no-store") {
  fs.stat(file, (error, st) => {
    if (error || !st.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": type, "Content-Length": st.size, "Cache-Control": cache });
    fs.createReadStream(file).on("error", () => res.end()).pipe(res);
  });
}

function allowedMedia(p) {
  if (!p) return null;
  let real;
  try {
    real = fs.realpathSync(path.resolve(p));
  } catch {
    return null;
  }
  const type = MEDIA[path.extname(real).toLowerCase()];
  if (!type) return null;
  const inside = ALLOWED_ROOTS.some((rootDir) => {
    let base;
    try {
      base = fs.realpathSync(rootDir);
    } catch {
      return false;
    }
    return real.startsWith(base + path.sep);
  });
  return inside ? { real, type } : null;
}

/** The request's path and query, or null when either is malformed (`/frame/%`). */
function parseUrl(raw) {
  try {
    const url = new URL(raw ?? "/", "http://127.0.0.1");
    return { path: decodeURIComponent(url.pathname), query: url.searchParams };
  } catch {
    return null;
  }
}

const server = http.createServer((req, res) => {
  const url = parseUrl(req.url);
  if (!url) {
    res.writeHead(400).end();
    return;
  }
  if (req.method !== "GET") {
    res.writeHead(405).end();
    return;
  }
  if (url.path === "/") {
    serveFile(res, path.join(HERE, "index.html"), "text/html; charset=utf-8");
  } else if (url.path === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write(`retry: 2000\nevent: snapshot\ndata: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(res);
    req.on("close", () => {
      clients.delete(res);
      lastClientAt = Date.now();
    });
  } else if (url.path.startsWith("/frame/")) {
    const unit = units.get(url.path.slice(7));
    if (!unit) res.writeHead(404).end();
    else serveFile(res, path.join(unit.live, "frame.jpg"), "image/jpeg");
  } else if (url.path === "/file") {
    const media = allowedMedia(url.query.get("p"));
    if (!media) res.writeHead(404).end();
    else serveFile(res, media.real, media.type, "private, max-age=3600");
  } else {
    res.writeHead(404).end();
  }
});

function maybeExit() {
  if (state.endedAt === null) return;
  const now = Date.now();
  const idleSince = clients.size ? now : Math.max(lastClientAt, state.endedAt);
  if (now - idleSince > IDLE_EXIT_MS || now - state.endedAt > AFTER_END_EXIT_MS) shutdown(0);
}

function shutdown(code) {
  try {
    if (PIDFILE && readText(PIDFILE) === String(process.pid)) fs.unlinkSync(PIDFILE);
  } catch {
    // someone else's now
  }
  for (const res of clients) res.end();
  server.close();
  process.exit(code);
}
process.on("SIGTERM", () => shutdown(0));
process.on("SIGINT", () => shutdown(0));
process.on("SIGHUP", () => {}); // the terminal closing ends the run, not the view of it

function listen(port) {
  if (port > PORTS[1]) {
    console.log("e2e-live: no free port in 3190..3199");
    process.exit(1);
  }
  server.removeAllListeners("error");
  server.once("error", (error) => {
    if (error.code === "EADDRINUSE" || error.code === "EACCES") listen(port + 1);
    else {
      console.log(`e2e-live: ${error.message}`);
      process.exit(1);
    }
  });
  server.listen(port, "127.0.0.1");
}

// Once, whichever port it took: a listen callback per attempt would also fire
// the failed attempts' callbacks.
server.once("listening", () => {
  const { port } = server.address();
  if (PIDFILE) {
    try {
      fs.writeFileSync(PIDFILE, `${process.pid}\n`);
    } catch {
      // the next run just will not find it to stop
    }
  }
  console.log(`URL http://127.0.0.1:${port}/`);
  setInterval(() => {
    try {
      poll();
    } catch (error) {
      console.log(`e2e-live: poll failed: ${error.stack ?? error}`);
    }
  }, POLL_MS);
  // A comment now and then keeps proxies and idle browsers from closing it.
  setInterval(() => {
    for (const res of clients) res.write(": keepalive\n\n");
  }, 15000);
  poll();
});
listen(PORTS[0]);
