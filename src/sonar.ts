export type SonarConfig = {
  host: string;
  token: string;
  organization: string;
  projectKey: string;
  fetch?: typeof fetch;
};

export type SonarIssue = {
  key: string;
  rule: string;
  severity: string;
  type: string;
  component: string;
  line?: number;
  message: string;
};

export function trimTrailingSlashes(s: string): string {
  let end = s.length;
  while (end > 0 && s[end - 1] === "/") end--;
  return s.slice(0, end);
}

async function get(
  cfg: SonarConfig,
  path: string,
  params: Record<string, string>,
): Promise<unknown> {
  const f = cfg.fetch ?? fetch;
  const host = trimTrailingSlashes(cfg.host);
  const url = `${host}${path}?${new URLSearchParams(params).toString()}`;
  const res = await f(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  if (!res.ok) {
    let body = "";
    try {
      body = await res.text();
    } catch {
      body = "";
    }
    if (cfg.token) body = body.split(cfg.token).join("***");
    body = body.slice(0, 200);
    throw new Error(`SonarQube request failed: HTTP ${res.status} ${path}: ${body}`);
  }
  return res.json();
}

export async function searchIssues(
  cfg: SonarConfig,
  opts: { pageSize?: number; maxIssues?: number } = {},
): Promise<SonarIssue[]> {
  const pageSize = opts.pageSize ?? 100;
  const maxIssues = opts.maxIssues ?? 500;
  const out: SonarIssue[] = [];
  let page = 1;
  while (out.length < maxIssues) {
    const data = (await get(cfg, "/api/issues/search", {
      organization: cfg.organization,
      componentKeys: cfg.projectKey,
      resolved: "false",
      ps: String(pageSize),
      p: String(page),
    })) as { issues?: SonarIssue[]; paging?: { total?: number } };
    const issues = data.issues ?? [];
    for (const i of issues) {
      if (out.length >= maxIssues) break;
      const issue: SonarIssue = {
        key: i.key,
        rule: i.rule,
        severity: i.severity,
        type: i.type,
        component: i.component,
        message: i.message,
      };
      if (i.line !== undefined) issue.line = i.line;
      out.push(issue);
    }
    const total = data.paging?.total ?? 0;
    if (issues.length === 0 || page * pageSize >= total) break;
    page++;
  }
  return out;
}

export async function getQualityGate(
  cfg: SonarConfig,
  target: { branch?: string; pullRequest?: number },
): Promise<"OK" | "ERROR" | "NONE" | "WARN"> {
  const params: Record<string, string> = { projectKey: cfg.projectKey };
  if (target.pullRequest !== undefined) params.pullRequest = String(target.pullRequest);
  else if (target.branch !== undefined) params.branch = target.branch;
  const data = (await get(cfg, "/api/qualitygates/project_status", params)) as {
    projectStatus?: { status?: "OK" | "ERROR" | "NONE" | "WARN" };
  };
  const status = data?.projectStatus?.status;
  if (!status) {
    throw new Error("SonarQube response missing projectStatus.status: /api/qualitygates/project_status");
  }
  return status;
}
