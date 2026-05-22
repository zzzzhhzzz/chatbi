const state = {
  mode: "agent",
  dashboards: [],
  currentDashboard: null,
  currentDashboardId: "seed-sales-overview",
  conversationId: null,
  selectedChartId: null,
  filterState: {},
  trace: null,
  chatHistory: [
    {
      role: "assistant",
      content:
        "Agent Mode 已准备就绪。你可以直接问业务问题，我会生成正式 dashboard 并支持继续下钻。"
    }
  ],
  sampleQuestions: [],
  isSending: false,
  isSaving: false,
  toast: ""
};

function escapeHtml(input) {
  return String(input)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || "Request failed");
  }
  return payload;
}

function showToast(message) {
  state.toast = message;
  render();
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => {
    state.toast = "";
    render();
  }, 2600);
}

function renderLineChart(data) {
  const width = 640;
  const height = 220;
  const padding = 24;
  const max = Math.max(...data.map((item) => item.value), 1);
  const step = data.length > 1 ? (width - padding * 2) / (data.length - 1) : 0;

  const points = data
    .map((item, index) => {
      const x = padding + step * index;
      const y = height - padding - (item.value / max) * (height - padding * 2);
      return `${x},${y}`;
    })
    .join(" ");

  const circles = data
    .map((item, index) => {
      const x = padding + step * index;
      const y = height - padding - (item.value / max) * (height - padding * 2);
      return `<circle cx="${x}" cy="${y}" r="5" fill="#1d73d8"></circle>
        <text x="${x}" y="${height - 8}" text-anchor="middle" fill="#66758f" font-size="12">${escapeHtml(item.label)}</text>`;
    })
    .join("");

  return `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id="lineFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="rgba(29,115,216,0.22)"></stop>
          <stop offset="100%" stop-color="rgba(29,115,216,0.02)"></stop>
        </linearGradient>
      </defs>
      <polyline fill="none" stroke="#1d73d8" stroke-width="4" points="${points}"></polyline>
      ${circles}
    </svg>
  `;
}

