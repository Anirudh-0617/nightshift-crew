import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { echoModel } from "@future-agi/omega-core";
import { afterEach, beforeEach, expect, test } from "vitest";
import { branchFor, runCrew, type CrewConfig } from "../src/crew.js";

const fx = (n: string) => join(process.cwd(), "test", "fixtures", n);
let base: string;
let cfg: CrewConfig;

const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

const rawIssue = (key: string, file: string) => ({
  key,
  rule: "js:S1",
  severity: "MAJOR",
  type: "CODE_SMELL",
  component: `proj:${file}`,
  line: 1,
  message: `problem in ${file}`,
});

const fakeFetch = (async (input: unknown) => {
  const url = new URL(String(input));
  let body: unknown;
  if (url.pathname === "/api/issues/search") {
    body = { issues: [rawIssue("AX1", "src/a.js"), rawIssue("AX2", "src/b.js")], paging: { total: 2 } };
  } else {
    const pr = url.searchParams.get("pullRequest");
    body = { projectStatus: { status: pr === "1" ? "OK" : "ERROR" } };
  }
  return new Response(JSON.stringify(body), { status: 200 });
}) as unknown as typeof fetch;

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "crew-"));
  const origin = join(base, "origin.git");
  const repo = join(base, "repo");
  mkdirSync(repo);
  git(base, "init", "-q", "--bare", "-b", "main", origin);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "t@t.t");
  git(repo, "config", "user.name", "t");
  git(repo, "config", "commit.gpgsign", "false");
  mkdirSync(join(repo, "src"));
  writeFileSync(join(repo, "package.json"), JSON.stringify({ scripts: { test: "node -e 0" } }));
  writeFileSync(join(repo, "src", "a.js"), "a\n");
  writeFileSync(join(repo, "src", "b.js"), "b\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "init");
  // Origin looks like the fork on GitHub; insteadOf routes it to the local bare repo.
  git(repo, "remote", "add", "origin", "https://github.com/me/fork.git");
  git(repo, "config", `url.${origin}.insteadOf`, "https://github.com/me/fork.git");
  chmodSync(fx("fake-tirion-edit.mjs"), 0o755);
  chmodSync(fx("fake-gh.mjs"), 0o755);
  process.env.FAKE_GH_STATE = join(base, "gh.json");
  process.env.FAKE_TIRION_LOG = join(base, "tirion.log");
  cfg = {
    sonar: { host: "https://sonar.test", token: "t", organization: "o", projectKey: "proj", fetch: fakeFetch },
    repoDir: repo,
    githubRepo: "me/fork",
    baseBranch: "main",
    epochId: "2026-12-17",
    stateDir: join(base, "state"),
    provider: echoModel("echo"),
    modelId: "echo",
    tirionBin: fx("fake-tirion-edit.mjs"),
    gh: fx("fake-gh.mjs"),
    gateIntervalMs: 1,
    gateTimeoutMs: 10,
    sleep: async () => {},
  };
});
afterEach(() => {
  delete process.env.FAKE_GH_STATE;
  delete process.env.FAKE_GH_FAIL_CREATE;
  delete process.env.FAKE_GH_OPEN_BRANCHES;
  delete process.env.FAKE_GH_IS_FORK;
  delete process.env.FAKE_TIRION_LOG;
  rmSync(base, { recursive: true, force: true });
});

test("end to end: one fix ready, one needs human; rerun does not redo work", async () => {
  const r = await runCrew(cfg);
  expect(r).toMatchObject({ fixed: 1, needsHuman: 1, failed: 0, skipped: 0 });
  expect(existsSync(r.reportPath)).toBe(true);
  const md = readFileSync(r.reportPath, "utf8");
  expect(md).toContain("1 fixes ready to merge, 1 need you");
  expect(md).toContain("https://example.test/pr/1");

  const tirionRuns = () => readFileSync(process.env.FAKE_TIRION_LOG!, "utf8").split("\n").filter(Boolean).length;
  const creates = () =>
    (JSON.parse(readFileSync(process.env.FAKE_GH_STATE!, "utf8")).calls as string[][]).filter(
      (c) => c[1] === "create",
    ).length;
  expect(tirionRuns()).toBe(2);
  expect(creates()).toBe(2);

  const r2 = await runCrew(cfg);
  expect(r2).toMatchObject({ fixed: 1, needsHuman: 1 });
  expect(tirionRuns()).toBe(2);
  expect(creates()).toBe(2);
}, 60_000);

