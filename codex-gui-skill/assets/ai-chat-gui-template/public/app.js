const messagesEl = document.querySelector("#messages");
const form = document.querySelector("#chatForm");
const input = document.querySelector("#messageInput");
const sendButton = document.querySelector("#sendButton");
const newChatButton = document.querySelector("#newChatButton");
const modelLabel = document.querySelector("#modelLabel");
const keyStatus = document.querySelector("#keyStatus");
const keyStatusText = document.querySelector("#keyStatusText");
const serverLabel = document.querySelector("#serverLabel");
const activityDot = document.querySelector("#activityDot");
const activityText = document.querySelector("#activityText");
const turnCount = document.querySelector("#turnCount");
const userCount = document.querySelector("#userCount");
const assistantCount = document.querySelector("#assistantCount");
const latencyMetric = document.querySelector("#latencyMetric");
const tokenTotalMetric = document.querySelector("#tokenTotalMetric");
const tokenMiniGaugeFill = document.querySelector("#tokenMiniGaugeFill");
const rateLimitMetric = document.querySelector("#rateLimitMetric");
const rateLimitMiniGaugeFill = document.querySelector("#rateLimitMiniGaugeFill");
const sessionState = document.querySelector("#sessionState");
const charCount = document.querySelector("#charCount");
const responseId = document.querySelector("#responseId");
const permissionPanel = document.querySelector("#permissionPanel");
const permissionMethod = document.querySelector("#permissionMethod");
const permissionSummary = document.querySelector("#permissionSummary");
const permissionDetails = document.querySelector("#permissionDetails");
const permissionActions = document.querySelector("#permissionActions");
const permissionModeLabel = document.querySelector("#permissionModeLabel");
const approvalPolicyControl = document.querySelector("#approvalPolicyControl");
const sandboxControl = document.querySelector("#sandboxControl");
const progressMetric = document.querySelector("#progressMetric");
const progressBarFill = document.querySelector("#progressBarFill");
const progressCurrent = document.querySelector("#progressCurrent");
const progressElapsed = document.querySelector("#progressElapsed");
const progressSteps = document.querySelector("#progressSteps");
const tokenRemainingCount = document.querySelector("#tokenRemainingCount");
const tokenGaugeFill = document.querySelector("#tokenGaugeFill");
const tokenUsedPercent = document.querySelector("#tokenUsedPercent");
const tokenWindowCount = document.querySelector("#tokenWindowCount");
const lastTokenCount = document.querySelector("#lastTokenCount");
const inputTokenCount = document.querySelector("#inputTokenCount");
const outputTokenCount = document.querySelector("#outputTokenCount");
const cachedTokenCount = document.querySelector("#cachedTokenCount");
const rateLimitName = document.querySelector("#rateLimitName");
const rateLimitUsedPercent = document.querySelector("#rateLimitUsedPercent");
const rateLimitGaugeFill = document.querySelector("#rateLimitGaugeFill");
const rateLimitWindow = document.querySelector("#rateLimitWindow");
const rateLimitReset = document.querySelector("#rateLimitReset");
const rateLimitPrimary = document.querySelector("#rateLimitPrimary");
const rateLimitSecondary = document.querySelector("#rateLimitSecondary");
const rateLimitPlan = document.querySelector("#rateLimitPlan");
const rateLimitCredits = document.querySelector("#rateLimitCredits");
const rateLimitStatus = document.querySelector("#rateLimitStatus");
const rateLimitUpdatedAt = document.querySelector("#rateLimitUpdatedAt");
const refreshLimitsButton = document.querySelector("#refreshLimitsButton");
const eventLog = document.querySelector("#eventLog");
const slashPalette = document.querySelector("#slashPalette");
const commandChips = document.querySelector("#commandChips");
const toastRegion = document.querySelector("#toastRegion");

const slashCommands = [
  { command: "/help", title: "명령 목록", description: "사용 가능한 slash 명령을 봅니다." },
  { command: "/new", title: "새 대화", description: "새 Codex thread를 시작합니다." },
  { command: "/clear", title: "화면 지우기", description: "GUI의 현재 대화 표시만 지웁니다." },
  { command: "/status", title: "상태", description: "연결, 모델, thread 상태를 확인합니다." },
  { command: "/compact", title: "컨텍스트 압축", description: "현재 thread의 컨텍스트를 압축합니다." },
  { command: "/interrupt", title: "작업 중단", description: "실행 중인 turn 중단을 요청합니다." },
  { command: "/models", title: "모델", description: "사용 가능한 모델 목록을 가져옵니다." },
  { command: "/account", title: "계정", description: "로그인 계정 상태를 확인합니다." },
  { command: "/limits", title: "사용량", description: "계정 사용량 리밋을 갱신합니다." },
  { command: "/diff", title: "Diff", description: "현재 workspace의 remote 기준 diff 정보를 봅니다." },
  { command: "/rollback 1", title: "Rollback", description: "최근 turn을 thread 기록에서 제거합니다." },
  { command: "/clean", title: "터미널 정리", description: "백그라운드 터미널을 정리합니다." },
  { command: "/shell ", title: "Shell", description: "thread shell command를 실행합니다." }
];

let messages = [];
let events = ["GUI 시작"];
let activeAssistant = null;
let turnStartedAt = null;
let ready = false;
let running = false;
let progressTimer = null;
let progressState = createIdleProgress();
let activeApproval = null;
let composingInput = false;
let slashMatches = [];
let slashActiveIndex = 0;
let toastTimer = null;
let settings = {
  approvalPolicy: "on-request",
  sandbox: "workspace-write"
};

renderMessages();
renderPermissionPanel();
renderProgress();
renderTokenUsage(null);
renderRateLimits(null);
renderStats();
setReady(false, "연결 준비 중");
bootstrap();

commandChips?.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-command]");
  if (!button) return;
  hideSlashPalette();
  submitCommand(button.dataset.command);
});

refreshLimitsButton.addEventListener("click", () => {
  refreshLimits();
});

approvalPolicyControl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-value]");
  if (!button) return;
  updateSettings({ approvalPolicy: button.dataset.value });
});

