import type { SonarIssue } from "./sonar.js";

type Input = {
  date: string;
  startedAt: string;
  endedAt: string;
  target: string;
  fixed: { issue: SonarIssue; prUrl: string; gate: string }[];
  needsHuman: { issue: SonarIssue; reason: string; prUrl?: string }[];
  skipped: { issue: SonarIssue; reason: string }[];
  failed: { issue: SonarIssue; error: string }[];
  resumes: number;
  usage?: string;
};

function where(i: SonarIssue): string {
  return `${i.component}${i.line !== undefined ? `:${i.line}` : ""}`;
}

function duration(a: string, b: string): string {
  const ms = Date.parse(b) - Date.parse(a);
  if (!Number.isFinite(ms) || ms < 0) return "unknown";
  const m = Math.round(ms / 60_000);
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

export function renderMorningReport(input: Input): string {
  const { fixed, needsHuman, skipped, failed } = input;
  const out: string[] = [];
  out.push(`# Morning Report ${input.date}`, "");
  out.push(
    `${fixed.length} fixes ready to merge, ${needsHuman.length} need you, ${failed.length} failed, ${skipped.length} skipped`,
    "",
    `Target: ${input.target}`,
    "",
  );

  if (fixed.length > 0) {
    out.push("## Ready to merge", "");
    for (const f of fixed) {
      out.push(`- ${f.prUrl} (gate: ${f.gate}): ${f.issue.message} [${where(f.issue)}]`);
    }
    out.push("");
  }
  if (needsHuman.length > 0) {
    out.push("## Needs you", "");
    for (const n of needsHuman) {
      const pr = n.prUrl ? ` ${n.prUrl}` : "";
      out.push(`- ${where(n.issue)}: ${n.reason}${pr}`);
    }
    out.push("");
  }
  if (failed.length > 0) {
    out.push("## Failed", "");
    for (const f of failed) out.push(`- ${where(f.issue)}: ${f.error}`);
    out.push("");
  }
  if (skipped.length > 0) {
    out.push("## Skipped", "");
    const groups = new Map<string, number>();
    for (const s of skipped) groups.set(s.reason, (groups.get(s.reason) ?? 0) + 1);
    for (const [reason, n] of groups) out.push(`- ${reason}: ${n}`);
    out.push("");
  }

  const stats = [
    `duration ${duration(input.startedAt, input.endedAt)}`,
    `${input.resumes} resumes after restarts`,
  ];
  if (input.usage) stats.push(`usage ${input.usage}`);
  out.push(`Night stats: ${stats.join(", ")}`, "");
  return out.join("\n");
}
