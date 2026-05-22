"use strict";

const { REGIONS, generateSeedRecords } = require("./seedData");
const { buildRankingQueryPlan } = require("./queryPlanner");
const { getChartContext } = require("./semanticLayer");
const { filterRecords, sumTotals, getMonthsForRange } = require("./dataUtils");

const RECORDS = generateSeedRecords();

function normalizeText(input) {
  return (input || "").trim().toLowerCase();
}

function metricFromText(text) {
  if (text.includes("转化")) {
    return "conversion_rate";
  }
  if (text.includes("订单")) {
    return "orders";
  }
  if (text.includes("客单价")) {
    return "aov";
  }
  return "revenue";
}

function filtersFromText(text) {
  const filters = {};

  if (text.includes("线上") || text.includes("online")) {
    filters.channel = "online";
  }

  if (text.includes("线下") || text.includes("offline")) {
    filters.channel = "offline";
  }

  return filters;
}

function metricValueFromTotals(totals, metric) {
  switch (metric) {
    case "orders":
      return totals.orders;
    case "conversion_rate":
      return totals.conversionRate;
    default:
      return totals.revenue;
  }
}

function formatMetricValue(metric, value) {
  if (metric === "conversion_rate") {
    return `${(value * 100).toFixed(2)}%`;
  }

  return Math.round(value).toLocaleString();
}

function rankDimensionMetric({ context, dimension }) {
  const months = getMonthsForRange(context.timeRange);
  const rankings = REGIONS.map((region) => {
    const records = filterRecords(RECORDS, months, {
      ...context.filters,
      [dimension]: region.id
    });
    const totals = sumTotals(records);
    const metricValue = metricValueFromTotals(totals, context.metric);

    return {
      id: region.id,
      label: region.label,
      metric: context.metric,
      metricValue,
      formattedMetricValue: formatMetricValue(context.metric, metricValue)
    };
  }).sort((a, b) => b.metricValue - a.metricValue);

  return {
    dimension,
    metric: context.metric,
    rankings
  };
}

function createDefaultToolRegistry() {
  return {
    "semantic.buildRankingQueryPlan": ({ context, dimension }) =>
      buildRankingQueryPlan({ context, dimension }),
    "data.rankDimensionMetric": rankDimensionMetric
  };
}

function isRegionRankingRequest(text, selectedChartId) {
  const chartDimension = getChartContext()[selectedChartId];
  const asksRanking = ["哪个", "哪一个", "更高", "最高", "排行", "排名"].some((keyword) =>
    text.includes(keyword)
  );
  const mentionsRegion = text.includes("区域") || chartDimension === "region";

  return asksRanking && mentionsRegion;
}

function isAmbiguousRequest(text) {
  if (!text) {
    return true;
  }

  const genericProblem = ["看看", "哪里", "问题", "分析"].some((keyword) =>
    text.includes(keyword)
  );
  const hasBusinessAnchor = ["销售", "收入", "订单", "转化", "区域", "渠道", "产品"].some(
    (keyword) => text.includes(keyword)
  );
  const hasNonSalesAnchor = ["研发", "招聘", "人效", "库存", "供应链", "财务"].some(
    (keyword) => text.includes(keyword)
  );

  return genericProblem && !hasBusinessAnchor && !hasNonSalesAnchor;
}

function createAgentRuntime({ tools } = {}) {
  const registry = tools || createDefaultToolRegistry();

  return {
    run(input) {
      const text = normalizeText(input.message);
      const selectedChartId = input.selected_chart_id || null;
      const steps = [
        {
          type: "observe",
          input: {
            message: input.message,
            selectedChartId
          }
        }
      ];

      if (isAmbiguousRequest(text)) {
        const clarificationQuestions = [
          "你想分析销售经营里的收入、订单还是转化？",
          "需要按区域、渠道还是产品线下钻？"
        ];
        const reply = `这个问题还不够具体。请告诉我你想看销售经营里的哪个指标，以及要按哪个维度拆解。`;
        steps.push({
          type: "clarify",
          reason: "missing_sales_metric_or_dimension",
          questions: clarificationQuestions
        });

        return {
          status: "needs_clarification",
          intent: "clarify",
          reply,
          clarificationQuestions,
          steps,
          artifacts: {}
        };
      }

      if (!isRegionRankingRequest(text, selectedChartId)) {
        const reply = "当前 runtime 只接管需要工具执行的排行任务，其它任务继续交给 legacy agent。";
        steps.push({
          type: "respond",
          mode: "legacy_handoff"
        });

        return {
          status: "handoff",
          intent: "legacy_handoff",
          reply,
          steps,
          artifacts: {}
        };
      }

      const context = {
        metric: metricFromText(text),
        timeRange: "last_month",
        filters: filtersFromText(text)
      };
      const dimension = "region";

      steps.push({
        type: "plan",
        intent: "region_conversion_ranking",
        objective: "rank regions by selected metric",
        context,
        tools: ["semantic.buildRankingQueryPlan", "data.rankDimensionMetric"]
      });

      const queryPlan = registry["semantic.buildRankingQueryPlan"]({
        context,
        dimension
      });
      steps.push({
        type: "tool",
        tool: "semantic.buildRankingQueryPlan",
        input: { context, dimension },
        output: queryPlan
      });

      const evidence = registry["data.rankDimensionMetric"]({
        context,
        dimension
      });
      steps.push({
        type: "tool",
        tool: "data.rankDimensionMetric",
        input: { context, dimension },
        output: evidence
      });

      steps.push({
        type: "validate",
        checks: ["has_query_plan", "has_ranked_evidence"],
        passed: Boolean(queryPlan.sql && evidence.rankings.length)
      });

      const top = evidence.rankings[0];
      const reply = `按${context.metric === "conversion_rate" ? "转化率" : "当前指标"}排行，${top.label}最高，为 ${top.formattedMetricValue}。`;
      steps.push({
        type: "respond",
        reply
      });

      return {
        status: "completed",
        intent: "region_conversion_ranking",
        reply,
        steps,
        artifacts: {
          context,
          queryPlan,
          evidence
        }
      };
    }
  };
}

module.exports = {
  createAgentRuntime,
  createDefaultToolRegistry
};
