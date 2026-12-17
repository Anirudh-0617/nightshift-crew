import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changedFiles, createWorktree, runTirionHeadless } from "../dist/fixer.js";

const GIT = "/usr/bin/git";
const git = (cwd, ...args) => execFileSync(GIT, args, { cwd, encoding: "utf8" });

const base = mkdtempSync(join(tmpdir(), "smoke-fixer-"));
const repo = join(base, "repo");
mkdirSync(join(repo, "src"), { recursive: true });
mkdirSync(join(repo, "test"), { recursive: true });
git(repo, "init", "-b", "main");
git(repo, "config", "user.name", "smoke");
git(repo, "config", "user.email", "smoke@example.com");

writeFileSync(
  join(repo, "src/math.js"),
  "// math helpers\nexport function isZero(x) {\n  return x == 0;\n}\n",
);
writeFileSync(
  join(repo, "package.json"),
  JSON.stringify({ name: "smoke", version: "1.0.0", type: "module", scripts: { test: "node --test" } }, null, 2) + "\n",
);
writeFileSync(
  join(repo, "test/math.test.js"),
  'import { test } from "node:test";\nimport assert from "node:assert";\nimport { isZero } from "../src/math.js";\n\ntest("isZero", () => {\n  assert.equal(isZero(0), true);\n  assert.equal(isZero(1), false);\n});\n',
);
git(repo, "add", "-A");
git(repo, "commit", "-m", "initial");

const specPath = join(base, "spec.md");
writeFileSync(
  specPath,
  "Fix SonarQube issue javascript:S1440 in src/math.js line 3: replace == with ===. Touch only src/math.js. Run npm test. Do not commit or push.\n",
);

const start = Date.now();
const worktree = await createWorktree(repo, "nightshift/smoke-1");
const r = await runTirionHeadless({ worktree, specPath, timeoutSec: 300 });
const durationMs = Date.now() - start;
const files = await changedFiles(worktree);
let diff = "";
try {
  diff = git(worktree, "diff", "--", "src/math.js");
} catch (e) {
  diff = `diff failed: ${e.message}`;
}

console.log(
  JSON.stringify({
    ok: r.ok,
    exitCode: r.exitCode,
    outcome: r.outcome,
    finalText: (r.finalText ?? "").slice(0, 300),
    changedFiles: files,
    diff,
    durationMs,
    stderrTail: (r.stderrTail ?? "").slice(-500),
  }),
);
process.exit(r.ok && diff.includes("===") ? 0 : 1);
