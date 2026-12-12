import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/routers/server.js";

async function withServer(fn:(base:string)=>Promise<void>){const server=createApp();await new Promise<void>(r=>server.listen(0,"127.0.0.1",r));const addr=server.address();if(!addr||typeof addr==="string")throw new Error("no port");try{await fn(`http://127.0.0.1:${addr.port}`)}finally{await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()))}}
const plan={title:"API check",expiresAt:"2099-01-01T00:00:00Z",maxActions:2,allow:{commands:["npm test"],files:[],domains:[]}};

test("health endpoint",()=>withServer(async base=>{const r=await fetch(base+"/api/health");assert.equal(r.status,200);assert.equal((await r.json()).status,"ok")}));
test("issue then verify core flow",()=>withServer(async base=>{const p=await fetch(base+"/api/issue",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({plan})});assert.equal(p.status,201);const passport=await p.json();const r=await fetch(base+"/api/verify",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({passport,actions:[{id:"1",type:"command",target:"npm test"}]})});assert.equal(r.status,200);const report=await r.json();assert.equal(report.verdict,"pass");assert.equal(report.score,100)}));
test("markdown output",()=>withServer(async base=>{const p=await(await fetch(base+"/api/issue",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({plan})})).json();const r=await fetch(base+"/api/verify?format=md",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({passport:p,actions:[]})});assert.match(r.headers.get("content-type")||"",/markdown/);assert.match(await r.text(),/# HandoffPassport/)}));
test("invalid JSON returns 400",()=>withServer(async base=>{const r=await fetch(base+"/api/issue",{method:"POST",body:"{"});assert.equal(r.status,400)}));
test("method and unknown route handling",()=>withServer(async base=>{assert.equal((await fetch(base+"/api/health",{method:"POST"})).status,404);assert.equal((await fetch(base+"/api/nope")).status,404);assert.equal((await fetch(base+"/api/health",{method:"DELETE"})).status,404)}));
test("console and asset are served",()=>withServer(async base=>{const html=await fetch(base+"/");assert.equal(html.status,200);assert.match(await html.text(),/HandoffPassport/);const js=await fetch(base+"/static/app.js");assert.equal(js.status,200);assert.match(js.headers.get("content-type")||"",/javascript/)}));
