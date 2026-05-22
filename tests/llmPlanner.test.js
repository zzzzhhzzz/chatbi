"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createBestAvailableModelProvider,
  createDeepSeekModelProvider,
  createFakeModelProvider
} = require("../lib/modelProvider");
const { createLLMPlanner } = require("../lib/llmPlanner");
const { runAgentAsync } = require("../lib/agentEngine");

test("LLM planner calls model provider and returns structured plan", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "region_conversion_ranking",
    confidence: 0.91,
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
        purpose: "compile grouped SQL for the requested ranking"
      },
      {
        tool: "data.rankDimensionMetric",
        purpose: "rank regions by conversion rate"
      }
    ],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks for the online conversion ranking by region."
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

  assert.equal(modelProvider.calls.length, 1);
  assert.equal(plan.intent, "region_conversion_ranking");
  assert.equal(plan.context.metric, "conversion_rate");
  assert.equal(plan.context.filters.channel, "online");
  assert.equal(plan.toolPlan[0].tool, "semantic.buildRankingQueryPlan");
  assert.ok(
    modelProvider.calls[0].messages[0].content.includes(
      '"toolPlan":[{"tool":"semantic.buildRankingQueryPlan"'
    )
  );
});

test("LLM planner repairs missing tool plan for known executable intent", async () => {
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

test("LLM planner corrects product-driver drift for regional anomaly questions", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "product_driver_analysis",
    confidence: 0.88,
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
        purpose: "compile product-line driver SQL"
      },
      {
        tool: "data.rankDimensionDrivers",
        purpose: "rank product-line drivers"
      }
    ],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks why east declined."
  });
  const planner = createLLMPlanner({ modelProvider });

  const plan = await planner.plan({
    message: "为什么华东下滑？",
    conversationContext: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    }
  });

  assert.equal(plan.intent, "anomaly_breakdown");
  assert.equal(plan.context.filters.region, "east");
  assert.equal(plan.toolPlan[0].tool, "semantic.buildComparisonQueryPlan");
  assert.equal(plan.toolPlan[1].tool, "data.rankDimensionDrivers");
  assert.equal(plan.repair.applied, true);
  assert.ok(plan.repair.reason.includes("anomaly_request_overrode_product_driver_intent"));
});

test("async agent path uses LLM plan before executing local tools", async () => {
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

  assert.equal(modelProvider.calls.length, 1);
  assert.equal(response.intent, "region_conversion_ranking");
  assert.equal(response.trace.model.provider, "fake");
  assert.equal(response.trace.llmPlan.intent, "region_conversion_ranking");
  assert.ok(response.trace.runtimeSteps.some((step) => step.type === "model"));
  assert.ok(response.trace.evidence.queryPlan.sql.includes("GROUP BY region"));
});

test("async agent path can execute LLM plan against supplied data connector", async () => {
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
  const dataConnector = {
    type: "superset",
    async rankDimensionMetric(input) {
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

  const response = await runAgentAsync({
    message: "哪个区域线上转化更高？",
    model_provider: modelProvider,
    data_connector: dataConnector
  });

  assert.equal(response.trace.evidence.source, "superset");
  assert.equal(response.trace.toolExecutions[1].input.dataSource, "superset");
  assert.equal(response.trace.evidence.rankings[0].formattedMetricValue, "4.00%");
});

test("async agent path honors LLM clarification plan", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "clarify",
    confidence: 0.64,
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [],
    needsClarification: true,
    clarificationQuestions: ["你想看收入、订单还是转化？", "要按区域、渠道还是产品线拆？"],
    reasoning: "The request lacks a metric and dimension."
  });

  const response = await runAgentAsync({
    message: "帮我看看哪里有问题",
    model_provider: modelProvider
  });

  assert.equal(response.intent, "clarify");
  assert.equal(response.trace.model.provider, "fake");
  assert.ok(response.clarification_questions.length >= 2);
  assert.equal(response.dashboard_patch.operation, "keep");
});

