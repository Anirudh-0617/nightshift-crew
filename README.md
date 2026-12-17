# Night Shift Crew

A small team of AI agents, built on Omega (Future AGI), that works through a repository's open SonarQube issues overnight. Built for the WeMakeDevs Night Shift hackathon.

## What it does

Overnight, Omega agents pull open SonarQube Cloud issues, and Tirion fixes each one in its own git worktree. The SonarQube quality gate on the resulting pull request decides whether the fix counts. A Morning Report lists what is ready to merge, what needs a human, and what was skipped or failed.

Vortex is a paid add-on and unavailable for the event (see https://github.com/tirioncode/tirion/discussions/4). The crew uses SonarQube Cloud's Web API for scouting and PR quality gates, and Tirion uses the hosted SonarQube MCP server to read each issue before fixing it.

## How it works

1. Scout: fetch open issues from SonarQube Cloud (`src/sonar.ts`).
2. Triage: pick safe issues, one per file, capped, ordered by severity (`src/triage.ts`).
3. Fix: create a worktree and run Tirion headless (`src/fixer.ts`).
4. Verify: run tests, push, open the PR, wait for the quality gate, close the PR if it fails (`src/verifier.ts`).
5. Report: render the Morning Report (`src/report.ts`).

`src/crew.ts` wires these together, and `src/cli.ts` is the entry point. The night runs in two durable phases, "plan" (scout, triage) and "work" (fix and verify per issue, then report). Each phase is an Omega durable task epoch with a file journal (`src/night.ts`, `src/runlog.ts`). See `docs/design.md`.

## Pull the plug

If the process is killed mid-night (for example `kill -9`) and restarted with the same epoch, it reads the journal and resumes. Finished steps are replayed from the journal and not redone. A step left half-done by the killed process holds a claim lease, so the restart waits for that lease to expire, logs `run.waiting_for_lease`, then takes the step over. The run log records `run.resume`.

To try it:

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

## Safety

- Never pushes to main and never force-pushes. Branches are named `nightshift/<issue>`.
- One issue per file per night.
- A nightly cap on pull requests.
- If Tirion changes files other than the issue's file and its tests, the fix is rejected.

## Development

`npm test` runs the vitest suite with no network and no real model. It covers the SonarQube client, triage, the report, the git worktree and Tirion wrapper, the verifier (against a local bare repo and a fake `gh`), the CLI config, and an end-to-end crew run with fakes. It includes a real kill -9 test: a child process is killed mid-step, then restarted, and the test checks that finished steps ran only once and the run resumed.

## Built with

- Tirion (Sonar's coding agent, main build tool)
- Omega (agent runtime)
- SonarQube Cloud (verification)
- Claude (writes task specs and reviews Tirion's changes)

Tirion was the main build tool, and Claude wrote the specs and reviewed every change.

## Status

Work in progress.
