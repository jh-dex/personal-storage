import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(root, "public");

loadDotEnv();

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || "127.0.0.1";
const workspace = process.env.CODEX_WORKSPACE || "/Users/jonghoon.yang/Desktop/codex";
const appServerUrl = process.env.CODEX_APP_SERVER_URL || "ws://127.0.0.1:8790";
const autoShutdownDelayMs = Number(process.env.CODEX_GUI_AUTO_SHUTDOWN_MS || 0);

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml"
};

const sseClients = new Set();
let bridge;
let shutdownTimer = null;
const runtimeSettings = {
  approvalPolicy: process.env.CODEX_APPROVAL_POLICY || "on-request",
  sandbox: process.env.CODEX_SANDBOX || "workspace-write"
};

const server = createServer(async (req, res) => {
  try {
    cancelShutdown();
    const url = new URL(req.url || "/", `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/api/config") {
      return sendJson(res, 200, {
        host,
        port,
        workspace,
        appServerUrl,
        settings: runtimeSettings,
        status: bridge.publicStatus()
      });
    }

    if (req.method === "GET" && url.pathname === "/api/events") {
      return openEventStream(res);
    }

    if (req.method === "POST" && url.pathname === "/api/chat") {
      const body = await readJsonBody(req);
      await bridge.sendTurn(String(body.text || ""));
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/slash") {
      const body = await readJsonBody(req);
      const result = await bridge.runSlashCommand(String(body.command || ""));
      return sendJson(res, 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/limits") {
      const result = await bridge.refreshRateLimits();
      return sendJson(res, 200, { ok: true, rateLimits: result });
    }

    if (req.method === "POST" && url.pathname === "/api/interrupt") {
      await bridge.interruptTurn();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/settings") {
      const body = await readJsonBody(req);
      bridge.updateSettings(body);
      return sendJson(res, 200, { ok: true, settings: runtimeSettings });
    }

    if (req.method === "POST" && url.pathname === "/api/thread/new") {
      await bridge.startThread();
      return sendJson(res, 200, { ok: true, threadId: bridge.threadId });
    }

    if (req.method === "POST" && url.pathname === "/api/approval") {
      const body = await readJsonBody(req);
      bridge.resolveApproval(body.requestId, body.decision);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === "GET") {
      return serveStatic(url.pathname, res);
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: error.message || "Unexpected server error" });
  }
});

class CodexBridge {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.threadId = null;
    this.model = null;
    this.tokenUsage = null;
    this.rateLimits = null;
    this.currentTurnId = null;
    this.pendingApprovals = new Map();
    this.connected = false;
    this.ready = false;
    this.reconnectTimer = null;
  }

  close() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.removeEventListener("close", this.scheduleReconnect);
      this.ws.close();
    }
  }

  connect() {
    this.ready = false;
    this.broadcastStatus("app-server connecting");
    this.ws = new WebSocket(this.url);

    this.ws.addEventListener("open", async () => {
      this.connected = true;
      this.broadcastStatus("app-server connected");
      try {
        await this.request("initialize", {
          clientInfo: { name: "codex-gui", title: "Codex GUI", version: "0.1.0" },
          capabilities: { experimentalApi: true }
        });
        await this.refreshRateLimits().catch((error) => {
          this.broadcast({ type: "event", message: `rate limits unavailable: ${error.message}` });
        });
        await this.startThread();
      } catch (error) {
        this.broadcast({ type: "error", message: error.message });
      }
    });

    this.ws.addEventListener("message", (event) => this.handleMessage(event.data));
    this.ws.addEventListener("close", () => this.scheduleReconnect("app-server closed"));
    this.ws.addEventListener("error", () => this.scheduleReconnect("app-server error"));
  }

  async startThread() {
    const result = await this.request("thread/start", {
      cwd: workspace,
      approvalPolicy: runtimeSettings.approvalPolicy,
      sandbox: runtimeSettings.sandbox,
      experimentalRawEvents: false,
      persistExtendedHistory: true
    });

    this.threadId = result.thread.id;
    this.model = `${result.model} · ${result.approvalPolicy} · ${sandboxLabel(result.sandbox)}`;
    this.tokenUsage = null;
    this.ready = true;
    this.broadcast({ type: "thread_started", threadId: this.threadId, model: this.model });
    this.broadcastStatus("ready");
    this.refreshRateLimits().catch((error) => {
      this.broadcast({ type: "event", message: `rate limits unavailable: ${error.message}` });
    });
  }

  async sendTurn(text) {
    if (!text.trim()) throw new Error("Message is empty");
    if (!this.ready || !this.threadId) throw new Error("Codex thread is not ready");

    await this.request("turn/start", {
      threadId: this.threadId,
      input: [{ type: "text", text, text_elements: [] }],
      cwd: workspace,
      approvalPolicy: runtimeSettings.approvalPolicy,
      sandboxPolicy: sandboxPolicyForTurn(runtimeSettings.sandbox)
    });
  }

  async interruptTurn() {
    this.requireThread();
    if (!this.currentTurnId) return;
    await this.request("turn/interrupt", { threadId: this.threadId, turnId: this.currentTurnId });
  }

  updateSettings(nextSettings = {}) {
    if (isValidApprovalPolicy(nextSettings.approvalPolicy)) {
      runtimeSettings.approvalPolicy = nextSettings.approvalPolicy;
    }
    if (isValidSandbox(nextSettings.sandbox)) {
      runtimeSettings.sandbox = nextSettings.sandbox;
    }
    this.broadcast({ type: "settings", settings: runtimeSettings });
  }

  async runSlashCommand(rawCommand) {
    const trimmed = rawCommand.trim();
    const [command, ...rest] = trimmed.replace(/^\//, "").split(/\s+/);
    const args = rest.join(" ");

    if (!command || command === "help" || command === "?") {
      return {
        ok: true,
        message: "사용 가능한 명령을 정리했습니다.",
        view: {
          type: "list",
          title: "Slash 명령",
          items: slashCommandItems()
        }
      };
    }

    if (command === "new") {
      await this.startThread();
      return { ok: true, action: "clear", message: "새 대화를 시작했습니다." };
    }

    if (command === "clear") {
      return { ok: true, action: "clear", message: "화면 대화를 지웠습니다. Codex thread는 유지됩니다." };
    }

    if (command === "status") {
      const status = this.publicStatus();
      return {
        ok: true,
        message: "현재 Codex 연결 상태입니다.",
        view: {
          type: "keyValue",
          title: "현재 상태",
          rows: [
            ["연결", status.connected ? "연결됨" : "연결 안 됨"],
            ["준비", status.ready ? "준비됨" : "준비 중"],
            ["모델", status.model || "-"],
            ["Thread", status.threadId || "-"],
            ["총 토큰", formatNumber(status.tokenUsage?.total?.totalTokens)]
          ]
        }
      };
    }

    if (command === "compact") {
      this.requireThread();
      await this.request("thread/compact/start", { threadId: this.threadId });
      return { ok: true, message: "컨텍스트 압축을 시작했습니다." };
    }

    if (command === "interrupt" || command === "stop") {
      this.requireThread();
      if (!this.currentTurnId) return { ok: true, message: "중단할 실행 중 turn이 없습니다." };
      await this.interruptTurn();
      return { ok: true, message: "현재 작업 중단을 요청했습니다." };
    }

    if (command === "models") {
      const result = await this.request("model/list", { limit: 30, includeHidden: false });
      return {
        ok: true,
        message: "사용 가능한 모델 목록입니다.",
        view: {
          type: "list",
          title: "모델",
          items: formatModels(result)
        }
      };
    }

    if (command === "account") {
      const result = await this.request("account/read", { refreshToken: false });
      return {
        ok: true,
        message: "계정 상태입니다.",
        view: {
          type: "keyValue",
          title: "계정",
          rows: objectToRows(result)
        }
      };
    }

    if (command === "limits" || command === "usage") {
      const result = await this.refreshRateLimits();
      return {
        ok: true,
        message: "사용량 리밋을 갱신했습니다.",
        view: {
          type: "keyValue",
          title: "사용량 리밋",
          rows: rateLimitRows(result)
        }
      };
    }

    if (command === "diff") {
      const result = await this.request("gitDiffToRemote", { cwd: workspace });
      return {
        ok: true,
        message: "Remote 기준 변경 사항 정보입니다.",
        view: {
          type: "keyValue",
          title: "Diff",
          rows: objectToRows(result)
        }
      };
    }

    if (command === "rollback") {
      this.requireThread();
      const numTurns = Math.max(1, Number.parseInt(args || "1", 10) || 1);
      await this.request("thread/rollback", { threadId: this.threadId, numTurns });
      return { ok: true, message: `최근 ${numTurns}개 turn을 thread 기록에서 제거했습니다. 파일 변경은 되돌리지 않습니다.` };
    }

    if (command === "clean") {
      this.requireThread();
      await this.request("thread/backgroundTerminals/clean", { threadId: this.threadId });
      return { ok: true, message: "백그라운드 터미널 정리를 요청했습니다." };
    }

    if (command === "shell") {
      this.requireThread();
      if (!args) return { ok: false, message: "사용법: /shell <command>" };
      const result = await this.request("thread/shellCommand", { threadId: this.threadId, command: args });
      return {
        ok: true,
        message: "Shell command를 전송했습니다.",
        view: {
          type: "keyValue",
          title: "Shell",
          rows: objectToRows(result)
        }
      };
    }

    return {
      ok: false,
      message: `알 수 없는 명령입니다: /${command}`,
      view: {
        type: "list",
        title: "사용 가능한 명령",
        items: slashCommandItems()
      }
    };
  }

  requireThread() {
    if (!this.threadId) throw new Error("Codex thread is not ready");
  }

  resolveApproval(requestId, decision) {
    const approval = this.pendingApprovals.get(requestId);
    this.pendingApprovals.delete(requestId);
    const result = approvalResult(approval, decision);
    this.send({ jsonrpc: "2.0", id: requestId, result });
    this.broadcast({ type: "event", message: `approval ${decision}` });
  }

  async refreshRateLimits() {
    const result = await this.request("account/rateLimits/read");
    this.rateLimits = result;
    this.broadcast({ type: "rate_limits", rateLimits: this.rateLimits });
    return result;
  }

  request(method, params) {
    const id = this.nextId++;
    this.send({ jsonrpc: "2.0", id, method, params });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      setTimeout(() => {
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        reject(new Error(`${method} timeout`));
      }, 30000);
    });
  }

  send(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("app-server socket is not open");
    }
    this.ws.send(JSON.stringify(payload));
  }

  handleMessage(raw) {
    const message = JSON.parse(raw);

    if (message.id !== undefined && (message.result !== undefined || message.error)) {
      const entry = this.pending.get(message.id);
      if (!entry) return;
      this.pending.delete(message.id);
      if (message.error) {
        entry.reject(new Error(message.error.message || "JSON-RPC error"));
      } else {
        entry.resolve(message.result);
      }
      return;
    }

    if (message.id !== undefined && message.method) {
      this.handleServerRequest(message);
      return;
    }

    this.handleNotification(message);
  }

  handleNotification(message) {
    const { method, params } = message;

    if (method === "item/started") {
      this.broadcast({ type: "item_started", item: params?.item, turnId: params?.turnId });
      return;
    }

    if (method === "item/completed") {
      this.broadcast({ type: "item_completed", item: params?.item, turnId: params?.turnId });
      return;
    }

    if (method === "item/agentMessage/delta") {
      this.broadcast({ type: "message_delta", delta: params.delta });
      return;
    }

    if (method === "turn/started") {
      this.ready = false;
      this.currentTurnId = params.turn?.id || null;
      this.broadcast({ type: "turn_started" });
      this.broadcastStatus("running");
      return;
    }

    if (method === "turn/completed") {
      this.ready = true;
      this.currentTurnId = null;
      this.broadcast({ type: "turn_completed" });
      this.broadcastStatus("ready");
      return;
    }

    if (method === "thread/status/changed") {
      this.broadcast({ type: "thread_status", status: params.status?.type || "unknown" });
      return;
    }

    if (method === "thread/tokenUsage/updated") {
      this.tokenUsage = params.tokenUsage;
      this.broadcast({ type: "token_usage", tokenUsage: this.tokenUsage });
      return;
    }

    if (method === "account/rateLimits/updated") {
      this.rateLimits = params?.rateLimits ? { rateLimits: params.rateLimits, rateLimitsByLimitId: null } : params;
      this.broadcast({ type: "rate_limits", rateLimits: this.rateLimits });
      return;
    }

    if (method === "turn/plan/updated") {
      this.broadcast({ type: "plan_updated", plan: params.plan || params, explanation: params.explanation || null });
      return;
    }

    if (method === "item/commandExecution/outputDelta") {
      this.broadcast({ type: "command_output", delta: params.delta || "" });
      return;
    }

    if (method === "error" || method === "warning") {
      this.broadcast({ type: "event", message: method });
    }
  }

  handleServerRequest(message) {
    const { method, params } = message;

    if (
      method === "item/commandExecution/requestApproval" ||
      method === "item/fileChange/requestApproval" ||
      method === "item/permissions/requestApproval" ||
      method === "execCommandApproval" ||
      method === "applyPatchApproval"
    ) {
      this.pendingApprovals.set(message.id, { method, params });
      this.broadcast({
        type: "approval_request",
        requestId: message.id,
        method,
        command: approvalSummary(method, params),
        cwd: params.cwd || params.grantRoot || workspace,
        reason: params.reason || null,
        availableDecisions: normalizeAvailableDecisions(method, params)
      });
      return;
    }

    this.send({ jsonrpc: "2.0", id: message.id, result: { decision: "decline" } });
    this.broadcast({ type: "event", message: `declined unsupported request ${method}` });
  }

  scheduleReconnect(reason) {
    this.connected = false;
    this.ready = false;
    this.threadId = null;
    this.broadcastStatus(reason);
    if (this.reconnectTimer) return;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 1500);
  }

  publicStatus() {
    return {
      connected: this.connected,
      ready: this.ready,
      threadId: this.threadId,
      model: this.model,
      tokenUsage: this.tokenUsage,
      rateLimits: this.rateLimits,
      settings: runtimeSettings
    };
  }

  broadcastStatus(label) {
    this.broadcast({ type: "status", label, ...this.publicStatus() });
  }

  broadcast(payload) {
    broadcast(payload);
  }
}

bridge = new CodexBridge(appServerUrl);
bridge.connect();

server.listen(port, host, () => {
  console.log(`Codex GUI running at http://${host}:${port}`);
});

async function serveStatic(pathname, res) {
  const requested = pathname === "/" ? "/index.html" : pathname;
  const safePath = normalize(decodeURIComponent(requested)).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = join(publicDir, safePath);

  if (!filePath.startsWith(publicDir)) {
    return sendText(res, 403, "Forbidden");
  }

  try {
    const file = await readFile(filePath);
    const contentType = mimeTypes[extname(filePath)] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": "no-store"
    });
    res.end(file);
  } catch {
    sendText(res, 404, "Not found");
  }
}

