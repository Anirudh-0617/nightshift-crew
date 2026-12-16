/// <reference types="node" />
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

export function appendRunLog(path: string, event: Record<string, unknown>): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify({ ts: new Date().toISOString(), ...event }) + "\n");
}
