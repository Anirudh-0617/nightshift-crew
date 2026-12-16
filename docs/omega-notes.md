# Omega API notes (from installed packages)

Source: `node_modules/@future-agi/omega-core@1.4.2`, `omega-sdk@1.4.2`, and their dependency `omega-memory`.
Everything below is copied or paraphrased from the READMEs, `package.json` "exports" and `dist/*.d.ts`.
Anything not found is marked "not found in package".

## Packages and import paths

- `@future-agi/omega-core`: framework. Root export (`./dist/index.d.ts`) plus ~76 subpaths, e.g.
  `@future-agi/omega-core/workflow`, `/permissions`, `/harness-os-sdk`, `/agent-orchestration`,
  `/agent-society-session`, `/runtime-adapters`.
- `@future-agi/omega-sdk`: facade. Exports `.`, `./react`, `./langgraph`. Its README says framework functions
  come from omega-core. `sdk/dist/index.d.ts` re-exports `createOmega, agent, tool, runAgent` from core.
  It does not re-export `runSocietyTree`; import that from omega-core.
- `@future-agi/omega-memory`: installed with core (memory stores).
- Release names use the `@future-agi` scope. The README warns that `@omega/*` and `omega-agents` are unrelated third parties.

## runAgent (`omega-core/dist/framework.d.ts:1775`)

```ts
export declare function runAgent(agentLike: OmegaAgent | DefineAgentOptions, input: OmegaRunValue, options?: RunAgentOptions): Promise<RunOutput>;

export interface RunAgentOptions extends Omit<OmegaAppOptions, "agents" | "defaultAgent"> {
    readonly run?: OmegaAppRunOptions;                                // forwarded to app.run (sessionId, userId, signal, journal, hooks, ...)
    readonly providerFromModel?: (model: string) => ModelProvider;
    readonly providerDefaults?: ProviderDefaultsOptOut | false;
}
```

- Role: one-shot single agent. It builds an ephemeral `OmegaApp` whose only agent is the one given.
- `agentLike`: `agent({...})` result or raw `DefineAgentOptions` (`name`, `instructions`, `model`, `tools`, `memory`, ...).
- `input`: string, content parts, or a full `RunInput` (`{ input, sessionId, history, ... }`).
- `options` accepts everything `createOmega` accepts except `agents` and `defaultAgent`: `providers`, `tools`,
  `maxTurns`, `approveTool`, `spendBudget`, `memory`, `trace`, ...
- Returns `RunOutput`: `content` (final answer), `messages`, `toolResults` (every call, failures included),
  `usage`, `handoff`, `traceId`, and optional `stopReason` (`"turn_limit" | "model_call_limit" | "middleware_end" | "deadline"`).
- The agent's `model` must equal a provider's `id`, or be a `vendor:model` string such as `"openai:gpt-4o-mini"`.
  With such a string and no `providers`, the provider is inferred by `createProviderFromModel` (key from the vendor env var).
- Throws: unknown vendor or invalid spec; `Model provider <id> failed: <status> <body>`; `OmegaSpendBudgetExceededError`;
  abort via `run.signal`.
- README example:

```js
runAgent({ name: "Weather helper", instructions: "...", model: model.id, tools: [getWeather] }, question, { providers: [model] });
```

Other entry points: `createOmega(options?: OmegaAppOptions): OmegaApp`, `agent(...)`.

## runSocietyTree (`omega-core/dist/society-tree.d.ts:699`)

```ts
export declare function runSocietyTree(
  rootCharter: Charter,
  candidates: readonly SocietyCandidate[],
  policy?: { readonly quorum?: number; readonly tenantId?: string; readonly societyId?: string },
  options?: RunSocietyTreeOptions
): Promise<SocietyTreeResult>;

export interface Charter {
  readonly goal: string;
  readonly successCriteria: readonly string[];
  readonly budget: { readonly steps: number; readonly tokens?: number; readonly depthRemaining: number };
  readonly authorityScope: readonly string[];
  readonly parentEscalation?: AgentReference;
}

export interface SocietyCandidate {        // society-emergence.d.ts
  readonly id: string; readonly name: string; readonly capabilities: string; readonly metadata?: JsonObject;
}
export interface SocietyRole { readonly name: string; readonly description: string; readonly required?: boolean }
```

