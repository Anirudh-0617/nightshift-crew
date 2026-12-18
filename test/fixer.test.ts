import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { changedFiles, createWorktree, runTirionHeadless } from "../src/fixer.js";

const fake = join(process.cwd(), "test", "fixtures", "fake-tirion.mjs");
let base: string;
let repo: string;

const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", a, { cwd, encoding: "utf8" });

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "fixer-"));
  repo = join(base, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t.t");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "a.txt"), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  chmodSync(fake, 0o755);
});
afterEach(() => {
  delete process.env.FAKE_TIRION_MODE;
  rmSync(base, { recursive: true, force: true });
});

describe("createWorktree", () => {
  test("creates branch and path; recreating discards edits", async () => {
    const wt = await createWorktree(repo, "nightshift/AX1");
    expect(wt.startsWith(join(base, ".nightshift-worktrees", "nightshift__AX1-"))).toBe(true);
    expect(git(repo, "branch", "--list", "nightshift/AX1")).toContain("nightshift/AX1");
    writeFileSync(join(wt, "junk.txt"), "x");
    // Second attempt: unique path, same branch, old worktree (orphan stand-in) removed, no failure.
    await new Promise((r) => setTimeout(r, 5));
    const wt2 = await createWorktree(repo, "nightshift/AX1");
    expect(wt2).not.toBe(wt);
    expect(existsSync(wt)).toBe(false);
    expect(existsSync(join(wt2, "junk.txt"))).toBe(false);
    expect(git(wt2, "rev-parse", "--abbrev-ref", "HEAD").trim()).toBe("nightshift/AX1");
  });

  test("rejects branch without nightshift/ prefix", async () => {
    await expect(createWorktree(repo, "feature/x")).rejects.toThrow("nightshift/");
  });
});

describe("runTirionHeadless", () => {
  test("ok run returns parsed fields and changedFiles lists the file", async () => {
    const wt = await createWorktree(repo, "nightshift/AX2");
    const r = await runTirionHeadless({ worktree: wt, specPath: join(base, "spec.md"), bin: fake });
    expect(r).toMatchObject({
      ok: true,
      exitCode: 0,
      retryable: false,
      outcome: "completed",
      finalText: "done",
      sessionId: "s-1",
      usage: { input_tokens: 1, output_tokens: 2 },
    });
    expect(await changedFiles(wt)).toEqual(["fixed.txt"]);
  });

  test("exit 75 is retryable and not ok", async () => {
    process.env.FAKE_TIRION_MODE = "exit75";
    const r = await runTirionHeadless({ worktree: repo, specPath: "s", bin: fake });
    expect(r).toMatchObject({ ok: false, exitCode: 75, retryable: true });
    expect(r.stderrTail).toContain("busy");
  });

  test("non-JSON stdout is not ok", async () => {
    process.env.FAKE_TIRION_MODE = "nonjson";
    const r = await runTirionHeadless({ worktree: repo, specPath: "s", bin: fake });
    expect(r.ok).toBe(false);
    expect(r.stderrTail).toContain("not valid JSON");
  });
});