function openEventStream(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive"
  });
  cancelShutdown();
  sseClients.add(res);
  sendEvent(res, { type: "status", label: "connected to GUI server", ...bridge.publicStatus() });
  res.on("close", () => {
    sseClients.delete(res);
    scheduleShutdownIfNoClients();
  });
}

function broadcast(payload) {
  for (const client of sseClients) {
    if (!sendEvent(client, payload)) {
      sseClients.delete(client);
      client.end();
    }
  }
}

function sendEvent(res, payload) {
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    return true;
  } catch (error) {
    console.error(`SSE write failed: ${error.message}`);
    return false;
  }
}

function cancelShutdown() {
  if (!shutdownTimer) return;
  clearTimeout(shutdownTimer);
  shutdownTimer = null;
}

function scheduleShutdownIfNoClients() {
  if (autoShutdownDelayMs <= 0 || sseClients.size > 0 || shutdownTimer) return;

  shutdownTimer = setTimeout(() => {
    shutdownTimer = null;
    if (sseClients.size > 0) return;
    shutdown("browser closed");
  }, autoShutdownDelayMs);
  shutdownTimer.unref?.();
}

function shutdown(reason) {
  console.log(`Shutting down Codex GUI: ${reason}`);
  for (const client of sseClients) {
    client.end();
  }
  sseClients.clear();
  bridge.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        req.destroy();
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
}