function renderBarChart(data) {
  const max = Math.max(...data.map((item) => item.value), 1);
  return `
    <div class="chart-list">
      ${data
        .map(
          (item) => `
            <div class="bar-row">
              <div>${escapeHtml(item.label)}</div>
              <div class="bar-track">
                <div class="bar-fill" style="width:${(item.value / max) * 100}%"></div>
              </div>
              <div>${escapeHtml(item.annotation || "")}</div>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderGroupedChart(data) {
  const values = data.series.flatMap((item) => item.values);
  const max = Math.max(...values, 1);
  return `
    <div class="grouped-list">
      ${data.categories
        .map(
          (category, index) => `
            <div class="grouped-row">
              <strong>${escapeHtml(category)}</strong>
              <div class="grouped-bars">
                ${data.series
                  .map(
                    (series, seriesIndex) => `
                      <div class="grouped-bar">
                        <div class="series-label">${escapeHtml(series.name)}</div>
                        <div class="bar-track">
                          <div class="series-fill ${seriesIndex === 1 ? "secondary" : ""}" style="width:${(series.values[index] / max) * 100}%"></div>
                        </div>
                        <div>${Math.round(series.values[index]).toLocaleString()}</div>
                      </div>
                    `
                  )
                  .join("")}
              </div>
            </div>
          `
        )
        .join("")}
    </div>
  `;
}

function renderWidget(widget) {
  const classes = `card span-${widget.span || 6} ${widget.kind === "chart" ? "chart-card" : ""} ${
    state.selectedChartId === widget.id ? "active" : ""
  }`;
  const subtitle = widget.subtitle ? `<p>${escapeHtml(widget.subtitle)}</p>` : "";

  if (widget.kind === "kpi") {
    return `
      <section class="${classes}">
        <div class="card-header">
          <div>
            <h3>${escapeHtml(widget.title)}</h3>
            ${subtitle}
          </div>
        </div>
        <div class="kpi-value">${escapeHtml(widget.value)}</div>
        <div class="delta ${escapeHtml(widget.tone)}">${escapeHtml(widget.delta)}</div>
      </section>
    `;
  }

  if (widget.kind === "chart") {
    let body = "";
    if (widget.chartType === "line") {
      body = renderLineChart(widget.data);
    } else if (widget.chartType === "bar") {
      body = renderBarChart(widget.data);
    } else if (widget.chartType === "grouped-bar") {
      body = renderGroupedChart(widget.data);
    }

    return `
      <section class="${classes}" data-widget-id="${escapeHtml(widget.id)}">
        <div class="card-header">
          <div>
            <h3>${escapeHtml(widget.title)}</h3>
            ${subtitle}
          </div>
        </div>
        <div class="chart-frame">${body}</div>
      </section>
    `;
  }

  if (widget.kind === "insight" || widget.kind === "action-list") {
    return `
      <section class="${classes}">
        <div class="card-header">
          <div>
            <h3>${escapeHtml(widget.title)}</h3>
          </div>
        </div>
        <ol class="text-list">
          ${widget.items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
        </ol>
      </section>
    `;
  }

  return "";
}

function renderSidebar() {
  if (state.mode === "classic") {
    return `
      <aside class="sidebar">
        <section class="sidebar-section">
          <h2>Classic Mode</h2>
          <p>查看已保存 dashboard，模拟传统 BI 的资产浏览方式。</p>
        </section>
        <section class="sidebar-section">
          <h3>Dashboards</h3>
          <div class="dashboard-list">
            ${state.dashboards
              .map(
                (dashboard) => `
                  <button data-dashboard-id="${escapeHtml(dashboard.id)}" class="${
                    state.currentDashboardId === dashboard.id ? "active" : ""
                  }">
                    <strong>${escapeHtml(dashboard.title)}</strong><br />
                    <small>${dashboard.savedAt === "seed" ? "Seed dashboard" : new Date(dashboard.savedAt).toLocaleString()}</small>
                  </button>
                `
              )
              .join("")}
          </div>
        </section>
      </aside>
    `;
  }

  return `
    <aside class="sidebar">
      <section class="sidebar-section">
        <h2>Agent Mode</h2>
        <p>直接输入业务问题，系统会生成或更新正式 dashboard。</p>
      </section>
      <section class="sidebar-section">
        <h3>Conversation</h3>
        <div class="chat-history">
          ${state.chatHistory
            .map(
              (message) => `
                <div class="message ${escapeHtml(message.role)}">
                  <div class="message-role">${escapeHtml(message.role)}</div>
                  <div>${escapeHtml(message.content)}</div>
                </div>
              `
            )
            .join("")}
        </div>
      </section>
      <section class="sidebar-section">
        <h3>Suggested Questions</h3>
        <div class="sample-questions">
          ${state.sampleQuestions
            .map(
              (question) => `
                <button class="sample-pill" data-sample-question="${escapeHtml(question)}">${escapeHtml(question)}</button>
              `
            )
            .join("")}
        </div>
      </section>
      <section class="sidebar-section">
        <h3>Compose</h3>
        <form class="compose" id="chat-form">
          <textarea id="chat-input" placeholder="例如：为什么华东下滑？">${""}</textarea>
          <div class="selected-chart">
            ${
              state.selectedChartId
                ? `当前图表上下文：${escapeHtml(state.selectedChartId)}`
                : "未选中图表，默认使用整个 dashboard 作为上下文"
            }
          </div>
          <div class="compose-actions">
            <button type="button" class="ghost-button" id="reset-context">清空图表上下文</button>
            <button type="submit" class="primary-button" ${state.isSending ? "disabled" : ""}>
              ${state.isSending ? "Agent is thinking..." : "Ask Agent"}
            </button>
          </div>
        </form>
      </section>
    </aside>
  `;
}

function renderTraceEvidence(trace) {
  const evidence = trace.evidence || {};
  const queryPlan = evidence.queryPlan;
  const sql =
    queryPlan?.sql ||
    queryPlan?.current?.sql ||
    "";
  const queryPlanBlock = sql
    ? `
      <details class="trace-query">
        <summary>Query Plan</summary>
        <pre>${escapeHtml(sql)}</pre>
      </details>
    `
    : "";

  if (Array.isArray(evidence.topDrivers) && evidence.topDrivers.length) {
    return `
      <div class="trace-evidence">
        ${evidence.topDrivers
          .slice(0, 3)
          .map(
            (driver) => `
              <div class="driver-row">
                <span>${escapeHtml(driver.label)}</span>
                <strong>${escapeHtml(driver.formattedDelta)}</strong>
                <small>${escapeHtml(driver.formattedDeltaPercent)}</small>
              </div>
            `
          )
          .join("")}
      </div>
      ${queryPlanBlock}
    `;
  }

  if (Array.isArray(evidence.rankings) && evidence.rankings.length) {
    return `
      <div class="trace-evidence">
        ${evidence.rankings
          .slice(0, 4)
          .map(
            (item, index) => `
              <div class="driver-row">
                <span>${index + 1}. ${escapeHtml(item.label)}</span>
                <strong>${escapeHtml(item.formattedMetricValue)}</strong>
                <small>${escapeHtml(evidence.metricLabel || item.metric)}</small>
              </div>
            `
          )
          .join("")}
      </div>
      ${queryPlanBlock}
    `;
  }

  if (evidence.saveTarget) {
    return `
      <div class="trace-evidence">
        <div class="driver-row">
          <span>${escapeHtml(evidence.saveTarget.dashboardTitle)}</span>
          <strong>${escapeHtml(evidence.saveTarget.endpoint)}</strong>
          <small>${escapeHtml(`${evidence.saveTarget.widgetCount} widgets`)}</small>
        </div>
      </div>
    `;
  }

  if (evidence.reason) {
    return `<div class="trace-evidence muted-evidence">${escapeHtml(evidence.reason)}</div>`;
  }

  return "";
}