sandboxControl.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-value]");
  if (!button) return;
  updateSettings({ sandbox: button.dataset.value });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (running) {
    await interruptCurrentTurn();
    return;
  }

  const text = input.value.trim();
  if (!text) return;

  if (!ready) {
    addSystemMessage("Codex가 아직 준비되지 않았습니다. 연결 상태가 준비로 바뀐 뒤 다시 보내세요.", "system");
    return;
  }

  messages.push({ role: "user", content: text });
  activeAssistant = { role: "assistant", content: "", kind: text.startsWith("/") ? "command" : "chat" };
  messages.push(activeAssistant);
  startProgress(text.startsWith("/") ? "명령 전송" : "요청 전송");
  clearComposer();
  hideSlashPalette();
  setRunning(true);
  addEvent(text.startsWith("/") ? "slash 명령 전송" : "메시지 전송");
  renderMessages();
  renderStats();

  try {
    const response = await fetch(text.startsWith("/") ? "/api/slash" : "/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(text.startsWith("/") ? { command: text } : { text })
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "전송 실패");
    }
    if (text.startsWith("/")) {
      if (data.action === "clear") {
        messages = [];
        activeAssistant = null;
        addSystemMessage(data.message || "완료했습니다.", "system");
      } else {
        activeAssistant.content = data.message || "완료했습니다.";
        activeAssistant.view = data.view || null;
        activeAssistant = null;
      }
      setRunning(false);
      completeProgress();
      renderMessages();
      renderStats();
    }
  } catch (error) {
    activeAssistant.content = `오류: ${error.message}`;
    activeAssistant.kind = "error";
    activeAssistant = null;
    setRunning(false);
    failProgress(error.message);
    addEvent("전송 실패");
    renderMessages();
    renderStats();
  }
});

input.addEventListener("keydown", (event) => {
  if (!slashPalette.hidden && event.key === "Escape") {
    event.preventDefault();
    hideSlashPalette();
    return;
  }

  if (!slashPalette.hidden && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    event.preventDefault();
    const direction = event.key === "ArrowDown" ? 1 : -1;
    slashActiveIndex = (slashActiveIndex + direction + slashMatches.length) % slashMatches.length;
    syncSlashActiveOption();
    return;
  }

  if (!slashPalette.hidden && event.key === "Enter" && slashMatches[slashActiveIndex]) {
    event.preventDefault();
    acceptSlashItem(slashMatches[slashActiveIndex]);
    return;
  }

  if (event.key === "/" && input.selectionStart === 0 && input.selectionEnd === input.value.length) {
    requestAnimationFrame(updateSlashPalette);
    return;
  }

  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !composingInput) {
    event.preventDefault();
    form.requestSubmit();
  }
});

input.addEventListener("compositionstart", () => {
  composingInput = true;
});

input.addEventListener("compositionend", () => {
  composingInput = false;
});

input.addEventListener("input", () => {
  autoSizeInput();
  updateSlashPalette();
});

input.addEventListener("focus", () => {
  updateSlashPalette();
});

input.addEventListener("blur", () => {
  setTimeout(() => {
    if (!slashPalette.contains(document.activeElement)) {
      hideSlashPalette();
    }
  }, 120);
});

document.addEventListener("pointerdown", (event) => {
  if (event.target === input || slashPalette.contains(event.target)) return;
  hideSlashPalette();
});

window.addEventListener("beforeunload", (event) => {
  event.preventDefault();
  event.returnValue = "";
});

newChatButton.addEventListener("click", async () => {
  newChatButton.disabled = true;
  setReady(false, "새 thread 준비 중");
  messages = [];
  activeAssistant = null;
  activeApproval = null;
  events = ["새 thread 요청"];
  responseId.textContent = "-";
  latencyMetric.textContent = "-";
  resetProgress("새 thread 준비 중");
  renderPermissionPanel();
  renderTokenUsage(null);
  renderRateLimits(null);
  renderMessages();
  renderStats();

  try {
    const response = await fetch("/api/thread/new", { method: "POST" });
    const data = await readJsonResponse(response);
    if (!response.ok) {
      throw new Error(data.error || "새 대화 실패");
    }
    responseId.textContent = shortId(data.threadId);
    addEvent("새 thread 시작");
    setReady(ready && !running, "대기 중");
  } catch (error) {
    addSystemMessage(`새 대화 실패: ${error.message}`, "error");
    setReady(ready && !running, ready ? "대기 중" : "연결 필요");
  } finally {
    newChatButton.disabled = false;
    renderStats();
  }
});

async function bootstrap() {
  try {
    const response = await fetch("/api/config");
    const config = await response.json();
    serverLabel.textContent = config.appServerUrl.replace("ws://", "");
    applySettings(config.settings || config.status?.settings || null);
    applyStatus(config.status);
    openEvents();
  } catch (error) {
    markDisconnected(`설정 로드 실패: ${error.message}`);
  }
}

