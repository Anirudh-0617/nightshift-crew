import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { assertOriginMatches, closePr, openPr, pushBranch, runTests, waitForGate } from "../src/verifier.js";

const fakeGh = join(process.cwd(), "test", "fixtures", "fake-gh.mjs");
let base: string;
let repo: string;
let origin: string;

const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "verifier-"));
  origin = join(base, "origin.git");
  repo = join(base, "repo");
  mkdirSync(repo);
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t.t");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  writeFileSync(join(repo, "a.txt"), "a\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  git(repo, "remote", "add", "origin", origin);
  git(repo, "checkout", "-q", "-b", "nightshift/X1");
  chmodSync(fakeGh, 0o755);
  process.env.FAKE_GH_STATE = join(base, "gh.json");
});
afterEach(() => {
  delete process.env.FAKE_GH_STATE;
  rmSync(base, { recursive: true, force: true });
});

describe("runTests", () => {
  test("ok and failing commands", async () => {
    const ok = await runTests(repo, [process.execPath, "-e", "console.log('hi')"]);
    expect(ok).toMatchObject({ ok: true, exitCode: 0 });
    expect(ok.outputTail).toContain("hi");
    const bad = await runTests(repo, [process.execPath, "-e", "console.error('bad');process.exit(3)"]);
    expect(bad).toMatchObject({ ok: false, exitCode: 3 });
    expect(bad.outputTail).toContain("bad");
  });
});

describe("pushBranch", () => {
  test("refuses main and non-nightshift branches", async () => {
    await expect(pushBranch(repo, "main")).rejects.toThrow();
    await expect(pushBranch(repo, "master")).rejects.toThrow();
    await expect(pushBranch(repo, "feature/x")).rejects.toThrow();
  });

  test("pushes once; second call with no changes does not push again", async () => {
    writeFileSync(join(repo, "b.txt"), "b\n");
    await pushBranch(repo, "nightshift/X1");
    const remoteHead = git(origin, "rev-parse", "nightshift/X1").trim();
    expect(remoteHead).toBe(git(repo, "rev-parse", "HEAD").trim());
    expect(git(repo, "log", "-1", "--format=%s")).toContain("nightshift: nightshift/X1");

    // Make a pushing attempt observable: a pre-receive hook on origin logs every push.
    const hook = join(origin, "hooks", "pre-receive");
    const log = join(base, "pushes.txt");
    writeFileSync(hook, `#!/bin/sh\necho push >> "${log}"\n`);
    chmodSync(hook, 0o755);
    await pushBranch(repo, "nightshift/X1");
    expect(() => readFileSync(log)).toThrow();
    expect(git(origin, "rev-parse", "nightshift/X1").trim()).toBe(remoteHead);
  });
});

describe("openPr / closePr", () => {
  test("creates once, then reuses", async () => {
    const o = { repo: "me/fork", branch: "nightshift/X1", title: "t", body: "b", gh: fakeGh };
    const first = await openPr(repo, o);
    expect(first).toEqual({ number: 1, url: "https://example.test/pr/1", reused: false });
    const second = await openPr(repo, o);
    expect(second).toMatchObject({ number: 1, reused: true });
    const creates = JSON.parse(readFileSync(process.env.FAKE_GH_STATE!, "utf8")).calls.filter(
      (c: string[]) => c[1] === "create",
    );
    expect(creates).toHaveLength(1);
  });

  test("closePr passes the comment", async () => {
    await openPr(repo, { repo: "me/fork", branch: "nightshift/X1", title: "t", body: "b", gh: fakeGh });
    await closePr(repo, 1, "gate failed", "me/fork", fakeGh);
    const st = JSON.parse(readFileSync(process.env.FAKE_GH_STATE!, "utf8"));
    expect(st.calls.at(-1)).toEqual(["pr", "close", "1", "--repo", "me/fork", "--comment", "gate failed"]);
    expect(st.prs[0].state).toBe("closed");
  });
});

describe("runTests env", () => {
  test("secrets are not passed to the test command", async () => {
    process.env.SONAR_TOKEN = "s1";
    process.env.GITHUB_TOKEN = "g1";
    try {
      const r = await runTests(repo, [process.execPath, "-e", "console.log('T=' + [process.env.SONAR_TOKEN, process.env.GITHUB_TOKEN, process.env.PATH ? 'p' : ''].join(','))"]);
      expect(r.outputTail).toContain("T=,,p");
    } finally {
      delete process.env.SONAR_TOKEN;
      delete process.env.GITHUB_TOKEN;
    }
  });
});

describe("repo pinning", () => {
  test("every gh call has --repo; create uses --base master", async () => {
    await openPr(repo, { repo: "me/fork", base: "master", branch: "nightshift/X1", title: "t", body: "b", gh: fakeGh });
    await closePr(repo, 1, "c", "me/fork", fakeGh);
    const calls = JSON.parse(readFileSync(process.env.FAKE_GH_STATE!, "utf8")).calls as string[][];
    expect(calls.length).toBeGreaterThanOrEqual(4);
    for (const c of calls) expect(c[c.indexOf("--repo") + 1]).toBe("me/fork");
    const create = calls.find((c) => c[1] === "create")!;
    expect(create[create.indexOf("--base") + 1]).toBe("master");
  });

  test("invalid repo throws before gh runs", async () => {
    for (const bad of ["", "nofork", "a/b/c"]) {
      await expect(openPr(repo, { repo: bad, branch: "nightshift/X1", title: "t", body: "b", gh: fakeGh })).rejects.toThrow(
        "Invalid GitHub repo",
      );
      await expect(closePr(repo, 1, "c", bad, fakeGh)).rejects.toThrow("Invalid GitHub repo");
    }
    expect(existsSync(process.env.FAKE_GH_STATE!)).toBe(false);
  });

  test("origin must match githubRepo", async () => {
    for (const url of ["https://github.com/me/fork.git", "git@github.com:me/fork.git", "https://github.com/me/fork"]) {
      git(repo, "remote", "set-url", "origin", url);
      await assertOriginMatches(repo, "me/fork");
    }
    for (const url of ["https://github.com/upstream/fork.git", "https://evilgithub.com/me/fork", "/tmp/me/fork"]) {
      git(repo, "remote", "set-url", "origin", url);
      await expect(assertOriginMatches(repo, "me/fork")).rejects.toThrow("origin does not match githubRepo");
    }
  });
});

describe("waitForGate", () => {
  test("NONE, NONE, OK -> OK", async () => {
    const seq = ["NONE", "NONE", "OK"] as const;
    let i = 0;
    const r = await waitForGate(async () => seq[i++], { sleep: async () => {} });
    expect(r).toBe("OK");
  });

  test("always NONE -> TIMEOUT", async () => {
    const r = await waitForGate(async () => "NONE", { timeoutMs: 100, intervalMs: 30, sleep: async () => {} });
    expect(r).toBe("TIMEOUT");
  });

  test("check errors are retried and end in TIMEOUT", async () => {
    const r = await waitForGate(
      async () => {
        throw new Error("boom");
      },
      { timeoutMs: 60, intervalMs: 30, sleep: async () => {} },
    );
    expect(r).toBe("TIMEOUT");
  });
});