test("async agent path falls back to local agent when LLM planning fails", async () => {
  const modelProvider = {
    provider: "fake",
    model: "failing-planner",
    async generateJson() {
      throw new Error("planner timeout");
    }
  };

  const response = await runAgentAsync({
    message: "哪个区域线上转化更高？",
    model_provider: modelProvider
  });

  assert.equal(response.intent, "region_conversion_ranking");
  assert.equal(response.trace.model.provider, "fake");
  assert.equal(response.trace.model.model, "failing-planner");
  assert.equal(response.trace.llmFallback.applied, true);
  assert.equal(response.trace.llmFallback.reason, "planner timeout");
  assert.ok(response.trace.plan.includes("rank_dimension_metric"));
});

test("async agent path does not attach tool executor source when LLM has no tools", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "action_plan",
    confidence: 0.82,
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks for next actions."
  });

  const response = await runAgentAsync({
    message: "下周应该做什么建议？",
    model_provider: modelProvider
  });

  assert.equal(response.intent, "action_plan");
  assert.equal(response.trace.evidence.source, undefined);
  assert.equal(response.trace.toolExecutions, undefined);
});

test("LLM planner corrects clarification drift for generic action requests", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "clarify",
    confidence: 0.61,
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [],
    needsClarification: true,
    clarificationQuestions: ["你想看哪个指标？"],
    reasoning: "The request lacks a metric and dimension."
  });
  const planner = createLLMPlanner({ modelProvider });

  const plan = await planner.plan({
    message: "下周应该做什么建议？",
    conversationContext: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    }
  });

  assert.equal(plan.intent, "action_plan");
  assert.equal(plan.needsClarification, false);
  assert.equal(plan.repair.applied, true);
  assert.ok(plan.repair.reason.includes("action_request_overrode_clarify_intent"));
});

test("LLM planner corrects clarification drift for out-of-domain requests", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "clarify",
    confidence: 0.59,
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [],
    needsClarification: true,
    clarificationQuestions: ["你想看哪个业务指标？"],
    reasoning: "The request is ambiguous."
  });
  const planner = createLLMPlanner({ modelProvider });

  const plan = await planner.plan({
    message: "帮我分析研发招聘效率",
    conversationContext: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    }
  });

  assert.equal(plan.intent, "unsupported");
  assert.equal(plan.needsClarification, false);
  assert.equal(plan.repair.applied, true);
  assert.ok(plan.repair.reason.includes("outside_sales_domain_overrode_clarify_intent"));
});

test("LLM planner corrects anomaly drift for vague problem-finding requests", async () => {
  const modelProvider = createFakeModelProvider({
    intent: "anomaly_breakdown",
    confidence: 0.72,
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    },
    toolPlan: [
      {
        tool: "semantic.buildComparisonQueryPlan",
        purpose: "compile anomaly SQL"
      },
      {
        tool: "data.rankDimensionDrivers",
        purpose: "rank anomaly drivers"
      }
    ],
    needsClarification: false,
    clarificationQuestions: [],
    reasoning: "The user asks where the problem is."
  });
  const planner = createLLMPlanner({ modelProvider });

  const plan = await planner.plan({
    message: "帮我看看哪里有问题",
    conversationContext: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {}
    }
  });

  assert.equal(plan.intent, "clarify");
  assert.equal(plan.needsClarification, true);
  assert.equal(plan.toolPlan.length, 0);
  assert.equal(plan.repair.applied, true);
  assert.ok(plan.repair.reason.includes("vague_problem_request_overrode_anomaly_breakdown_intent"));
});

