import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runCrew, type CrewConfig, type CrewOutcome, type CrewResult } from "./crew.js";
import { appendRunLog } from "./runlog.js";

type Ledger = Record<string, "fixed" | "needs_human" | "failed">;
type Ev = Record<string, unknown>;

export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** "30m", "2h", "90s", or a bare number of minutes. */
export function parseDuration(s: string): number {
  const m = /^(\d+(?:\.\d+)?)([smh]?)$/.exec(s.trim());
  if (!m) throw new Error(`Invalid duration "${s}": use e.g. 30m, 2h or 90s`);
  const n = Number(m[1]);
  const unit = m[2] === "s" ? 1000 : m[2] === "h" ? 3_600_000 : 60_000;
  const ms = n * unit;
  if (ms <= 0) throw new Error(`Invalid duration "${s}": must be positive`);
  return ms;
}

/** Next occurrence of local time HH:MM strictly after `now`. */
export function nextOccurrence(hhmm: string, now: Date): Date {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new Error(`Invalid time "${hhmm}": use HH:MM`);
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() <= now.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

export function readLedger(path: string): Ledger {
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Ledger;
  } catch {
    return {};
  }
}

export function writeLedger(path: string, ledger: Ledger): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(ledger, null, 2));
  renameSync(tmp, path);
}

function readLog(path: string): Ev[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((l) => {
      try {
        return [JSON.parse(l) as Ev];
      } catch {
        return [];
      }
    });
}

export async function runWatch(
  cfg: CrewConfig,
  opts: {
    until: Date;
    intervalMs: number;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
  },
  run: (cfg: CrewConfig) => Promise<CrewResult> = runCrew,
): Promise<{ cycles: number; reportPath: string }> {
  const now = opts.now ?? (() => new Date());
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  mkdirSync(cfg.stateDir, { recursive: true });
  const runLogPath = join(cfg.stateDir, "run-log.jsonl");

  // Find where to start: resume the last cycle if it never finished, else start the next one.
  const log = readLog(runLogPath);
  const starts = log.filter((e) => e.event === "watch.cycle_start");
  const last = starts[starts.length - 1];
  const finished = (epochId: unknown) =>
    log.some((e) => (e.event === "watch.cycle_end" || e.event === "watch.cycle_error") && e.epochId === epochId);
  const startedAt = now();
  let night = localDate(startedAt);
  let n: number;
  let resuming = false;
  if (
    last &&
    typeof last.night === "string" &&
    !finished(last.epochId) &&
    startedAt.getTime() - Date.parse(String(last.ts)) < 24 * 3_600_000
  ) {
    night = last.night;
    n = Number(last.n);
    resuming = true;
  } else {
    const nums = starts.filter((e) => e.night === night).map((e) => Number(e.n));
    n = (nums.length ? Math.max(...nums) : 0) + 1;
  }
  appendRunLog(runLogPath, {
    event: resuming ? "watch.resume" : "watch.start",
    night,
    n,
    until: opts.until.toISOString(),
  });

  const ledgerPath = join(cfg.stateDir, `ledger-${night}.json`);
  let cycles = 0;

  while (now().getTime() < opts.until.getTime()) {
    const epochId = `${night}-c${n}`;
    if (!resuming) appendRunLog(runLogPath, { event: "watch.cycle_start", night, n, epochId });
    resuming = false;
    try {
      const ledger = readLedger(ledgerPath);
      const result = await run({ ...cfg, epochId, excludeIssueKeys: Object.keys(ledger) });
      for (const o of result.outcomes ?? []) ledger[o.key] = o.status;
      writeLedger(ledgerPath, ledger);
      appendRunLog(runLogPath, {
        event: "watch.cycle_end",
        night,
        n,
        epochId,
        reportPath: result.reportPath,
        fixed: result.fixed,
        needsHuman: result.needsHuman,
        failed: result.failed,
        skipped: result.skipped,
        outcomes: result.outcomes ?? [],
      });
    } catch (e) {
      appendRunLog(runLogPath, {
        event: "watch.cycle_error",
        night,
        n,
        epochId,
        message: e instanceof Error ? e.message : String(e),
      });
    }
    cycles++;
    n++;
    if (now().getTime() >= opts.until.getTime()) break;
    const next = new Date(now().getTime() + opts.intervalMs);
    appendRunLog(runLogPath, { event: "watch.idle", night, nextCycleAt: next.toISOString() });
    await sleep(opts.intervalMs);
  }

  const reportPath = join(cfg.stateDir, `morning-report-${night}.md`);
  writeFileSync(reportPath, renderNightReport(night, readLog(runLogPath), opts.until, cfg.sonar.projectKey));
  appendRunLog(runLogPath, { event: "watch.end", night, cycles, reportPath });
  return { cycles, reportPath };
}

function renderNightReport(night: string, log: Ev[], until: Date, target: string): string {
  const ends = new Map<string, Ev>();
  for (const e of log) if (e.event === "watch.cycle_end" && e.night === night) ends.set(String(e.epochId), e);
  const errors = log.filter((e) => e.event === "watch.cycle_error" && e.night === night);
  const resumes = log.filter((e) => e.event === "watch.resume" && e.night === night).length;
  const outcomes: CrewOutcome[] = [];
  let skipped = 0;
  for (const e of ends.values()) {
    outcomes.push(...((e.outcomes as CrewOutcome[] | undefined) ?? []));
    // Cycle results carry only counts, and the same backlog issue is skipped every cycle: use the last cycle's count.
    skipped = Number(e.skipped ?? 0);
  }
  const by = (s: CrewOutcome["status"]) => outcomes.filter((o) => o.status === s);
  const fixed = by("fixed");
  const needs = by("needs_human");
  const failed = by("failed");
  const out: string[] = [
    `# Morning Report ${night}`,
    "",
    `${fixed.length} fixes ready to merge, ${needs.length} need you, ${failed.length} failed, ${skipped} skipped (still in the backlog)`,
    "",
    `Target: ${target}`,
    `Cycles: ${ends.size + errors.length} (${errors.length} with errors), resumes: ${resumes}, watched until ${until.toISOString()}`,
    "",
  ];
  const section = (title: string, list: CrewOutcome[]) => {
    if (list.length === 0) return;
    out.push(`## ${title}`, "");
    for (const o of list) {
      out.push(`- ${o.prUrl ? `${o.prUrl} ` : ""}${o.where}: ${o.message}${o.reason ? ` (${o.reason})` : ""}`);
    }
    out.push("");
  };
  section("Ready to merge", fixed);
  section("Needs you", needs);
  section("Failed", failed);
  if (errors.length > 0) {
    out.push("## Cycle errors", "");
    for (const e of errors) out.push(`- ${String(e.epochId)}: ${String(e.message)}`);
    out.push("");
  }
  return out.join("\n");
}
