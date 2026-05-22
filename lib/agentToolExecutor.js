"use strict";

const {
  CHANNELS,
  PRODUCT_LINES,
  REGIONS,
  generateSeedRecords
} = require("./seedData");
const { formatCurrency } = require("./dashboardBuilder");
const { buildComparisonQueryPlan, buildRankingQueryPlan } = require("./queryPlanner");

const RECORDS = generateSeedRecords();

const DIMENSION_LABELS = {
  region: REGIONS,
  channel: CHANNELS,
  productLine: PRODUCT_LINES
};

function getMonthsForRange(range) {
  const months = ["2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03"];
  switch (range) {
    case "this_quarter":
      return months.slice(-3);
    case "last_6_months":
      return months.slice(-6);
    case "ytd":
      return months.filter((month) => month.startsWith("2026-"));
    case "last_month":
    default:
      return [months[months.length - 1]];
  }
}

function getPreviousMonths(range) {
  const months = ["2025-10", "2025-11", "2025-12", "2026-01", "2026-02", "2026-03"];
  switch (range) {
    case "this_quarter":
      return months.slice(-6, -3);
    case "ytd":
      return months.filter((month) => month.startsWith("2025-")).slice(-3);
    case "last_month":
    default:
      return [months[months.length - 2]];
  }
}

function filtersWithoutDimension(filters, dimension) {
  const scoped = { ...(filters || {}) };
  delete scoped[dimension];
  return scoped;
}

function filterRecords(records, months, filters) {
  return records.filter((record) => {
    if (months.length && !months.includes(record.month)) {
      return false;
    }
    if (filters.region && record.region !== filters.region) {
      return false;
    }
    if (filters.channel && record.channel !== filters.channel) {
      return false;
    }
    if (filters.productLine && record.productLine !== filters.productLine) {
      return false;
    }
    return true;
  });
}

function sumTotals(records) {
  const totals = records.reduce(
    (acc, record) => {
      acc.revenue += record.revenue;
      acc.orders += record.orders;
      acc.sessions += record.sessions;
      return acc;
    },
    { revenue: 0, orders: 0, sessions: 0 }
  );

  return {
    revenue: totals.revenue,
    orders: totals.orders,
    conversionRate: totals.sessions === 0 ? 0 : totals.orders / totals.sessions
  };
}

function metricValueFromTotals(totals, metric) {
  switch (metric) {
    case "orders":
      return totals.orders;
    case "aov":
      return totals.orders === 0 ? 0 : totals.revenue / totals.orders;
    case "conversion_rate":
      return totals.conversionRate;
    default:
      return totals.revenue;
  }
}

function formatMetricValue(metric, value) {
  switch (metric) {
    case "orders":
      return String(Math.round(value).toLocaleString());
    case "aov":
      return formatCurrency(value);
    case "conversion_rate":
      return `${(value * 100).toFixed(2)}%`;
    default:
      return formatCurrency(value);
  }
}

function metricLabel(metric) {
  switch (metric) {
    case "orders":
      return "订单数";
    case "aov":
      return "客单价";
    case "conversion_rate":
      return "转化率";
    default:
      return "收入";
  }
}

function inferDimension(intent, tool) {
  if (intent === "channel_compare") {
    return "channel";
  }
  if (intent === "region_conversion_ranking") {
    return "region";
  }
  if (intent === "product_driver_analysis" || intent === "anomaly_breakdown") {
    return "productLine";
  }
  if (tool.includes("Channel")) {
    return "channel";
  }
  if (tool.includes("Region")) {
    return "region";
  }
  return "productLine";
}

function rankDimensionMetric(context, dimension) {
  const months = getMonthsForRange(context.timeRange);
  const scopedFilters = filtersWithoutDimension(context.filters, dimension);
  const rankings = (DIMENSION_LABELS[dimension] || [])
    .map((item) => {
      const records = filterRecords(RECORDS, months, {
        ...scopedFilters,
        [dimension]: item.id
      });
      const totals = sumTotals(records);
      const metricValue = metricValueFromTotals(totals, context.metric);

      return {
        id: item.id,
        label: item.label,
        metric: context.metric,
        metricValue,
        formattedMetricValue: formatMetricValue(context.metric, metricValue),
        revenue: totals.revenue,
        orders: totals.orders,
        conversionRate: totals.conversionRate
      };
    })
    .sort((a, b) => b.metricValue - a.metricValue);

  return {
    dimension,
    metric: context.metric,
    metricLabel: metricLabel(context.metric),
    rankings
  };
}

function rankDimensionDrivers(context, dimension) {
  const months = getMonthsForRange(context.timeRange);
  const previousMonths = getPreviousMonths(context.timeRange);
  const scopedFilters = filtersWithoutDimension(context.filters, dimension);
  const drivers = (DIMENSION_LABELS[dimension] || []).map((item) => {
    const filters = {
      ...scopedFilters,
      [dimension]: item.id
    };
    const totals = sumTotals(filterRecords(RECORDS, months, filters));
    const previousTotals = sumTotals(filterRecords(RECORDS, previousMonths, filters));
    const deltaRevenue = totals.revenue - previousTotals.revenue;
    const deltaPercent =
      previousTotals.revenue === 0 ? 0 : deltaRevenue / previousTotals.revenue;

    return {
      id: item.id,
      label: item.label,
      revenue: totals.revenue,
      previousRevenue: previousTotals.revenue,
      deltaRevenue,
      deltaPercent,
      formattedDelta: formatCurrency(deltaRevenue),
      formattedDeltaPercent: `${(deltaPercent * 100).toFixed(1)}%`
    };
  });

  return {
    dimension,
    topDrivers: [...drivers].sort((a, b) => a.deltaRevenue - b.deltaRevenue),
    relativeDeclines: [...drivers].sort((a, b) => a.deltaPercent - b.deltaPercent),
    totalDeltaRevenue: drivers.reduce((sum, item) => sum + item.deltaRevenue, 0)
  };
}