function openEvents() {
  const source = new EventSource("/api/events");

  source.onmessage = (event) => {
    const payload = JSON.parse(event.data);
    handleEvent(payload);
  };

  source.onerror = () => {
    markDisconnected("GUI 이벤트 연결 오류");
  };
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

function handleEvent(payload) {
  if (payload.type === "status") {
    applyStatus(payload);
    addEvent(payload.label);
    renderStats();
    return;
  }

  if (payload.type === "thread_started") {
    responseId.textContent = shortId(payload.threadId);
    modelLabel.textContent = payload.model || "Codex";
    renderTokenUsage(null);
    resetProgress("새 요청을 기다리는 중");
    addEvent("thread/start 완료");
    renderStats();
    return;
  }

  if (payload.type === "turn_started") {
    turnStartedAt = performance.now();
    setRunning(true);
    startProgress("turn 시작");
    addEvent("turn 시작");
    renderStats();
    return;
  }

  if (payload.type === "message_delta") {
    setProgressStage("response", "응답 작성 중");
    if (!activeAssistant) {
      activeAssistant = { role: "assistant", content: "", kind: "chat" };
      messages.push(activeAssistant);
    }
    activeAssistant.content += payload.delta;
    renderMessages();
    renderStats();
    return;
  }

  if (payload.type === "turn_completed") {
    setRunning(false);
    completeProgress();
    activeAssistant = null;
    if (turnStartedAt) {
      latencyMetric.textContent = formatLatency(Math.round(performance.now() - turnStartedAt));
    }
    addEvent("turn 완료");
    renderStats();
    return;
  }

  if (payload.type === "approval_request") {
    setProgressStage("tools", "승인 대기 중");
    upsertProgressStep(`승인 필요: ${payload.command || "권한 요청"}`, "inProgress", "approval");
    renderProgress();
    showApproval(payload);
    return;
  }

  if (payload.type === "thread_status") {
    sessionState.textContent = payload.status;
    addEvent(`상태 ${payload.status}`);
    renderStats();
    return;
  }

  if (payload.type === "token_usage") {
    renderTokenUsage(payload.tokenUsage);
    addEvent(`토큰 ${formatNumber(payload.tokenUsage?.total?.totalTokens)}`);
    renderStats();
    return;
  }

  if (payload.type === "rate_limits") {
    renderRateLimits(payload.rateLimits);
    addEvent("사용량 리밋 갱신");
    renderStats();
    return;
  }

  if (payload.type === "settings") {
    applySettings(payload.settings);
    addEvent("권한 설정 변경");
    renderStats();
    return;
  }

  if (payload.type === "plan_updated") {
    setProgressStage("planning", "계획 갱신");
    setPlanProgress(payload.plan || []);
    return;
  }

  if (payload.type === "item_started") {
    handleProgressItem(payload.item, "started");
    return;
  }

  if (payload.type === "item_completed") {
    handleProgressItem(payload.item, "completed");
    return;
  }

  if (payload.type === "command_output") {
    setProgressStage("tools", "명령 출력 수신");
    return;
  }

  if (payload.type === "error" || payload.type === "event") {
    addEvent(payload.message || payload.type);
    renderStats();
  }
}

function applyStatus(status) {
  ready = Boolean(status?.ready);
  keyStatus.classList.toggle("ready", Boolean(status?.connected));
  keyStatus.classList.toggle("error", !status?.connected);
  keyStatusText.textContent = status?.connected ? "app-server 연결됨" : "app-server 연결 안 됨";
  modelLabel.textContent = status?.model || modelLabel.textContent;
  renderTokenUsage(status?.tokenUsage || null);
  renderRateLimits(status?.rateLimits || null);
  applySettings(status?.settings || null);
  if (status?.threadId) responseId.textContent = shortId(status.threadId);
  sessionState.textContent = ready ? "준비" : status?.label || "연결 중";
  setReady(ready && !running, ready ? "대기 중" : status?.label || "연결 중");
}

async function updateSettings(nextSettings) {
  const response = await fetch("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...settings, ...nextSettings })
  });
  const data = await readJsonResponse(response);
  if (!response.ok) {
    addSystemMessage(`권한 설정 실패: ${data.error || "설정 저장 실패"}`, "error");
    return;
  }
    applySettings(data.settings);
    addEvent("권한 설정 변경");
    showToast("권한 설정을 반영했습니다", `${approvalPolicyLabel(settings.approvalPolicy)} · ${sandboxLabel(settings.sandbox)}`);
    renderStats();
}

function applySettings(nextSettings) {
  if (!nextSettings) return;
  settings = { ...settings, ...nextSettings };
  permissionModeLabel.textContent = `${approvalPolicyLabel(settings.approvalPolicy)} · ${sandboxLabel(settings.sandbox)}`;
  markSegmentedValue(approvalPolicyControl, settings.approvalPolicy);
  markSegmentedValue(sandboxControl, settings.sandbox);
}

function markSegmentedValue(container, value) {
  container.querySelectorAll("button[data-value]").forEach((button) => {
    button.classList.toggle("active", button.dataset.value === value);
  });
}

function approvalPolicyLabel(value) {
  return {
    "on-request": "물어보기",
    "on-failure": "실패하면 묻기",
    never: "묻지 않기",
    untrusted: "강하게 확인"
  }[value] || value || "-";
}

function sandboxLabel(value) {
  return {
    "read-only": "읽기만",
    "workspace-write": "작업 폴더",
    "danger-full-access": "전체 접근"
  }[value] || value || "-";
}

function showApproval(payload) {
  const details = [payload.command, payload.cwd ? `작업 위치: ${payload.cwd}` : null]
    .filter(Boolean)
    .join("\n\n");
  activeApproval = {
    requestId: payload.requestId,
    method: payload.method,
    command: payload.command,
    cwd: payload.cwd,
    reason: payload.reason,
    availableDecisions: payload.availableDecisions || ["accept", "acceptForSession", "decline"]
  };
  renderPermissionPanel();
  const approval = {
    role: "assistant",
    content: `승인 요청\n${details || "추가 권한이 필요합니다."}`,
    kind: "approval",
    approval: { requestId: payload.requestId, method: payload.method }
  };
  messages.push(approval);
  addEvent("승인 요청 수신");
  renderMessages();
  renderStats();
}

async function resolveApproval(target, decision) {
  const requestId = target?.approval?.requestId || target?.requestId;
  if (!requestId) return;

  const response = await fetch("/api/approval", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ requestId, decision })
  });
  const data = await readJsonResponse(response);
  if (!response.ok) throw new Error(data.error || "승인 응답 실패");

  const label = decisionLabel(decision);
  if (target?.approval) {
    target.content += `\n\n결정: ${label}`;
    delete target.approval;
  }
  if (activeApproval?.requestId === requestId) {
    activeApproval = null;
    renderPermissionPanel();
  }
  addEvent(`승인 응답: ${label}`);
  renderMessages();
  renderStats();
}

