"use strict";

const assert = require("node:assert/strict");

const BASE_URL = process.env.CHATBI_BASE_URL || "http://127.0.0.1:8000";

async function getJson(path) {
  const response = await fetch(`${BASE_URL}${path}`);
  const payload = await response.json();
  assert.equal(response.ok, true, `${path} returned ${response.status}`);
  return payload;
}

async function postJson(path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });
  const payload = await response.json();
  assert.equal(response.ok, true, `${path} returned ${response.status}`);
  return payload;
}

async function main() {
  const bootstrap = await getJson("/api/v1/demo/bootstrap");
  assert.equal(bootstrap.defaultDashboard.title, "Sales Command Center");
  assert.ok(Array.isArray(bootstrap.sampleQuestions));

  const capabilities = await getJson("/api/v1/agent/capabilities");
  assert.ok(capabilities.intents.includes("product_driver_analysis"));
  assert.ok(capabilities.intents.includes("region_conversion_ranking"));
  assert.ok(capabilities.traceFields.includes("evidence"));

  const anomaly = await postJson("/api/v1/agent/chat", {
    message: "为什么华东下滑？"
  });
  assert.equal(anomaly.intent, "anomaly_breakdown");
  assert.equal(anomaly.trace.appliedFilters.region, "east");

  const product = await postJson("/api/v1/agent/chat", {
    message: "华东哪个产品线影响最大？",
    conversation_id: anomaly.conversation_id
  });
  assert.equal(product.intent, "product_driver_analysis");
  assert.ok(product.trace.plan.includes("rank_dimension_drivers"));
  assert.ok(product.trace.evidence.topDrivers[0].label);
  assert.ok(product.trace.evidence.queryPlan.current.sql.includes("GROUP BY product_line"));

  const region = await postJson("/api/v1/agent/chat", {
    message: "哪个区域线上转化更高？",
    conversation_id: anomaly.conversation_id
  });
  assert.equal(region.intent, "region_conversion_ranking");
  assert.deepEqual(region.trace.appliedFilters, { channel: "online" });
  assert.ok(region.trace.plan.includes("rank_dimension_metric"));
  assert.ok(region.trace.evidence.rankings[0].formattedMetricValue);
  assert.ok(region.trace.evidence.queryPlan.sql.includes("GROUP BY region"));

  const save = await postJson("/api/v1/agent/chat", {
    message: "保存当前 dashboard",
    conversation_id: anomaly.conversation_id
  });
  assert.equal(save.intent, "save_request");
  assert.equal(save.dashboard_patch.operation, "keep");

  const chartContext = await postJson("/api/v1/agent/chat", {
    message: "哪个影响最大？",
    selected_chart_id: "chart-product"
  });
  assert.equal(chartContext.intent, "product_driver_analysis");
  assert.equal(chartContext.trace.selectedChart, "chart-product");

  const clarification = await postJson("/api/v1/agent/chat", {
    message: "帮我看看哪里有问题"
  });
  assert.equal(clarification.intent, "clarify");
  assert.ok(clarification.trace.runtimeSteps.at(-1).type === "clarify");

  console.log(
    JSON.stringify(
      {
        status: "ok",
        baseUrl: BASE_URL,
        checked: [
          "bootstrap",
          "capabilities",
          "anomaly_breakdown",
          "product_driver_analysis",
          "region_conversion_ranking",
          "save_request",
          "selected_chart_context",
          "clarification"
        ]
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
