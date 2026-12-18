#!/usr/bin/env node
// Fake gh. State in the JSON file at FAKE_GH_STATE: { prs: [{number,url,head,state}], calls: [argv] }
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const file = process.env.FAKE_GH_STATE;
const st = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { prs: [], calls: [] };
const a = process.argv.slice(2);
st.calls.push(a);
const opt = (n) => a[a.indexOf(n) + 1];
const save = () => writeFileSync(file, JSON.stringify(st));

if (a[0] === "repo" && a[1] === "view") {
  console.log(process.env.FAKE_GH_IS_FORK ?? "true");
} else if (a[0] === "pr" && a[1] === "list" && a.includes("--search")) {
  const extra = (process.env.FAKE_GH_OPEN_BRANCHES ?? "").split(",").filter(Boolean);
  const names = [...st.prs.filter((p) => p.state === "open").map((p) => p.head), ...extra];
  console.log(JSON.stringify(names.map((headRefName) => ({ headRefName }))));
} else if (a[0] === "pr" && a[1] === "list") {
  const head = opt("--head");
  console.log(
    JSON.stringify(
      st.prs.filter((p) => p.head === head && p.state === "open").map((p) => ({ number: p.number, url: p.url })),
    ),
  );
} else if (a[0] === "pr" && a[1] === "create") {
  const failN = Number(process.env.FAKE_GH_FAIL_CREATE ?? 0);
  if ((st.createFailures ?? 0) < failN) {
    st.createFailures = (st.createFailures ?? 0) + 1;
    save();
    console.error("network hiccup");
    process.exit(1);
  }
  const n = st.prs.length + 1;
  st.prs.push({ number: n, url: `https://example.test/pr/${n}`, head: opt("--head"), state: "open" });
  console.log(`https://example.test/pr/${n}`);
} else if (a[0] === "pr" && a[1] === "view") {
  const p = st.prs.find((x) => x.head === a[2]);
  console.log(JSON.stringify({ number: p.number, url: p.url }));
} else if (a[0] === "pr" && a[1] === "close") {
  const p = st.prs.find((x) => x.number === Number(a[2]));
  p.state = "closed";
} else {
  console.error("unknown gh command");
  save();
  process.exit(1);
}
save();
