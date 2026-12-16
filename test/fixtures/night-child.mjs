// Child process for the pull-the-plug test. Imports the built dist/ output.
import { appendFileSync } from "node:fs";
import { runNight } from "../../dist/night.js";

const [journalPath, runLogPath, counterPath, leaseMs, step2WaitMs] = process.argv.slice(2);
const mark = (name) => appendFileSync(counterPath, name + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const result = await runNight({
  taskId: "night",
  epochId: "e1",
  journalPath,
  runLogPath,
  claimLeaseMs: Number(leaseMs),
  steps: [
    { id: "s1", kind: "activity", run: async () => (mark("s1"), "one") },
    { id: "s2", kind: "activity", run: async () => (mark("s2"), await sleep(Number(step2WaitMs)), "two") },
    { id: "s3", kind: "activity", run: async () => (mark("s3"), "three") },
  ],
});
console.log(JSON.stringify(result));
