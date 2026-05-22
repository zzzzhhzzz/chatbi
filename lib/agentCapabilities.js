"use strict";

const { getSemanticLayer } = require("./semanticLayer");

function getAgentCapabilities() {
  const semanticLayer = getSemanticLayer();

  return {
    domain: semanticLayer.domain,
    intents: [
      "overview",
      "anomaly_breakdown",
      "channel_compare",
      "action_plan",
      "product_driver_analysis",
      "region_conversion_ranking",
      "save_request",
      "clarify",
      "unsupported"
    ],
    metrics: Object.keys(semanticLayer.metrics),
    dimensions: Object.keys(semanticLayer.dimensions),
    chartContext: semanticLayer.chartContext,
    modelProviders: {
      preferred: "deepseek",
      supported: ["deepseek", "openai", "fake"],
      env: {
        deepseek: ["DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "DEEPSEEK_BASE_URL"],
        openai: ["OPENAI_API_KEY", "OPENAI_MODEL"]
      }
    },
    dataSources: {
      preferred: "superset",
      supported: ["superset_dataset", "seed_records"],
      env: {
        superset: [
          "SUPERSET_BASE_URL",
          "SUPERSET_DATASET_ID",
          "SUPERSET_ACCESS_TOKEN",
          "SUPERSET_DATABASE_ID"
        ]
      },
      fallback: "seed_records"
    },
    traceFields: [
      "plan",
      "confidence",
      "recognizedMetrics",
      "recognizedDimensions",
      "recognizedTimeRange",
      "appliedFilters",
      "selectedChart",
      "evidence",
      "runtimeSteps",
      "llmPlan",
      "toolExecutions",
      "llmFallback",
      "model"
    ],
    endpoints: {
      chat: "POST /api/v1/agent/chat",
      saveDashboard: "POST /api/v1/agent/save-dashboard",
      capabilities: "GET /api/v1/agent/capabilities"
    }
  };
}

module.exports = {
  getAgentCapabilities
};
