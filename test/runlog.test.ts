import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { appendRunLog } from "../src/runlog.js";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "runlog-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function entries(path: string): Record<string, unknown>[] {
  return readFileSync(path, "utf8")
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

describe("appendRunLog", () => {
  test("creates missing parent directories and writes one JSON line with a timestamp", () => {
    const path = join(dir, "nested", "deeper", "run.jsonl");
    appendRunLog(path, { event: "step.start", stepId: "plan", n: 1 });
    const [entry] = entries(path);
    expect(entry.event).toBe("step.start");
    expect(entry.stepId).toBe("plan");
    expect(entry.n).toBe(1);
    expect(typeof entry.ts).toBe("string");
    expect(Number.isNaN(Date.parse(entry.ts as string))).toBe(false);
  });

  test("appends in order instead of overwriting, preserving nested fields", () => {
    const path = join(dir, "run.jsonl");
    appendRunLog(path, { event: "watch.cycle_start", n: 1 });
    appendRunLog(path, { event: "watch.cycle_end", n: 1, outcomes: ["fixed"], skipped: 0 });
    const all = entries(path);
    expect(all.map((e) => e.event)).toEqual(["watch.cycle_start", "watch.cycle_end"]);
    expect(all[1].outcomes).toEqual(["fixed"]);
    expect(all[1].skipped).toBe(0);
  });

  test("terminates each entry with exactly one newline", () => {
    const path = join(dir, "run.jsonl");
    appendRunLog(path, { event: "watch.idle" });
    appendRunLog(path, { event: "watch.end" });
    const raw = readFileSync(path, "utf8");
    expect(raw.endsWith("\n")).toBe(true);
    expect(raw).not.toContain("\n\n");
    expect(raw.trimEnd().split("\n")).toHaveLength(2);
  });
});