function mergeEvidence(intent, evidence, output) {
  if (output.type === "ranking") {
    return {
      ...evidence,
      queryPlan: output
    };
  }

  if (output.type === "comparison") {
    return {
      ...evidence,
      queryPlan: output
    };
  }

  if (output.rankings) {
    const merged = {
      ...evidence,
      ...output
    };
    if (intent === "region_conversion_ranking") {
      merged.regionRankings = {
        ...output,
        queryPlan: merged.queryPlan
      };
    }
    return merged;
  }

  if (output.topDrivers) {
    const merged = {
      ...evidence,
      ...output
    };
    if (intent === "product_driver_analysis") {
      merged.productDrivers = {
        ...output,
        queryPlan: merged.queryPlan
      };
    } else if (intent === "channel_compare") {
      merged.channelDrivers = {
        ...output,
        queryPlan: merged.queryPlan
      };
    } else if (intent === "anomaly_breakdown") {
      merged.anomalyDrivers = {
        ...output,
        queryPlan: merged.queryPlan
      };
    }
    return merged;
  }

  return evidence;
}

function executeAgentToolPlan({ intent, context, toolPlan }) {
  const executions = [];
  let evidence = {
    source: "llm_tool_executor"
  };

  for (const step of toolPlan || []) {
    const dimension = inferDimension(intent, step.tool);
    const input = { context, dimension };
    let output;

    if (step.tool === "semantic.buildRankingQueryPlan") {
      output = buildRankingQueryPlan(input);
    } else if (step.tool === "semantic.buildComparisonQueryPlan") {
      output = buildComparisonQueryPlan(input);
    } else if (step.tool === "data.rankDimensionMetric") {
      output = rankDimensionMetric(context, dimension);
    } else if (step.tool === "data.rankDimensionDrivers") {
      output = rankDimensionDrivers(context, dimension);
    } else {
      executions.push({
        tool: step.tool,
        status: "skipped",
        input,
        output: null,
        error: "unsupported_tool"
      });
      continue;
    }

    evidence = mergeEvidence(intent, evidence, output);
    executions.push({
      tool: step.tool,
      status: "completed",
      input,
      output
    });
  }

  return {
    status: executions.every((execution) => execution.status === "completed")
      ? "completed"
      : "partial",
    executions,
    evidence
  };
}

async function executeAgentToolPlanAsync({ intent, context, toolPlan, dataConnector }) {
  if (!dataConnector) {
    return executeAgentToolPlan({ intent, context, toolPlan });
  }

  const executions = [];
  let evidence = {
    source: "llm_tool_executor"
  };

  for (const step of toolPlan || []) {
    const dimension = inferDimension(intent, step.tool);
    const input = {
      context,
      dimension,
      dataSource: dataConnector.type
    };
    let output;
    let status = "completed";
    let error = null;

    if (step.tool === "semantic.buildRankingQueryPlan") {
      output = buildRankingQueryPlan({ context, dimension });
    } else if (step.tool === "semantic.buildComparisonQueryPlan") {
      output = buildComparisonQueryPlan({ context, dimension });
    } else if (step.tool === "data.rankDimensionMetric") {
      const queryPlan =
        evidence.queryPlan ||
        buildRankingQueryPlan({
          context,
          dimension
        });
      try {
        output = await dataConnector.rankDimensionMetric({
          context,
          dimension,
          metric: context.metric,
          queryPlan
        });
      } catch (connectorError) {
        status = "fallback";
        error = connectorError.message;
        output = {
          ...rankDimensionMetric(context, dimension),
          source: "seed_records_fallback",
          queryPlan
        };
      }
    } else if (step.tool === "data.rankDimensionDrivers") {
      const queryPlan =
        evidence.queryPlan ||
        buildComparisonQueryPlan({
          context,
          dimension
        });
      try {
        output = await dataConnector.rankDimensionDrivers({
          context,
          dimension,
          queryPlan
        });
      } catch (connectorError) {
        status = "fallback";
        error = connectorError.message;
        output = {
          ...rankDimensionDrivers(context, dimension),
          source: "seed_records_fallback",
          queryPlan
        };
      }
    } else {
      executions.push({
        tool: step.tool,
        status: "skipped",
        input,
        output: null,
        error: "unsupported_tool"
      });
      continue;
    }

    evidence = mergeEvidence(intent, evidence, output);
    executions.push({
      tool: step.tool,
      status,
      input,
      output,
      ...(error ? { error } : {})
    });
  }

  return {
    status: executions.every((execution) => execution.status === "completed")
      ? "completed"
      : "partial",
    executions,
    evidence
  };
}

module.exports = {
  executeAgentToolPlan,
  executeAgentToolPlanAsync
};
