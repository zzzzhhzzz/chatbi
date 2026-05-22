"use strict";

const cases = require("../evals/agentCases.json");
const { evaluateAgentCases } = require("../lib/agentEvaluator");

const summary = evaluateAgentCases(cases);

console.log(
  JSON.stringify(
    {
      status: summary.failed === 0 ? "ok" : "failed",
      total: summary.total,
      passed: summary.passed,
      failed: summary.failed,
      failures: summary.failures
    },
    null,
    2
  )
);

if (summary.failed > 0) {
  process.exit(1);
}
