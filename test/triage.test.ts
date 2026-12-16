import { describe, expect, test } from "vitest";
import type { SonarIssue } from "../src/sonar.js";
import { triage } from "../src/triage.js";

const mk = (key: string, o: Partial<SonarIssue> = {}): SonarIssue => ({
  key,
  rule: "r",
  severity: "MAJOR",
  type: "CODE_SMELL",
  component: `p:src/${key}.ts`,
  line: 1,
  message: "m",
  ...o,
});

describe("triage", () => {
  test("filters types", () => {
    const r = triage([mk("a"), mk("b", { type: "VULNERABILITY" }), mk("c", { type: "WEIRD" })]);
    expect(r.selected.map((i) => i.key)).toEqual(["a"]);
    expect(r.skipped.map((s) => s.reason)).toEqual([
      "needs human review: VULNERABILITY",
      "needs human review: WEIRD",
    ]);
  });

  test("excludes paths", () => {
    const r = triage([
      mk("a", { component: "p:node_modules/x/y.js" }),
      mk("b", { component: "p:dist/a.js" }),
      mk("c", { component: "p:src/app.min.js" }),
      mk("d"),
    ]);
    expect(r.selected.map((i) => i.key)).toEqual(["d"]);
    expect(r.skipped.every((s) => s.reason === "excluded path")).toBe(true);
    expect(r.skipped).toHaveLength(3);
  });

  test("one per file", () => {
    const r = triage([mk("a", { component: "p:f.ts", line: 5 }), mk("b", { component: "p:f.ts", line: 2 })]);
    expect(r.selected.map((i) => i.key)).toEqual(["b"]);
    expect(r.skipped[0].reason).toBe("another issue in the same file is already selected");
  });

  test("orders by severity then component and line", () => {
    const r = triage([
      mk("a", { severity: "INFO" }),
      mk("b", { severity: "BLOCKER" }),
      mk("d", { severity: "MAJOR" }),
      mk("c", { severity: "MAJOR" }),
      mk("e", { severity: "CRITICAL" }),
    ]);
    expect(r.selected.map((i) => i.key)).toEqual(["b", "e", "c", "d", "a"]);
  });

  test("cap and every issue accounted for", () => {
    const issues = [mk("a"), mk("b"), mk("c"), mk("d", { type: "BUG", component: "p:src/a.ts" })];
    const r = triage(issues, { maxPrs: 2 });
    expect(r.selected).toHaveLength(2);
    expect(r.skipped.some((s) => s.reason === "nightly cap reached")).toBe(true);
    expect(r.selected.length + r.skipped.length).toBe(issues.length);
    const keys = [...r.selected, ...r.skipped.map((s) => s.issue)].map((i) => i.key).sort();
    expect(keys).toEqual(["a", "b", "c", "d"]);
  });
});
