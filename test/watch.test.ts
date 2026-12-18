import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import type { CrewConfig, CrewResult } from "../src/crew.js";
import { appendRunLog } from "../src/runlog.js";
import { localDate, nextOccurrence, parseDuration, runWatch } from "../src/watch.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "watch-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const cfg = (): CrewConfig =>
  ({
    sonar: { host: "h", token: "t", organization: "o", projectKey: "proj" },
    repoDir: dir,
    stateDir: join(dir, "state"),
    epochId: "x",
    provider: {} as never,
    modelId: "m",
  }) as CrewConfig;

const HOUR = 3_600_000;
function clock(startIso: string) {
  let t = Date.parse(startIso);
  return {
    now: () => new Date(t),
    sleep: async (ms: number) => void (t += ms),
    advance: (ms: number) => void (t += ms),
  };
}
const result = (o: CrewResult["outcomes"] = [], skipped = 0): CrewResult => ({
  reportPath: "r.md",
  fixed: o.filter((x) => x.status === "fixed").length,
  needsHuman: o.filter((x) => x.status === "needs_human").length,
  failed: o.filter((x) => x.status === "failed").length,
  skipped,
  outcomes: o,
});
const out = (key: string, status: "fixed" | "needs_human" | "failed") => ({
  key,
  status,
  message: `msg ${key}`,
  where: `src/${key}.ts:1`,
  ...(status !== "failed" ? { prUrl: `https://pr/${key}` } : { reason: "boom" }),
});
const events = (c: CrewConfig) =>
  readFileSync(join(c.stateDir, "run-log.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>);

test("cycles stop at until and the final report aggregates", async () => {
  const c = cfg();
  const k = clock("2030-01-01T22:00:00");
  const until = new Date(k.now().getTime() + 2 * HOUR);
  const epochs: string[] = [];
  const r = await runWatch(c, { until, intervalMs: HOUR, now: k.now, sleep: k.sleep }, async (cc) => {
    epochs.push(cc.epochId);
    return epochs.length === 1 ? result([out("a", "fixed"), out("b", "failed")], 2) : result([out("c", "needs_human")], 1);
  });
  expect(r.cycles).toBe(2);
  expect(epochs).toEqual(["2030-01-01-c1", "2030-01-01-c2"]);
  const md = readFileSync(r.reportPath, "utf8");
  expect(md).toContain("1 fixes ready to merge, 1 need you, 1 failed, 1 skipped (still in the backlog)");
  expect(md).toContain("https://pr/a");
  expect(md).toContain("https://pr/c");
  expect(md).toContain("## Failed");
  const names = events(c).map((e) => e.event);
  expect(names).toContain("watch.start");
  expect(names).toContain("watch.idle");
  expect(names[names.length - 1]).toBe("watch.end");
});

test("an issue handled in cycle 1 is not re-selected in cycle 2", async () => {
  const c = cfg();
  const k = clock("2030-01-01T22:00:00");
  const seen: string[][] = [];
  await runWatch(c, { until: new Date(k.now().getTime() + 2 * HOUR), intervalMs: HOUR, now: k.now, sleep: k.sleep }, async (cc) => {
    seen.push(cc.excludeIssueKeys ?? []);
    return result(seen.length === 1 ? [out("a", "fixed"), out("b", "failed"), out("n", "needs_human")] : []);
  });
  expect(seen[0]).toEqual([]);
  expect(seen[1].sort()).toEqual(["a", "b", "n"]);
  const ledger = JSON.parse(readFileSync(join(c.stateDir, "ledger-2030-01-01.json"), "utf8"));
  expect(ledger).toEqual({ a: "fixed", b: "failed", n: "needs_human" });
  expect(existsSync(join(c.stateDir, "ledger-2030-01-01.json.tmp"))).toBe(false);
});

test("a cycle error is logged and the loop continues", async () => {
  const c = cfg();
  const k = clock("2030-01-01T22:00:00");
  let calls = 0;
  const r = await runWatch(c, { until: new Date(k.now().getTime() + 2 * HOUR), intervalMs: HOUR, now: k.now, sleep: k.sleep }, async () => {
    calls++;
    if (calls === 1) throw new Error("bad cycle");
    return result([out("a", "fixed")]);
  });
  expect(r.cycles).toBe(2);
  expect(events(c).find((e) => e.event === "watch.cycle_error")).toMatchObject({ message: "bad cycle" });
  expect(readFileSync(r.reportPath, "utf8")).toContain("bad cycle");
});

test("restart mid-cycle resumes the same epochId; finished cycle starts the next", async () => {
  const c = cfg();
  // Real-time clock: the run log stamps real timestamps, which the resume check compares against.
  const k = clock(new Date().toISOString());
  const night = localDate(k.now());
  const log = join(c.stateDir, "run-log.jsonl");
  appendRunLog(log, { event: "watch.start", night, n: 1 });
  appendRunLog(log, { event: "watch.cycle_start", night, n: 1, epochId: `${night}-c1` });
  appendRunLog(log, { event: "watch.cycle_end", night, n: 1, epochId: `${night}-c1`, outcomes: [], skipped: 0 });
  appendRunLog(log, { event: "watch.cycle_start", night, n: 2, epochId: `${night}-c2` });
  const epochs: string[] = [];
  await runWatch(c, { until: new Date(k.now().getTime() + HOUR / 2), intervalMs: HOUR, now: k.now, sleep: k.sleep }, async (cc) => {
    epochs.push(cc.epochId);
    return result();
  });
  expect(epochs).toEqual([`${night}-c2`]);
  expect(events(c).some((e) => e.event === "watch.resume" && e.n === 2)).toBe(true);

  // Everything finished now: a later start begins cycle 3.
  const epochs2: string[] = [];
  const k2 = clock(k.now().toISOString());
  await runWatch(c, { until: new Date(k2.now().getTime() + HOUR / 2), intervalMs: HOUR, now: k2.now, sleep: k2.sleep }, async (cc) => {
    epochs2.push(cc.epochId);
    return result();
  });
  expect(epochs2).toEqual([`${night}-c3`]);
});

test("parseDuration and nextOccurrence", () => {
  expect(parseDuration("30m")).toBe(30 * 60_000);
  expect(parseDuration("2h")).toBe(2 * HOUR);
  expect(parseDuration("90s")).toBe(90_000);
  expect(() => parseDuration("soon")).toThrow();
  const now = new Date(2030, 0, 1, 22, 0, 0);
  expect(nextOccurrence("06:30", now)).toEqual(new Date(2030, 0, 2, 6, 30, 0));
  expect(nextOccurrence("23:15", now)).toEqual(new Date(2030, 0, 1, 23, 15, 0));
  expect(() => nextOccurrence("25:00", now)).toThrow();
});
