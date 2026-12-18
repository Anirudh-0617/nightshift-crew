import { spawn } from "node:child_process";

type Gate = "OK" | "ERROR" | "NONE" | "WARN";

function run(
  cmd: string,
  args: string[],
  cwd: string,
  env?: NodeJS.ProcessEnv,
): Promise<{ code: number; stdout: string; stderr: string; combined: string }> {
  return new Promise((res, rej) => {
    const child = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let combined = "";
    child.stdout.on("data", (d) => {
      stdout += d;
      combined += d;
    });
    child.stderr.on("data", (d) => {
      stderr += d;
      combined += d;
    });
    child.once("error", rej);
    child.once("close", (c, sig) => res({ code: c ?? (sig ? 128 : 1), stdout, stderr, combined }));
  });
}

async function mustRun(cmd: string, args: string[], cwd: string): Promise<string> {
  const r = await run(cmd, args, cwd);
  if (r.code !== 0) {
    throw new Error(`${cmd} ${args.slice(0, 2).join(" ")} failed (${r.code}): ${r.combined.slice(-500)}`);
  }
  return r.stdout;
}

const SECRET_ENV = ["SONAR_TOKEN", "SONARQUBE_TOKEN", "GH_TOKEN", "GITHUB_TOKEN"];

export async function assertIsFork(repoDir: string, repo: string, gh = "gh"): Promise<void> {
  assertRepo(repo);
  const out = await mustRun(gh, ["repo", "view", repo, "--json", "isFork", "-q", ".isFork"], repoDir);
  if (out.trim() !== "true") {
    throw new Error(`${repo} is not a fork; set allowNonFork: true to run against it anyway`);
  }
}

export async function runTests(
  worktree: string,
  cmd: string[] = ["npm", "test"],
): Promise<{ ok: boolean; exitCode: number; outputTail: string }> {
  // Untrusted, Tirion-edited code must not see secrets.
  const env = { ...process.env };
  for (const k of SECRET_ENV) delete env[k];
  const r = await run(cmd[0], cmd.slice(1), worktree, env);
  return { ok: r.code === 0, exitCode: r.code, outputTail: r.combined.slice(-4000) };
}

export async function pushBranch(worktree: string, branch: string, remote = "origin"): Promise<void> {
  if (!branch.startsWith("nightshift/") || branch === "main" || branch === "master") {
    throw new Error(`Refusing to push branch "${branch}": must start with "nightshift/"`);
  }
  await mustRun("git", ["add", "-A"], worktree);
  const status = await mustRun("git", ["status", "--porcelain"], worktree);
  if (status.trim() !== "") {
    await mustRun("git", ["commit", "-q", "-m", `nightshift: ${branch}`], worktree);
  }
  const head = (await mustRun("git", ["rev-parse", "HEAD"], worktree)).trim();
  const remoteOut = await mustRun("git", ["ls-remote", "--heads", remote, branch], worktree);
  if (remoteOut.split(/\s+/)[0] === head) return;
  await mustRun("git", ["push", remote, branch], worktree);
}

export function assertRepo(repo: string | undefined): string {
  if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error(`Invalid GitHub repo "${repo ?? ""}": expected "owner/name"`);
  }
  return repo;
}

/** Throws unless remote.origin.url points at github.com/<repo> (https or ssh, optional .git). */
export async function assertOriginMatches(repoDir: string, repo: string): Promise<void> {
  assertRepo(repo);
  // Raw config value, so what is checked is what the user configured.
  const r = await run("git", ["-C", repoDir, "config", "--get", "remote.origin.url"], repoDir);
  const url = r.stdout.trim();
  const esc = repo.replace(/[.]/g, "\\.");
  const re = new RegExp(`^(https://([^@/]+@)?github\\.com/|git@github\\.com:|ssh://git@github\\.com/)${esc}(\\.git)?/?$`, "i");
  if (r.code !== 0 || !re.test(url)) {
    throw new Error(`origin does not match githubRepo (origin: ${url || "none"}, githubRepo: ${repo})`);
  }
}

export async function detectBaseBranch(repoDir: string): Promise<string> {
  const r = await run("git", ["-C", repoDir, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"], repoDir);
  const name = r.stdout.trim().replace(/^origin\//, "");
  return r.code === 0 && name ? name : "main";
}

async function findPr(
  worktree: string,
  branch: string,
  gh: string,
  repo: string,
): Promise<{ number: number; url: string } | undefined> {
  const out = await mustRun(
    gh,
    ["pr", "list", "--repo", repo, "--head", branch, "--state", "open", "--json", "number,url"],
    worktree,
  );
  const list = JSON.parse(out || "[]") as { number: number; url: string }[];
  return list[0] ? { number: list[0].number, url: list[0].url } : undefined;
}

export async function openNightshiftBranches(
  worktreeOrRepoDir: string,
  repo: string,
  gh = "gh",
): Promise<Set<string>> {
  assertRepo(repo);
  const out = await mustRun(
    gh,
    ["pr", "list", "--repo", repo, "--state", "open", "--search", "head:nightshift/", "--json", "headRefName", "--limit", "200"],
    worktreeOrRepoDir,
  );
  const list = JSON.parse(out || "[]") as { headRefName?: string }[];
  return new Set(
    list.map((p) => p.headRefName ?? "").filter((n) => n.startsWith("nightshift/")),
  );
}

export async function openPr(
  worktree: string,
  opts: { repo: string; branch: string; title: string; body: string; base?: string; gh?: string },
): Promise<{ number: number; url: string; reused: boolean }> {
  const gh = opts.gh ?? "gh";
  const repo = assertRepo(opts.repo);
  const existing = await findPr(worktree, opts.branch, gh, repo);
  if (existing) return { ...existing, reused: true };
  await mustRun(
    gh,
    [
      "pr", "create", "--repo", repo, "--head", opts.branch, "--base", opts.base ?? "main",
      "--title", opts.title, "--body", opts.body,
    ],
    worktree,
  );
  const out = await mustRun(gh, ["pr", "view", opts.branch, "--repo", repo, "--json", "number,url"], worktree);
  const pr = JSON.parse(out) as { number: number; url: string };
  return { number: pr.number, url: pr.url, reused: false };
}

export async function closePr(
  worktree: string,
  number: number,
  comment: string,
  repo: string,
  gh = "gh",
): Promise<void> {
  assertRepo(repo);
  await mustRun(gh, ["pr", "close", String(number), "--repo", repo, "--comment", comment], worktree);
}

export async function waitForGate(
  check: () => Promise<Gate>,
  opts: { timeoutMs?: number; intervalMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<"OK" | "ERROR" | "WARN" | "TIMEOUT"> {
  const timeoutMs = opts.timeoutMs ?? 15 * 60_000;
  const intervalMs = opts.intervalMs ?? 30_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  // Virtual clock so an injected sleep works without real waiting.
  let elapsed = 0;
  let lastError: string | undefined;
  for (;;) {
    try {
      const s = await check();
      if (s !== "NONE") return s;
      lastError = undefined;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    }
    if (elapsed >= timeoutMs) {
      if (lastError) console.error(`waitForGate TIMEOUT; last error: ${lastError}`);
      return "TIMEOUT";
    }
    await sleep(intervalMs);
    elapsed += intervalMs;
  }
}
