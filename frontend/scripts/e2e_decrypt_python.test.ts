// Both decrypt helpers must find a Windows venv's interpreter (#532 blocker 3).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptNestedTexts, decryptTexts } from "../e2e/support/decrypt";

vi.mock("node:child_process", async (original) => {
  const spawnStub = vi.fn(() => {
    throw new Error("spawn stub");
  });
  const real = await original<typeof import("node:child_process")>();
  return { ...real, spawn: spawnStub, default: { ...real, spawn: spawnStub } };
});

const WINDOWS_PYTHON = path.join("venv", "Scripts", "python.exe");

describe("the E2E decrypt helpers' interpreter", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each([
    ["decryptTexts", decryptTexts],
    ["decryptNestedTexts", decryptNestedTexts],
  ])("%s uses Scripts/python.exe where that is the venv's layout", async (_name, decrypt) => {
    vi.stubEnv("E2E_SEED_PYTHON", "");
    vi.spyOn(fs, "existsSync").mockImplementation((p) => String(p).endsWith(WINDOWS_PYTHON));
    vi.mocked(spawn).mockClear();
    await expect(decrypt([])).rejects.toThrow("spawn stub");
    expect(vi.mocked(spawn).mock.calls[0][0]).toMatch(/python\.exe$/);
  });
});