- Role: runs a hierarchical "society tree". The root charter states the goal. Candidates bid for roles.
  Sub-societies may be seeded or grown, depth limited by `budget.depthRemaining` (0 = leaf).
- `RunSocietyTreeOptions` (all optional): `runId`, `spanOfControl` (default 5), `maxFlatRoleSlots`, `maxDepth` (default 8),
  `maxWallClockMs` (default 60 s, 30 min with a `workerProvider`/`workerExecutor`), `signal`, `clock`, `nowIso`, `idGen`,
  `getWorkBlockReason`, `onNodeDiagnostic`, `runtimeOptions?: SocietyRuntimeOptions` (providers/roles/guards, e.g.
  `workerProvider`, `decompositionProvider`, `termination`, `workDirectory`, `memberWorkDirectories`), `nodeWorkDirectory`,
  and awaited lifecycle hooks `beforeNode`, `afterNode`, `beforeMemberTask`, `afterMemberTask`. If a hook throws, the tree run rejects.
  The options also cover the mesh and event sinks.
- `SocietyTreeResult` includes: `protocol`, `runId`, `events: readonly SocietyTreeStreamEvent[]`, `rootNode`,
  `rootResult: NodeResult` (`mergedArtifact`, `runResult`, `subResults`, `usage`), `trace`, `metrics` (e.g. `totalNodes`), `terminationDiagnostics`.
- The d.ts example calls `runSocietyTree(charter, candidates, { societyId }, { initialSubSocietyCharters, runtimeOptions: { decompositionProvider: planner, workerProvider: model } })`.
- Keyless example: recipe 49 `examples/cookbook/49-society-tree-and-elastic-workers` (named in the d.ts; not in the package).
  Mocks exported: `createMockDecompositionProvider`, `createRecordedWorkerProvider`.
- Not found in package: how `runSocietyTree` checkpoints or resumes on its own. The `beforeNode`/`afterNode` hooks are described
  as "load-bearing" persistence boundaries, so an adapter can journal nodes there.

## tool() (`framework.d.ts:1887`)

```ts
export declare function tool<TInput, TOutput extends JsonValue>(definition: Omit<ToolDefinition<JsonObject, TOutput>, "execute" | "inputSchema"> & {
    readonly inputSchema?: JsonObject;
    readonly schema: OmegaStandardSchemaV1<unknown, TInput>;      // Standard Schema (e.g. zod); input inferred from it
    execute(input: NoInfer<TInput>, context: ToolExecutionContext): Promise<TOutput> | TOutput;
}): ToolDefinition<JsonObject, TOutput>;
export declare function tool<TInput extends JsonObject, TOutput extends JsonValue>(definition: OmegaToolDefinitionInput<TInput, TOutput>): ToolDefinition<TInput, TOutput>;
```

`ToolDefinition` (`types.d.ts:1861`): `name`, `description`, `inputSchema: JsonObject`, `annotations?: ToolAnnotations`,
`mutating?: boolean`, `deferLoading?`, `returnsCommand?`, `format?`, `projectResultForModel?`, `describeInputError?`,
`isAvailable?`, and `execute(input, context): Promise<TOutput> | TOutput`.

- `inputSchema` shorthand: `"string"`, a one-item array for a list, or an object map such as `{ city: "string" }`
  (every key required, no extra properties). A map with JSON Schema keywords is read as a finished schema.
  Leaving it out gives a tool with no arguments.
- Arguments are validated before `execute` (unless the app sets `validateToolInput: false`).
  An invalid call or a thrown error goes back to the model as a failed tool result and does not fail the run.
- Security: `execute` runs in-process with no sandbox. A tool without `annotations` never asks for approval.
  Mark risky tools with `annotations.destructive: true`, a `risk` at or above `approvalRiskThreshold` (default `"high"`),
  or `annotations.approval: { mode: "always" }`. Such calls go to the app's `approveTool`, and are refused if there is none.

