# 🌙 Night Shift Crew

**Your SonarQube backlog, cleared while you sleep — every fix verified by the quality gate before it counts.**

[![Node](https://img.shields.io/badge/node-%3E%3D22.18-339933?logo=node.js&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![GitHub stars](https://img.shields.io/github/stars/Anirudh-0617/nightshift-crew?style=social)](https://github.com/Anirudh-0617/nightshift-crew/stargazers)

A small team of AI agents, built on Omega (Future AGI), that works through a repository's open SonarQube issues overnight. Built for the WeMakeDevs Night Shift hackathon.

## ✨ Highlights

- **Scout → triage → fix → verify → report**, unattended: agents pull open SonarQube Cloud issues, fix each in its own git worktree, and the SonarQube quality gate on the resulting PR decides whether the fix counts.
- **Crash-proof nights:** kill it mid-fix (`kill -9`) and restart with the same epoch — finished steps replay from the journal and are not redone. There's a demo script that proves it: `scripts/plug-demo.sh`.
- **Safety rails built in:** never pushes to `main`, never force-pushes, at most 3 issues per file (≥10 lines apart), a nightly PR cap, and fixes that touch unexpected files are rejected.
- **Morning Report:** wake up to a list of what's ready to merge, what needs a human, and what was skipped or failed.
- **Proven in a real run:** on the night of Dec 17, 2026 the crew ran unattended for 6 h 52 min and produced 15 merge-ready fixes — see [Results](#results-night-of-dec-17-2026) and the evidence in [`docs/runs/2026-12-17/`](docs/runs/2026-12-17/).

## 🚀 Quickstart

Prerequisites: Node 22.18+, Tirion on your PATH, `gh` logged in, Ollama running with a tool-capable model, and a SonarQube Cloud project for the target repo.

```bash
git clone https://github.com/Anirudh-0617/nightshift-crew.git
cd nightshift-crew
cp nightshift.config.example.json nightshift.config.json   # edit it for your repo
export SONAR_TOKEN=<your SonarQube Cloud token>
npm ci && npm run build && npm run night
```

For an all-night unattended run, use [watch mode](#watch-mode). Full details in [Run it](#run-it).

---

## What it does

Overnight, Omega agents pull open SonarQube Cloud issues, and Tirion fixes each one in its own git worktree. The SonarQube quality gate on the resulting pull request decides whether the fix counts. A Morning Report lists what is ready to merge, what needs a human, and what was skipped or failed.

Vortex is a paid add-on and unavailable for the event (see https://github.com/tirioncode/tirion/discussions/4). The crew uses SonarQube Cloud's Web API for scouting and PR quality gates, and Tirion uses the hosted SonarQube MCP server to read each issue before fixing it.

## How it works

1. Scout: fetch open issues from SonarQube Cloud (`src/sonar.ts`).
2. Triage: pick safe issues, at most 3 per file and at least 10 lines apart, capped, ordered by severity (`src/triage.ts`).
3. Fix: create a worktree and run Tirion headless (`src/fixer.ts`).
4. Verify: run tests, push, open the PR, wait for the quality gate, close the PR if it fails (`src/verifier.ts`).
5. Report: render the Morning Report (`src/report.ts`).

`src/crew.ts` wires these together, and `src/cli.ts` is the entry point. The night runs in two durable phases, "plan" (scout, triage) and "work" (fix and verify per issue, then report). Each phase is an Omega durable task epoch with a file journal (`src/night.ts`, `src/runlog.ts`). See `docs/design.md`.

## Pull the plug

If the process is killed mid-night (for example `kill -9`) and restarted with the same epoch, it reads the journal and resumes. Finished steps are replayed from the journal and not redone. A step left half-done by the killed process holds a claim lease, so the restart waits for that lease to expire, logs `run.waiting_for_lease`, then takes the step over. The run log records `run.resume`.

To see it end to end on the real crew, run `scripts/plug-demo.sh`: it starts a night, kills the whole process tree with `kill -9` mid-fix, restarts the same epoch, and prints a PASS or FAIL verdict. Output goes to `docs/runs/<epoch>/`.

To try it by hand:

```
npm run night -- --epoch 2030-01-01   # start a night
# in another terminal, while it runs:
pkill -9 -f "dist/cli.js"
npm run night -- --epoch 2030-01-01   # restart: resumes
grep run. .nightshift-state/run-log.jsonl
```

## Run it

Prerequisites:

- Node 22.18 or newer
- Tirion on your PATH
- `gh` logged in
- Ollama running with a tool-capable model
- A SonarQube Cloud project for the target repo

```
cp nightshift.config.example.json nightshift.config.json   # edit it
export SONAR_TOKEN=...
npm ci && npm run build && npm run night
```

## Watch mode

For an all-night unattended run:

```
npm run watch -- --until 06:00 --interval 30m
```

It runs one crew cycle per interval until the next local occurrence of the `--until` time, then writes the night's Morning Report. Issues already handled earlier in the night are not picked again. If you restart a single run by hand with `npm run night`, reuse the same `--epoch` so it resumes instead of starting over.

## Safety

- Never pushes to main and never force-pushes. Branches are named `nightshift/<issue>`.
- At most 3 issues per file, at least 10 lines apart.
- A nightly cap on pull requests.
- If Tirion changes files other than the issue's file and its tests, the fix is rejected.

## Development

`npm test` runs the vitest suite with no network and no real model. It covers the SonarQube client, triage, the report, the git worktree and Tirion wrapper, the verifier (against a local bare repo and a fake `gh`), the CLI config, and an end-to-end crew run with fakes. It includes a real kill -9 test: a child process is killed mid-step, then restarted, and the test checks that finished steps ran only once and the run resumed.

## Results: night of Dec 17, 2026

The unattended watch ran from `watch.start` at 18:02:02 IST to `watch.end` at 00:54:31 IST (6 h 52 min), with no restart and no human input. Evidence is in [docs/runs/2026-12-17/](docs/runs/2026-12-17/).

- Cycles: 11 in that run (`watch.end` reports 11). The final report also counts an earlier cycle from a first start at 17:54 IST, so it shows 12.
- Fixes ready to merge: 15 (pull requests 3 to 17).
- Failed: 21 in the report. 13 were the Claude plan's usage allowance running out (the report shows "allowance with the provider is used up"), 3 were a Claude sign-in error in an earlier session, and 5 were git push rejections because two issue keys differing only in letter case mapped to the same branch name (fixed by adding a hash of the exact key to the branch name).
- Skipped: the report's total (2622) counts the same backlog issue once per cycle, so it is not a count of distinct issues.

Commits fc04419 (18:23 IST) and 4d86908 (18:44 IST) were separate development work; the watch process ran the code it started with and was never restarted or answered.

## Built with

- Tirion (main build tool)
- Claude (wrote build specs for Tirion and reviewed every change)
- Omega (agent runtime)
- Ollama with qwen3:8b (runtime spec writer and reporter agents)
- SonarQube Cloud (scouting and quality gates)
- The hosted SonarQube MCP server (Tirion's SonarQube access)
- GitHub CLI `gh`
- Node
- TypeScript
- vitest
- GitHub Actions

## 🗺️ Roadmap

- [x] First tagged release with a changelog ([v0.1.0](https://github.com/Anirudh-0617/nightshift-crew/releases/tag/v0.1.0))
- [ ] Screenshots / demo GIF of a night run and the Morning Report
- [ ] More triage strategies (e.g. by rule type or estimated effort)
- [ ] Support for additional quality gates beyond SonarQube Cloud

Ideas and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## 🤝 Contributing

Contributions are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first — it covers setup (Node ≥22.18), the build/test/night/watch scripts, and the no-secrets rule for config. `npm test` runs the full vitest suite with no network and no real model, so you can verify changes offline.

## 📄 License

[MIT](LICENSE) © 2026 Anirudh Annaboina
