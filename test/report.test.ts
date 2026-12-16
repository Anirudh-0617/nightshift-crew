import { describe, expect, test } from "vitest";
import { renderMorningReport } from "../src/report.js";
import type { SonarIssue } from "../src/sonar.js";

const issue = (key: string): SonarIssue => ({
  key,
  rule: "r",
  severity: "MAJOR",
  type: "BUG",
  component: `p:${key}.ts`,
  line: 3,
  message: `msg ${key}`,
});

const base = {
  date: "2026-12-17",
  startedAt: "2026-12-17T00:00:00Z",
  endedAt: "2026-12-17T06:30:00Z",
  target: "org/repo",
  fixed: [],
  needsHuman: [],
  skipped: [],
  failed: [],
  resumes: 0,
};

describe("renderMorningReport", () => {
  test("headline counts, links, grouping, stats", () => {
    const md = renderMorningReport({
      ...base,
      fixed: [1, 2, 3].map((n) => ({ issue: issue(`f${n}`), prUrl: `https://x/pr/${n}`, gate: "OK" })),
      needsHuman: [{ issue: issue("h"), reason: "gate failed", prUrl: "https://x/pr/9" }],
      skipped: [
        ...[1, 2, 3, 4].map((n) => ({ issue: issue(`s${n}`), reason: "excluded path" })),
        { issue: issue("s5"), reason: "nightly cap reached" },
      ],
      failed: [{ issue: issue("x"), error: "tirion timeout" }],
      resumes: 1,
      usage: "12k tokens",
    });
    expect(md).toContain("3 fixes ready to merge, 1 need you, 1 failed, 5 skipped");
    expect(md).toContain("https://x/pr/1");
    expect(md).toContain("https://x/pr/3");
    expect(md).toContain("## Ready to merge");
    expect(md).toContain("## Needs you");
    expect(md).toContain("## Failed");
    expect(md).toContain("- excluded path: 4");
    expect(md).toContain("- nightly cap reached: 1");
    expect(md).toContain("duration 6h 30m");
    expect(md).toContain("1 resumes");
    expect(md).toContain("usage 12k tokens");
    expect(md).not.toContain("\u2014");
  });

  test("omits empty sections", () => {
    const md = renderMorningReport(base);
    expect(md).not.toContain("## Ready to merge");
    expect(md).not.toContain("## Needs you");
    expect(md).not.toContain("## Failed");
    expect(md).not.toContain("## Skipped");
    expect(md).toContain("Night stats");
  });
});
