"use strict";

const assert = require("node:assert/strict");
const { runAgent } = require("./agentEngine");

function getPath(object, path) {
  return path.split(".").reduce((value, segment) => {
    if (value === undefined || value === null) {
      return undefined;
    }

    return value[segment];
  }, object);
}

function runCase(testCase) {
  let conversationId = null;

  for (const turn of testCase.prelude || []) {
    const response = runAgent({
      ...turn,
      conversation_id: conversationId || turn.conversation_id
    });
    conversationId = response.conversation_id;
  }

  return runAgent({
    ...testCase.input,
    conversation_id: testCase.input.conversation_id || conversationId
  });
}

function assertCase(testCase, response) {
  const expected = testCase.expect || {};

  if (expected.intent) {
    assert.equal(response.intent, expected.intent, "intent");
  }

  if (expected.appliedFilters) {
    assert.deepEqual(response.trace.appliedFilters, expected.appliedFilters, "appliedFilters");
  }

  if (expected.dashboardOperation) {
    assert.equal(
      response.dashboard_patch.operation,
      expected.dashboardOperation,
      "dashboardOperation"
    );
  }

  if (expected.selectedChart) {
    assert.equal(response.trace.selectedChart, expected.selectedChart, "selectedChart");
  }

  for (const step of expected.tracePlanIncludes || []) {
    assert.ok(response.trace.plan.includes(step), `trace.plan includes ${step}`);
  }

  for (const path of expected.evidencePaths || []) {
    assert.notEqual(getPath(response.trace.evidence, path), undefined, `evidence.${path}`);
  }

  for (const text of expected.replyIncludes || []) {
    assert.ok(response.reply.includes(text), `reply includes ${text}`);
  }
}

function evaluateAgentCases(cases) {
  const results = cases.map((testCase) => {
    try {
      const response = runCase(testCase);
      assertCase(testCase, response);
      return {
        name: testCase.name,
        passed: true,
        intent: response.intent
      };
    } catch (error) {
      return {
        name: testCase.name,
        passed: false,
        message: `${testCase.name}: ${error.message}`
      };
    }
  });
  const failures = results.filter((result) => !result.passed);

  return {
    total: results.length,
    passed: results.length - failures.length,
    failed: failures.length,
    failures,
    results
  };
}

module.exports = {
  evaluateAgentCases
};
