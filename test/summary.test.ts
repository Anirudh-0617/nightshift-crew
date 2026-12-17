import { expect, test } from "vitest";
import { buildFacts, factsSummary, validateSummary } from "../src/report.js";

const f = {
  fixed: [{ prUrl: "https://github.com/o/r/pull/7" }],
  needsHuman: [],
  failed: [],
  skipped: [{ reason: "nightly cap reached" }, { reason: "nightly cap reached" }],
  startedAt: "2030-01-01T00:00:00Z",
  endedAt: "2030-01-01T02:30:00Z",
};

test("facts group skipped reasons and list PR numbers", () => {
  const facts = buildFacts(f);
  expect(facts).toContain('Skipped reason "nightly cap reached": 2');
  expect(facts).toContain("Fixed PR numbers: 7");
  expect(facts).toContain("Duration: 2h 30m");
  expect(factsSummary(f)).toContain("1 fixes are ready to merge");
});

test("validator rejects invented numbers and long text, keeps faithful summaries", () => {
  const facts = buildFacts(f);
  expect(validateSummary("1 fix is ready (PR 7) and 2 were skipped.", facts)).toBe(true);
  expect(validateSummary("238 issues were skipped.", facts)).toBe(false);
  expect(validateSummary("x".repeat(401), facts)).toBe(false);
  expect(validateSummary("", facts)).toBe(false);
});