function renderPermissionPanel() {
  if (!activeApproval) {
    permissionPanel.hidden = true;
    permissionActions.innerHTML = "";
    return;
  }

  permissionPanel.hidden = false;
  permissionMethod.textContent = permissionMethodLabel(activeApproval.method);
  permissionSummary.textContent = activeApproval.command || activeApproval.reason || "추가 권한 요청";
  permissionDetails.textContent = activeApproval.cwd ? `작업 위치: ${activeApproval.cwd}` : "현재 turn";
  permissionActions.innerHTML = "";

  for (const decision of normalizeDecisionList(activeApproval.availableDecisions)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = decisionButtonClass(decision);
    button.textContent = decisionLabel(decision);
    button.addEventListener("click", async () => {
      permissionActions.querySelectorAll("button").forEach((item) => {
        item.disabled = true;
      });
      try {
        await resolveApproval(activeApproval, decision);
      } catch (error) {
        addSystemMessage(`권한 응답 실패: ${error.message}`, "error");
        renderPermissionPanel();
      }
    });
    permissionActions.append(button);
  }
}

function normalizeDecisionList(decisions) {
  const list = Array.isArray(decisions) && decisions.length
    ? decisions
    : ["accept", "acceptForSession", "decline"];
  return list.filter((decision) => {
    const key = decisionKey(decision);
    return key === "accept" || key === "acceptForSession" || key === "decline" || key === "cancel" || typeof decision === "object";
  });
}

function decisionKey(decision) {
  if (typeof decision === "string") return decision;
  if (decision?.acceptWithExecpolicyAmendment) return "acceptWithExecpolicyAmendment";
  if (decision?.applyNetworkPolicyAmendment) return "applyNetworkPolicyAmendment";
  return "custom";
}

function decisionLabel(decision) {
  return {
    accept: "승인",
    acceptForSession: "세션 승인",
    decline: "거절",
    cancel: "취소",
    acceptWithExecpolicyAmendment: "정책 추가",
    applyNetworkPolicyAmendment: "네트워크 정책 적용",
    custom: "적용"
  }[decisionKey(decision)] || "적용";
}

function decisionButtonClass(decision) {
  const key = decisionKey(decision);
  if (key === "decline" || key === "cancel") return "danger";
  if (key === "acceptForSession" || key === "acceptWithExecpolicyAmendment" || key === "applyNetworkPolicyAmendment") {
    return "secondary";
  }
  return "primary";
}

function permissionMethodLabel(method) {
  return {
    "item/commandExecution/requestApproval": "Command",
    "item/fileChange/requestApproval": "File",
    "item/permissions/requestApproval": "Permission",
    execCommandApproval: "Command",
    applyPatchApproval: "Patch"
  }[method] || "Permission";
}

function renderMessages() {
  messagesEl.innerHTML = "";

  if (!messages.length && !progressState.active) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("h2");
    title.textContent = "무엇을 바꿀까요?";
    const copy = document.createElement("p");
    copy.textContent = "작업을 자연어로 지시하거나, 아래 빠른 명령으로 현재 상태를 먼저 확인할 수 있습니다.";
    const actions = document.createElement("div");
    actions.className = "empty-actions";
    for (const [label, command] of [
      ["상태 확인", "/status"],
      ["사용량 갱신", "/limits"],
      ["변경 사항 보기", "/diff"]
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", () => submitCommand(command));
      actions.append(button);
    }
    empty.append(title, copy, actions);
    messagesEl.append(empty);
    return;
  }

  for (const message of messages) {
    const row = document.createElement("article");
    row.className = `message ${message.role} ${message.kind || ""}`;

    const avatar = document.createElement("div");
    avatar.className = "avatar";
    avatar.textContent = message.role === "user" ? "나" : "CX";

    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = message.content || "응답 수신 중...";

    row.append(avatar, bubble);

    if (message.view) {
      bubble.append(renderSlashView(message.view));
    }

    if (message.approval) {
      const actions = document.createElement("div");
      actions.className = "approval-actions";

      for (const [label, decision] of [
        ["승인", "accept"],
        ["세션 동안 승인", "acceptForSession"],
        ["거절", "decline"]
      ]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", async () => {
          try {
            await resolveApproval(message, decision);
          } catch (error) {
            addSystemMessage(`권한 응답 실패: ${error.message}`, "error");
          }
        });
        actions.append(button);
      }

      bubble.append(actions);
    }

    messagesEl.append(row);
  }

  renderChatProgress();
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function renderSlashView(view) {
  const card = document.createElement("div");
  card.className = `slash-result ${view.type || "text"}`;

  if (view.title) {
    const title = document.createElement("h3");
    title.textContent = view.title;
    card.append(title);
  }

  if (view.type === "keyValue") {
    const table = document.createElement("div");
    table.className = "slash-kv";
    for (const [label, value] of view.rows || []) {
      const row = document.createElement("div");
      const key = document.createElement("span");
      const val = document.createElement("strong");
      key.textContent = label;
      val.textContent = value || "-";
      row.append(key, val);
      table.append(row);
    }
    card.append(table);
    return card;
  }

  if (view.type === "list") {
    const list = document.createElement("div");
    list.className = "slash-list";
    for (const item of view.items || []) {
      const row = document.createElement("div");
      const primary = document.createElement("strong");
      const secondary = document.createElement("span");
      primary.textContent = Array.isArray(item) ? item[0] : String(item);
      secondary.textContent = Array.isArray(item) ? item[1] || "" : "";
      row.append(primary, secondary);
      list.append(row);
    }
    card.append(list);
    return card;
  }

  const body = document.createElement("p");
  body.textContent = view.text || "";
  card.append(body);
  return card;
}

function updateSlashPalette() {
  const value = input.value.trimStart();
  if (!value.startsWith("/")) {
    hideSlashPalette();
    return;
  }

  const query = value.toLowerCase();
  const matches = slashCommands.filter((item) => item.command.toLowerCase().startsWith(query));
  if (!matches.length) {
    hideSlashPalette();
    return;
  }

  slashMatches = matches.slice(0, 8);
  slashActiveIndex = Math.min(slashActiveIndex, slashMatches.length - 1);
  renderSlashPalette();
}

