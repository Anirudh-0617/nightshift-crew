import { createOllamaChatProvider } from "@future-agi/omega-core";
import { expect, test } from "vitest";
import { writeSpecWithAgent } from "../src/crew.js";

test.skipIf(process.env.OLLAMA !== "1")(
  "spec-writer agent works on the real local model",
  async () => {
    const provider = createOllamaChatProvider({ model: "qwen3:8b", think: false });
    const spec = await writeSpecWithAgent(
      {
        key: "AX-1",
        rule: "typescript:S1854",
        severity: "MAJOR",
        type: "CODE_SMELL",
        component: "demo:src/a.ts",
        line: 12,
        message: "Remove this useless assignment to variable x",
      },
      provider,
      provider.id,
    );
    console.log(spec.slice(0, 600));
    expect(spec.length).toBeGreaterThan(0);
    expect(spec).toContain("src/a.ts");
    expect(spec.length).toBeLessThan(3000);
  },
  90_000,
);
