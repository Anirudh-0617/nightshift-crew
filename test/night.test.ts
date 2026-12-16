import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { runNight, type NightStep } from "../src/night.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "night-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const lines = (p: string) =>
  existsSync(p) ? readFileSync(p, "utf8").split("\n").filter(Boolean) : [];
const events = (p: string) => lines(p).map((l) => JSON.parse(l) as Record<string, unknown>);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function mkSteps(calls: string[]): NightStep[] {
  return ["a", "b"].map((id) => ({
    id,
    kind: "activity" as const,
    run: async () => {
      calls.push(id);
      return id;
    },
  }));
}

describe("runNight", () => {
  test("runs all steps once and writes journal and run log", async () => {
    const calls: string[] = [];
    const o = { taskId: "t", epochId: "e", journalPath: join(dir, "j.jsonl"), runLogPath: join(dir, "l", "run.jsonl") };
    const r = await runNight({ ...o, steps: mkSteps(calls) });
    expect(r.status).toBe("succeeded");
    expect(r.ranStepIds).toEqual(["a", "b"]);
    expect(calls).toEqual(["a", "b"]);
    expect(existsSync(o.journalPath)).toBe(true);
    const ev = events(o.runLogPath).map((e) => e.event);
    expect(ev).toEqual(["run.start", "step.start", "step.finish", "step.start", "step.finish", "run.end"]);
    expect(typeof events(o.runLogPath)[0].ts).toBe("string");
  });

  test("same epoch again does not re-run activity handlers", async () => {
    const calls: string[] = [];
    const o = { taskId: "t", epochId: "e", journalPath: join(dir, "j.jsonl"), runLogPath: join(dir, "run.jsonl") };
    await runNight({ ...o, steps: mkSteps(calls) });
    const r = await runNight({ ...o, steps: mkSteps(calls) });
    expect(calls).toEqual(["a", "b"]);
    expect(r.ranStepIds).toEqual([]);
    expect(r.replayedStepIds).toEqual(["a", "b"]);
  });

  test("failing step is logged and rethrown", async () => {
    const o = { taskId: "t", epochId: "e", journalPath: join(dir, "j.jsonl"), runLogPath: join(dir, "run.jsonl") };
    const steps: NightStep[] = [
      { id: "x", kind: "activity", run: async () => { throw new Error("boom"); } },
    ];
    await expect(runNight({ ...o, steps })).rejects.toThrow("boom");
    const fin = events(o.runLogPath).find((e) => e.event === "step.finish");
    expect(fin).toMatchObject({ status: "failed", error: "boom" });
  });
});

describe("pull the plug", () => {
  beforeAll(() => {
    execFileSync("npm", ["run", "build"], { stdio: "ignore" });
  }, 60_000);

  test("kill -9 mid step 2, restart resumes without redoing step 1", async () => {
    const fixture = join(process.cwd(), "test", "fixtures", "night-child.mjs");
    const journal = join(dir, "j.jsonl");
    const runLog = join(dir, "run.jsonl");
    const counter = join(dir, "counter.txt");
    const args = (wait: string) => [fixture, journal, runLog, counter, "200", wait];

    const child = spawn(process.execPath, args("5000"), { stdio: "ignore" });
    const deadline = Date.now() + 20_000;
    while (!events(runLog).some((e) => e.event === "step.finish" && e.stepId === "s1")) {
      if (Date.now() > deadline) throw new Error("step 1 never finished");
      await sleep(25);
    }
    while (!lines(counter).includes("s2")) await sleep(10);
    child.kill("SIGKILL");
    await new Promise((r) => child.once("exit", r));
    await sleep(400); // let the 200 ms claim lease expire

    const out = execFileSync(process.execPath, args("0"), { encoding: "utf8" });
    expect(JSON.parse(out.trim().split("\n").pop()!)).toMatchObject({
      status: "succeeded",
      ranStepIds: ["s2", "s3"],
      replayedStepIds: ["s1"],
    });

    const marks = lines(counter);
    expect(marks.filter((m) => m === "s1")).toHaveLength(1);
    expect(marks).toContain("s3");
    const ev = events(runLog);
    expect(ev.some((e) => e.event === "run.resume")).toBe(true);
    expect(ev.filter((e) => e.event === "step.finish" && e.stepId === "s2" && e.status === "succeeded")).toHaveLength(1);
  }, 60_000);

  test("immediate restart waits for the lease, then resumes", async () => {
    const fixture = join(process.cwd(), "test", "fixtures", "night-child.mjs");
    const journal = join(dir, "j.jsonl");
    const runLog = join(dir, "run.jsonl");
    const counter = join(dir, "counter.txt");
    const args = (wait: string) => [fixture, journal, runLog, counter, "4000", wait];

    const child = spawn(process.execPath, args("5000"), { stdio: "ignore" });
    const deadline = Date.now() + 20_000;
    while (!lines(counter).includes("s2")) {
      if (Date.now() > deadline) throw new Error("step 2 never started");
      await sleep(10);
    }
    child.kill("SIGKILL");
    await new Promise((r) => child.once("exit", r));

    const out = execFileSync(process.execPath, args("0"), { encoding: "utf8" });
    expect(JSON.parse(out.trim().split("\n").pop()!)).toMatchObject({
      status: "succeeded",
      ranStepIds: ["s2", "s3"],
      replayedStepIds: ["s1"],
    });
    expect(lines(counter).filter((m) => m === "s1")).toHaveLength(1);
    const ev = events(runLog);
    expect(ev.some((e) => e.event === "run.resume")).toBe(true);
    const w = ev.find((e) => e.event === "run.waiting_for_lease");
    expect(w).toMatchObject({ stepId: "s2" });
    expect(w!.waitMs as number).toBeGreaterThan(0);
  }, 60_000);
});