function renderSlashPalette() {
  slashPalette.innerHTML = "";
  for (const [index, item] of slashMatches.entries()) {
    const button = document.createElement("button");
    button.className = "slash-item";
    button.classList.toggle("active", index === slashActiveIndex);
    button.type = "button";
    button.id = `slash-option-${index}`;
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", index === slashActiveIndex ? "true" : "false");
    button.innerHTML = `
      <span>${item.command}</span>
      <strong>${item.title}</strong>
      <small>${item.description}</small>
    `;
    button.addEventListener("mouseenter", () => {
      slashActiveIndex = index;
      syncSlashActiveOption();
    });
    button.addEventListener("click", () => acceptSlashItem(item));
    slashPalette.append(button);
  }

  slashPalette.setAttribute("aria-activedescendant", `slash-option-${slashActiveIndex}`);
  slashPalette.hidden = false;
}

function syncSlashActiveOption() {
  slashPalette.querySelectorAll(".slash-item").forEach((button, index) => {
    const active = index === slashActiveIndex;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", active ? "true" : "false");
  });
  slashPalette.setAttribute("aria-activedescendant", `slash-option-${slashActiveIndex}`);
}

function acceptSlashItem(item) {
  input.value = item.command;
  if (item.command.endsWith(" ")) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    hideSlashPalette();
  } else {
    hideSlashPalette();
    form.requestSubmit();
  }
  autoSizeInput();
}

function hideSlashPalette() {
  slashPalette.hidden = true;
  slashPalette.innerHTML = "";
  slashMatches = [];
  slashActiveIndex = 0;
  slashPalette.removeAttribute("aria-activedescendant");
}

function setReady(nextValue, label) {
  if (!nextValue) hideSlashPalette();
  sendButton.disabled = !nextValue && !running;
  input.disabled = !nextValue && !running;
  if (label) activityText.textContent = label;
  updateSendButton();
}

function setRunning(nextValue) {
  running = nextValue;
  sendButton.disabled = !ready && !nextValue;
  input.disabled = !ready && !nextValue;
  sessionState.textContent = nextValue ? "작업 중" : "준비";
  activityText.textContent = nextValue ? "Codex 실행 중" : "대기 중";
  activityDot.classList.toggle("busy", nextValue);
  activityDot.classList.toggle("idle", !nextValue);
  updateSendButton();
}

function updateSendButton() {
  const icon = sendButton.querySelector(".send-icon");
  sendButton.classList.toggle("stop", running);
  sendButton.setAttribute("aria-label", running ? "중단" : "보내기");
  if (icon) icon.textContent = running ? "■" : "↑";
}

async function interruptCurrentTurn() {
  if (!running) return;
  sendButton.disabled = true;
  addEvent("중단 요청");
  setProgressStage("tools", "중단 요청 중");
  try {
    const response = await fetch("/api/interrupt", { method: "POST" });
    const data = await readJsonResponse(response);
    if (!response.ok) throw new Error(data.error || "중단 실패");
  } catch (error) {
    addSystemMessage(`중단 실패: ${error.message}`, "error");
  } finally {
    sendButton.disabled = false;
    updateSendButton();
    renderStats();
  }
}

function createIdleProgress(label = "새 요청을 기다리는 중") {
  return {
    active: false,
    stage: "idle",
    label,
    startedAt: null,
    completedAt: null,
    steps: [
      { key: "queued", label: "요청", status: "pending" },
      { key: "planning", label: "계획", status: "pending" },
      { key: "tools", label: "도구", status: "pending" },
      { key: "response", label: "응답", status: "pending" },
      { key: "done", label: "완료", status: "pending" }
    ],
    details: []
  };
}

function startProgress(label = "요청 전송") {
  if (!progressState.active) {
    progressState = createIdleProgress(label);
    progressState.active = true;
    progressState.startedAt = performance.now();
    progressState.completedAt = null;
  }
  setProgressStage("queued", label);
  ensureProgressTimer();
}

function resetProgress(label = "새 요청을 기다리는 중") {
  progressState = createIdleProgress(label);
  stopProgressTimer();
  renderProgress();
}

function setProgressStage(stage, label) {
  if (!progressState.active && stage !== "idle") {
    progressState.active = true;
    progressState.startedAt = progressState.startedAt || performance.now();
  }
  progressState.stage = stage;
  progressState.label = label || stageLabel(stage);

  const order = ["queued", "planning", "tools", "response", "done"];
  const index = order.indexOf(stage);
  progressState.steps = progressState.steps.map((step) => {
    const stepIndex = order.indexOf(step.key);
    if (stage === "done") return { ...step, status: "completed" };
    if (stepIndex < index) return { ...step, status: "completed" };
    if (stepIndex === index) return { ...step, status: "inProgress" };
    return { ...step, status: "pending" };
  });

  ensureProgressTimer();
  renderProgress();
}

function completeProgress() {
  progressState.active = false;
  progressState.stage = "done";
  progressState.label = "완료";
  progressState.completedAt = performance.now();
  progressState.steps = progressState.steps.map((step) => ({ ...step, status: "completed" }));
  progressState.details = progressState.details.map((step) => (
    step.status === "inProgress" ? { ...step, status: "completed" } : step
  ));
  stopProgressTimer();
  renderProgress();
}

function failProgress(label = "실패") {
  progressState.active = false;
  progressState.label = `실패: ${label}`;
  progressState.completedAt = performance.now();
  progressState.steps = progressState.steps.map((step) => (
    step.status === "inProgress" ? { ...step, status: "failed" } : step
  ));
  progressState.details = progressState.details.map((step) => (
    step.status === "inProgress" ? { ...step, status: "failed" } : step
  ));
  stopProgressTimer();
  renderProgress();
}

function setPlanProgress(plan) {
  const normalized = Array.isArray(plan) ? plan : [];
  const planSteps = normalized.map((item, index) => ({
    key: `plan-${index}`,
    label: item.step || String(item),
    status: normalizeStepStatus(item.status),
    kind: "plan"
  }));
  const nonPlanSteps = progressState.details.filter((item) => item.kind !== "plan");
  progressState.details = [...planSteps, ...nonPlanSteps].slice(0, 8);
  renderProgress();
}

