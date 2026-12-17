import {
  FileOmegaDurableTaskJournalStore,
  planOmegaDurableTaskRecovery,
  runOmegaDurableTaskEpoch,
} from "@future-agi/omega-core";
import { appendRunLog } from "./runlog.js";

export const DEFAULT_CLAIM_LEASE_MS = 60_000;

export type NightStep = {
  id: string;
  kind: "compute" | "activity";
  run: (prior: Record<string, unknown>) => Promise<unknown>;
};

export async function runNight(opts: {
  taskId: string;
  epochId: string;
  journalPath: string;
  runLogPath: string;
  steps: NightStep[];
  claimLeaseMs?: number;
}): Promise<{
  status: string;
  ranStepIds: string[];
  replayedStepIds: string[];
  results: Record<string, unknown>;
}> {
  const { taskId, epochId, runLogPath } = opts;
  const journal = new FileOmegaDurableTaskJournalStore(opts.journalPath);
  const leaseMs = opts.claimLeaseMs ?? DEFAULT_CLAIM_LEASE_MS;

  const plan = await planOmegaDurableTaskRecovery({
    taskId,
    epochId,
    journal,
    expectedStepIds: opts.steps.map((s) => s.id),
    staleAfterMs: leaseMs,
  });
  // A step left "started" by a killed process holds a claim {at, leaseMs} in its journal record metadata.
  // Expiry = claim.at + claim.leaseMs. Wait for the latest expiry (capped), then take those steps over.
  const ours = new Set(opts.steps.map((s) => s.id));
  const started = (await journal.list({ taskId, epochId, status: "started" })).filter((r) =>
    ours.has(r.stepId),
  );
  const takeOverStepIds = started.map((r) => r.stepId);
  for (const r of started) {
    const claim = (r.metadata as { claim?: { at?: unknown; leaseMs?: unknown } } | undefined)?.claim;
    if (typeof claim?.at !== "string" || typeof claim.leaseMs !== "number") continue;
    const expiresAt = Date.parse(claim.at) + claim.leaseMs;
    const waitMs = Math.min(expiresAt - Date.now(), claim.leaseMs + 5000);
    if (waitMs > 0) {
      appendRunLog(runLogPath, { event: "run.waiting_for_lease", epochId, stepId: r.stepId, waitMs });
      await new Promise((res) => setTimeout(res, waitMs));
    }
  }
  const resuming = plan.counts.totalRecords > 0;
  appendRunLog(runLogPath, {
    event: resuming ? "run.resume" : "run.start",
    taskId,
    epochId,
    decision: plan.decision,
    takeOverStepIds,
  });

  const ranStepIds: string[] = [];
  let stepError: unknown;
  const t0 = Date.now();

  const steps = opts.steps.map((step) => ({
    stepId: step.id,
    stepKind: step.kind,
    idempotencyKey: `${taskId}:${epochId}:${step.id}`,
    handler: async (ctx: { priorResults: Readonly<Record<string, unknown>> }) => {
      ranStepIds.push(step.id);
      const start = Date.now();
      appendRunLog(runLogPath, { event: "step.start", epochId, stepId: step.id, kind: step.kind });
      try {
        const result = await step.run({ ...ctx.priorResults });
        appendRunLog(runLogPath, {
          event: "step.finish",
          epochId,
          stepId: step.id,
          status: "succeeded",
          durationMs: Date.now() - start,
        });
        return { result: (result ?? null) as never };
      } catch (err) {
        stepError = err;
        appendRunLog(runLogPath, {
          event: "step.finish",
          epochId,
          stepId: step.id,
          status: "failed",
          durationMs: Date.now() - start,
          error: err instanceof Error ? err.message : String(err),
        });
        throw err;
      }
    },
  }));

  const receipt = await runOmegaDurableTaskEpoch({
    taskId,
    epochId,
    journal,
    steps,
    claimLeaseMs: leaseMs,
    takeOverStepIds,
  });

  const replayedStepIds = receipt.steps.filter((s) => s.replayed).map((s) => s.stepId);
  appendRunLog(runLogPath, {
    event: "run.end",
    status: receipt.status,
    durationMs: Date.now() - t0,
    ranStepIds,
    replayedStepIds,
  });

  if (receipt.status === "failed") {
    if (stepError !== undefined) throw stepError;
    const failed = receipt.steps.find((s) => s.status === "failed");
    const detail = (failed?.metadata as { error?: string } | undefined)?.error ?? receipt.summary;
    throw new Error(`Night failed at step ${failed?.stepId ?? "?"}: ${detail}`);
  }
  const results: Record<string, unknown> = {};
  for (const s of receipt.steps) results[s.stepId] = s.result;
  return { status: receipt.status, ranStepIds, replayedStepIds, results };
}
