"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateAgentCases } = require("../lib/agentEvaluator");
const cases = require("../evals/agentCases.json");

test("committed agent eval suite passes", () => {
  const summary = evaluateAgentCases(cases);

  assert.ok(summary.total >= 6);
  assert.equal(summary.failed, 0, summary.failures.map((failure) => failure.message).join("\n"));
  assert.equal(summary.passed, summary.total);
});

test("agent evaluator reports expectation mismatches", () => {
  const summary = evaluateAgentCases([
    {
      name: "intent mismatch is reported",
      input: {
        message: "为什么华东下滑？"
      },
      expect: {
        intent: "overview"
      }
    }
  ]);

  assert.equal(summary.total, 1);
  assert.equal(summary.failed, 1);
  assert.ok(summary.failures[0].message.includes("intent"));
});