function sandboxLabel(sandbox) {
  if (typeof sandbox === "string") return sandbox;
  return sandbox?.type || "sandbox";
}

function isValidApprovalPolicy(value) {
  return ["untrusted", "on-failure", "on-request", "never"].includes(value);
}

function isValidSandbox(value) {
  return ["read-only", "workspace-write", "danger-full-access"].includes(value);
}

function sandboxPolicyForTurn(sandbox) {
  if (sandbox === "danger-full-access") {
    return { type: "dangerFullAccess" };
  }

  if (sandbox === "read-only") {
    return {
      type: "readOnly",
      access: { type: "fullAccess" },
      networkAccess: false
    };
  }

  return {
    type: "workspaceWrite",
    writableRoots: [workspace],
    readOnlyAccess: { type: "fullAccess" },
    networkAccess: false,
    excludeTmpdirEnvVar: false,
    excludeSlashTmp: false
  };
}

function slashHelp() {
  return [
    "사용 가능한 slash 명령:",
    "/help - 명령 목록 보기",
    "/new - 새 Codex thread 시작",
    "/clear - GUI 화면 대화만 지우기",
    "/status - 현재 연결/thread 상태 보기",
    "/compact - 현재 thread 컨텍스트 압축",
    "/interrupt 또는 /stop - 실행 중인 작업 중단",
    "/models - 사용 가능한 모델 목록 조회",
    "/account - 계정 상태 조회",
    "/limits - 사용량 리밋 갱신",
    "/diff - git diff to remote 정보 조회",
    "/rollback [n] - 최근 n개 turn을 thread 기록에서 제거",
    "/clean - 백그라운드 터미널 정리",
    "/shell <command> - thread shell command 실행"
  ].join("\n");
}

