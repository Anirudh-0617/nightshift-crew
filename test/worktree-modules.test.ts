import { execFileSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { changedFiles, createWorktree } from "../src/fixer.js";
import { pushBranch } from "../src/verifier.js";

let base: string;
let repo: string;
const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" });

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "wtmod-"));
  repo = join(base, "repo");
  const origin = join(base, "origin.git");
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
  mkdirSync(join(repo, "node_modules", "dep"), { recursive: true });
  writeFileSync(join(repo, "node_modules", "dep", "index.js"), "x");
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

test("worktree gets a node_modules symlink that git ignores and pushBranch never commits", async () => {
  const wt = await createWorktree(repo, "nightshift/M1");
  expect(lstatSync(join(wt, "node_modules")).isSymbolicLink()).toBe(true);
  const exclude = readFileSync(join(repo, ".git", "info", "exclude"), "utf8");
  expect(exclude.split("\n").filter((l) => l === "node_modules")).toHaveLength(1);
  writeFileSync(join(wt, "a.txt"), "changed\n");
  expect(await changedFiles(wt)).toEqual(["a.txt"]);
  await pushBranch(wt, "nightshift/M1");
  const files = git(wt, "ls-tree", "-r", "--name-only", "HEAD").split("\n").filter(Boolean);
  expect(files).toEqual(["a.txt"]);
  // Recreating does not duplicate the exclude entry.
  await createWorktree(repo, "nightshift/M1");
  expect(
    readFileSync(join(repo, ".git", "info", "exclude"), "utf8").split("\n").filter((l) => l === "node_modules"),
  ).toHaveLength(1);
});
