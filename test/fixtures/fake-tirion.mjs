#!/usr/bin/env node
// Fake tirion for tests. Mode via FAKE_TIRION_MODE: ok (default) | exit75 | nonjson
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const cd = args[args.indexOf("--cd") + 1];
const mode = process.env.FAKE_TIRION_MODE ?? "ok";

if (mode === "exit75") {
  console.error("busy, try later");
  process.exit(75);
}
if (mode === "nonjson") {
  console.log("hello, not json");
  process.exit(0);
}
writeFileSync(join(cd, "fixed.txt"), "fixed\n");
console.log(
  JSON.stringify({
    final_text: "done",
    outcome: "completed",
    session_id: "s-1",
    usage: { input_tokens: 1, output_tokens: 2 },
  }),
);