function handleProgressItem(item, phase) {
  if (!item?.type) return;

  if (item.type === "agentMessage") {
    setProgressStage("response", phase === "completed" ? "응답 정리 중" : "응답 작성 중");
    return;
  }

  if (item.type === "reasoning" || item.type === "plan") {
    setProgressStage("planning", phase === "completed" ? "계획 확인" : "계획 수립 중");
    return;
  }

  if (isToolItem(item.type)) {
    const status = phase === "completed" ? itemStatusToProgress(item) : "inProgress";
    setProgressStage("tools", `${toolKindLabel(item.type)} ${status === "completed" ? "완료" : "실행 중"}`);
    upsertProgressStep(toolItemLabel(item), status, item.id || item.type, "tool");
  }
}

function upsertProgressStep(label, status, key, kind = "tool") {
  const safeLabel = String(label || "작업").slice(0, 160);
  const id = `${kind}-${key || safeLabel}`;
  const next = { key: id, label: safeLabel, status: normalizeStepStatus(status), kind };
  const index = progressState.details.findIndex((item) => item.key === id);
  if (index >= 0) {
    progressState.details[index] = next;
  } else {
    progressState.details = [next, ...progressState.details].slice(0, 8);
  }
  renderProgress();
}

function renderProgress() {
  const percent = progressPercent();
  progressMetric.textContent = progressState.active
    ? stageLabel(progressState.stage)
    : progressState.stage === "done" ? "완료" : "대기";
  progressBarFill.style.width = `${percent}%`;
  progressBarFill.classList.toggle("active", progressState.active);
  progressBarFill.classList.toggle("complete", progressState.stage === "done");
  progressCurrent.textContent = progressState.label;
  progressElapsed.textContent = formatProgressElapsed();

  progressSteps.innerHTML = "";
  const visibleSteps = progressState.details.length ? progressState.details : progressState.steps;
  for (const step of visibleSteps) {
    const row = document.createElement("div");
    row.className = `progress-step ${normalizeStepStatus(step.status)}`;

    const marker = document.createElement("span");
    marker.className = "progress-step-marker";

    const label = document.createElement("strong");
    label.textContent = step.label;

    row.append(marker, label);
    progressSteps.append(row);
  }

  renderChatProgress();
}

function renderChatProgress() {
  messagesEl.querySelector(".chat-progress-row")?.remove();
  if (!progressState.active) return;

  const row = document.createElement("article");
  row.className = "chat-progress-row";

  const spinner = document.createElement("span");
  spinner.className = "chat-progress-spinner";
  spinner.setAttribute("aria-hidden", "true");

  const body = document.createElement("div");
  body.className = "chat-progress-body";

  const top = document.createElement("div");
  top.className = "chat-progress-top";

  const title = document.createElement("strong");
  title.textContent = progressState.label || "진행 중";

  const elapsed = document.createElement("span");
  elapsed.textContent = formatProgressElapsed();

  top.append(title, elapsed);

  const detail = document.createElement("p");
  const currentStep = progressState.details.find((step) => normalizeStepStatus(step.status) === "inProgress");
  detail.textContent = currentStep?.label || stageLabel(progressState.stage);

  const track = document.createElement("div");
  track.className = "chat-progress-track";
  const fill = document.createElement("span");
  fill.style.width = `${progressPercent()}%`;
  track.append(fill);

  body.append(top, detail, track);
  row.append(spinner, body);
  messagesEl.append(row);
}

function progressPercent() {
  if (progressState.stage === "done") return 100;
  const base = {
    idle: 0,
    queued: 12,
    planning: 34,
    tools: 62,
    response: 84
  }[progressState.stage] || 0;
  if (!progressState.active || !progressState.startedAt) return base;
  const elapsed = performance.now() - progressState.startedAt;
  const drift = Math.min(Math.floor(elapsed / 2500) * 3, 10);
  return Math.min(base + drift, 94);
}

function ensureProgressTimer() {
  if (progressTimer) return;
  progressTimer = window.setInterval(renderProgress, 1000);
}

function stopProgressTimer() {
  if (!progressTimer) return;
  window.clearInterval(progressTimer);
  progressTimer = null;
}

function formatProgressElapsed() {
  const end = progressState.completedAt || performance.now();
  if (!progressState.startedAt) return "-";
  return formatLatency(Math.max(0, Math.round(end - progressState.startedAt)));
}

function stageLabel(stage) {
  return {
    idle: "새 요청을 기다리는 중",
    queued: "요청 접수",
    planning: "계획 수립 중",
    tools: "도구 실행 중",
    response: "응답 작성 중",
    done: "완료"
  }[stage] || "진행 중";
}

function normalizeStepStatus(status) {
  if (status === "completed") return "completed";
  if (status === "inProgress" || status === "in_progress" || status === "running") return "inProgress";
  if (status === "failed" || status === "declined") return "failed";
  return "pending";
}

function isToolItem(type) {
  return [
    "commandExecution",
    "fileChange",
    "mcpToolCall",
    "dynamicToolCall",
    "collabAgentToolCall",
    "webSearch",
    "imageView",
    "imageGeneration",
    "contextCompaction"
  ].includes(type);
}

function itemStatusToProgress(item) {
  const status = item.status || (item.success === false ? "failed" : "completed");
  if (status === "failed" || status === "declined") return "failed";
  return "completed";
}

function toolKindLabel(type) {
  return {
    commandExecution: "명령",
    fileChange: "파일 변경",
    mcpToolCall: "MCP 도구",
    dynamicToolCall: "도구",
    collabAgentToolCall: "하위 작업",
    webSearch: "웹 검색",
    imageView: "이미지 확인",
    imageGeneration: "이미지 생성",
    contextCompaction: "컨텍스트 압축"
  }[type] || "도구";
}

function toolItemLabel(item) {
  if (item.type === "commandExecution") return item.command || "명령 실행";
  if (item.type === "fileChange") return `파일 변경 ${Array.isArray(item.changes) ? item.changes.length : ""}`.trim();
  if (item.type === "mcpToolCall") return `${item.server || "MCP"}:${item.tool || "tool"}`;
  if (item.type === "dynamicToolCall") return item.tool || "도구 호출";
  if (item.type === "collabAgentToolCall") return `하위 작업 ${item.tool || ""}`.trim();
  if (item.type === "webSearch") return item.query ? `웹 검색: ${item.query}` : "웹 검색";
  if (item.type === "imageGeneration") return "이미지 생성";
  if (item.type === "contextCompaction") return "컨텍스트 압축";
  return toolKindLabel(item.type);
}

