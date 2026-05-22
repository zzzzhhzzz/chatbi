"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { executeAgentToolPlan, executeAgentToolPlanAsync } = require("../lib/agentToolExecutor");
const { createFakeModelProvider } = require("../lib/modelProvider");
const { createLLMPlanner } = require("../lib/llmPlanner");
const { runAgentAsync } = require("../lib/agentEngine");

test("tool executor runs LLM ranking tool plan and returns evidence", () => {
  const result = executeAgentToolPlan({
    intent: "region_conversion_ranking",
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [
      {
        tool: "semantic.buildRankingQueryPlan",
        purpose: "compile ranking SQL"
      },
      {
        tool: "data.rankDimensionMetric",
        purpose: "rank regions"
      }
    ]
  });

  assert.equal(result.status, "completed");
  assert.equal(result.executions.length, 2);
  assert.equal(result.executions[0].tool, "semantic.buildRankingQueryPlan");
  assert.equal(result.executions[1].tool, "data.rankDimensionMetric");
  assert.equal(result.evidence.queryPlan.type, "ranking");
  assert.ok(result.evidence.queryPlan.sql.includes("GROUP BY region"));
  assert.equal(result.evidence.rankings[0].label, "华南");
});

test("tool executor runs LLM product driver tool plan and returns evidence", () => {
  const result = executeAgentToolPlan({
    intent: "product_driver_analysis",
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {
        region: "east"
      }
    },
    toolPlan: [
      {
        tool: "semantic.buildComparisonQueryPlan",
        purpose: "compile comparison SQL"
      },
      {
        tool: "data.rankDimensionDrivers",
        purpose: "rank product drivers"
      }
    ]
  });

  assert.equal(result.status, "completed");
  assert.equal(result.evidence.queryPlan.type, "comparison");
  assert.ok(result.evidence.queryPlan.current.sql.includes("GROUP BY product_line"));
  assert.equal(result.evidence.topDrivers[0].label, "Analytics Cloud");
});

test("tool executor uses channel dimension for LLM channel comparison plans", () => {
  const result = executeAgentToolPlan({
    intent: "channel_compare",
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [
      {
        tool: "semantic.buildComparisonQueryPlan",
        purpose: "compile channel comparison SQL"
      },
      {
        tool: "data.rankDimensionDrivers",
        purpose: "rank channel changes"
      }
    ]
  });

  assert.equal(result.status, "completed");
  assert.equal(result.evidence.queryPlan.dimension, "channel");
  assert.ok(result.evidence.queryPlan.current.sql.includes("GROUP BY channel"));
  assert.equal(result.evidence.channelDrivers.dimension, "channel");
});

test("async agent trace includes executed LLM tool outputs", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "region_conversion_ranking",
    confidence: 0.93,
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [
      {
        tool: "semantic.buildRankingQueryPlan",
        purpose: "compile grouped SQL"
      },
      {
        tool: "data.rankDimensionMetric",
        purpose: "rank regions"
      }
    ],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "Use the semantic layer and ranking tool."
  });

  const response = await runAgentAsync({
    message: "哪个区域线上转化更高？",
    model_provider: modelProvider
  });

  assert.equal(response.trace.toolExecutions.length, 2);
  assert.equal(response.trace.toolExecutions[0].status, "completed");
  assert.ok(response.trace.toolExecutions[0].output.sql.includes("GROUP BY region"));
  assert.equal(response.trace.evidence.source, "llm_tool_executor");
});

test("async tool executor can use external data connector evidence", async () => {
  const connectorCalls = [];
  const dataConnector = {
    type: "superset",
    async rankDimensionMetric(input) {
      connectorCalls.push(input);
      return {
        source: "superset",
        dimension: input.dimension,
        metric: input.context.metric,
        metricLabel: "转化率",
        rankings: [
          {
            id: "south",
            label: "华南",
            metric: "conversion_rate",
            metricValue: 0.04,
            formattedMetricValue: "4.00%"
          }
        ],
        queryPlan: input.queryPlan
      };
    }
  };

  const result = await executeAgentToolPlanAsync({
    intent: "region_conversion_ranking",
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [
      {
        tool: "semantic.buildRankingQueryPlan",
        purpose: "compile grouped SQL"
      },
      {
        tool: "data.rankDimensionMetric",
        purpose: "rank regions"
      }
    ],
    dataConnector
  });

  assert.equal(connectorCalls.length, 1);
  assert.equal(connectorCalls[0].dimension, "region");
  assert.ok(connectorCalls[0].queryPlan.sql.includes("GROUP BY region"));
  assert.equal(result.evidence.source, "superset");
  assert.equal(result.evidence.regionRankings.rankings[0].formattedMetricValue, "4.00%");
});

test("async tool executor falls back to seed records when external data connector fails", async () => {
  const dataConnector = {
    type: "superset",
    async rankDimensionMetric() {
      throw new Error("Superset timeout");
    }
  };

  const result = await executeAgentToolPlanAsync({
    intent: "region_conversion_ranking",
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [
      {
        tool: "semantic.buildRankingQueryPlan",
        purpose: "compile grouped SQL"
      },
      {
        tool: "data.rankDimensionMetric",
        purpose: "rank regions"
      }
    ],
    dataConnector
  });

  assert.equal(result.status, "partial");
  assert.equal(result.executions[1].status, "fallback");
  assert.equal(result.executions[1].error, "Superset timeout");
  assert.equal(result.evidence.source, "seed_records_fallback");
  assert.equal(result.evidence.regionRankings.rankings[0].label, "华南");
});

test("LLM planner repairs wrong tool plan for known executable intent", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "region_conversion_ranking",
    confidence: 0.9,
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [
      {
        tool: "data.rankDimensionDrivers",
        purpose: "wrong tool for region ranking"
      }
    ],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks for region conversion ranking."
  });
  const planner = createLLMPlanner({ modelProvider });

  const plan = await planner.plan({
    message: "哪个区域线上转化更高？",
    conversationContext: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    }
  });

  assert.equal(plan.toolPlan[0].tool, "semantic.buildRankingQueryPlan");
  assert.equal(plan.toolPlan[1].tool, "data.rankDimensionMetric");
  assert.equal(plan.repair.applied, true);
});

test("async agent trace exposes LLM plan repair metadata", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "region_conversion_ranking",
    confidence: 0.9,
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    toolPlan: [],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks for region conversion ranking."
  });

  const response = await runAgentAsync({
    message: "哪个区域线上转化更高？",
    model_provider: modelProvider
  });

  assert.equal(response.trace.llmPlan.repair.applied, true);
  assert.equal(response.trace.llmPlan.repair.reason, "missing_tool_plan_for_region_conversion_ranking");
});