test("pr create failing once is retried and succeeds", async () => {
  process.env.FAKE_GH_FAIL_CREATE = "1";
  const sleeps: number[] = [];
  const r = await runCrew({ ...cfg, sleep: async (ms) => void sleeps.push(ms) });
  expect(r).toMatchObject({ fixed: 1, needsHuman: 1, failed: 0 });
  expect(sleeps).toContain(30_000);
}, 60_000);

test("pr create always failing: night continues, report lists Failed", async () => {
  process.env.FAKE_GH_FAIL_CREATE = "999";
  const r = await runCrew(cfg);
  expect(r).toMatchObject({ fixed: 0, needsHuman: 0, failed: 2 });
  expect(readFileSync(r.reportPath, "utf8")).toContain("## Failed");
  const log = readFileSync(join(cfg.stateDir, "run-log.jsonl"), "utf8");
  expect(log).toContain("step.error");
}, 60_000);

test("every gh call is pinned to the configured repo and base", async () => {
  await runCrew({ ...cfg, baseBranch: "master" });
  const calls = JSON.parse(readFileSync(process.env.FAKE_GH_STATE!, "utf8")).calls as string[][];
  expect(calls.length).toBeGreaterThan(0);
  for (const c of calls.filter((x) => x[0] !== "repo")) expect(c[c.indexOf("--repo") + 1]).toBe("me/fork");
  for (const c of calls.filter((x) => x[1] === "create")) expect(c[c.indexOf("--base") + 1]).toBe("master");
}, 60_000);

test("issue with an open nightshift PR is skipped; others unaffected; rerun replays", async () => {
  process.env.FAKE_GH_OPEN_BRANCHES = "nightshift/ax1";
  const r = await runCrew(cfg);
  expect(r).toMatchObject({ skipped: 1 });
  expect(r.fixed + r.needsHuman + r.failed).toBe(1);
  const md = readFileSync(r.reportPath, "utf8");
  expect(md).toContain("open PR already exists");
  const tirionRuns = () => readFileSync(process.env.FAKE_TIRION_LOG!, "utf8").split("\n").filter(Boolean).length;
  expect(tirionRuns()).toBe(1);
  // Replay: the stored scout result keeps triage identical even if gh now reports differently.
  process.env.FAKE_GH_OPEN_BRANCHES = "";
  const r2 = await runCrew(cfg);
  expect(r2).toMatchObject({ skipped: 1 });
  expect(tirionRuns()).toBe(1);
}, 60_000);

test("branch names differ for keys differing only in case", () => {
  const mk = (key: string) => ({ key, rule: "r", severity: "MAJOR", type: "CODE_SMELL", component: "p:a.ts", message: "m" });
  expect(branchFor(mk("AbJC"))).not.toBe(branchFor(mk("AbJc")));
  expect(branchFor(mk("AbJC"))).toMatch(/^nightshift\/abjc-[0-9a-f]{6}$/);
});

test("origin mismatch throws and does nothing", async () => {
  await expect(runCrew({ ...cfg, githubRepo: "supermacro/neverthrow" })).rejects.toThrow(
    "origin does not match githubRepo",
  );
  expect(existsSync(join(cfg.stateDir, "journal.jsonl"))).toBe(false);
  expect(existsSync(process.env.FAKE_GH_STATE!)).toBe(false);
});

test("a fix step that throws does not abort the night", async () => {
  const r = await runCrew({ ...cfg, tirionBin: "/nonexistent/tirion" });
  expect(r).toMatchObject({ fixed: 0, failed: 2 });
  expect(existsSync(r.reportPath)).toBe(true);
}, 60_000);

test("refuses a non-fork unless allowNonFork", async () => {
  process.env.FAKE_GH_IS_FORK = "false";
  await expect(runCrew(cfg)).rejects.toThrow("not a fork");
  expect(existsSync(join(cfg.stateDir, "journal.jsonl"))).toBe(false);
  const r = await runCrew({ ...cfg, allowNonFork: true });
  expect(r.fixed + r.needsHuman).toBe(2);
}, 60_000);
