import { execFile, spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileP("git", args, { cwd, maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

// A .gitignore entry "node_modules/" does not match a symlink, so exclude the bare name.
async function linkNodeModules(repoDir: string, worktree: string): Promise<void> {
  const modules = join(resolve(repoDir), "node_modules");
  if (!existsSync(modules)) return;
  const common = (await git(repoDir, ["rev-parse", "--git-common-dir"])).trim();
  const infoDir = join(resolve(repoDir, common), "info");
  const exclude = join(infoDir, "exclude");
  mkdirSync(infoDir, { recursive: true });
  const current = existsSync(exclude) ? readFileSync(exclude, "utf8") : "";
  if (!current.split("\n").some((l) => l.trim() === "node_modules")) {
    appendFileSync(exclude, `${current === "" || current.endsWith("\n") ? "" : "\n"}node_modules\n`);
  }
  const link = join(worktree, "node_modules");
  if (!existsSync(link)) symlinkSync(modules, link, "dir");
}

export async function createWorktree(
  repoDir: string,
  branch: string,
  opts: { baseRef?: string; baseBranch?: string; worktreesDir?: string } = {},
): Promise<string> {
  if (!branch.startsWith("nightshift/")) {
    throw new Error(`Refusing branch "${branch}": must start with "nightshift/"`);
  }
  const root = resolve(opts.worktreesDir ?? join(repoDir, "..", ".nightshift-worktrees"));
  // Unique per attempt, so a Tirion orphaned by kill -9 cannot collide with the retry.
  const path = join(root, `${branch.replace(/\//g, "__")}-${Date.now().toString(36)}`);
  // Remove leftover worktrees of earlier attempts that hold this branch.
  const listing = await git(repoDir, ["worktree", "list", "--porcelain"]);
  let cur = "";
  for (const line of listing.split("\n")) {
    if (line.startsWith("worktree ")) cur = line.slice(9);
    else if (line === `branch refs/heads/${branch}` && cur) {
      await git(repoDir, ["worktree", "remove", "--force", cur]).catch(() => undefined);
    }
  }
  await git(repoDir, ["worktree", "prune"]);
  let base = opts.baseRef ?? "HEAD";
  if (!opts.baseRef && opts.baseBranch) {
    const ref = `origin/${opts.baseBranch}`;
    const ok = await git(repoDir, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then(
      () => true,
      () => false,
    );
    if (ok) base = ref;
  }
  await git(repoDir, ["worktree", "add", "-B", branch, path, base]);
  await linkNodeModules(repoDir, path);
  return path;
}

export async function runTirionHeadless(opts: {
  worktree: string;
  specPath: string;
  timeoutSec?: number;
  bin?: string;
  extraArgs?: string[];
}): Promise<{
  ok: boolean;
  exitCode: number;
  retryable: boolean;
  outcome?: string;
  finalText?: string;
  sessionId?: string;
  usage?: unknown;
  stderrTail: string;
}> {
  const args = [
    "-p",
    `@${opts.specPath}`,
    "--cd",
    opts.worktree,
    "--format",
    "result-json",
    "--prompt-permission-mode",
    "fail-on-ask",
    "--timeout",
    String(opts.timeoutSec ?? 900),
    ...(opts.extraArgs ?? []),
  ];
  const { code, stdout, stderr } = await new Promise<{ code: number; stdout: string; stderr: string }>(
    (res, rej) => {
      // No env option: the child inherits process.env (incl. SONARQUBE_TOKEN for the hosted MCP server); no --mcp-config, it bypasses allow rules.
      const child = spawn(opts.bin ?? "tirion", args, { stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.once("error", rej);
      child.once("close", (c, sig) => res({ code: c ?? (sig ? 128 : 1), stdout: out, stderr: err }));
    },
  );
  let stderrTail = stderr.slice(-2000);
  let ok = code === 0;
  let parsed: Record<string, unknown> | undefined;
  try {
    const v: unknown = JSON.parse(stdout.trim());
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("not an object");
    parsed = v as Record<string, unknown>;
  } catch {
    ok = false;
    stderrTail = (stderrTail + "\n[nightshift] stdout was not valid JSON").slice(-2000);
  }
  return {
    ok,
    exitCode: code,
    retryable: code === 75,
    ...(typeof parsed?.outcome === "string" ? { outcome: parsed.outcome } : {}),
    ...(typeof parsed?.final_text === "string" ? { finalText: parsed.final_text } : {}),
    ...(typeof parsed?.session_id === "string" ? { sessionId: parsed.session_id } : {}),
    ...(parsed?.usage !== undefined ? { usage: parsed.usage } : {}),
    stderrTail,
  };
}

export async function changedFiles(worktree: string): Promise<string[]> {
  const out = await git(worktree, ["status", "--porcelain", "--untracked-files=all"]);
  return out
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const p = l.slice(3);
      const arrow = p.indexOf(" -> ");
      return arrow >= 0 ? p.slice(arrow + 4) : p;
    });
}

