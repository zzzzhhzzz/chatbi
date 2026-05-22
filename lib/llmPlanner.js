"use strict";

const { getAgentCapabilities } = require("./agentCapabilities");

const ALLOWED_INTENTS = [
  "overview",
  "anomaly_breakdown",
  "channel_compare",
  "action_plan",
  "product_driver_analysis",
  "region_conversion_ranking",
  "save_request",
  "clarify",
  "unsupported"
];

const ALLOWED_TOOLS = [
  "semantic.buildRankingQueryPlan",
  "semantic.buildComparisonQueryPlan",
  "data.rankDimensionMetric",
  "data.rankDimensionDrivers",
  "dashboard.render",
  "workflow.saveDashboard"
];

const SALES_DOMAIN_KEYWORDS = [
  "销售",
  "收入",
  "订单",
  "转化",
  "区域",
  "渠道",
  "产品",
  "dashboard",
  "revenue",
  "sales",
  "conversion",
  "华东",
  "华北",
  "华南",
  "线上",
  "线下"
];

const OUTSIDE_DOMAIN_KEYWORDS = [
  "招聘",
  "研发",
  "简历",
  "候选人",
  "人效",
  "工程效率",
  "代码质量"
];

const METRIC_KEYWORDS = [
  "收入",
  "销售",
  "订单",
  "转化",
  "客单价",
  "revenue",
  "orders",
  "conversion",
  "aov"
];

const DIMENSION_KEYWORDS = [
  "区域",
  "地区",
  "渠道",
  "产品",
  "产品线",
  "华东",
  "华北",
  "华南",
  "西部",
  "线上",
  "线下",
  "region",
  "channel",
  "product"
];

const DEFAULT_CLARIFICATION_QUESTIONS = [
  "你想看收入、订单、客单价还是转化率？",
  "你希望按区域、渠道还是产品线拆解？"
];

const NO_TOOL_INTENTS = new Set([
  "overview",
  "action_plan",
  "save_request",
  "clarify",
  "unsupported"
]);

const CANONICAL_TOOL_PLANS = {
  anomaly_breakdown: [
    {
      tool: "semantic.buildComparisonQueryPlan",
      purpose: "compile current and previous grouped SQL for anomaly drivers"
    },
    {
      tool: "data.rankDimensionDrivers",
      purpose: "rank product-line contribution changes behind the anomaly"
    }
  ],
  channel_compare: [
    {
      tool: "semantic.buildComparisonQueryPlan",
      purpose: "compile current and previous grouped SQL for channel comparison"
    },
    {
      tool: "data.rankDimensionDrivers",
      purpose: "rank channel contribution changes"
    }
  ],
  region_conversion_ranking: [
    {
      tool: "semantic.buildRankingQueryPlan",
      purpose: "compile grouped SQL for the requested ranking"
    },
    {
      tool: "data.rankDimensionMetric",
      purpose: "rank regions by the selected metric"
    }
  ],
  product_driver_analysis: [
    {
      tool: "semantic.buildComparisonQueryPlan",
      purpose: "compile current and previous grouped SQL for product drivers"
    },
    {
      tool: "data.rankDimensionDrivers",
      purpose: "rank product-line contribution changes"
    }
  ]
};

const PLAN_EXAMPLES = [
  {
    userMessage: "哪个区域线上转化更高？",
    plan: {
      intent: "region_conversion_ranking",
      confidence: 0.95,
      context: {
        metric: "conversion_rate",
        timeRange: "last_month",
        filters: {
          channel: "online"
        }
      },
      toolPlan: CANONICAL_TOOL_PLANS.region_conversion_ranking,
      needsClarification: false,
      clarificationQuestions: [],
      reasoning: "The user asks to rank regions by online conversion rate."
    }
  },
  {
    userMessage: "为什么华东下滑？",
    plan: {
      intent: "anomaly_breakdown",
      confidence: 0.9,
      context: {
        metric: "revenue",
        timeRange: "last_month",
        filters: {
          region: "east"
        }
      },
      toolPlan: CANONICAL_TOOL_PLANS.anomaly_breakdown,
      needsClarification: false,
      clarificationQuestions: [],
      reasoning: "The user asks why east region declined, not which product line is largest."
    }
  },
  {
    userMessage: "对比线上和线下渠道",
    plan: {
      intent: "channel_compare",
      confidence: 0.9,
      context: {
        metric: "revenue",
        timeRange: "last_month",
        filters: {}
      },
      toolPlan: CANONICAL_TOOL_PLANS.channel_compare,
      needsClarification: false,
      clarificationQuestions: [],
      reasoning: "The user asks to compare online and offline channels."
    }
  },
  {
    userMessage: "华东哪个产品线影响最大？",
    plan: {
      intent: "product_driver_analysis",
      confidence: 0.9,
      context: {
        metric: "revenue",
        timeRange: "last_month",
        filters: {
          region: "east"
        }
      },
      toolPlan: CANONICAL_TOOL_PLANS.product_driver_analysis,
      needsClarification: false,
      clarificationQuestions: [],
      reasoning: "The user asks for product-line revenue drivers in east region."
    }
  },
  {
    userMessage: "下周应该做什么建议？",
    plan: {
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
      reasoning: "The user asks for next actions in the current sales context."
    }
  },
  {
    userMessage: "帮我分析研发招聘效率",
    plan: {
      intent: "unsupported",
      confidence: 0.8,
      context: {
        metric: "revenue",
        timeRange: "last_month",
        filters: {}
      },
      toolPlan: [],
      needsClarification: false,
      clarificationQuestions: [],
      reasoning: "The request is outside the sales operations domain."
    }
  }
];

