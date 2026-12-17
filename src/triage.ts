import type { SonarIssue } from "./sonar.js";

const SEVERITY = ["BLOCKER", "CRITICAL", "MAJOR", "MINOR", "INFO"];

const DEFAULT_SKIP: RegExp[] = [
  /(^|[:/])node_modules\//,
  /(^|[:/])dist\//,
  /(^|[:/])build\//,
  /(^|[:/])vendor\//,
  /\.min\.js$/,
];

const PROXIMITY_LINES = 10;

function sevRank(s: string): number {
  const i = SEVERITY.indexOf(s);
  return i === -1 ? SEVERITY.length : i;
}

export function triage(
  issues: SonarIssue[],
  opts: { maxPrs?: number; perFileCap?: number; allowTypes?: string[]; skipPathPatterns?: RegExp[] } = {},
): { selected: SonarIssue[]; skipped: { issue: SonarIssue; reason: string }[] } {
  const maxPrs = opts.maxPrs ?? 10;
  const perFileCap = opts.perFileCap ?? 3;
  const allow = opts.allowTypes ?? ["CODE_SMELL", "BUG"];
  const patterns = opts.skipPathPatterns ?? DEFAULT_SKIP;
  const selected: SonarIssue[] = [];
  const skipped: { issue: SonarIssue; reason: string }[] = [];
  const candidates: SonarIssue[] = [];

  for (const issue of issues) {
    if (!allow.includes(issue.type)) {
      skipped.push({ issue, reason: `needs human review: ${issue.type}` });
    } else if (patterns.some((p) => p.test(issue.component))) {
      skipped.push({ issue, reason: "excluded path" });
    } else {
      candidates.push(issue);
    }
  }

  candidates.sort(
    (a, b) =>
      sevRank(a.severity) - sevRank(b.severity) ||
      a.component.localeCompare(b.component) ||
      (a.line ?? 0) - (b.line ?? 0) ||
      a.key.localeCompare(b.key),
  );

  const byFile = new Map<string, SonarIssue[]>();
  for (const issue of candidates) {
    const inFile = byFile.get(issue.component) ?? [];
    const tooClose =
      issue.line !== undefined &&
      inFile.some((o) => o.line !== undefined && Math.abs(o.line - (issue.line as number)) <= PROXIMITY_LINES);
    if (inFile.length >= perFileCap) {
      skipped.push({ issue, reason: `file already has ${perFileCap} selected issues` });
    } else if (tooClose) {
      skipped.push({ issue, reason: "too close to another selected issue" });
    } else if (selected.length >= maxPrs) {
      skipped.push({ issue, reason: "nightly cap reached" });
    } else {
      inFile.push(issue);
      byFile.set(issue.component, inFile);
      selected.push(issue);
    }
  }
  return { selected, skipped };
}
