# Night Shift Crew: design

> Original design plan written before the build. The code differs; see README.md for how it works now.

Overnight, a small team of agents works through open SonarQube Cloud issues in a target GitHub repo and leaves verified pull requests plus a Morning Report. Omega details come from `docs/omega-notes.md`.

## 1. Goal and hackathon constraints

| Constraint | How it is met |
|---|---|
| Runs unattended 6+ hours | One long-running process drives a queue of issues; the run log (section 5) is the proof. |
| Survives "pull the plug" | Every step is journaled; a restart resumes from the last saved step (section 3). |
| Repo quality gate passes on main | A fix counts only if the PR's quality gate passes; nothing is pushed to main. |
| Tirion is the build tool | The Fixer runs Tirion headless for all code edits. |
| Agents run on Omega | Agents use `runAgent` and `tool()` from `@future-agi/omega-core`, with `createOllamaChatProvider` as the model. |

## 2. Agents (one responsibility each)

- **Scout**: fetches open issues for the target project from the SonarQube Cloud Web API (`api/issues/search`).
- **Triager**: picks issues that are safe to fix automatically (small, single-file, no security hotspot needing human review) and orders them.
- **Fixer**: for one issue, creates a git worktree on a new branch and runs Tirion headless with a spec built from the issue:
  `tirion -p @spec --cd <worktree> --format result-json --prompt-permission-mode fail-on-ask --timeout N`
- **Verifier**: runs the target repo's tests, pushes the branch, opens a PR with `gh pr create`, then polls the quality gate for that PR (`api/qualitygates/project_status?projectKey=...&pullRequest=N`). A fix counts only if tests pass and the gate passes. Otherwise the PR is closed and the issue is marked "needs human".
- **Reporter**: writes the Morning Report (markdown): issues fixed with PR links, issues skipped and why, failures, run duration, model usage.

Each agent is an Omega agent run via `runAgent` (`runAgent(agentLike, input, options?)` returns `RunOutput` with `content`, `toolResults`, `usage`). Its capabilities are `tool()` definitions (SonarQube calls, git, Tirion, `gh`). The orchestrator is plain code, not a model.

## 3. Durability

**Structure.** One Omega durable task epoch per night via `runOmegaDurableTaskEpoch`:
- `taskId` = `nightshift-<repo>`, `epochId` = the night's date.
- `journal` = `FileOmegaDurableTaskJournalStore(filePath)`, an append file that survives a kill.
- `steps` = one `OmegaDurableTaskStepDefinition` per issue per stage (`scout`, `triage`, `fix`, `verify`, `report`).
- Idempotency key = `issueKey + ":" + stage` (the `idempotencyKey` field).
- Side effects (worktree creation, Tirion run, push, PR open, PR close) use `stepKind: "activity"`. Pure decisions such as ordering use `"compute"`.

**Replay rules** (from the notes): re-running the same `taskId`/`epochId` replays `activity` and `memory_write` steps that already succeeded without re-running them. `compute` steps always re-run and must return the same result. A step stops the epoch at its first failure. The epoch receipt is `OmegaDurableTaskEpochReceipt`.

**Leases.** Each step is claimed in the journal with `claimLeaseMs` (default `OMEGA_DURABLE_TASK_DEFAULT_CLAIM_LEASE_MS` = 600000). The Fixer step can outlast the default, so the epoch sets `claimLeaseMs` above the Tirion `--timeout`.

**Pull-the-plug test, exactly:**
1. Start a night. Steps for issue A (fix, verify) succeed and are journaled `succeeded`. The Fixer step for issue B is journaled `started`.
2. Kill the process (`kill -9`) mid-Tirion run. The journal holds B's `started` record with a claim lease and no terminal record. B's worktree may be partly edited.
3. Restart with the same `taskId`, `epochId` and journal file.
4. `planOmegaDurableTaskRecovery` reads the journal and returns a plan whose decision for the epoch is `"resume"` (or `"needs_review"`/`"needs_compensation"` if a side effect might have been half done). Records older than `OMEGA_DURABLE_TASK_RECOVERY_DEFAULT_STALE_AFTER_MS` (300000) count as stale.
5. `replayOmegaDurableTaskEpoch` would report B's step as failed with "started but has no terminal journal record (interrupted)". An interrupted step is never silently treated as done.
6. Once B's lease has expired, the orchestrator calls `runOmegaDurableTaskEpoch` again with `takeOverStepIds: [B's stepId]`. A's steps are replayed from the journal (no second Tirion run, no second PR). B's Fixer step re-runs. Its handler first deletes and recreates B's worktree so partial edits are discarded, and checks `git ls-remote` and `gh pr list` before pushing or opening a PR, so a push or PR that happened just before the kill is not repeated.
7. Pass criterion: A's PR count is unchanged, B completes, and the run log shows one `finish` per step key.

Not found in package: automatic resume for `runSocietyTree`, and a cross-process lease store for `DurableRunController`. This design therefore uses the epoch and file journal, not `DurableRunController`.

## 4. Model

Agents use a local Ollama model through `createOllamaChatProvider({ model, baseUrl })`. `baseUrl` is the server root `http://localhost:11434` without `/v1`; billing defaults to `"free"`. The agent's `model` must equal the provider `id` (default `ollama/<model>`), and the provider goes in `runAgent` options as `providers: [provider]`. Model name: TBD.

The Fixer's code edits are made by Tirion, not by the Omega agent's model. The Omega agent only builds the spec and reads Tirion's `result-json`.

## 5. Run log

A JSONL file, `runs/<date>.jsonl`, appended by the orchestrator. One line per step start and finish:

```json
{"ts":"2026-12-17T01:02:03.456Z","event":"start","stepKey":"AX12:fix","kind":"activity"}
{"ts":"2026-12-17T01:09:41.100Z","event":"finish","stepKey":"AX12:fix","status":"succeeded","durationMs":457644}
```

It also records `run.start`, `run.resume` (after a restart) and `run.end`. The first and last timestamps, with a continuous stream of step events, are the 6-hour proof. It is separate from the durable journal and written append-only with a flush per line.

## 6. Safety

- Fixer and Verifier never push to main, never force-push, and never touch files outside their worktree. Branch names are `nightshift/<issueKey>`. Pushes use `git push origin <branch>` only. Tirion is run with `--cd <worktree>` and `--prompt-permission-mode fail-on-ask`, so an unapproved action fails instead of waiting.
- Tools that push or open or close PRs are defined with `tool()` and `annotations.destructive: true`. Per the notes, such calls go to the app's `approveTool` handler and are refused if none is set. The orchestrator supplies an `approveTool` that allows only the exact allowed commands (branch push, `gh pr create`, `gh pr close`) and denies the rest.
- `execute` runs in-process without a sandbox (notes: Security), so the tools validate paths themselves: every path must resolve inside the worktree root.
- A max-PRs-per-night cap (config, default 10). When reached, remaining issues are marked "skipped: cap".

## 7. Open questions

- Target repo: TBD (needs a SonarQube Cloud project and a GitHub repo with tests).
- Ollama model: TBD (must handle tool calls reliably).
- Tirion's access level in headless mode: unknown. `fail-on-ask` blocks any action needing approval, so the permission mode that lets it edit and run tests in the worktree must be confirmed.
- Whether `chatCompletionsModel` at `http://localhost:11434/v1` is needed at all (the notes say it was not tested live).