function renderTraceOperations(trace) {
  const model = trace.model
    ? `<span>Model: ${escapeHtml(trace.model.provider)} / ${escapeHtml(trace.model.model)}</span>`
    : "";
  const repair = trace.llmPlan?.repair?.applied
    ? `<span>Repair: ${escapeHtml(trace.llmPlan.repair.reason)}</span>`
    : "";
  const fallback = trace.llmFallback?.applied
    ? `<span>Fallback: ${escapeHtml(trace.llmFallback.reason)}</span>`
    : "";
  const operationBadges = [model, repair, fallback].filter(Boolean).join("");
  const toolExecutions = Array.isArray(trace.toolExecutions) ? trace.toolExecutions : [];
  const toolsBlock = toolExecutions.length
    ? `
      <details class="trace-tools">
        <summary>Tool Executions</summary>
        <div class="trace-tool-list">
          ${toolExecutions
            .map(
              (execution) => `
                <div class="trace-tool-row">
                  <span>${escapeHtml(execution.tool)}</span>
                  <strong>${escapeHtml(execution.status)}</strong>
                </div>
              `
            )
            .join("")}
        </div>
      </details>
    `
    : "";

  if (!operationBadges && !toolsBlock) {
    return "";
  }

  return `
    <div class="trace-ops">${operationBadges}</div>
    ${toolsBlock}
  `;
}

function renderTraceCard() {
  if (!state.trace) {
    return `
      <section class="trace-card">
        <strong>Trace</strong>
        <p>Agent 会在这里展示识别到的指标、维度和生成依据。</p>
      </section>
    `;
  }

  return `
    <section class="trace-card">
      <div class="trace-header">
        <strong>Trace</strong>
        <span>${escapeHtml(Math.round((state.trace.confidence || 0) * 100))}% confidence</span>
      </div>
      <div class="trace-plan">
        ${(state.trace.plan || []).map((step) => `<span>${escapeHtml(step)}</span>`).join("")}
      </div>
      <div class="trace-meta">
        <span>Metric: ${escapeHtml((state.trace.recognizedMetrics || []).join(", ") || "n/a")}</span>
        <span>Dimensions: ${escapeHtml((state.trace.recognizedDimensions || []).join(", ") || "n/a")}</span>
        <span>Time: ${escapeHtml(state.trace.recognizedTimeRange || "n/a")}</span>
      </div>
      ${renderTraceOperations(state.trace)}
      ${renderTraceEvidence(state.trace)}
    </section>
  `;
}

function renderMain() {
  const dashboard = state.currentDashboard;

  if (!dashboard) {
    return `<main class="main"><div class="booting">Loading dashboard...</div></main>`;
  }

  return `
    <main class="main">
      <section class="hero">
        <div class="hero-top">
          <div>
            <div class="hero-label">Superset Agent Mode Demo</div>
            <h2>${escapeHtml(dashboard.title)}</h2>
            <p>${escapeHtml(dashboard.subtitle || "")}</p>
          </div>
          <div>
            <button class="secondary-button" id="save-dashboard" ${
              state.mode === "classic" || state.isSaving ? "disabled" : ""
            }>
              ${state.isSaving ? "Saving..." : "Save As Dashboard"}
            </button>
          </div>
        </div>
        <div class="badge-row">
          ${(dashboard.badges || []).map((badge) => `<span class="badge">${escapeHtml(badge)}</span>`).join("")}
        </div>
        <div class="filter-row">
          ${(dashboard.filters || [])
            .map((filter) => `<span class="filter-pill">${escapeHtml(filter.label)}: ${escapeHtml(filter.value)}</span>`)
            .join("")}
        </div>
        ${state.mode === "agent" ? renderTraceCard() : ""}
      </section>
      <section class="status-bar">
        <div>
          <strong>${state.mode === "agent" ? "Agent-generated Dashboard" : "Classic Dashboard Asset"}</strong>
          <div class="status-note">
            ${
              state.mode === "agent"
                ? "点击任意图表后继续追问，Agent 会继承当前上下文。"
                : "这部分模拟 Superset 的传统 dashboard 浏览体验。"
            }
          </div>
        </div>
        <div class="status-note">Active dashboard: ${escapeHtml(state.currentDashboardId)}</div>
      </section>
      <section class="grid">
        ${dashboard.widgets.map((widget) => renderWidget(widget)).join("")}
      </section>
    </main>
  `;
}

