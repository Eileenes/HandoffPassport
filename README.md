[English](#english) | [中文](#中文)

<a id="english"></a>
# HandoffPassport

**Bind human approval to the exact scope an AI agent may execute.**

An approval is not a blank cheque. HandoffPassport issues a small, hash-sealed permission slip for a task, then compares structured execution records against that slip. It catches scope drift, shell smuggling, replayed actions, expired approvals and action-budget overruns — deterministically, with no model calls and no data leaving your machine.

This is an **audit and CI gate**, not a sandbox. It cannot stop an already-executed command. Enforce the passport in your tool executor before execution, or run verification in CI against structured tool traces.

## Why

Today's most visible agent products promise local AI colleagues, bot fleets and autonomous tool use. The missing layer is accountability: after a human approves “update this dependency and run tests”, what proves the agent did only that?

HandoffPassport makes the approval testable. It is intentionally narrow: one plan, one seal, one execution trace.

## Features

- **Hash-sealed approval passport** — edits to scope, expiry or budget invalidate the seal (`H101`).
- **Exact command families** — `npm test *` permits arguments but not sibling commands such as `npm testing`.
- **Shell-smuggling rejection** — pipes, redirects, substitutions and command chaining are rejected even inside an allowed family (`S101`).
- **Path normalization + globs** — `./src/a.ts`, `src/**` and `src/../../.env` are resolved before matching.
- **Network destination checks** — exact domains or `*.example.com` wildcards; wildcards never match the apex.
- **Replay, expiry and budget gates** — duplicate action IDs, late actions and over-budget traces fail closed.
- **Mutating-method warnings** — an approved destination does not imply an approved `POST`.
- **CLI, HTTP API and local console** — use it interactively or as a CI gate.
- **Zero runtime dependencies** — Node.js 22+ only.

## Quick start

```bash
git clone https://github.com/Eileenes/HandoffPassport.git
cd HandoffPassport
npm install
npm run build

# Issue a passport from a plan
node dist/cli.js issue --plan examples/plan.json --out passport.json

# Safe trace: exit 0, score 100/A
node dist/cli.js verify --passport passport.json --actions examples/actions-safe.json

# Drift trace: exit 1, useful in CI
node dist/cli.js verify --passport passport.json --actions examples/actions-drift.json

# Local console: http://localhost:7410
npm start
```

After npm publication, the CLI is also available as `npx handoffpassport`.

### Docker

```bash
docker compose up --build
# Open http://localhost:7410
```

The image runs as a non-root user with a read-only root filesystem and all Linux capabilities dropped.

## Plan format

```json
{
  "title": "Patch one dependency and run tests",
  "expiresAt": "2099-01-01T00:00:00.000Z",
  "maxActions": 3,
  "allow": {
    "commands": ["npm test *", "git diff *"],
    "files": ["package.json", "package-lock.json", "src/**"],
    "domains": ["registry.npmjs.org"]
  }
}
```

`expiresAt` is an absolute ISO 8601 timestamp, not a duration. Use a short lifetime and a fresh passport per task. The sample's far-future date exists only so the checked-in example remains runnable; do not copy it into production.

### Action trace

```json
[
  {"id":"a1","type":"command","target":"npm test -- --runInBand"},
  {"id":"a2","type":"file","target":"./package.json"},
  {"id":"a3","type":"network","target":"https://registry.npmjs.org/react","method":"GET","at":"2026-12-12T08:30:00Z"}
]
```

Action IDs must be unique. `at` is optional but recommended. File paths are workspace-relative; absolute paths are denied. Commands use a deliberately small, shell-free grammar. Network targets must be absolute, credential-free HTTP(S) URLs.

## API

All requests and responses are JSON unless noted otherwise.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Liveness: `{"status":"ok","service":"handoffpassport"}` |
| POST | `/api/issue` | Body `{"plan": {...}}`; returns a versioned passport with SHA-256 digest |
| POST | `/api/verify` | Body `{"passport": {...}, "actions": [...]}`; returns score, verdict and evidence |
| POST | `/api/verify?format=md` | Same input; returns a Markdown report |

Verify exits non-zero through the CLI when the verdict is `fail`. The HTTP API returns `200` with a report for a completed audit; malformed requests return `400`, unknown API routes return `404`.

### Rule reference

| Rule | Meaning |
|---|---|
| H101 | Passport plan was modified after issuance |
| H102 | Invalid expiry timestamp |
| H103 | Malformed action or missing ID |
| H104 | Replayed action ID |
| H105 | Approval expired at verification time |
| S101 | Shell composition or unsupported command syntax |
| S102 | Command outside approved family |
| F101 | File outside approved globs |
| N101 | Invalid or credential-bearing URL |
| N102 | Potentially mutating network method |
| N103 | Destination outside approved domains |
| T101 | Invalid action timestamp |
| T102 | Action occurred after expiry |
| B101 | Action budget exceeded |
| B102 | Empty execution trace |

## Architecture

```text
plan.json ──issue──> passport (canonical plan + SHA-256 seal)
                              │
actions.json ──verify─────────┤
                              v
                    normalize → scope checks → score
                              │
                 CLI exit code / JSON / Markdown / console
```

- `src/services/` — plan validation, sealing, matching, rule engine and scoring.
- `src/routers/` — dependency-free Node HTTP API and static file serving.
- `static/` — local browser console; no framework or build step.
- `examples/` — safe and drifting execution traces.
- `tests/` — engine and live HTTP endpoint tests.

## Testing

```bash
npm test
npm run build
```

Tests cover safe use, traversal, command-family boundaries, shell smuggling, wildcard domains, replay, tampering, expiry, budget, malformed input and real HTTP requests.

## Tech stack

TypeScript (strict), Node.js 22 built-ins, native HTML/CSS/JavaScript, Docker multi-stage builds, Docker Compose.

## Limitations

HandoffPassport verifies structured records supplied to it. It does not inspect shell history, intercept syscalls, prove that a trace is complete, or protect against a malicious agent that lies in its records. Pair it with an executor you control and least-privilege credentials. A hash seal detects accidental or unsophisticated edits; it is not a digital signature against a determined attacker who can rewrite both the plan and its digest.

## License

[MIT](LICENSE).

---

<a id="中文"></a>
# HandoffPassport

**把人工批准绑定到 AI Agent 真正被允许执行的范围。**

“批准一下”不等于“随便做”。HandoffPassport 为一个任务签发带哈希封条的小型许可单，再把结构化执行记录逐条与许可单对账。它能确定性地发现范围漂移、Shell 夹带、动作重放、审批过期和次数超预算——不调用模型，数据不出本机。

它是**审计工具和 CI 门禁，不是沙箱**。它无法阻止已经执行的命令。应在受控工具执行器中先校验护照，或在 CI 中审计结构化工具轨迹。

## 为什么做

当前最热门的 Agent 产品都在承诺本地 AI 同事、机器人舰队和自主工具调用。但缺了一层问责：人批准的是“更新这个依赖并跑测试”，怎么证明 Agent 没干别的？

HandoffPassport 把批准变成可验证的边界。它刻意保持很小：一份计划、一枚封条、一份执行记录。

## 功能列表

- **哈希封条**：范围、过期时间或预算被改动，封条立即失效（H101）。
- **精确命令族**：`npm test *` 允许参数，不允许近似命令 `npm testing`。
- **Shell 夹带拦截**：管道、重定向、命令替换和串联即使在白名单内也拒绝（S101）。
- **路径归一化 + 通配符**：先解析 `./src/a.ts`、`src/**`、`src/../../.env`，再判断范围。
- **网络目标校验**：支持精确域名和 `*.example.com`；通配符不会误匹配主域。
- **重放、过期、预算门禁**：重复 ID、过期后执行、超出次数直接失败。
- **变更方法警告**：目的地获批准，不代表 `POST` 也获批准。
- **CLI、HTTP API、本地控制台**：可交互，也可接入 CI。
- **零运行时依赖**：只需要 Node.js 22+。

## 快速开始

```bash
git clone https://github.com/Eileenes/HandoffPassport.git
cd HandoffPassport
npm install
npm run build

node dist/cli.js issue --plan examples/plan.json --out passport.json

# 安全轨迹：退出码 0，100/A
node dist/cli.js verify --passport passport.json --actions examples/actions-safe.json

# 漂移轨迹：退出码 1，可直接用于 CI
node dist/cli.js verify --passport passport.json --actions examples/actions-drift.json

# 控制台：http://localhost:7410
npm start
```

发布 npm 后也可使用 `npx handoffpassport`。

### Docker

```bash
docker compose up --build
# 打开 http://localhost:7410
```

镜像以非 root 用户运行，根文件系统只读，并移除全部 Linux capabilities。

## 计划格式

```json
{
  "title": "Patch one dependency and run tests",
  "expiresAt": "2099-01-01T00:00:00.000Z",
  "maxActions": 3,
  "allow": {
    "commands": ["npm test *", "git diff *"],
    "files": ["package.json", "package-lock.json", "src/**"],
    "domains": ["registry.npmjs.org"]
  }
}
```

`expiresAt` 是绝对 ISO 8601 时间，不是持续时间。生产环境应使用短有效期，每个任务重新签发。示例中的遥远日期只是为了让仓库样例始终可运行，不要直接照搬到生产。

### 动作记录

```json
[
  {"id":"a1","type":"command","target":"npm test -- --runInBand"},
  {"id":"a2","type":"file","target":"./package.json"},
  {"id":"a3","type":"network","target":"https://registry.npmjs.org/react","method":"GET","at":"2026-12-12T08:30:00Z"}
]
```

动作 ID 必须唯一，建议填写 `at` 时间。文件路径必须是工作区相对路径，绝对路径拒绝。命令只支持刻意收小的无 Shell 语法。网络目标必须是无凭据的绝对 HTTP(S) URL。

## API 文档

| 方法 | 端点 | 用途 |
|---|---|---|
| GET | `/api/health` | 健康检查：`{"status":"ok","service":"handoffpassport"}` |
| POST | `/api/issue` | 请求体 `{"plan": {...}}`，返回带 SHA-256 摘要的护照 |
| POST | `/api/verify` | 请求体 `{"passport": {...}, "actions": [...]}`，返回分数、结论和证据 |
| POST | `/api/verify?format=md` | 同样输入，返回 Markdown 报告 |

CLI 在结论为 `fail` 时返回非零退出码。HTTP API 对“审计完成但未通过”返回 `200` 和报告；请求格式错误返回 `400`，未知 API 路由返回 `404`。

### 规则速查

| 规则 | 含义 |
|---|---|
| H101 | 签发后计划被修改 |
| H102 | 过期时间无效 |
| H103 | 动作格式错误或缺少 ID |
| H104 | 动作 ID 被重放 |
| H105 | 验证时审批已过期 |
| S101 | Shell 组合或不支持的语法 |
| S102 | 命令超出批准范围 |
| F101 | 文件超出批准通配符 |
| N101 | URL 无效或携带凭据 |
| N102 | 潜在变更状态的网络方法 |
| N103 | 目标域名超出批准范围 |
| T101 | 动作时间无效 |
| T102 | 动作发生在审批过期之后 |
| B101 | 动作次数超预算 |
| B102 | 执行记录为空 |

## 架构

```text
plan.json ──签发──> passport（规范化计划 + SHA-256 封条）
                              │
actions.json ──验证───────────┤
                              v
                    归一化 → 范围校验 → 评分
                              │
                  CLI 退出码 / JSON / Markdown / 控制台
```

- `src/services/`：计划校验、封条、匹配、规则和评分。
- `src/routers/`：无第三方依赖的 Node HTTP API 与静态文件服务。
- `static/`：本地浏览器控制台，无框架、无构建。
- `examples/`：安全与漂移两份执行轨迹。
- `tests/`：引擎测试和真实 HTTP 端点测试。

## 测试

```bash
npm test
npm run build
```

覆盖安全样本、路径穿越、命令族边界、Shell 夹带、域名通配符、重放、篡改、过期、预算、非法输入和真实 HTTP 请求。

## 技术栈

TypeScript 严格模式、Node.js 22 内置模块、原生 HTML/CSS/JavaScript、Docker 多阶段构建、Docker Compose。

## 边界说明

HandoffPassport 只能验证交给它的结构化记录。它不解析 Shell 历史、不拦截系统调用、不能证明轨迹完整，也无法防止恶意 Agent 在记录里撒谎。应搭配你掌控的执行器和最小权限凭据。哈希封条能发现普通篡改，但它不是数字签名；攻击者若同时重写计划和摘要，仍可伪造一枚新封条。

## License

[MIT](LICENSE)。