function renderStats() {
  const userMessages = messages.filter((message) => message.role === "user");
  const assistantMessages = messages.filter((message) => message.role === "assistant");
  turnCount.textContent = String(userMessages.length);
  userCount.textContent = String(userMessages.length);
  assistantCount.textContent = String(assistantMessages.length);
  charCount.textContent = String(messages.reduce((sum, message) => sum + message.content.length, 0));
  eventLog.innerHTML = "";

  for (const item of events.slice(-8).reverse()) {
    const row = document.createElement("div");
    row.className = "event-item";
    row.textContent = item;
    eventLog.append(row);
  }
}

function renderTokenUsage(tokenUsage) {
  if (!tokenUsage) {
    tokenTotalMetric.textContent = "-";
    tokenRemainingCount.textContent = "-";
    tokenUsedPercent.textContent = "-";
    tokenWindowCount.textContent = "-";
    tokenGaugeFill.style.width = "0%";
    tokenMiniGaugeFill.style.width = "0%";
    lastTokenCount.textContent = "-";
    inputTokenCount.textContent = "-";
    outputTokenCount.textContent = "-";
    cachedTokenCount.textContent = "-";
    return;
  }

  const total = tokenUsage.total || {};
  const last = tokenUsage.last || {};
  const contextWindow = Number(tokenUsage.modelContextWindow || 0);
  const used = Number(total.totalTokens || 0);
  const remaining = Math.max(contextWindow - used, 0);
  const usedPercent = contextWindow > 0 ? Math.min((used / contextWindow) * 100, 100) : 0;

  tokenTotalMetric.textContent = formatNumber(total.totalTokens);
  tokenRemainingCount.textContent = contextWindow > 0 ? formatNumber(remaining) : "-";
  tokenUsedPercent.textContent = contextWindow > 0 ? `${usedPercent.toFixed(1)}% 사용` : "-";
  tokenWindowCount.textContent = contextWindow > 0 ? `한도 ${formatNumber(contextWindow)}` : "한도 -";
  tokenGaugeFill.style.width = `${usedPercent}%`;
  tokenMiniGaugeFill.style.width = `${usedPercent}%`;
  tokenGaugeFill.classList.toggle("warn", usedPercent >= 75);
  tokenMiniGaugeFill.classList.toggle("warn", usedPercent >= 75);
  tokenGaugeFill.classList.toggle("danger", usedPercent >= 90);
  tokenMiniGaugeFill.classList.toggle("danger", usedPercent >= 90);
  lastTokenCount.textContent = formatNumber(last.totalTokens);
  inputTokenCount.textContent = formatNumber(total.inputTokens);
  outputTokenCount.textContent = formatNumber(total.outputTokens);
  cachedTokenCount.textContent = formatNumber(total.cachedInputTokens);
}

function renderRateLimits(rateLimits) {
  const snapshot = getPrimaryRateLimit(rateLimits);
  if (!snapshot) {
    rateLimitMetric.textContent = "-";
    rateLimitMetric.removeAttribute("title");
    rateLimitMetric.removeAttribute("aria-label");
    rateLimitName.textContent = "리밋";
    rateLimitUsedPercent.textContent = "-";
    rateLimitWindow.textContent = "-";
    rateLimitReset.textContent = "-";
    rateLimitPrimary.textContent = "-";
    rateLimitSecondary.textContent = "-";
    rateLimitPlan.textContent = "-";
    rateLimitCredits.textContent = "-";
    rateLimitStatus.textContent = "-";
    rateLimitUpdatedAt.textContent = "-";
    rateLimitGaugeFill.style.width = "0%";
    rateLimitMiniGaugeFill.style.width = "0%";
    rateLimitGaugeFill.classList.remove("warn", "danger");
    rateLimitMiniGaugeFill.classList.remove("warn", "danger");
    return;
  }

  const primary = snapshot.primary || {};
  const secondary = snapshot.secondary || {};
  const currentWindow = primary.usedPercent === undefined ? secondary : primary;
  const usedPercent = clamp(Number(currentWindow.usedPercent || 0), 0, 100);
  const resetText = formatReset(currentWindow.resetsAt);
  const windowText = currentWindow.windowDurationMins ? `${formatDuration(currentWindow.windowDurationMins)} 창` : "기간 -";
  const status = snapshot.rateLimitReachedType || "정상";
  const summaryText = formatRateLimitSummary(primary, secondary, usedPercent);
  const updatedText = `마지막 수신 ${formatSnapshotTime(new Date())}`;

  rateLimitMetric.textContent = formatCompactRateLimitSummary(primary, secondary, usedPercent);
  rateLimitMetric.title = `${summaryText} · ${updatedText}`;
  rateLimitMetric.setAttribute("aria-label", `${summaryText} · ${updatedText}`);
  rateLimitName.textContent = snapshot.limitName || snapshot.limitId || "Codex";
  rateLimitUsedPercent.textContent = `${usedPercent.toFixed(1)}%`;
  rateLimitWindow.textContent = windowText;
  rateLimitReset.textContent = resetText;
  rateLimitPrimary.textContent = formatLimitWindow(primary);
  rateLimitSecondary.textContent = formatLimitWindow(secondary);
  rateLimitPlan.textContent = snapshot.planType || "-";
  rateLimitCredits.textContent = formatCredits(snapshot.credits);
  rateLimitStatus.textContent = status;
  rateLimitUpdatedAt.textContent = `${updatedText} · 갱신 시 즉시 반영`;
  rateLimitGaugeFill.style.width = `${usedPercent}%`;
  rateLimitMiniGaugeFill.style.width = `${usedPercent}%`;
  rateLimitGaugeFill.classList.toggle("warn", usedPercent >= 75);
  rateLimitMiniGaugeFill.classList.toggle("warn", usedPercent >= 75);
  rateLimitGaugeFill.classList.toggle("danger", usedPercent >= 90 || status !== "정상");
  rateLimitMiniGaugeFill.classList.toggle("danger", usedPercent >= 90 || status !== "정상");
}