const PLAN_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "intent",
    "confidence",
    "context",
    "toolPlan",
    "needsClarification",
    "clarificationQuestions",
    "reasoning"
  ],
  properties: {
    intent: {
      type: "string",
      enum: ALLOWED_INTENTS
    },
    confidence: {
      type: "number"
    },
    context: {
      type: "object",
      additionalProperties: false,
      required: ["metric", "timeRange", "filters"],
      properties: {
        metric: {
          type: "string",
          enum: ["revenue", "orders", "aov", "conversion_rate"]
        },
        timeRange: {
          type: "string",
          enum: ["last_month", "this_quarter", "last_6_months", "ytd"]
        },
        filters: {
          type: "object",
          additionalProperties: false,
          required: [],
          properties: {
            region: {
              type: "string",
              enum: ["east", "north", "south", "west"]
            },
            channel: {
              type: "string",
              enum: ["online", "offline"]
            },
            productLine: {
              type: "string",
              enum: ["analytics-cloud", "bi-studio", "data-apps"]
            }
          }
        }
      }
    },
    toolPlan: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["tool", "purpose"],
        properties: {
          tool: {
            type: "string",
            enum: ALLOWED_TOOLS
          },
          purpose: {
            type: "string"
          }
        }
      }
    },
    needsClarification: {
      type: "boolean"
    },
    clarificationQuestions: {
      type: "array",
      items: {
        type: "string"
      }
    },
    reasoning: {
      type: "string"
    }
  }
};

function buildMessages({ message, selectedChartId, conversationContext }) {
  return [
    {
      role: "system",
      content:
        [
          "You are the ChatBI LLM planner. Return only a valid JSON object.",
          "Your job is to map the user request to a supported sales BI intent, semantic context, and local tool plan.",
          "Never answer the business question directly. Only produce the plan.",
          "Use metric conversion_rate when the message mentions 转化, conversion, or conversion rate.",
          "Use filter channel=online when the message mentions 线上 or online; use channel=offline for 线下 or offline.",
          "For region ranking requests such as 哪个区域...更高, use intent region_conversion_ranking and include tools semantic.buildRankingQueryPlan then data.rankDimensionMetric.",
          "For product impact/driver requests such as 哪个产品线影响最大, use intent product_driver_analysis and include tools semantic.buildComparisonQueryPlan then data.rankDimensionDrivers.",
          "If the request is too vague and lacks both metric and dimension, use intent clarify, needsClarification=true, and provide clarificationQuestions.",
          `Canonical examples: ${JSON.stringify(PLAN_EXAMPLES)}`,
          "Required JSON keys: intent, confidence, context, toolPlan, needsClarification, clarificationQuestions, reasoning."
        ].join(" ")
    },
    {
      role: "user",
      content: JSON.stringify({
        message,
        selectedChartId: selectedChartId || null,
        conversationContext,
        capabilities: getAgentCapabilities()
      })
    }
  ];
}

function normalizeMessage(message) {
  return (message || "").trim().toLowerCase();
}

function asksForAnomalyBreakdown(message) {
  const text = normalizeMessage(message);
  return ["为什么", "原因", "下滑", "异常", "anomaly", "why"].some((keyword) =>
    text.includes(keyword)
  );
}

function asksExplicitlyForProductDrivers(message) {
  const text = normalizeMessage(message);
  const mentionsProduct = ["产品线", "产品", "product"].some((keyword) =>
    text.includes(keyword)
  );
  const asksDriver = ["影响最大", "拖累", "贡献", "哪个", "哪条", "拆解", "driver"].some(
    (keyword) => text.includes(keyword)
  );

  return mentionsProduct && asksDriver;
}