function formatJson(value) {
  return JSON.stringify(value, null, 2);
}

function slashCommandItems() {
  return [
    ["/help", "명령 목록 보기"],
    ["/new", "새 Codex thread 시작"],
    ["/clear", "GUI 화면 대화만 지우기"],
    ["/status", "현재 연결/thread 상태 보기"],
    ["/compact", "현재 thread 컨텍스트 압축"],
    ["/interrupt", "실행 중인 작업 중단"],
    ["/models", "사용 가능한 모델 목록 조회"],
    ["/account", "계정 상태 조회"],
    ["/limits", "사용량 리밋 갱신"],
    ["/diff", "git diff to remote 정보 조회"],
    ["/rollback [n]", "최근 n개 turn을 thread 기록에서 제거"],
    ["/clean", "백그라운드 터미널 정리"],
    ["/shell <command>", "thread shell command 실행"]
  ];
}

function approvalSummary(method, params = {}) {
  if (params.command) {
    return Array.isArray(params.command) ? params.command.join(" ") : params.command;
  }
  if (method === "item/permissions/requestApproval") {
    const parts = [];
    if (params.permissions?.network?.enabled) parts.push("네트워크 접근");
    if (params.permissions?.fileSystem?.read?.length) {
      parts.push(`파일 읽기: ${params.permissions.fileSystem.read.join(", ")}`);
    }
    if (params.permissions?.fileSystem?.write?.length) {
      parts.push(`파일 쓰기: ${params.permissions.fileSystem.write.join(", ")}`);
    }
    return params.reason || parts.join("\n") || "추가 권한 요청";
  }
  if (method === "item/fileChange/requestApproval" && params.grantRoot) {
    return `파일 변경 권한: ${params.grantRoot}`;
  }
  return params.reason || method;
}

