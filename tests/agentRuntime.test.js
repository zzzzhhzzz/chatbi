"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createAgentRuntime,
  createDefaultToolRegistry
} = require("../lib/agentRuntime");

test("agent runtime executes observe-plan-tool-validate-response loop", () => {
  const runtime = createAgentRuntime({
    tools: createDefaultToolRegistry()
  });

  const result = runtime.run({
    message: "哪个区域线上转化更高？"
  });

  assert.equal(result.status, "completed");
  assert.equal(result.intent, "region_conversion_ranking");
  assert.deepEqual(
    result.steps.map((step) => step.type),
    ["observe", "plan", "tool", "tool", "validate", "respond"]
  );
  assert.equal(result.steps[2].tool, "semantic.buildRankingQueryPlan");
  assert.equal(result.steps[3].tool, "data.rankDimensionMetric");
  assert.ok(result.artifacts.queryPlan.sql.includes("GROUP BY region"));
  assert.equal(result.artifacts.evidence.rankings[0].label, "华南");
});

test("agent runtime asks for clarification instead of guessing unsupported ambiguous input", () => {
  const runtime = createAgentRuntime({
    tools: createDefaultToolRegistry()
  });

  const result = runtime.run({
    message: "帮我看看哪里有问题"
  });

  assert.equal(result.status, "needs_clarification");
  assert.equal(result.intent, "clarify");
  assert.equal(result.steps.at(-1).type, "clarify");
  assert.ok(result.reply.includes("销售"));
  assert.ok(result.clarificationQuestions.length >= 2);
});
