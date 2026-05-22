"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createAppServer } = require("../server");

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${address.port}`);
    });
  });
}

function close(server) {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

async function postJson(baseUrl, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  assert.equal(response.ok, true);
  return response.json();
}

test("agent HTTP API supports ranking and save workflows", async () => {
  const server = createAppServer();
  const baseUrl = await listen(server);

  try {
    const bootstrapResponse = await fetch(`${baseUrl}/api/v1/demo/bootstrap`);
    const bootstrap = await bootstrapResponse.json();
    assert.equal(bootstrapResponse.ok, true);
    assert.equal(bootstrap.defaultDashboard.title, "Sales Command Center");

    const capabilitiesResponse = await fetch(`${baseUrl}/api/v1/agent/capabilities`);
    const capabilities = await capabilitiesResponse.json();
    assert.equal(capabilitiesResponse.ok, true);
    assert.ok(capabilities.intents.includes("product_driver_analysis"));
    assert.ok(capabilities.intents.includes("region_conversion_ranking"));
    assert.ok(capabilities.traceFields.includes("evidence"));
    assert.ok(capabilities.traceFields.includes("toolExecutions"));
    assert.ok(capabilities.traceFields.includes("llmFallback"));
    assert.equal(capabilities.modelProviders.preferred, "deepseek");
    assert.ok(capabilities.modelProviders.supported.includes("deepseek"));
    assert.equal(capabilities.dataSources.preferred, "superset");
    assert.ok(capabilities.dataSources.supported.includes("superset_dataset"));
    assert.ok(capabilities.dataSources.env.superset.includes("SUPERSET_DATASET_ID"));

    const ranking = await postJson(baseUrl, "/api/v1/agent/chat", {
      message: "哪个区域线上转化更高？"
    });
    assert.equal(ranking.intent, "region_conversion_ranking");
    assert.equal(ranking.trace.evidence.rankings[0].label, "华南");

    const save = await postJson(baseUrl, "/api/v1/agent/chat", {
      message: "保存当前 dashboard",
      conversation_id: ranking.conversation_id
    });
    assert.equal(save.intent, "save_request");
    assert.equal(save.dashboard_patch.operation, "keep");

    const chartContext = await postJson(baseUrl, "/api/v1/agent/chat", {
      message: "哪个影响最大？",
      selected_chart_id: "chart-product"
    });
    assert.equal(chartContext.intent, "product_driver_analysis");
    assert.equal(chartContext.trace.selectedChart, "chart-product");
  } finally {
    await close(server);
  }
});
