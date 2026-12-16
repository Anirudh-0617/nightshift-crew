import { describe, expect, test } from "vitest";
import { getQualityGate, searchIssues, trimTrailingSlashes, type SonarConfig } from "../src/sonar.js";

type Call = { url: URL; headers: Record<string, string> };

function fakeFetch(handler: (url: URL) => { status?: number; body: unknown }) {
  const calls: Call[] = [];
  const f = (async (input: unknown, init?: { headers?: Record<string, string> }) => {
    const url = new URL(String(input));
    calls.push({ url, headers: init?.headers ?? {} });
    const r = handler(url);
    const status = r.status ?? 200;
    const text = typeof r.body === "string" ? r.body : JSON.stringify(r.body);
    return new Response(text, { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const TOKEN = "secret-token-123";
const base = (f: typeof fetch): SonarConfig => ({
  host: "https://sonarcloud.io",
  token: TOKEN,
  organization: "org",
  projectKey: "proj",
  fetch: f,
});

const raw = (n: number) => ({
  key: `K${n}`,
  rule: "r",
  severity: "MAJOR",
  type: "BUG",
  component: "proj:a.ts",
  line: n,
  message: `m${n}`,
  extra: "x",
});

describe("searchIssues", () => {
  test("sends Bearer header and query params", async () => {
    const { f, calls } = fakeFetch(() => ({ body: { issues: [], paging: { total: 0 } } }));
    await searchIssues(base(f));
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].url.pathname).toBe("/api/issues/search");
    const q = calls[0].url.searchParams;
    expect(q.get("organization")).toBe("org");
    expect(q.get("componentKeys")).toBe("proj");
    expect(q.get("resolved")).toBe("false");
    expect(q.get("ps")).toBe("100");
    expect(q.get("p")).toBe("1");
  });

  test("follows pagination across 2 pages and stops at total", async () => {
    const { f, calls } = fakeFetch((url) => {
      const p = Number(url.searchParams.get("p"));
      return {
        body: { issues: p === 1 ? [raw(1), raw(2)] : [raw(3)], paging: { total: 3 } },
      };
    });
    const res = await searchIssues(base(f), { pageSize: 2 });
    expect(res.map((i) => i.key)).toEqual(["K1", "K2", "K3"]);
    expect(calls).toHaveLength(2);
  });

  test("stops at maxIssues", async () => {
    const { f, calls } = fakeFetch(() => ({
      body: { issues: [raw(1), raw(2), raw(3)], paging: { total: 100 } },
    }));
    const res = await searchIssues(base(f), { pageSize: 3, maxIssues: 4 });
    expect(res).toHaveLength(4);
    expect(calls).toHaveLength(2);
  });

  test("maps fields and leaves out extras", async () => {
    const { f } = fakeFetch(() => ({ body: { issues: [raw(7)], paging: { total: 1 } } }));
    const [i] = await searchIssues(base(f));
    expect(i).toEqual({
      key: "K7",
      rule: "r",
      severity: "MAJOR",
      type: "BUG",
      component: "proj:a.ts",
      line: 7,
      message: "m7",
    });
    expect("extra" in i).toBe(false);
  });

  test("throws on 401 with status, path, and no token", async () => {
    const { f } = fakeFetch(() => ({ status: 401, body: `bad token ${TOKEN}` }));
    const err = await searchIssues(base(f)).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const msg = (err as Error).message;
    expect(msg).toContain("401");
    expect(msg).toContain("/api/issues/search");
    expect(msg).not.toContain(TOKEN);
  });
});

test("trimTrailingSlashes", () => {
  expect(trimTrailingSlashes("https://a.b///")).toBe("https://a.b");
  expect(trimTrailingSlashes("https://a.b")).toBe("https://a.b");
  expect(trimTrailingSlashes("///")).toBe("");
  expect(trimTrailingSlashes("")).toBe("");
});

describe("getQualityGate", () => {
  test("passes pullRequest and returns status", async () => {
    const { f, calls } = fakeFetch(() => ({ body: { projectStatus: { status: "ERROR" } } }));
    const s = await getQualityGate(base(f), { pullRequest: 42 });
    expect(s).toBe("ERROR");
    expect(calls[0].url.pathname).toBe("/api/qualitygates/project_status");
    expect(calls[0].url.searchParams.get("projectKey")).toBe("proj");
    expect(calls[0].url.searchParams.get("pullRequest")).toBe("42");
    expect(calls[0].url.searchParams.has("branch")).toBe(false);
  });

  test("throws a clear error when projectStatus.status is missing", async () => {
    const { f } = fakeFetch(() => ({ body: {} }));
    await expect(getQualityGate(base(f), { pullRequest: 1 })).rejects.toThrow(
      "/api/qualitygates/project_status",
    );
  });
});
