// The E2E build/start scripts run from a POSIX shell AND from cmd.exe (#532).
//
// npm on Windows runs package.json scripts through cmd.exe, which reads a
// `NAME=value next build` prefix as the name of a program. scripts/with-env.mjs
// stands in for the prefix. cmd.exe itself cannot run here, so this test does
// what it does to such a line: split it on spaces outside double quotes and
// expand nothing. Both ways of running a script must give the CLI the same
// environment and arguments.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts: Record<string, string> = JSON.parse(
  fs.readFileSync(path.join(FRONTEND, "package.json"), "utf8"),
).scripts;

type Seen = { args: string[]; env: Record<string, string> };
let root = "";

beforeAll(() => {
  // A package root whose `next` prints what it was given.
  root = fs.mkdtempSync(path.join(os.tmpdir(), "with-env-"));
  const next = path.join(root, "node_modules", "next");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.mkdirSync(next, { recursive: true });
  fs.copyFileSync(path.join(FRONTEND, "scripts/with-env.mjs"), path.join(root, "scripts/with-env.mjs"));
  fs.writeFileSync(path.join(next, "package.json"), JSON.stringify({ name: "next", bin: { next: "./cli" } }));
  fs.writeFileSync(
    path.join(next, "cli"),
    `console.log(JSON.stringify({ args: process.argv.slice(2), env: process.env }));
     process.exitCode = Number(process.env.FAKE_EXIT || 0);`,
  );
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

const baseEnv = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin` };
const cmdWords = (line: string) =>
  [...line.matchAll(/(?:[^\s"]|"[^"]*")+/g)].map(([word]) => word.replaceAll('"', ""));

function run(shell: "sh" | "cmd", line: string, env: Record<string, string>) {
  const [program, args] =
    shell === "sh" ? ["/bin/sh", ["-c", line]] : [cmdWords(line)[0], cmdWords(line).slice(1)];
  return spawnSync(program as string, args as string[], {
    cwd: root, env: { ...baseEnv, ...env } as unknown as NodeJS.ProcessEnv, encoding: "utf8",
  });
}
const seen = (shell: "sh" | "cmd", line: string, env = {}): Seen => {
  const result = run(shell, line, env);
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

describe.each(["sh", "cmd"] as const)("run by %s", shell => {
  it("build:test bakes in the local defaults", () => {
    const { args, env } = seen(shell, scripts["build:test"]);
    expect(args).toEqual(["build"]);
    expect(env).toMatchObject({
      NEXT_PUBLIC_TEST_MODE: "1",
      // Empty, not absent: absent falls back to other values (docs/local-supabase.md).
      NEXT_PUBLIC_POSTHOG_KEY: "",
      NEXT_PUBLIC_API_URL: "",
      BACKEND_URL: "http://localhost:5000",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
    });
    expect(env.NEXT_PUBLIC_SUPABASE_ANON_KEY).toMatch(/^eyJ/);
  });

  it("build:test takes an E2E slot's URLs, and an empty one means the default", () => {
    const slot = { E2E_BACKEND_URL: "http://localhost:5102", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54521" };
    expect(seen(shell, scripts["build:test"], slot).env).toMatchObject({
      BACKEND_URL: "http://localhost:5102",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54521",
    });
    expect(seen(shell, scripts["build:test"], { E2E_BACKEND_URL: "" }).env.BACKEND_URL).toBe("http://localhost:5000");
  });

  it("start:test passes npm's extra arguments on", () => {
    const { args, env } = seen(shell, `${scripts["start:test"]} --port 3102`);
    expect(args).toEqual(["start", "--port", "3102"]);
    expect(env.BACKEND_URL).toBe("http://localhost:5000");
    expect(env.SESSION_SECRET).toMatch(/^sapling-local-dev/);
  });

  it("keeps the CLI's exit code", () => {
    expect(run(shell, scripts["build:test"], { FAKE_EXIT: "3" }).status).toBe(3);
  });
});

it("refuses a line it would run wrongly", () => {
  expect(run("cmd", "node scripts/with-env.mjs A=1 next build", {}).status).toBe(2);
  expect(run("cmd", "node scripts/with-env.mjs next -- build", {}).status).toBe(2);
  expect(run("cmd", "node scripts/with-env.mjs A=1 -- absent build", {}).status).toBe(2);
});

it("no other package.json script opens with a POSIX NAME=value prefix", () => {
  const posix = Object.keys(scripts).filter(name => /(?:^|&&|\|\||;)\s*[A-Za-z_]\w*=/.test(scripts[name]));
  // build-storybook is the Cloudflare build command of the Storybook site and
  // no part of the E2E lane, so it keeps its prefix.
  expect(posix).toEqual(["build-storybook"]);
});