function render() {
  const app = document.getElementById("app");
  app.innerHTML = `
    <header class="topbar">
      <div class="brand">
        <div class="brand-mark">SA</div>
        <div>
          <h1>Superset Agent</h1>
          <p>Classic BI structure, evolved with conversational dashboard generation</p>
        </div>
      </div>
      <div class="topbar-actions">
        <div class="mode-toggle">
          <button class="${state.mode === "classic" ? "active" : ""}" data-switch-mode="classic">Classic Mode</button>
          <button class="${state.mode === "agent" ? "active" : ""}" data-switch-mode="agent">Agent Mode</button>
        </div>
      </div>
    </header>
    <section class="content">
      ${renderSidebar()}
      ${renderMain()}
    </section>
    ${state.toast ? `<div class="toast">${escapeHtml(state.toast)}</div>` : ""}
  `;
  bindEvents();
}

async function boot() {
  const payload = await fetchJson("/api/v1/demo/bootstrap");
  state.currentDashboard = payload.defaultDashboard;
  state.sampleQuestions = payload.sampleQuestions;
  state.dashboards = payload.dashboards;
  render();
}

async function sendMessage(message) {
  if (!message.trim()) {
    return;
  }

  state.isSending = true;
  state.chatHistory.push({ role: "user", content: message });
  render();

  try {
    const payload = await fetchJson("/api/v1/agent/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message,
        conversation_id: state.conversationId,
        active_dashboard_id: state.currentDashboardId,
        selected_chart_id: state.selectedChartId,
        filter_state: state.filterState
      })
    });

    state.conversationId = payload.conversation_id;
    state.chatHistory.push({ role: "assistant", content: payload.reply });
    state.currentDashboard = payload.dashboard_patch.dashboard;
    state.currentDashboardId = "agent-working-copy";
    state.sampleQuestions = payload.suggested_questions;
    state.trace = payload.trace;
  } catch (error) {
    state.chatHistory.push({
      role: "assistant",
      content: `Agent 遇到了问题：${error.message}`
    });
  } finally {
    state.isSending = false;
    render();
  }
}

async function saveDashboard() {
  if (!state.currentDashboard) {
    return;
  }

  const title = window.prompt("Dashboard title", `${state.currentDashboard.title} - Saved`);
  if (!title) {
    return;
  }

  state.isSaving = true;
  render();

  try {
    const payload = await fetchJson("/api/v1/agent/save-dashboard", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        conversation_id: state.conversationId,
        title,
        dashboard_spec: state.currentDashboard
      })
    });

    state.dashboards = [
      {
        id: payload.dashboard_id,
        title,
        savedAt: new Date().toISOString(),
        chartIds: payload.chart_ids
      },
      ...state.dashboards
    ];
    showToast("Dashboard saved. Switch to Classic Mode to review it.");
  } catch (error) {
    showToast(`Save failed: ${error.message}`);
  } finally {
    state.isSaving = false;
    render();
  }
}

async function loadDashboard(id) {
  const payload = await fetchJson(`/api/v1/dashboards/${id}`);
  state.currentDashboard = payload.dashboard;
  state.currentDashboardId = id;
  state.selectedChartId = null;
  render();
}

function bindEvents() {
  document.querySelectorAll("[data-switch-mode]").forEach((button) => {
    button.addEventListener("click", () => {
      state.mode = button.dataset.switchMode;
      render();
    });
  });

  document.querySelectorAll("[data-sample-question]").forEach((button) => {
    button.addEventListener("click", () => {
      sendMessage(button.dataset.sampleQuestion);
    });
  });

  document.querySelectorAll("[data-dashboard-id]").forEach((button) => {
    button.addEventListener("click", () => {
      loadDashboard(button.dataset.dashboardId);
    });
  });

  const form = document.getElementById("chat-form");
  if (form) {
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const input = document.getElementById("chat-input");
      const message = input.value;
      input.value = "";
      sendMessage(message);
    });
  }

  const saveButton = document.getElementById("save-dashboard");
  if (saveButton) {
    saveButton.addEventListener("click", saveDashboard);
  }

  const resetContextButton = document.getElementById("reset-context");
  if (resetContextButton) {
    resetContextButton.addEventListener("click", () => {
      state.selectedChartId = null;
      render();
    });
  }

  document.querySelectorAll("[data-widget-id]").forEach((card) => {
    card.addEventListener("click", () => {
      state.selectedChartId = card.dataset.widgetId;
      showToast(`Chart context set to ${card.dataset.widgetId}`);
      render();
    });
  });
}

boot().catch((error) => {
  document.getElementById("app").innerHTML = `<div class="booting">Boot failed: ${escapeHtml(error.message)}</div>`;
});
