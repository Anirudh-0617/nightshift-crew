import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { buildProvider, loadConfig } from "../src/cli.js";

let dir: string;
const conf = {
  sonar: { host: "https://sonarcloud.io", organization: "o", projectKey: "p" },
  githubRepo: "me/fork",
  repoDir: "r",
  stateDir: "s",
  model: "ollama:qwen3:8b",
};
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cli-"));
  writeFileSync(join(dir, "nightshift.config.json"), JSON.stringify(conf));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("missing token gives a clear error", () => {
  expect(() => loadConfig(dir, {})).toThrow("SONAR_TOKEN is not set");
});

test("token never appears in errors", () => {
  writeFileSync(join(dir, "nightshift.config.json"), "{ nope");
  let msg = "";
  try {
    loadConfig(dir, { SONAR_TOKEN: "supersecret" });
  } catch (e) {
    msg = (e as Error).message;
  }
  expect(msg).toContain("Cannot read nightshift.config.json");
  expect(msg).not.toContain("supersecret");
});

test("loads config, token and epoch", () => {
  const c = loadConfig(dir, { SONAR_TOKEN: "t" }, ["--epoch", "2030-01-02"]);
  expect(c.token).toBe("t");
  expect(c.epochId).toBe("2030-01-02");
  expect(c.file.repoDir).toBe("r");
  expect(loadConfig(dir, { SONAR_TOKEN: "t" }).epochId).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test("ollama model spec builds an Ollama provider", () => {
  const { provider, modelId } = buildProvider("ollama:qwen3:8b");
  expect(modelId).toBe(provider.id);
  expect(provider.id).toContain("qwen3:8b");
  expect(() => buildProvider("ollama:")).toThrow("missing model name");
});

test("other specs go through createProviderFromModel", () => {
  const { provider, modelId } = buildProvider("openai:gpt-4o-mini");
  expect(modelId).toBe(provider.id);
});

test("missing or malformed githubRepo is a clear config error", () => {
  const { githubRepo: _g, ...rest } = conf;
  writeFileSync(join(dir, "nightshift.config.json"), JSON.stringify(rest));
  expect(() => loadConfig(dir, { SONAR_TOKEN: "t" })).toThrow('missing "githubRepo"');
  writeFileSync(join(dir, "nightshift.config.json"), JSON.stringify({ ...conf, githubRepo: "nope" }));
  expect(() => loadConfig(dir, { SONAR_TOKEN: "t" })).toThrow("owner/name");
});
