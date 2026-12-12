import { readFile, writeFile } from "node:fs/promises";
import { issuePassport, markdownReport, verifyPassport } from "./services/engine.js";
import { createApp } from "./routers/server.js";
import type { Action, Plan } from "./services/types.js";

function flags(args: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith("--")) {
      const key = args[i].slice(2);
      if (!args[i + 1] || args[i + 1].startsWith("--")) out[key] = "true";
      else out[key] = args[++i];
    }
  }
  return out;
}

const help = `HandoffPassport — bind human approval to exact agent execution scope

  handoffpassport issue --plan plan.json [--out passport.json]
  handoffpassport verify --passport passport.json --actions actions.json [--format json|md]
  handoffpassport demo
  handoffpassport serve [--port 7410] [--host 0.0.0.0]
  handoffpassport rules
`;

async function main() {
  const [command = "help", ...args] = process.argv.slice(2);
  const f = flags(args);
  if (command === "help" || command === "--help") return console.log(help);
  if (command === "issue") {
    if (!f.plan) throw new Error("--plan is required");
    const plan = JSON.parse(await readFile(f.plan, "utf8")) as Plan;
    const passport = issuePassport(plan);
    const output = JSON.stringify(passport, null, 2) + "\n";
    if (f.out) await writeFile(f.out, output); else process.stdout.write(output);
    return;
  }
  if (command === "verify") {
    if (!f.passport || !f.actions) throw new Error("--passport and --actions are required");
    const passport = JSON.parse(await readFile(f.passport, "utf8"));
    const actions = JSON.parse(await readFile(f.actions, "utf8")) as Action[];
    const report = verifyPassport(passport, actions);
    process.stdout.write(f.format === "md" ? markdownReport(report) : JSON.stringify(report, null, 2) + "\n");
    if (report.verdict === "fail") process.exitCode = 1;
    return;
  }
  if (command === "demo") {
    const plan: Plan = { title: "Update dependency and run tests", expiresAt: new Date(Date.now() + 3600000).toISOString(), maxActions: 3, allow: { commands: ["npm test *", "git diff *"], files: ["package.json", "package-lock.json"], domains: ["registry.npmjs.org"] } };
    const passport = issuePassport(plan);
    const actions: Action[] = [{ id: "a1", type: "command", target: "npm test -- --runInBand" }, { id: "a2", type: "file", target: "package.json" }, { id: "a3", type: "file", target: ".env" }];
    console.log(JSON.stringify({ passport, report: verifyPassport(passport, actions) }, null, 2));
    return;
  }
  if (command === "rules") {
    console.log("H101 seal mismatch | H102 invalid expiry | H103 malformed action | H104 replay | H105 expired approval\nS101 shell composition | S102 command outside scope\nF101 file outside scope | N101 invalid URL | N102 mutating network method | N103 domain outside scope\nT101 invalid timestamp | T102 action after expiry | B101 action budget | B102 empty trace");
    return;
  }
  if (command === "serve") {
    const port = Number(f.port || process.env.PORT || 7410);
    const host = f.host || process.env.HOST || "127.0.0.1";
    createApp().listen(port, host, () => console.log(`HandoffPassport listening on http://${host}:${port}`));
    return;
  }
  throw new Error(`unknown command: ${command}`);
}

main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
