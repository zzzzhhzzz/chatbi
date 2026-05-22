"use strict";

const fs = require("fs");
const http = require("http");
const path = require("path");
const { buildDefaultDashboard, getAgentCapabilities, runAgentAsync } = require("./lib/agentEngine");
const { createDashboard, getDashboard, listDashboards } = require("./lib/stateStore");
const { SAMPLE_QUESTIONS } = require("./lib/seedData");

const PORT = Number(process.env.PORT || 8000);
const PUBLIC_DIR = path.join(__dirname, "public");

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8"
  });
  response.end(JSON.stringify(payload));
}

function sendFile(response, filePath) {
  const ext = path.extname(filePath);
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8"
  };

  fs.readFile(filePath, (error, content) => {
    if (error) {
      sendJson(response, 404, { error: "Not found" });
      return;
    }

    response.writeHead(200, {
      "Content-Type": types[ext] || "text/plain; charset=utf-8"
    });
    response.end(content);
  });
}

const MAX_BODY_SIZE = 1 * 1024 * 1024; // 1MB

function readRequestBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_SIZE) {
        reject(new Error("Request body too large"));
        request.destroy();
        return;
      }
      body += chunk;
    });
    request.on("end", () => {
      if (!body) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch (error) {
        reject(error);
      }
    });
    request.on("error", reject);
  });
}

function handleStatic(request, response) {
  const urlPath = request.url.split("?")[0];
  const safePath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const resolvedPath = path.resolve(PUBLIC_DIR, safePath);

  if (!resolvedPath.startsWith(path.resolve(PUBLIC_DIR))) {
    sendJson(response, 403, { error: "Forbidden" });
    return;
  }

  sendFile(response, resolvedPath);
}

function listDashboardSummaries() {
  return [
    {
      id: "seed-sales-overview",
      title: "Sales Command Center",
      savedAt: "seed",
      chartIds: buildDefaultDashboard().widgets
        .filter((widget) => widget.kind === "chart")
        .map((widget) => widget.id)
    },
    ...listDashboards().map((dashboard) => ({
      id: dashboard.id,
      title: dashboard.title,
      savedAt: dashboard.savedAt,
      chartIds: dashboard.chartIds
    }))
  ];
}

function handleBootstrap(response) {
  sendJson(response, 200, {
    defaultDashboard: buildDefaultDashboard(),
    dashboards: listDashboardSummaries(),
    sampleQuestions: SAMPLE_QUESTIONS
  });
}

function handleCapabilities(response) {
  sendJson(response, 200, getAgentCapabilities());
}

async function handleChat(request, response) {
  try {
    const body = await readRequestBody(request);
    const result = await runAgentAsync(body);
    sendJson(response, 200, result);
  } catch (error) {
    sendJson(response, 400, {
      error: "Invalid chat payload"
    });
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function handleSaveDashboard(request, response) {
  try {
    const body = await readRequestBody(request);
    const title = escapeHtml(body.title || "Agent Generated Dashboard");
    const spec = body.dashboard_spec;

    if (!spec || !Array.isArray(spec.widgets)) {
      sendJson(response, 400, { error: "dashboard_spec.widgets is required" });
      return;
    }

    const chartIds = spec.widgets
      .filter((widget) => widget.kind === "chart")
      .map((widget) => widget.id);

    const dashboard = createDashboard({
      title,
      chartIds,
      spec
    });

    sendJson(response, 200, {
      dashboard_id: dashboard.id,
      chart_ids: chartIds
    });
  } catch (error) {
    sendJson(response, 400, {
      error: "Invalid save payload"
    });
  }
}

function handleGetDashboard(request, response) {
  const id = request.url.split("/").pop();
  if (id === "seed-sales-overview") {
    sendJson(response, 200, { dashboard: buildDefaultDashboard() });
    return;
  }

  const dashboard = getDashboard(id);
  if (!dashboard) {
    sendJson(response, 404, { error: "Dashboard not found" });
    return;
  }

  sendJson(response, 200, { dashboard: dashboard.spec });
}

function requestHandler(request, response) {
  if (request.method === "GET" && request.url === "/api/v1/demo/bootstrap") {
    handleBootstrap(response);
    return;
  }

  if (request.method === "GET" && request.url === "/api/v1/agent/capabilities") {
    handleCapabilities(response);
    return;
  }

  if (request.method === "GET" && request.url.startsWith("/api/v1/dashboards/")) {
    handleGetDashboard(request, response);
    return;
  }

  if (request.method === "POST" && request.url === "/api/v1/agent/chat") {
    handleChat(request, response);
    return;
  }

  if (request.method === "POST" && request.url === "/api/v1/agent/save-dashboard") {
    handleSaveDashboard(request, response);
    return;
  }

  if (request.method === "GET") {
    handleStatic(request, response);
    return;
  }

  sendJson(response, 404, { error: "Not found" });
}

function createAppServer() {
  return http.createServer(requestHandler);
}

function startServer(port, allowFallback) {
  const server = createAppServer();

  server.once("error", (error) => {
    if (allowFallback && error.code === "EADDRINUSE") {
      // eslint-disable-next-line no-console
      console.log(`Port ${port} is busy, retrying on http://127.0.0.1:8123`);
      startServer(8123, false);
      return;
    }

    throw error;
  });

  server.listen(port, "127.0.0.1", () => {
    // eslint-disable-next-line no-console
    console.log(`Superset Agent demo running at http://127.0.0.1:${port}`);
  });

  return server;
}

if (require.main === module) {
  startServer(PORT, PORT === 8000);
}

module.exports = {
  createAppServer,
  requestHandler,
  startServer
};