async function refreshLimits() {
  refreshLimitsButton.disabled = true;
  refreshLimitsButton.textContent = "갱신 중...";
  addEvent("사용량 리밋 요청");
  renderStats();

  try {
    const response = await fetch("/api/limits", { method: "POST" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "사용량 리밋 조회 실패");
    renderRateLimits(data.rateLimits);
    addEvent("사용량 리밋 갱신");
    showToast("사용량을 갱신했습니다", rateLimitUpdatedAt.textContent || "");
  } catch (error) {
    addSystemMessage(`사용량 리밋 갱신 실패: ${error.message}`, "error");
    showToast("사용량 갱신 실패", error.message);
  } finally {
    refreshLimitsButton.disabled = false;
    refreshLimitsButton.textContent = "갱신";
    renderStats();
  }
}

function getPrimaryRateLimit(rateLimits) {
  if (!rateLimits) return null;
  if (rateLimits.rateLimitsByLimitId?.codex) return rateLimits.rateLimitsByLimitId.codex;
  if (rateLimits.rateLimits) return rateLimits.rateLimits;
  const first = Object.values(rateLimits.rateLimitsByLimitId || {})[0];
  return first || null;
}

function formatCredits(credits) {
  if (!credits) return "-";
  if (credits.unlimited) return "무제한";
  if (!credits.hasCredits) return "없음";
  return credits.balance || "보유";
}

function formatDuration(minutes) {
  const value = Number(minutes || 0);
  if (!value) return "-";
  if (value % 10080 === 0) return `${value / 10080}주`;
  if (value % 1440 === 0) return `${value / 1440}일`;
  if (value % 60 === 0) return `${value / 60}시간`;
  return `${value}분`;
}

function formatReset(value) {
  if (!value) return "리셋 -";
  const date = new Date(Number(value) * 1000);
  if (Number.isNaN(date.getTime())) return "리셋 -";
  return `리셋 ${date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}`;
}

function formatSnapshotTime(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return [
    `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`,
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())} 로컬`
  ].join(" ");
}

function formatLimitWindow(window) {
  if (
    !window ||
    (window.usedPercent === undefined &&
      window.windowDurationMins === undefined &&
      window.resetsAt === undefined)
  ) {
    return "-";
  }
  const duration = window.windowDurationMins ? formatDuration(window.windowDurationMins) : "기간 -";
  const used = `${Number(window.usedPercent || 0).toFixed(1)}%`;
  return `${used} · ${duration} · ${formatReset(window.resetsAt).replace("리셋 ", "")}`;
}

function formatRateLimitSummary(primary, secondary, fallbackPercent) {
  const primaryText = formatWindowPercent(primary);
  const secondaryText = formatWindowPercent(secondary);
  if (primaryText !== "-" && secondaryText !== "-") return `5시간 ${primaryText} · 주간 ${secondaryText}`;
  if (primaryText !== "-") return `5시간 ${primaryText}`;
  if (secondaryText !== "-") return `주간 ${secondaryText}`;
  return `${fallbackPercent.toFixed(0)}%`;
}

function formatCompactRateLimitSummary(primary, secondary, fallbackPercent) {
  const primaryText = formatCompactWindowPercent(primary, "5h");
  const secondaryText = formatCompactWindowPercent(secondary, "7d");
  if (primaryText !== "-" && secondaryText !== "-") return `${primaryText} / ${secondaryText}`;
  if (primaryText !== "-") return primaryText;
  if (secondaryText !== "-") return secondaryText;
  return `${fallbackPercent.toFixed(0)}%`;
}

function formatWindowPercent(window) {
  if (!window || window.usedPercent === undefined) return "-";
  return `${Number(window.usedPercent || 0).toFixed(0)}%`;
}

function formatCompactWindowPercent(window, fallbackLabel) {
  if (!window || window.usedPercent === undefined) return "-";
  const label = formatCompactDuration(window.windowDurationMins) || fallbackLabel;
  return `${label} ${Number(window.usedPercent || 0).toFixed(0)}%`;
}

function formatCompactDuration(minutes) {
  const value = Number(minutes || 0);
  if (!value) return "";
  if (value % 10080 === 0) return `${value / 10080}w`;
  if (value % 1440 === 0) return `${value / 1440}d`;
  if (value % 60 === 0) return `${value / 60}h`;
  return `${value}m`;
}

function addEvent(text) {
  const now = new Date();
  const time = now.toLocaleTimeString("ko-KR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });
  events.push(`${time} ${text}`);
}

function addSystemMessage(content, kind = "system") {
  messages.push({ role: "assistant", content, kind });
  addEvent("시스템 안내");
  renderMessages();
  renderStats();
}

function markDisconnected(reason) {
  ready = false;
  keyStatus.classList.remove("ready");
  keyStatus.classList.add("error");
  keyStatusText.textContent = reason;
  sessionState.textContent = "연결 안 됨";
  setReady(false, "연결 필요");
  addEvent(reason);
  renderStats();
}

function autoSizeInput() {
  input.style.height = "auto";
  input.style.height = `${Math.min(input.scrollHeight, 180)}px`;
}

function clearComposer() {
  input.value = "";
  autoSizeInput();
  requestAnimationFrame(() => {
    if (input.value) {
      input.value = "";
      autoSizeInput();
    }
  });
}

function submitCommand(command) {
  input.value = command;
  autoSizeInput();
  hideSlashPalette();
  form.requestSubmit();
}

function showToast(title, detail = "") {
  if (!toastRegion) return;
  window.clearTimeout(toastTimer);
  toastRegion.innerHTML = "";

  const toast = document.createElement("div");
  toast.className = "toast";
  const strong = document.createElement("strong");
  strong.textContent = title;
  toast.append(strong);
  if (detail) {
    const small = document.createElement("span");
    small.textContent = detail;
    toast.append(small);
  }
  toastRegion.append(toast);
  toastTimer = window.setTimeout(() => {
    toast.remove();
  }, 2800);
}

function formatLatency(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function formatNumber(value) {
  return Number(value || 0).toLocaleString("ko-KR");
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function shortId(id) {
  return id ? `${id.slice(0, 8)}...${id.slice(-4)}` : "-";
}