test("DeepSeek provider calls OpenAI-compatible chat completions with JSON mode", async () => {
  const originalFetch = global.fetch;
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({
      url,
      body: JSON.parse(options.body),
      headers: options.headers
    });

    return {
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  intent: "overview",
                  confidence: 0.8,
                  context: {
                    metric: "revenue",
                    timeRange: "last_month",
                    filters: {}
                  },
                  toolPlan: [],
                  needsClarification: false,
                  clarificationQuestions: [],
                  reasoning: "ok"
                })
              }
            }
          ]
        };
      }
    };
  };

  try {
    const provider = createDeepSeekModelProvider({
      apiKey: "test-key",
      model: "deepseek-v4-flash"
    });
    const result = await provider.generateJson({
      messages: [{ role: "user", content: "hello" }],
      schema: { type: "object" }
    });

    assert.equal(provider.provider, "deepseek");
    assert.equal(result.intent, "overview");
    assert.equal(requests[0].url, "https://api.deepseek.com/chat/completions");
    assert.equal(requests[0].body.model, "deepseek-v4-flash");
    assert.equal(requests[0].body.response_format.type, "json_object");
    assert.ok(requests[0].headers.Authorization.startsWith("Bearer "));
  } finally {
    global.fetch = originalFetch;
  }
});

test("DeepSeek provider reports non-JSON upstream errors with status", async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: false,
    status: 400,
    headers: {
      get() {
        return "text/html";
      }
    },
    async text() {
      return "<html><body>bad request</body></html>";
    }
  });

  try {
    const provider = createDeepSeekModelProvider({
      apiKey: "test-key",
      model: "deepseek-v4-flash"
    });

    await assert.rejects(
      () =>
        provider.generateJson({
          messages: [{ role: "user", content: "hello" }]
        }),
      /DeepSeek request failed: 400/
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("best available provider prefers DeepSeek over OpenAI", () => {
  const provider = createBestAvailableModelProvider({
    env: {
      DEEPSEEK_API_KEY: "deepseek-key",
      OPENAI_API_KEY: "openai-key"
    }
  });

  assert.equal(provider.provider, "deepseek");
});

test("async agent path uses DeepSeek from env without explicit model provider", async () => {
  const originalFetch = global.fetch;
  const originalDeepSeekKey = process.env.DEEPSEEK_API_KEY;
  const originalDeepSeekModel = process.env.DEEPSEEK_MODEL;
  const originalOpenAIKey = process.env.OPENAI_API_KEY;
  const requests = [];

  process.env.DEEPSEEK_API_KEY = "test-deepseek-key";
  process.env.DEEPSEEK_MODEL = "deepseek-v4-flash";
  delete process.env.OPENAI_API_KEY;

  global.fetch = async (url, options) => {
    requests.push({
      url,
      body: JSON.parse(options.body)
    });

    return {
      ok: true,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  intent: "region_conversion_ranking",
                  confidence: 0.95,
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
                  ],
                  needsClarification: false,
                  clarificationQuestions: [],
                  reasoning: "Use DeepSeek to plan the online conversion ranking by region."
                })
              }
            }
          ]
        };
      }
    };
  };

  try {
    const response = await runAgentAsync({
      message: "哪个区域线上转化更高？"
    });

    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "https://api.deepseek.com/chat/completions");
    assert.equal(requests[0].body.model, "deepseek-v4-flash");
    assert.equal(response.trace.model.provider, "deepseek");
    assert.equal(response.trace.evidence.source, "llm_tool_executor");
  } finally {
    global.fetch = originalFetch;

    if (originalDeepSeekKey === undefined) {
      delete process.env.DEEPSEEK_API_KEY;
    } else {
      process.env.DEEPSEEK_API_KEY = originalDeepSeekKey;
    }

    if (originalDeepSeekModel === undefined) {
      delete process.env.DEEPSEEK_MODEL;
    } else {
      process.env.DEEPSEEK_MODEL = originalDeepSeekModel;
    }

    if (originalOpenAIKey === undefined) {
      delete process.env.OPENAI_API_KEY;
    } else {
      process.env.OPENAI_API_KEY = originalOpenAIKey;
    }
  }
});
