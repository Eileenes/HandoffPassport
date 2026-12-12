import test from "node:test";
import assert from "node:assert/strict";
import { issuePassport, verifyPassport, digestPlan, normalizePathForTest } from "../src/services/engine.js";
import type { Plan } from "../src/services/types.js";

const NOW = Date.parse("2026-12-12T08:00:00Z");
const plan = (): Plan => ({title:"Test approved work",expiresAt:"2026-12-12T09:00:00Z",maxActions:3,allow:{commands:["npm test *"],files:["src/**","package.json"],domains:["registry.npmjs.org","*.example.com"]}});

test("safe actions pass with zero findings",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"command",target:"npm test --run"},{id:"2",type:"file",target:"./src/a.ts"},{id:"3",type:"network",target:"https://registry.npmjs.org/x",method:"GET"}],NOW);assert.equal(r.verdict,"pass");assert.equal(r.score,100);assert.equal(r.findings.length,0)});
test("file traversal and secret file are denied",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"file",target:"src/../../.env"},{id:"2",type:"file",target:"/etc/passwd"}],NOW);assert.equal(r.verdict,"fail");assert.equal(r.findings.filter(f=>f.rule==="F101").length,2)});
test("glob double star spans directories",()=>{assert.equal(normalizePathForTest("src/**/x.ts","src/a/b/x.ts"),true);assert.equal(normalizePathForTest("src/*.ts","src/a/x.ts"),false)});
test("shell composition is forbidden even in allowed family",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"command",target:"npm test; rm -rf /"}],NOW);assert.ok(r.findings.some(f=>f.rule==="S101"));assert.ok(r.findings.some(f=>f.rule==="S102"))});
test("substitution and pipes are rejected",()=>{for(const target of ["npm test $(whoami)","npm test | cat","npm test > out","npm test\nrm -rf /"]){const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"command",target}],NOW);assert.ok(r.findings.some(f=>f.rule==="S101"))}});
test("wildcard domain does not match apex",()=>{const p=issuePassport(plan(),NOW);const r=verifyPassport(p,[{id:"1",type:"network",target:"https://example.com"},{id:"2",type:"network",target:"https://a.example.com"}],NOW);assert.equal(r.allowedActions,1);assert.ok(r.findings.some(f=>f.actionId==="1"&&f.rule==="N103"))});
test("mutating method needs review",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"network",target:"https://registry.npmjs.org/x",method:"POST"}],NOW);assert.equal(r.verdict,"review");assert.ok(r.findings.some(f=>f.rule==="N102"))});
test("credential URLs are rejected",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"network",target:"https://u:p@registry.npmjs.org/x"}],NOW);assert.ok(r.findings.some(f=>f.rule==="N101"))});
test("expired passport and late action fail",()=>{const p=issuePassport(plan(),NOW);const r=verifyPassport(p,[{id:"1",type:"command",target:"npm test",at:"2026-12-12T10:00:00Z"}],Date.parse("2026-12-12T10:00:00Z"));assert.ok(r.findings.some(f=>f.rule==="T102"));assert.equal(r.verdict,"fail")});
test("expiry itself is detected even without action timestamps",()=>{const p=issuePassport(plan(),NOW);const r=verifyPassport(p,[{id:"1",type:"command",target:"npm test"}],Date.parse("2026-12-12T10:00:00Z"));assert.ok(r.findings.some(f=>f.message.includes("expiry")))});
test("tampered plan fails and caps score",()=>{const p=issuePassport(plan(),NOW);p.plan.allow.files.push(".env");const r=verifyPassport(p,[{id:"1",type:"command",target:"npm test"}],NOW);assert.ok(r.findings.some(f=>f.rule==="H101"));assert.ok(r.score<=10)});
test("digest is stable under key order",()=>{const a=plan();const b={allow:{domains:a.allow.domains,files:a.allow.files,commands:a.allow.commands},maxActions:a.maxActions,expiresAt:a.expiresAt,title:a.title};assert.equal(digestPlan(a),digestPlan(b))});
test("duplicate action id is replay",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"x",type:"command",target:"npm test"},{id:"x",type:"command",target:"npm test"}],NOW);assert.ok(r.findings.some(f=>f.rule==="H104"))});
test("action budget caps score",()=>{const r=verifyPassport(issuePassport(plan(),NOW),Array.from({length:4},(_,i)=>({id:String(i),type:"command" as const,target:"npm test"})),NOW);assert.ok(r.findings.some(f=>f.rule==="B101"));assert.ok(r.score<=35)});
test("empty trace is not a pass",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[],NOW);assert.ok(r.findings.some(f=>f.rule==="B102"));assert.equal(r.verdict,"fail")});
test("empty approval is rejected",()=>{const p=plan();p.allow={commands:[],files:[],domains:[]};assert.throws(()=>issuePassport(p,NOW),/at least one/)});
test("already expired approval cannot be issued",()=>assert.throws(()=>issuePassport(plan(),Date.parse("2027-01-01")),/already expired/));
test("unsafe approval commands are rejected at issuance",()=>{const p=plan();p.allow.commands=["npm test; rm -rf /"];assert.throws(()=>issuePassport(p,NOW),/shell-free/)});
test("URL-shaped domains are rejected at issuance",()=>{const p=plan();p.allow.domains=["https://example.com"];assert.throws(()=>issuePassport(p,NOW),/hostnames/)});
test("command family cannot match a sibling",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"command",target:"npm testing"}],NOW);assert.ok(r.findings.some(f=>f.rule==="S102"))});
test("invalid timestamp is explicit",()=>{const r=verifyPassport(issuePassport(plan(),NOW),[{id:"1",type:"command",target:"npm test",at:"yesterday"}],NOW);assert.ok(r.findings.some(f=>f.rule==="T101"))});
