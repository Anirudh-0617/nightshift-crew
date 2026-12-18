import { readFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { promisify } from "node:util";
import { runAgent, type ModelProvider } from "@future-agi/omega-core";
import { changedFiles, createWorktree, runTirionHeadless } from "./fixer.js";
import { runNight, type NightStep } from "./night.js";
import { buildFacts, factsSummary, renderMorningReport, SUMMARY_INSTRUCTIONS, validateSummary } from "./report.js";
import { appendRunLog } from "./runlog.js";
import { getQualityGate, searchIssues, trimTrailingSlashes, type SonarConfig, type SonarIssue } from "./sonar.js";
import { triage } from "./triage.js";
import { assertOriginMatches, assertRepo, closePr, assertIsFork, detectBaseBranch, openNightshiftBranches, openPr, pushBranch, runTests, waitForGate } from "./verifier.js";

const execFileP = promisify(execFile);

export type CrewConfig = {
  sonar: SonarConfig;
  repoDir: string;
  /** "owner/name" every PR operation is pinned to. */
  githubRepo: string;
  baseBranch?: string;
  /** Allow running against a repo that is not a GitHub fork. */
  allowNonFork?: boolean;
  worktreesDir?: string;
  epochId: string;
  stateDir: string;
  maxPrs?: number;
  /** Issue keys already handled earlier tonight; never selected again. */
  excludeIssueKeys?: string[];
  provider: ModelProvider;
  modelId: string;
  tirionBin?: string;
  gh?: string;
  testCmd?: string[];
  gateTimeoutMs?: number;
  gateIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type CrewOutcome = {
  key: string;
  status: "fixed" | "needs_human" | "failed";
  message: string;
  where: string;
  prUrl?: string;
  reason?: string;
};
export type CrewResult = {
  reportPath: string;
  fixed: number;
  needsHuman: number;
  failed: number;
  skipped: number;
  outcomes?: CrewOutcome[];
};

type FixResult = { ok: boolean; branch: string; worktree?: string; reason?: string };
type VerifyResult = {
  status: "fixed" | "needs_human" | "failed";
  prUrl?: string;
  gate?: string;
  reason?: string;
};
type Triaged = { selected: SonarIssue[]; skipped: { issue: SonarIssue; reason: string }[] };

const TEST_FILE = /(?:(?:^|\/)(?:test|tests|__tests__)\/)|(?:\.(?:test|spec)\.[a-z]+$)/;

const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const filePath = (i: SonarIssue) => i.component.slice(i.component.indexOf(":") + 1);
const legacyBranchFor = (i: SonarIssue) =>
  `nightshift/${i.key.toLowerCase().replace(/[^a-z0-9._-]/g, "-")}`;
// Keys are case-sensitive, so add a hash of the exact key to keep branches unique.
export const branchFor = (i: SonarIssue) =>
  `${legacyBranchFor(i)}-${createHash("sha256").update(i.key).digest("hex").slice(0, 6)}`;

const RULES = [
  "Fix only this issue.",
  "Touch only the reported file plus its tests.",
  "Run the tests.",
  "Do not commit or push.",
];

function templateSpec(i: SonarIssue): string {
  return `Fix SonarQube issue ${i.key} (${i.rule}, ${i.severity} ${i.type}): ${i.message}\nLocation: ${filePath(i)}${i.line !== undefined ? ` line ${i.line}` : ""}`;
}

async function agentText(
  cfg: CrewConfig,
  name: string,
  instructions: string,
  input: string,
): Promise<string> {
  const out = await runAgent(
    { name, instructions, model: cfg.modelId },
    input,
    { providers: [cfg.provider] },
  );
  return String(out.content ?? "").trim();
}

export async function writeSpecWithAgent(
  issue: SonarIssue,
  provider: ModelProvider,
  modelId: string,
): Promise<string> {
  const out = await runAgent(
    {
      name: "spec-writer",
      instructions:
        "Turn a SonarQube issue into a precise, minimal fix task for a coding agent. Fix only this issue, touch only the reported file plus its tests, run the tests, do not commit or push.",
      model: modelId,
    },
    templateSpec(issue),
    { providers: [provider] },
  );
  return String(out.content ?? "").trim();
}

async function retrying<T>(
  cfg: CrewConfig,
  retries: number,
  delayMs: number,
  fn: () => Promise<T>,
): Promise<T> {
  const sleep = cfg.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let n = 0; ; n++) {
    try {
      return await fn();
    } catch (e) {
      if (n >= retries) throw e;
      await sleep(delayMs);
    }
  }
}

export async function runCrew(
  cfg: CrewConfig,
): Promise<CrewResult> {
  assertRepo(cfg.githubRepo);
  await assertOriginMatches(cfg.repoDir, cfg.githubRepo);
  const baseBranch = cfg.baseBranch ?? (await detectBaseBranch(cfg.repoDir));
  mkdirSync(cfg.stateDir, { recursive: true });
  const journalPath = join(cfg.stateDir, "journal.jsonl");
  const runLogPath = join(cfg.stateDir, "run-log.jsonl");
  try {
    await execFileP("git", ["-C", cfg.repoDir, "fetch", "origin", baseBranch]);
  } catch (e) {
    appendRunLog(runLogPath, { event: "fetch.error", baseBranch, message: errMsg(e) });
  }
  if (!cfg.allowNonFork) await assertIsFork(cfg.repoDir, cfg.githubRepo, cfg.gh);
  const common = { epochId: cfg.epochId, journalPath, runLogPath };

  // Phase A: plan.
  const planSteps: NightStep[] = [
    {
      id: "scout",
      kind: "activity",
      run: async () => ({
        issues: json(await retrying(cfg, 3, 60_000, () => searchIssues(cfg.sonar))),
        // Looked up here (activity) so triage stays deterministic on replay.
        openBranches: [
          ...(await retrying(cfg, 3, 60_000, () =>
            openNightshiftBranches(cfg.repoDir, cfg.githubRepo, cfg.gh),
          )),
        ].sort((a, b) => a.localeCompare(b)),
      }),
    },
    {
      id: "triage",
      kind: "compute",
      run: async (prior) => {
        const exclude = new Set(cfg.excludeIssueKeys ?? []);
        const scout = prior.scout as { issues: SonarIssue[]; openBranches?: string[] };
        const open = new Set(scout.openBranches ?? []);
        const hasPr: SonarIssue[] = [];
        const issues = scout.issues.filter((i) => {
          if (exclude.has(i.key)) return false;
          // PRs opened before the hash suffix existed use the legacy lowercased name.
          if (open.has(branchFor(i)) || open.has(legacyBranchFor(i))) {
            hasPr.push(i);
            return false;
          }
          return true;
        });
        const t = triage(issues, { maxPrs: cfg.maxPrs });
        return json({
          selected: t.selected,
          skipped: [...t.skipped, ...hasPr.map((issue) => ({ issue, reason: "open PR already exists" }))],
        });
      },
    },
  ];
  const plan = await runNight({ ...common, taskId: "nightshift-plan", steps: planSteps });
  const triaged = plan.results.triage as Triaged;

  // Phase B: work.
  const fixStep = (issue: SonarIssue): NightStep => ({
    id: `fix:${issue.key}`,
    kind: "activity",
    run: async (): Promise<FixResult> => {
      const branch = branchFor(issue);
      try {
        return await fixBody(issue, branch);
      } catch (e) {
        appendRunLog(runLogPath, { event: "step.error", stepId: `fix:${issue.key}`, message: errMsg(e) });
        return { ok: false, branch, reason: errMsg(e) };
      }
    },
  });

  const fixBody = async (issue: SonarIssue, branch: string): Promise<FixResult> => {
    {
      const worktree = await createWorktree(cfg.repoDir, branch, {
        worktreesDir: cfg.worktreesDir,
        baseBranch,
      });
      let spec: string;
      try {
        spec = await writeSpecWithAgent(issue, cfg.provider, cfg.modelId);
        if (!spec) throw new Error("empty spec from agent");
      } catch (e) {
        appendRunLog(runLogPath, { event: "agent.fallback", agent: "spec-writer", error: errMsg(e) });
        spec = templateSpec(issue);
      }
      spec += `\n\nFile: ${filePath(issue)}\n\nRules:\n${RULES.map((r) => `- ${r}`).join("\n")}\n- Before editing, use the sonarqube_ci tool search_sonar_issues_in_projects to read issue ${issue.key} in project ${cfg.sonar.projectKey} and confirm the rule and line. If that tool is unavailable, continue with the details above.\n`;
      const specDir = join(cfg.stateDir, "specs");
      mkdirSync(specDir, { recursive: true });
      const specPath = join(specDir, `${issue.key.replace(/[^A-Za-z0-9._-]/g, "_")}.md`);
      writeFileSync(specPath, spec);

      const args = { worktree, specPath, bin: cfg.tirionBin };
      let r = await runTirionHeadless(args);
      if (r.retryable) r = await runTirionHeadless(args);
      if (!r.ok) {
        return { ok: false, branch, reason: `tirion failed (exit ${r.exitCode}): ${r.stderrTail.slice(-300)}` };
      }
      const files = await changedFiles(worktree);
      if (files.length === 0) return { ok: false, branch, reason: "tirion changed no files" };
      const stray = files.filter((f) => f !== filePath(issue) && !TEST_FILE.test(f));
      if (stray.length > 0) {
        return { ok: false, branch, worktree, reason: `tirion changed unexpected files: ${stray.join(", ")}` };
      }
      return { ok: true, branch, worktree };
    }
  };

  const verifyStep = (issue: SonarIssue): NightStep => {
    const body = async (prior: Record<string, unknown>): Promise<VerifyResult> => {
      const fix = prior[`fix:${issue.key}`] as FixResult;
      if (!fix.ok) return { status: "failed", reason: fix.reason ?? "fix failed" };
      const worktree =
        fix.worktree ??
        join(cfg.worktreesDir ?? join(cfg.repoDir, "..", ".nightshift-worktrees"), fix.branch.replace(/\//g, "__"));
      const tests = await runTests(worktree, cfg.testCmd);
      if (!tests.ok) {
        return { status: "failed", reason: `tests failed (exit ${tests.exitCode}): ${tests.outputTail.slice(-300)}` };
      }
      await retrying(cfg, 1, 30_000, () => pushBranch(worktree, fix.branch));
      const link = `${trimTrailingSlashes(cfg.sonar.host)}/project/issues?id=${encodeURIComponent(cfg.sonar.projectKey)}&issues=${issue.key}&open=${issue.key}`;
      const pr = await retrying(cfg, 1, 30_000, () =>
        openPr(worktree, {
          repo: cfg.githubRepo,
          base: baseBranch,
          branch: fix.branch,
          title: `fix(sonar): ${issue.rule} in ${filePath(issue)}`,
          body: `Fixes SonarQube issue ${issue.key}: ${issue.message}\n\n${link}\n\nBuilt by Tirion, orchestrated by Omega`,
          gh: cfg.gh,
        }),
      );
      const gate = await waitForGate(() => getQualityGate(cfg.sonar, { pullRequest: pr.number }), {
        timeoutMs: cfg.gateTimeoutMs,
        intervalMs: cfg.gateIntervalMs,
        sleep: cfg.sleep,
      });
      if (gate === "OK") return { status: "fixed", prUrl: pr.url, gate };
      await retrying(cfg, 1, 30_000, () =>
        closePr(
          worktree,
          pr.number,
          `Closed by Night Shift Crew: SonarQube quality gate result was ${gate}. Needs human review.`,
          cfg.githubRepo,
          cfg.gh,
        ),
      );
      return { status: "needs_human", prUrl: pr.url, gate, reason: `quality gate ${gate}` };
    };
    return {
      id: `verify:${issue.key}`,
      kind: "activity",
      run: async (prior): Promise<VerifyResult> => {
        try {
          return await body(prior);
        } catch (e) {
          appendRunLog(runLogPath, { event: "step.error", stepId: `verify:${issue.key}`, message: errMsg(e) });
          return { status: "failed", reason: errMsg(e) };
        }
      },
    };
  };

  const reportStep: NightStep = {
    id: "report",
    kind: "activity",
    run: async (prior) => {
      const fixed: { issue: SonarIssue; prUrl: string; gate: string }[] = [];
      const needsHuman: { issue: SonarIssue; reason: string; prUrl?: string }[] = [];
      const failed: { issue: SonarIssue; error: string }[] = [];
      for (const issue of triaged.selected) {
        const v = prior[`verify:${issue.key}`] as VerifyResult;
        if (v.status === "fixed") fixed.push({ issue, prUrl: v.prUrl ?? "", gate: v.gate ?? "OK" });
        else if (v.status === "needs_human") {
          needsHuman.push({ issue, reason: v.reason ?? "needs human", ...(v.prUrl ? { prUrl: v.prUrl } : {}) });
        } else failed.push({ issue, error: v.reason ?? "failed" });
      }
      const logLines = existsSync(runLogPath)
        ? readFileSync(runLogPath, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
        : [];
      const resumes = logLines.filter((e) => e.event === "run.resume" && e.taskId === "nightshift-work").length;
      const startedAt = String(logLines[0]?.ts ?? new Date().toISOString());
      let md = renderMorningReport({
        date: cfg.epochId,
        startedAt,
        endedAt: new Date().toISOString(),
        target: cfg.sonar.projectKey,
        fixed,
        needsHuman,
        skipped: triaged.skipped,
        failed,
        resumes,
      });
      const endedAt = new Date().toISOString();
      const sf = { fixed, needsHuman, failed, skipped: triaged.skipped.map((x) => ({ reason: x.reason })), startedAt, endedAt };
      const facts = buildFacts(sf);
      try {
        const summary = await agentText(cfg, "reporter", SUMMARY_INSTRUCTIONS, facts);
        if (summary) {
          if (validateSummary(summary, facts)) md = `${summary}\n\n${md}`;
          else {
            appendRunLog(runLogPath, { event: "agent.fallback", agent: "reporter", reason: "summary failed validation" });
            md = `${factsSummary(sf)}\n\n${md}`;
          }
        }
      } catch (e) {
        appendRunLog(runLogPath, { event: "agent.fallback", agent: "reporter", error: errMsg(e) });
      }
      const reportPath = join(cfg.stateDir, `morning-report-${cfg.epochId}.md`);
      writeFileSync(reportPath, md);
      const where = (i: SonarIssue) => `${filePath(i)}${i.line !== undefined ? `:${i.line}` : ""}`;
      const outcomes: CrewOutcome[] = [
        ...fixed.map((f) => ({ key: f.issue.key, status: "fixed" as const, message: f.issue.message, where: where(f.issue), prUrl: f.prUrl })),
        ...needsHuman.map((n) => ({
          key: n.issue.key,
          status: "needs_human" as const,
          message: n.issue.message,
          where: where(n.issue),
          reason: n.reason,
          ...(n.prUrl ? { prUrl: n.prUrl } : {}),
        })),
        ...failed.map((f) => ({ key: f.issue.key, status: "failed" as const, message: f.issue.message, where: where(f.issue), reason: f.error })),
      ];
      return {
        reportPath,
        outcomes,
        fixed: fixed.length,
        needsHuman: needsHuman.length,
        failed: failed.length,
        skipped: triaged.skipped.length,
      };
    },
  };

  const workSteps: NightStep[] = [
    ...triaged.selected.flatMap((i) => [fixStep(i), verifyStep(i)]),
    reportStep,
  ];
  const work = await runNight({ ...common, taskId: "nightshift-work", steps: workSteps });
  return work.results.report as CrewResult;
}
