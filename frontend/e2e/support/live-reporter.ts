/**
 * The E2E live view's reporter (scripts/e2e-live/). It writes one JSON line
 * per event to $E2E_LIVE_DIR/events.jsonl — the run began, a test began, a
 * test ended (with its error, the line it failed at and its screenshot), the
 * run ended — and the live view's server tails that file.
 *
 * Inert without E2E_LIVE_DIR: a cycle sets it for the runs that have a live
 * view (scripts/e2e-cycle.sh, and each shard of scripts/e2e-shards.sh), so a
 * plain `npx playwright test` writes nothing. playwright.config.ts adds it
 * beside "list" when the variable is set; a sharded run names it on the
 * command line (--reporter=list,blob,./e2e/support/live-reporter.ts).
 * Never throws into Playwright: a write that fails is dropped, because a live
 * view is never a reason for the suite to fail.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";

import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestError,
  TestResult,
} from "@playwright/test/reporter";

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const clean = (text: string | undefined): string | undefined =>
  text === undefined ? undefined : text.replace(ANSI, "");

/** The first lines of an error: its message is what the view shows. */
const MESSAGE_LINES = 24;

type LiveError = {
  message: string;
  file?: string;
  line?: number;
  column?: number;
  snippet?: string;
};

export default class LiveReporter implements Reporter {
  private readonly dir = process.env.E2E_LIVE_DIR;
  private readonly file = this.dir ? join(this.dir, "events.jsonl") : undefined;
  private rootDir = process.cwd();

  printsToStdio(): boolean {
    return false;
  }

  private emit(event: Record<string, unknown>): void {
    if (!this.file) return;
    try {
      appendFileSync(this.file, `${JSON.stringify({ t: Date.now(), ...event })}\n`);
    } catch {
      // The view is best effort; the suite is not.
    }
  }

  private where(test: TestCase): { file: string; line: number } {
    return { file: relative(this.rootDir, test.location.file), line: test.location.line };
  }

  /** describe › … › test, without the root, project and file suites. */
  private title(test: TestCase): string {
    return test.titlePath().slice(3).join(" › ");
  }

  private error(error: TestError): LiveError {
    const message = (clean(error.message) ?? clean(error.value) ?? "unknown error")
      .split("\n")
      .slice(0, MESSAGE_LINES)
      .join("\n");
    return {
      message,
      file: error.location ? relative(this.rootDir, error.location.file) : undefined,
      line: error.location?.line,
      column: error.location?.column,
      snippet: clean(error.snippet),
    };
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.rootDir = config.configFile ? dirname(config.configFile) : process.cwd();
    if (this.dir) {
      try {
        mkdirSync(this.dir, { recursive: true });
      } catch {
        // emit() drops what it cannot write.
      }
    }
    this.emit({ type: "begin", total: suite.allTests().length, shard: process.env.E2E_SHARD ?? null });
  }

  onTestBegin(test: TestCase, result: TestResult): void {
    this.emit({ type: "testBegin", id: test.id, title: this.title(test), ...this.where(test), retry: result.retry });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const attachments = result.attachments
      .filter((a) => a.path && (a.contentType.startsWith("image/") || a.contentType.startsWith("video/")))
      .map((a) => ({ name: a.name, path: a.path, contentType: a.contentType }));
    const trace = result.attachments.find((a) => a.name === "trace" && a.path)?.path;
    this.emit({
      type: "testEnd",
      id: test.id,
      title: this.title(test),
      ...this.where(test),
      retry: result.retry,
      status: result.status,
      expected: test.expectedStatus,
      ok: result.status === test.expectedStatus || result.status === "skipped",
      duration: result.duration,
      errors: result.errors.map((e) => this.error(e)),
      attachments,
      trace,
    });
  }

  onError(error: TestError): void {
    this.emit({ type: "error", error: this.error(error) });
  }

  onEnd(result: FullResult): void {
    this.emit({ type: "end", status: result.status, duration: result.duration });
  }
}
