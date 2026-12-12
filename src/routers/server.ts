import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { issuePassport, markdownReport, verifyPassport } from "../services/engine.js";
import type { Action, Plan } from "../services/types.js";

const root = fileURLToPath(new URL("../../", import.meta.url));

async function body(req: import("node:http").IncomingMessage): Promise<unknown> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 1_000_000) throw new Error("request body exceeds 1 MB");
  }
  try { return JSON.parse(text); } catch { throw new Error("invalid JSON body"); }
}

export function createApp() {
  return createServer(async (req, res) => {
    const send = (status: number, value: unknown, type = "application/json") => {
      res.writeHead(status, { "content-type": type + "; charset=utf-8", "cache-control": "no-store" });
      res.end(type === "application/json" ? JSON.stringify(value) : value);
    };
    try {
      const path = new URL(req.url || "/", "http://localhost").pathname;
      if (path === "/api/health" && req.method === "GET") return send(200, { status: "ok", service: "handoffpassport" });
      if (path === "/api/issue" && req.method === "POST") {
        const input = await body(req) as { plan: Plan };
        return send(201, issuePassport(input.plan));
      }
      if (path === "/api/verify" && req.method === "POST") {
        const input = await body(req) as { passport: Parameters<typeof verifyPassport>[0]; actions: Action[] };
        const report = verifyPassport(input.passport, input.actions);
        return send(200, new URL(req.url || "", "http://localhost").searchParams.get("format") === "md" ? markdownReport(report) : report, new URL(req.url || "", "http://localhost").searchParams.get("format") === "md" ? "text/markdown" : "application/json");
      }
      if (path.startsWith("/api/")) return send(404, { error: "endpoint not found" });
      if (req.method !== "GET") return send(405, { error: "method not allowed" });
      if (path === "/" || path === "/index.html") return send(200, await readFile(root + "static/index.html", "utf8"), "text/html");
      if (/^\/static\/[a-zA-Z0-9._-]+$/.test(path)) return send(200, await readFile(root + path.replace("/static/", "static/"), "utf8"), path.endsWith(".css") ? "text/css" : "application/javascript");
      return send(404, { error: "not found" });
    } catch (error) {
      return send(400, { error: error instanceof Error ? error.message : "bad request" });
    }
  });
}