```ts
const getWeather = tool({
  name: "get_weather",
  description: "Today's forecast for a city.",
  inputSchema: { city: "string" },
  execute: ({ city }) => ({ city, forecast: "sunny" })
});
```

## Durable workflows, leases, checkpoints

Two layers exist in omega-core. The package has no single "save and resume everything" switch.

### A. Durable task epochs (`durable-task.d.ts`, `durable-task-journal-store.d.ts`, `durable-task-claim.d.ts`)

```ts
export declare function runOmegaDurableTaskEpoch(input: RunOmegaDurableTaskEpochInput): Promise<OmegaDurableTaskEpochReceipt>;
export declare function replayOmegaDurableTaskEpoch(input: ReplayOmegaDurableTaskEpochInput): Promise<OmegaDurableTaskEpochReceipt>;
export declare function planOmegaDurableTaskRecovery(input: PlanOmegaDurableTaskRecoveryInput): Promise<OmegaDurableTaskRecoveryPlan>;
export declare function applyOmegaDurableTaskRecoveryPlan(input: ApplyOmegaDurableTaskRecoveryPlanInput): Promise<OmegaDurableTaskRecoveryExecution>;
export declare function claimOmegaDurableTaskStep(input: ClaimOmegaDurableTaskStepInput): Promise<OmegaDurableTaskStepClaimResult>;

export interface RunOmegaDurableTaskEpochInput extends OmegaDurableTaskEpochTenancyInput {
  readonly taskId: string; readonly epochId: string;
  readonly steps: readonly OmegaDurableTaskStepDefinition[];
  readonly journal: OmegaDurableTaskJournalStore;
  readonly at?: string; readonly metadata?: JsonObject;
  readonly claimLeaseMs?: number;                 // default OMEGA_DURABLE_TASK_DEFAULT_CLAIM_LEASE_MS = 600000
  readonly takeOverStepIds?: readonly string[];   // take over a step whose lease has expired
}
export interface OmegaDurableTaskStepDefinition {
  readonly stepId: string; readonly stepKind: "compute" | "activity" | "memory_write";
  readonly input?: JsonValue; readonly idempotencyKey?: string;
  readonly handler?: OmegaDurableTaskStepHandler; readonly memoryWrite?: OmegaDurableTaskMemoryWriteStepSpec; readonly metadata?: JsonObject;
}
// handler: (ctx: { taskId, epochId, stepId, stepKind, sequence, idempotencyKey, journal, input?, priorResults, at }) => { result: JsonValue, rollbackRefs?, metadata? }

export interface OmegaDurableTaskJournalStore {
  save(input): Promise<OmegaDurableTaskJournalRecord>;
  get(idempotencyKey: string): Promise<OmegaDurableTaskJournalRecord | undefined>;
  list(filter?): Promise<OmegaDurableTaskJournalRecord[]>;
  prune?(filter?): Promise<number>;
}
```

- Journal stores: `InMemoryOmegaDurableTaskJournalStore`, `FileOmegaDurableTaskJournalStore(filePath)` (append file, survives a kill),
  `SqliteOmegaDurableTaskJournalStore` (`sqlite.d.ts:267`). Record status: `"started" | "succeeded" | "failed" | "compensated"`.
- How it saves and resumes (from the d.ts comments): steps run in order, each journaled by idempotency key, stopping at the first failed step.
  Re-running the same `taskId`/`epochId` replays `activity` and `memory_write` steps that already succeeded without re-running them.
  `compute` steps always re-run and must return the same result (a different result is a "transition conflict" error).
- Leases: each step is claimed in the journal with `claimLeaseMs`. A step left `started` by a killed process is not silently re-run.
  `replayOmegaDurableTaskEpoch` reports it as failed ("started but has no terminal journal record (interrupted)").
  After the lease expires, the step can be taken over via `takeOverStepIds`.
  `planOmegaDurableTaskRecovery` decides `"start" | "resume" | "restart" | "needs_compensation" | "needs_review" | "terminal"`
  (default stale threshold `OMEGA_DURABLE_TASK_RECOVERY_DEFAULT_STALE_AFTER_MS = 300000`).
