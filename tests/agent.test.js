"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildDefaultDashboard, runAgent } = require("../lib/agentEngine");

test("default dashboard exposes a stable widget layout", () => {
  const dashboard = buildDefaultDashboard();
  assert.equal(dashboard.title, "Sales Command Center");
  assert.ok(Array.isArray(dashboard.widgets));
  assert.equal(dashboard.widgets.length, 10);
});

test("agent chat inherits context across turns", () => {
  const first = runAgent({
    message: "为什么华东下滑？"
  });

  assert.equal(first.intent, "anomaly_breakdown");
  assert.equal(first.trace.appliedFilters.region, "east");

  const second = runAgent({
    message: "对比线上和线下渠道",
    conversation_id: first.conversation_id
  });

  assert.equal(second.intent, "channel_compare");
  assert.equal(second.trace.appliedFilters.region, "east");
});

test("unsupported input degrades gracefully", () => {
  const response = runAgent({
    message: "帮我分析研发招聘效率"
  });

  assert.equal(response.intent, "unsupported");
  assert.ok(response.reply.includes("只支持销售经营分析域"));
});

test("agent answers product-line driver follow-up with evidence", () => {
  const first = runAgent({
    message: "为什么华东下滑？"
  });

  const response = runAgent({
    message: "华东哪个产品线影响最大？",
    conversation_id: first.conversation_id
  });

  assert.equal(response.intent, "product_driver_analysis");
  assert.equal(response.trace.appliedFilters.region, "east");
  assert.ok(response.reply.includes("BI Studio"));
  assert.ok(Array.isArray(response.trace.plan));
  assert.ok(response.trace.plan.includes("rank_dimension_drivers"));
  assert.ok(response.trace.evidence.topDrivers[0].label);
  assert.equal(response.trace.evidence.queryPlan.type, "comparison");
  assert.ok(response.trace.evidence.queryPlan.current.sql.includes("GROUP BY product_line"));
  assert.ok(response.trace.confidence >= 0.7);
});

test("agent can reset inherited filters when returning to overview", () => {
  const first = runAgent({
    message: "为什么华东下滑？"
  });

  const response = runAgent({
    message: "回到销售总览",
    conversation_id: first.conversation_id
  });

  assert.equal(response.intent, "overview");
  assert.deepEqual(response.trace.appliedFilters, {});
  assert.equal(response.dashboard_patch.dashboard.title, "Sales Command Center");
});

test("save request is handled as an explicit workflow intent", () => {
  const response = runAgent({
    message: "保存当前 dashboard"
  });

  assert.equal(response.intent, "save_request");
  assert.equal(response.dashboard_patch.operation, "keep");
  assert.ok(response.reply.includes("保存"));
  assert.ok(response.trace.plan.includes("handoff_to_save_dashboard_api"));
});

test("agent ranks regions by online conversion rate", () => {
  const response = runAgent({
    message: "哪个区域线上转化更高？"
  });

  assert.equal(response.intent, "region_conversion_ranking");
  assert.equal(response.trace.appliedFilters.channel, "online");
  assert.equal(response.trace.appliedFilters.region, undefined);
  assert.ok(response.trace.recognizedDimensions.includes("region"));
  assert.ok(response.trace.plan.includes("rank_dimension_metric"));
  assert.ok(response.trace.evidence.rankings[0].label);
  assert.equal(response.trace.evidence.queryPlan.type, "ranking");
  assert.ok(response.trace.evidence.queryPlan.sql.includes("GROUP BY region"));
  assert.ok(response.trace.runtimeSteps.some((step) => step.tool === "data.rankDimensionMetric"));
  assert.ok(
    response.trace.evidence.rankings[0].metricValue >=
      response.trace.evidence.rankings[1].metricValue
  );
  assert.ok(response.reply.includes(response.trace.evidence.rankings[0].label));
});

test("region ranking broadens prior region context before ranking", () => {
  const first = runAgent({
    message: "为什么华东下滑？"
  });

  const response = runAgent({
    message: "哪个区域线上转化更高？",
    conversation_id: first.conversation_id
  });

  assert.equal(response.intent, "region_conversion_ranking");
  assert.deepEqual(response.trace.appliedFilters, { channel: "online" });
});

test("selected product chart disambiguates short follow-up", () => {
  const response = runAgent({
    message: "哪个影响最大？",
    selected_chart_id: "chart-product"
  });

  assert.equal(response.intent, "product_driver_analysis");
  assert.equal(response.trace.selectedChart, "chart-product");
  assert.ok(response.trace.recognizedDimensions.includes("productLine"));
});

test("selected region chart disambiguates short ranking follow-up", () => {
  const response = runAgent({
    message: "哪个转化更高？",
    selected_chart_id: "chart-region"
  });

  assert.equal(response.intent, "region_conversion_ranking");
  assert.equal(response.trace.selectedChart, "chart-region");
  assert.ok(response.trace.recognizedDimensions.includes("region"));
});

test("agent asks for clarification on ambiguous analysis request", () => {
  const response = runAgent({
    message: "帮我看看哪里有问题"
  });

  assert.equal(response.intent, "clarify");
  assert.equal(response.dashboard_patch.operation, "keep");
  assert.ok(response.reply.includes("哪个指标"));
  assert.ok(response.trace.runtimeSteps.at(-1).type, "clarify");
  assert.ok(response.clarification_questions.length >= 2);
});
