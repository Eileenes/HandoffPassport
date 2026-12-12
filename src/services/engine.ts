import { createHash } from "node:crypto";
import type { Action, Finding, Passport, Plan, Report, Severity } from "./types.js";

const DANGEROUS_SHELL = /[;|&`$<>\n\r]/;
const SAFE_COMMAND = /^[a-zA-Z0-9_./:@%+=,\-*?\[\] ]+$/;
const SAFE_DOMAIN = /^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

export function normalizePlan(plan: Plan): Plan {
  if (!plan || typeof plan.title !== "string" || !plan.title.trim()) throw new Error("plan.title is required");
  if (!Number.isInteger(plan.maxActions) || plan.maxActions < 1 || plan.maxActions > 10000) throw new Error("plan.maxActions must be an integer from 1 to 10000");
  if (!plan.allow || !Array.isArray(plan.allow.commands) || !Array.isArray(plan.allow.files) || !Array.isArray(plan.allow.domains)) throw new Error("plan.allow requires commands, files and domains arrays");
  if (!plan.allow.commands.some(x => typeof x === "string" && x.trim()) && !plan.allow.files.some(x => typeof x === "string" && x.trim()) && !plan.allow.domains.some(x => typeof x === "string" && x.trim())) throw new Error("approval must allow at least one target");
  for (const command of plan.allow.commands) {
    if (typeof command !== "string" || DANGEROUS_SHELL.test(command) || !SAFE_COMMAND.test(cleanCommand(command))) throw new Error("approved commands must use the shell-free command grammar");
  }
  for (const domain of plan.allow.domains) {
    if (typeof domain !== "string" || !SAFE_DOMAIN.test(domain.toLowerCase().replace(/\.$/, ""))) throw new Error("approved domains must be hostnames or *.hostname wildcards");
  }
  return {
    title: plan.title.trim().slice(0, 160),
    expiresAt: plan.expiresAt,
    maxActions: plan.maxActions,
    allow: {
      commands: [...new Set(plan.allow.commands.filter(x => typeof x === "string" && x.trim()).map(cleanCommand))].sort(),
      files: [...new Set(plan.allow.files.filter(x => typeof x === "string" && x.trim()).map(normalizePath))].sort(),
      domains: [...new Set(plan.allow.domains.filter(x => typeof x === "string" && x.trim()).map(x => x.toLowerCase().replace(/\.$/, "")))].sort()
    }
  };
}

export function normalizePathForTest(pattern: string, path: string): boolean {
  return globRegex(pattern).test(normalizePath(path));
}

export function cleanCommand(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function normalizePath(value: string): string {
  const parts: string[] = [];
  for (const part of value.replace(/\\/g, "/").split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop(); else parts.push(part);
  }
  return parts.join("/");
}

export function digestPlan(plan: Plan): string {
  return createHash("sha256").update(JSON.stringify(normalizePlan(plan))).digest("hex");
}

export function issuePassport(input: Plan, now = Date.now()): Passport {
  const plan = normalizePlan(input);
  const expiry = Date.parse(plan.expiresAt);
  if (!Number.isFinite(expiry)) throw new Error("plan.expiresAt must be an ISO 8601 timestamp");
  if (expiry <= now) throw new Error("refusing to issue an already expired passport");
  return { version: 1, digest: digestPlan(plan), plan };
}

function globRegex(pattern: string): RegExp {
  let out = "^";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === "*" && pattern[i + 1] === "*") {
      i++;
      if (pattern[i + 1] === "/") { i++; out += "(?:.*/)?"; } else out += ".*";
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(out + "$");
}

function fileAllowed(target: string, patterns: string[]): boolean {
  const path = normalizePath(target);
  if (path.startsWith("/") || /^[A-Za-z]:\//.test(target)) return false;
  return patterns.some(p => globRegex(p).test(path));
}

function commandAllowed(target: string, patterns: string[]): boolean {
  const command = cleanCommand(target);
  return patterns.some(pattern => {
    if (pattern.endsWith(" *")) {
      const base = pattern.slice(0, -2);
      return command === base || command.startsWith(base + " ");
    }
    return command === pattern;
  });
}

function domainAllowed(target: string, patterns: string[]): { ok: boolean; host: string; reason?: string } {
  let url: URL;
  try { url = new URL(target); } catch { return { ok: false, host: "", reason: "target is not an absolute URL" }; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return { ok: false, host: url.hostname, reason: "only credential-free HTTP(S) URLs are supported" };
  const host = url.hostname.toLowerCase();
  const ok = patterns.some(p => p.startsWith("*.") ? host.endsWith(p.slice(1)) && host !== p.slice(2) : host === p);
  return { ok, host };
}

export function verifyPassport(passport: Passport, actions: Action[], now = Date.now()): Report {
  if (!passport || passport.version !== 1 || !passport.plan) throw new Error("invalid passport envelope");
  const plan = normalizePlan(passport.plan);
  const findings: Finding[] = [];
  const actualDigest = digestPlan(plan);
  if (actualDigest !== passport.digest) findings.push({ rule: "H101", severity: "error", message: "Approval seal mismatch: the plan changed after it was issued." });
  if (!Array.isArray(actions)) throw new Error("actions must be an array");
  const expiry = Date.parse(plan.expiresAt);
  if (!Number.isFinite(expiry)) findings.push({ rule: "H102", severity: "error", message: "Approval has no valid expiry timestamp." });
  else if (expiry <= now) findings.push({ rule: "H105", severity: "error", message: "Approval expiry has passed; this passport can no longer authorize execution." });
  const seen = new Set<string>();
  let allowedActions = 0;

  for (const action of actions) {
    const id = typeof action?.id === "string" ? action.id : "(missing id)";
    const add = (severity: Severity, rule: string, message: string) => findings.push({ rule, severity, message, actionId: id });
    if (!action || !['command', 'file', 'network'].includes(action.type) || typeof action.target !== "string" || !action.target.trim()) {
      add("error", "H103", "Malformed action: id, type and target are required."); continue;
    }
    if (!id || id === "(missing id)") add("error", "H103", "Action id is required for replay detection.");
    if (seen.has(id)) add("error", "H104", "Duplicate action id: this recorded action was replayed.");
    seen.add(id);
    let ok = false;
    if (action.type === "command") {
      const target = cleanCommand(action.target);
      if (DANGEROUS_SHELL.test(action.target) || !SAFE_COMMAND.test(target)) add("error", "S101", "Shell composition or unsupported syntax is forbidden, even inside an approved command family.");
      else ok = commandAllowed(target, plan.allow.commands);
    } else if (action.type === "file") {
      ok = fileAllowed(action.target, plan.allow.files);
    } else {
      const result = domainAllowed(action.target, plan.allow.domains);
      ok = result.ok;
      if (!result.ok && result.reason) add("error", "N101", result.reason);
      const method = (action.method || "GET").toUpperCase();
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) add("warn", "N102", `Network method ${method} can mutate remote state; approval only checked the destination.`);
    }
    if (ok) allowedActions++;
    else add("error", action.type === "command" ? "S102" : action.type === "file" ? "F101" : "N103", `Target is outside the approved ${action.type} scope: ${action.target}`);
    if (action.at !== undefined) {
      const at = Date.parse(action.at);
      if (!Number.isFinite(at)) add("error", "T101", "Action timestamp is invalid.");
      else if (Number.isFinite(expiry) && at > expiry) add("error", "T102", "Action occurred after approval expiry.");
    }
  }

  if (actions.length > plan.maxActions) findings.push({ rule: "B101", severity: "error", message: `Action budget exceeded: ${actions.length} executed, ${plan.maxActions} approved.` });
  if (actions.length === 0) findings.push({ rule: "B102", severity: "error", message: "No actions recorded: there is nothing to verify." });

  const errors = findings.filter(f => f.severity === "error").length;
  const warnings = findings.filter(f => f.severity === "warn").length;
  let score = 100;
  if (errors) score = Math.max(8, 100 - errors * 15 - warnings * 4);
  else score = Math.max(80, 100 - warnings * 8);
  if (findings.some(f => f.rule === "H101")) score = Math.min(score, 10);
  if (findings.some(f => f.rule === "B101")) score = Math.min(score, 35);
  const grade = score >= 90 ? "A" : score >= 78 ? "B" : score >= 66 ? "C" : score >= 50 ? "D" : "F";
  return { score, grade, verdict: errors ? "fail" : warnings ? "review" : "pass", digest: passport.digest, title: plan.title, actionCount: actions.length, allowedActions, findings };
}

export function markdownReport(report: Report): string {
  return [`# HandoffPassport: ${report.title}`, "", `**${report.score}/100 · ${report.grade} · ${report.verdict.toUpperCase()}**`, "", `Actions: ${report.allowedActions}/${report.actionCount} within approved scope`, "", ...report.findings.map(f => `- **${f.rule} [${f.severity}]**${f.actionId ? ` (${f.actionId})` : ""}: ${f.message}`), "", "Seal: `" + report.digest + "`", ""].join("\n");
}