- Compensation: `compensateOmegaDurableTaskEpoch` input type exists (`CompensateOmegaDurableTaskEpochInput`); `OmegaDurableTaskCompensator` rolls back a step.
- Schedules: `planOmegaDurableTaskSchedule`, `runDueOmegaDurableTaskSchedules`, cadence `"manual" | "interval" | "hourly" | "daily" | "weekly" | "release"`.

### B. Durable agent runs (`runs.d.ts`, `runs-lease-fencing.d.ts`)

```ts
class DurableRunController {
  constructor(options: { runtime: OmegaRuntime; store?: DurableRunStore; trace?: TraceSink; leaseStore?: DurableRunLeaseStore;
    leaseTtlMs?: number; heartbeatIntervalMs?: number; maxRunDurationMs?: number; retry?: DurableRunRetryOptions });
  submit(agent: AgentSpec, input: RunInput, options?): Promise<DurableRunRecord>;   // queue
  start(agent, input, options?): Promise<DurableRunRecord>;                         // submit + dispatch
  dispatch(id, options?) / dispatchNext(options?) / claim(id) / claimNext();
  pause(id, reason?, metadata?, options?) / waitForInput(id, reason?) / resume(id, options?: { input?: RunInput; metadata? });
  complete(id, output, options?) / fail(id, error, options?);
}
type DurableRunStatus = "queued" | "running" | "paused" | "waiting_for_input" | "succeeded" | "failed" | "cancelled";
class DurableRunWorker { constructor(options: DurableRunWorkerOptions); run(): Promise<DurableRunWorkerResult> }  // recoverStaleAfterMs option
interface DurableRunLease { runId; host; fenceToken; expiresAt; acquiredAt }
interface DurableRunLeaseStore { writeLease; readLease; releaseLease; withLease(runId, fenceToken, action, update?) }
```

- Stores: `InMemoryDurableRunStore`, `FileDurableRunStore`, `SqliteDurableRunStore`. A `DurableRunRecord` holds `agent`, `input`,
  `status` history as `checkpoints: DurableRunCheckpoint[]` (`{ id, status, reason, createdAt, metadata? }`), `output`, `error`.
- Lease store: only `InMemoryDurableRunLeaseStore` is exported (in-process). A cross-process lease store is not found in package.
- Resume after kill: the running claim is heartbeated. A stale `running` run is put back to `queued` by `recoverStale(...)`
  (`DurableRunRecoverStore`, used by `DurableRunWorker` with `recoverStaleAfterMs` of 30 ms or more).
  A recovered run records `recoveredBoundary` metadata. Tool turns are committed, and the d.ts says pause/recover act at committed tool turns.
- Retry: `DurableRunRetryOptions`, `Retryable`, `NonRetryable`. An epoch run inside a controller call honours `pause()` before each step.
- Per-run `journal` option in `RunAgentOptions.run` (`OmegaAppRunOptions.journal`) is a tool-call journal for one task. The exact record format is not documented here.
- The README says `createHierarchicalSwarm` is "not a durable checkpoint/resume mechanism".
- SDK: `defineHarness(config).start()` boots a durable, governed runtime. The SDK README says its `rootDir` keeps the memory
  event log (`memory/events.jsonl`) and promotion ledger across restarts. Types `HarnessConfig`, `HarnessHandle`.

## Memory stores

- Agent switch: `DefineAgentOptions.memory?: MemoryPolicy | OmegaMemoryPreset | boolean` (`framework.d.ts:243`).
  `MemoryPolicy` (`omega-memory/dist/types.d.ts`) has `enabled`, `scopes` (e.g. `"session"`, `"user"`, `"agent"`), `contextBudget`, `budgetFirstRecall`, `workingMemory`, `writeScope`.
  The store goes into the runtime options: `OmegaRuntimeOptions.memory?: MemoryStore` (`runtime.d.ts:626`), which `OmegaAppOptions` inherits.
- `MemoryStore` interface (`omega-memory/dist/stores/memory.d.ts:69`): `put(record: Omit<MemoryRecord, "id"|"createdAt"|"updatedAt">)`,
  `search(query: MemoryQuery, selection?)`, `list(scope?, options?)`, `delete(id, opts?)`.
