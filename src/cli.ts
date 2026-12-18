#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createOllamaChatProvider, createProviderFromModel, type ModelProvider } from "@future-agi/omega-core";
import { runCrew, type CrewConfig } from "./crew.js";
import { nextOccurrence, parseDuration, runWatch } from "./watch.js";

export type FileConfig = {
  sonar: { host: string; organization: string; projectKey: string };
  repoDir: string;
  githubRepo: string;
  baseBranch?: string;
  allowNonFork?: boolean;
  stateDir: string;
  maxPrs?: number;
  model: string;
};

export function buildProvider(spec: string): { provider: ModelProvider; modelId: string } {
  if (spec.startsWith("ollama:")) {
    const name = spec.slice("ollama:".length);
    if (!name) throw new Error(`Invalid model spec "${spec}": missing model name`);
    const provider = createOllamaChatProvider({ model: name, think: false });
    return { provider, modelId: provider.id };
  }
  const provider = createProviderFromModel(spec);
  return { provider, modelId: provider.id };
}

export function today(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function loadConfig(
  cwd: string,
  env: Record<string, string | undefined>,
  argv: string[] = [],
): { file: FileConfig; token: string; epochId: string } {
  const token = env.SONAR_TOKEN;
  if (!token) throw new Error("SONAR_TOKEN is not set. Export your SonarQube Cloud token in SONAR_TOKEN.");
  let file: FileConfig;
  try {
    file = JSON.parse(readFileSync(join(cwd, "nightshift.config.json"), "utf8")) as FileConfig;
  } catch (e) {
    throw new Error(`Cannot read nightshift.config.json in ${cwd}: ${e instanceof Error ? e.message : String(e)}`);
  }
  for (const [k, v] of [
    ["sonar.host", file.sonar?.host],
    ["sonar.organization", file.sonar?.organization],
    ["sonar.projectKey", file.sonar?.projectKey],
    ["githubRepo", file.githubRepo],
    ["repoDir", file.repoDir],
    ["stateDir", file.stateDir],
    ["model", file.model],
  ] as const) {
    if (!v) throw new Error(`nightshift.config.json is missing "${k}"`);
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(file.githubRepo)) {
    throw new Error(`nightshift.config.json: "githubRepo" must look like "owner/name"`);
  }
  const i = argv.indexOf("--epoch");
  const epochId = i >= 0 && argv[i + 1] ? argv[i + 1] : today();
  return { file, token, epochId };
}

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

export async function main(argv: string[], env = process.env, cwd = process.cwd()): Promise<number> {
  const cmd = argv[0];
  if (cmd !== "run" && cmd !== "watch") {
    console.error("Usage: nightshift run [--epoch YYYY-MM-DD]\n       nightshift watch --until HH:MM [--interval 30m]");
    return 1;
  }
  try {
    const rest = argv.slice(1);
    const { file, token, epochId } = loadConfig(cwd, env, rest);
    // Child Tirion runs inherit process.env; the hosted SonarQube MCP server reads SONARQUBE_TOKEN.
    if (!process.env.SONARQUBE_TOKEN && env.SONAR_TOKEN) process.env.SONARQUBE_TOKEN = env.SONAR_TOKEN;
    const { provider, modelId } = buildProvider(file.model);
    const cfg: CrewConfig = {
      sonar: { ...file.sonar, token },
      repoDir: resolve(cwd, file.repoDir),
      githubRepo: file.githubRepo,
      ...(file.baseBranch ? { baseBranch: file.baseBranch } : {}),
      ...(file.allowNonFork ? { allowNonFork: true } : {}),
      stateDir: resolve(cwd, file.stateDir),
      epochId,
      ...(file.maxPrs !== undefined ? { maxPrs: file.maxPrs } : {}),
      provider,
      modelId,
    };
    if (cmd === "run") {
      const result = await runCrew(cfg);
      console.log(`Morning report: ${result.reportPath}`);
      return 0;
    }
    const until = flag(rest, "--until");
    if (!until) throw new Error("watch needs --until HH:MM");
    const intervalMs = parseDuration(flag(rest, "--interval") ?? "30m");
    const result = await runWatch(cfg, { until: nextOccurrence(until, new Date()), intervalMs });
    console.log(`Morning report after ${result.cycles} cycles: ${result.reportPath}`);
    return 0;
  } catch (e) {
    console.error(`nightshift: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(realpathSync(entry)).href) {
  process.exitCode = await main(process.argv.slice(2));
}