function normalizeAvailableDecisions(method, params = {}) {
  const available = params.availableDecisions || params.available_decisions;
  if (Array.isArray(available) && available.length) return available;
  if (method === "item/permissions/requestApproval") return ["accept", "acceptForSession", "decline"];
  return ["accept", "acceptForSession", "decline"];
}

function approvalResult(approval, decision) {
  const method = approval?.method || "";
  const params = approval?.params || {};

  if (method === "item/permissions/requestApproval") {
    if (decision === "decline" || decision === "cancel") {
      return { permissions: {}, scope: "turn" };
    }
    return {
      permissions: {
        ...(params.permissions?.network ? { network: params.permissions.network } : {}),
        ...(params.permissions?.fileSystem ? { fileSystem: params.permissions.fileSystem } : {})
      },
      scope: decision === "acceptForSession" ? "session" : "turn"
    };
  }

  if (method === "execCommandApproval" || method === "applyPatchApproval") {
    const legacyDecision = {
      accept: "approved",
      acceptForSession: "approved_for_session",
      decline: "denied",
      cancel: "denied"
    }[decision] || "denied";
    return { decision: legacyDecision };
  }

  return { decision };
}

function objectToRows(value) {
  if (!value || typeof value !== "object") return [["결과", String(value ?? "-")]];
  return Object.entries(value).map(([key, rowValue]) => [
    key,
    typeof rowValue === "object" ? JSON.stringify(rowValue) : String(rowValue ?? "-")
  ]);
}