- Classes: `InMemoryMemoryStore`, `FileMemoryStore(filePath, options?)` (omega-memory); `SqliteMemoryStore.open(databasePath, options?)` (core `sqlite.d.ts`);
  `AzureAISearchMemoryStore`, `ChromaMemoryStore`, `ElasticMemoryStore`, `FaissMemoryStore`, `CassandraMemoryStore`,
  `FalkorDbMemoryStore`, `DatabricksVectorSearchMemoryStore`.
- Wrappers: `createTenantScopedMemoryStore(store, identity, options?)`, `createProvenanceStampingMemoryStore`, `createExplainableMemoryStore`.
- Threads: `InMemoryThreadStore`, `FileThreadStore` (`ThreadStore`, option `OmegaAppOptions.threadStore`).
- Embedders: `createOpenAIEmbedder`, `createOllamaEmbedder` (`OLLAMA_EMBEDDING_DEFAULT_MODEL`), Cohere, Gemini, HuggingFace, Cloudflare.

## Model configuration

- `createProviderFromModel(modelSpec: string, options?: CreateProviderFromModelOptions): ModelProvider` (`models.d.ts:1815`).
  Spec is `vendor:model`, e.g. `openai:gpt-4o-mini`, `anthropic:claude-sonnet-4-6`, `groq:openai/gpt-oss-120b`, `ollama:<model>`.
  The key is read from the vendor env var. The provider id is the full spec. A bare model means OpenAI when called directly,
  but `runAgent` with a bare model and no `providers` fails.
- Hand-routed vendors are `anthropic:`/`claude:` and a `MODEL_VENDOR_ROUTES` table. The rest resolve from a models.dev catalog (`modelsDevPrefixRoutes`).
  `azure:` and `bedrock:` are named. Kinds are `"openai-responses" | "openai-compatible"` (`handRoutedModelVendorRoute`).
  The complete vendor list is not printed in the d.ts. It is not found in package as a static list.
- Explicit providers: `echoModel(id?)` (no network), `chatCompletionsModel(options)`, `gatewayModel(options?)`
  (reads `OMEGA_MODEL_PROVIDER_ID`, `OMEGA_MODEL`, `OMEGA_MODEL_BASE_URL`, `OMEGA_MODEL_API_KEY`), `structuredResponsesModel(options)`,
  `createOllamaChatProvider(options)`, `AnthropicMessagesProvider`, `AzureOpenAIProvider`, `createOpenAIAdaptiveProvider`.
- OpenAI-compatible endpoint / Ollama: yes, two ways.
  1. `chatCompletionsModel` (`framework.d.ts:1193`): `OmegaChatCompletionsModelOptions` has `id?`, `baseUrl?`, `retry?`, plus
     `ChatCompletionsCompatibleOptions` fields (`apiKey`, `model`, ...). Requests go to `<baseUrl>/chat/completions`.
     The doc says "Always set it". So `baseUrl: "http://localhost:11434/v1"` fits the documented URL shape.
     I did not run it against a live Ollama server. Whether `apiKey` can be omitted is not confirmed. Setting a dummy value is the safe assumption.
  2. Native Ollama: `createOllamaChatProvider({ model, id?, baseUrl?, apiKey?, numCtx?, options?, keepAlive?, think?, format?, nativeStructuredOutput?, billing?, retry?, timeoutMs?, totalTimeoutMs?, fetch? })`.
     `OLLAMA_DEFAULT_BASE_URL = "http://localhost:11434"`. The base URL is the server root, **without `/v1`**; requests go to `<baseUrl>/api/chat`.
     `id` defaults to `ollama/<model>`. A local server needs no key and its billing defaults to `"free"`. Also reachable as `model: "ollama:<model>"` through `createProviderFromModel`.
- Gateway: `gateway-client.d.ts` `baseUrl` must be `https://`, or `http://` on loopback only (applies to that gateway client).
- Agent `model` must equal the provider `id` when you pass `providers: [provider]`.
