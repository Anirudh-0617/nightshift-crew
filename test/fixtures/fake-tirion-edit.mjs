#!/usr/bin/env node
// Fake tirion that edits the file named by "File: <path>" in the spec. Logs each call to FAKE_TIRION_LOG.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";

const a = process.argv.slice(2);
const spec = readFileSync(a[a.indexOf("-p") + 1].slice(1), "utf8");
const cd = a[a.indexOf("--cd") + 1];
const file = /^File: (.+)$/m.exec(spec)[1];
appendFileSync(join(cd, file), "// fixed\n");
if (process.env.FAKE_TIRION_LOG) appendFileSync(process.env.FAKE_TIRION_LOG, file + "\n");
console.log(JSON.stringify({ final_text: "done", outcome: "completed", session_id: "s", usage: {} }));