function asksForActionPlan(message) {
  const text = normalizeMessage(message);
  return ["建议", "下周", "action", "应该做什么", "playbook"].some((keyword) =>
    text.includes(keyword)
  );
}

function isOutsideSalesDomain(message, selectedChartId) {
  if (selectedChartId) {
    return false;
  }

  const text = normalizeMessage(message);
  if (!text) {
    return false;
  }

  if (SALES_DOMAIN_KEYWORDS.some((keyword) => text.includes(keyword))) {
    return false;
  }

  return OUTSIDE_DOMAIN_KEYWORDS.some((keyword) => text.includes(keyword));
}

function isVagueProblemFindingRequest(message) {
  const text = normalizeMessage(message);
  const vague = ["哪里有问题", "哪儿有问题", "有什么问题", "帮我看看", "看看哪里"].some(
    (keyword) => text.includes(keyword)
  );
  const hasMetric = METRIC_KEYWORDS.some((keyword) => text.includes(keyword));
  const hasDimension = DIMENSION_KEYWORDS.some((keyword) => text.includes(keyword));

  return vague && !hasMetric && !hasDimension && !asksForActionPlan(message);
}

function normalizePlan(plan, input = {}) {
  let intent = ALLOWED_INTENTS.includes(plan.intent) ? plan.intent : "clarify";
  const repairReasons = [];

  if (isOutsideSalesDomain(input.message, input.selectedChartId) && intent !== "unsupported") {
    intent = "unsupported";
    repairReasons.push(`outside_sales_domain_overrode_${plan.intent || "unknown"}_intent`);
  } else if (isVagueProblemFindingRequest(input.message) && intent !== "clarify") {
    intent = "clarify";
    repairReasons.push(`vague_problem_request_overrode_${plan.intent || "unknown"}_intent`);
  } else if (intent === "clarify" && asksForActionPlan(input.message)) {
    intent = "action_plan";
    repairReasons.push("action_request_overrode_clarify_intent");
  } else if (
    intent === "product_driver_analysis" &&
    asksForAnomalyBreakdown(input.message) &&
    !asksExplicitlyForProductDrivers(input.message)
  ) {
    intent = "anomaly_breakdown";
    repairReasons.push("anomaly_request_overrode_product_driver_intent");
  }

  let toolPlan = Array.isArray(plan.toolPlan)
    ? plan.toolPlan
        .filter((step) => ALLOWED_TOOLS.includes(step.tool))
        .map((step) => ({
          tool: step.tool,
          purpose: step.purpose || `Execute ${step.tool}`
        }))
    : [];

  if (NO_TOOL_INTENTS.has(intent) && toolPlan.length) {
    toolPlan = [];
    repairReasons.push(`noncanonical_tool_plan_for_${intent}`);
  }

  const canonicalToolPlan = CANONICAL_TOOL_PLANS[intent];
  const expectedTools = canonicalToolPlan?.map((step) => step.tool).join("|");
  const actualTools = toolPlan.map((step) => step.tool).join("|");

  if (canonicalToolPlan && actualTools !== expectedTools) {
    toolPlan = canonicalToolPlan;
    repairReasons.push(
      actualTools
        ? `noncanonical_tool_plan_for_${intent}`
        : `missing_tool_plan_for_${intent}`
    );
  }

  return {
    intent,
    confidence: Number.isFinite(plan.confidence) ? plan.confidence : 0.5,
    context: {
      metric: plan.context?.metric || "revenue",
      timeRange: plan.context?.timeRange || "last_month",
      filters: plan.context?.filters || {}
    },
    toolPlan,
    needsClarification: intent === "clarify",
    clarificationQuestions:
      intent === "clarify" &&
      (!Array.isArray(plan.clarificationQuestions) || plan.clarificationQuestions.length === 0)
        ? DEFAULT_CLARIFICATION_QUESTIONS
        : Array.isArray(plan.clarificationQuestions)
          ? plan.clarificationQuestions
          : [],
    reasoning: plan.reasoning || "",
    repair: {
      applied: repairReasons.length > 0,
      reason: repairReasons.length ? repairReasons.join("|") : null
    }
  };
}

function createLLMPlanner({ modelProvider }) {
  return {
    async plan(input) {
      const rawPlan = await modelProvider.generateJson({
        messages: buildMessages(input),
        schema: PLAN_SCHEMA
      });

      return {
        ...normalizePlan(rawPlan, input),
        model: {
          provider: modelProvider.provider,
          model: modelProvider.model
        }
      };
    }
  };
}

module.exports = {
  createLLMPlanner,
  PLAN_SCHEMA
};