function rateLimitRows(result) {
  const snapshot = primaryRateLimitSnapshot(result);
  if (!snapshot) return [["상태", "표시할 사용량 리밋이 없습니다."]];

  return [
    ["리밋", snapshot.limitName || snapshot.limitId || "Codex"],
    ["플랜", snapshot.planType || "-"],
    ["5시간", formatRateWindow(snapshot.primary)],
    ["주간", formatRateWindow(snapshot.secondary)],
    ["크레딧", formatCredits(snapshot.credits)],
    ["제한 상태", snapshot.rateLimitReachedType || "정상"]
  ];
}

function primaryRateLimitSnapshot(result) {
  if (!result) return null;
  if (result.rateLimitsByLimitId?.codex) return result.rateLimitsByLimitId.codex;
  if (result.rateLimits) return result.rateLimits;
  const first = Object.values(result.rateLimitsByLimitId || {})[0];
  return first || null;
}

function formatRateWindow(window) {
  if (!window) return "-";
  const reset = window.resetsAt ? `, reset ${new Date(window.resetsAt * 1000).toLocaleTimeString("ko-KR")}` : "";
  const duration = window.windowDurationMins ? `/${formatDuration(window.windowDurationMins)}` : "";
  return `${Number(window.usedPercent || 0).toFixed(1)}%${duration}${reset}`;
}

function formatDuration(minutes) {
  const value = Number(minutes || 0);
  if (!value) return "-";
  if (value % 10080 === 0) return `${value / 10080}주`;
  if (value % 1440 === 0) return `${value / 1440}일`;
  if (value % 60 === 0) return `${value / 60}시간`;
  return `${value}분`;
}

function formatCredits(credits) {
  if (!credits) return "-";
  if (credits.unlimited) return "무제한";
  return credits.hasCredits ? credits.balance || "보유" : "없음";
}

function formatModels(result) {
  const candidates =
    result?.models ||
    result?.items ||
    result?.data ||
    (Array.isArray(result) ? result : []);

  if (!Array.isArray(candidates) || !candidates.length) {
    return [["모델", "표시할 모델이 없습니다."]];
  }

  return candidates.slice(0, 30).map((model) => {
    if (typeof model === "string") return [model, ""];
    return [
      model.id || model.name || model.model || "모델",
      model.description || model.displayName || model.provider || ""
    ];
  });
}

function formatNumber(value) {
  if (value === undefined || value === null) return "-";
  return Number(value).toLocaleString("ko-KR");
}

function loadDotEnv() {
  const envPath = join(root, ".env");
  if (!existsSync(envPath)) return;

  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;

    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}
