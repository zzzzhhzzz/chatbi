"use strict";

const { randomUUID } = require("crypto");
const {
  CHANNELS,
  MONTHS,
  PRODUCT_LINES,
  REGIONS,
  generateSeedRecords
} = require("./seedData");
const { buildOverviewDashboard, formatCurrency, formatPercent } = require("./dashboardBuilder");
const { getAgentCapabilities } = require("./agentCapabilities");
const { createAgentRuntime, createDefaultToolRegistry } = require("./agentRuntime");
const { executeAgentToolPlanAsync } = require("./agentToolExecutor");
const { createBestAvailableDataConnector } = require("./dataConnector");
const { createLLMPlanner } = require("./llmPlanner");
const { createBestAvailableModelProvider } = require("./modelProvider");
const { buildComparisonQueryPlan, buildRankingQueryPlan } = require("./queryPlanner");
const { getChartContext } = require("./semanticLayer");
const { getMonthsForRange, getPreviousMonths, filterRecords, sumTotals } = require("./dataUtils");

const RECORDS = generateSeedRecords();
const CONVERSATIONS = new Map();
const CONVERSATION_TTL = 30 * 60 * 1000; // 30 minutes
const MAX_CONVERSATIONS = 1000;
const RUNTIME = createAgentRuntime({
  tools: createDefaultToolRegistry()
});

function cleanupExpiredConversations() {
  const now = Date.now();
  for (const [id, conv] of CONVERSATIONS) {
    if (now - conv.createdAt > CONVERSATION_TTL) {
      CONVERSATIONS.delete(id);
    }
  }
  // If still too many, delete oldest
  if (CONVERSATIONS.size > MAX_CONVERSATIONS) {
    const sorted = [...CONVERSATIONS.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    const toDelete = sorted.slice(0, CONVERSATIONS.size - MAX_CONVERSATIONS);
    toDelete.forEach(([id]) => CONVERSATIONS.delete(id));
  }
}

function createDefaultContext() {
  return {
    metric: "revenue",
    timeRange: "last_month",
    filters: {},
    focus: "overview",
    selectedChartId: null
  };
}

const REGION_KEYWORDS = {
  east: ["华东", "east"],
  north: ["华北", "north"],
  south: ["华南", "south"],
  west: ["西部", "west", "西区"]
};

const CHANNEL_KEYWORDS = {
  online: ["线上", "online"],
  offline: ["线下", "offline"]
};

const PRODUCT_KEYWORDS = {
  "analytics-cloud": ["analytics cloud", "cloud", "分析云"],
  "bi-studio": ["bi studio", "studio", "bi"],
  "data-apps": ["data apps", "apps", "数据应用"]
};

const CHART_CONTEXT = getChartContext();

const DOMAIN_KEYWORDS = [
  "销售",
  "收入",
  "订单",
  "转化",
  "区域",
  "渠道",
  "产品",
  "总览",
  "sales",
  "revenue",
  "dashboard",
  "下滑",
  "建议",
  "华东",
  "华北",
  "华南",
  "线上",
  "线下"
];

function createConversation() {
  cleanupExpiredConversations();
  const id = `conv-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const conversation = {
    id,
    context: createDefaultContext(),
    history: [],
    createdAt: Date.now()
  };
  CONVERSATIONS.set(id, conversation);
  return conversation;
}

function getConversation(id) {
  if (!id || !CONVERSATIONS.has(id)) {
    return createConversation();
  }
  return CONVERSATIONS.get(id);
}

function normalizeText(input) {
  return (input || "").trim().toLowerCase();
}

function findMatch(text, table) {
  return Object.entries(table).find(([, keywords]) =>
    keywords.some((keyword) => text.includes(keyword))
  )?.[0];
}

function chartDimensionForId(chartId) {
  return CHART_CONTEXT[chartId] || null;
}

function asksForProductDrivers(text, chartDimension) {
  const mentionsProduct = ["产品线", "产品", "product"].some((keyword) =>
    text.includes(keyword)
  );
  const asksDriver = [
    "影响最大",
    "拖累",
    "贡献",
    "原因",
    "哪个",
    "哪条",
    "拆解",
    "driver"
  ].some((keyword) => text.includes(keyword));

  return (mentionsProduct || chartDimension === "productLine") && asksDriver;
}

function shouldResetContext(text) {
  return [
    "回到",
    "总览",
    "整体",
    "全局",
    "清空",
    "重置",
    "reset",
    "overview"
  ].some((keyword) => text.includes(keyword));
}

function asksForRegionMetricRanking(text, chartDimension) {
  const mentionsRegion = ["区域", "地区", "region"].some((keyword) =>
    text.includes(keyword)
  );
  const asksRanking = [
    "哪个",
    "哪一个",
    "哪块",
    "更高",
    "最高",
    "最好",
    "排名",
    "排行",
    "top",
    "rank"
  ].some((keyword) => text.includes(keyword));

  return (mentionsRegion || chartDimension === "region") && asksRanking;
}

function parseIntent(message, selectedChartId) {
  const text = normalizeText(message);
  const chartDimension = chartDimensionForId(selectedChartId);

  if (!text) {
    return { type: "overview" };
  }

  if (text.includes("保存") || text.includes("save")) {
    return { type: "save_request" };
  }

  if (asksForProductDrivers(text, chartDimension)) {
    return { type: "product_driver_analysis" };
  }

  if (asksForRegionMetricRanking(text, chartDimension)) {
    return { type: "region_conversion_ranking" };
  }

  if (text.includes("建议") || text.includes("action") || text.includes("下周")) {
    return { type: "action_plan" };
  }

  if (
    text.includes("对比") ||
    text.includes("比较") ||
    text.includes("compare")
  ) {
    return { type: "channel_compare" };
  }

  if (
    text.includes("为什么") ||
    text.includes("原因") ||
    text.includes("下滑") ||
    text.includes("anomaly") ||
    text.includes("why")
  ) {
    return { type: "anomaly_breakdown" };
  }

  return { type: "overview" };
}

function detectTimeRange(text, previous) {
  if (text.includes("上个月") || text.includes("last month")) {
    return "last_month";
  }
  if (text.includes("本季度") || text.includes("this quarter")) {
    return "this_quarter";
  }
  if (text.includes("最近半年") || text.includes("last 6")) {
    return "last_6_months";
  }
  if (text.includes("年初至今") || text.includes("ytd")) {
    return "ytd";
  }
  return previous || "last_month";
}

function detectFilters(text, previousFilters) {
  const filters = { ...(previousFilters || {}) };
  const region = findMatch(text, REGION_KEYWORDS);
  const channel = findMatch(text, CHANNEL_KEYWORDS);
  const productLine = findMatch(text, PRODUCT_KEYWORDS);
  const mentionsOnline = CHANNEL_KEYWORDS.online.some((keyword) => text.includes(keyword));
  const mentionsOffline = CHANNEL_KEYWORDS.offline.some((keyword) => text.includes(keyword));

  if (region) {
    filters.region = region;
  }

  if (mentionsOnline && mentionsOffline) {
    delete filters.channel;
  } else if (channel) {
    filters.channel = channel;
  }

  if (productLine) {
    filters.productLine = productLine;
  }

  return filters;
}

function detectMetric(text, previousMetric) {
  if (text.includes("订单") || text.includes("orders")) {
    return "orders";
  }
  if (text.includes("客单价") || text.includes("aov")) {
    return "aov";
  }
  if (text.includes("转化")) {
    return "conversion_rate";
  }
  if (text.includes("收入") || text.includes("销售") || text.includes("revenue")) {
    return "revenue";
  }
  return previousMetric || "revenue";
}

function isSupportedDomain(text, selectedChartId) {
  if (!text) {
    return true;
  }

  if (chartDimensionForId(selectedChartId)) {
    return true;
  }

  if (DOMAIN_KEYWORDS.some((keyword) => text.includes(keyword))) {
    return true;
  }

  if (findMatch(text, REGION_KEYWORDS) || findMatch(text, CHANNEL_KEYWORDS) || findMatch(text, PRODUCT_KEYWORDS)) {
    return true;
  }

  return parseIntent(text, selectedChartId).type !== "overview";
}

function groupBy(records, key, labels) {
  const grouped = new Map();
  for (const record of records) {
    const groupKey = record[key];
    if (!grouped.has(groupKey)) {
      grouped.set(groupKey, {
        key: groupKey,
        label: labels.find((item) => item.id === groupKey)?.label || groupKey,
        revenue: 0,
        orders: 0,
        sessions: 0
      });
    }

    const target = grouped.get(groupKey);
    target.revenue += record.revenue;
    target.orders += record.orders;
    target.sessions += record.sessions;
  }

  const list = Array.from(grouped.values()).sort((a, b) => b.revenue - a.revenue);
  const totalRevenue = list.reduce((sum, item) => sum + item.revenue, 0);

  return list.map((item) => ({
    ...item,
    share: totalRevenue === 0 ? 0 : item.revenue / totalRevenue,
    conversionRate: item.sessions === 0 ? 0 : item.orders / item.sessions
  }));
}

function filtersWithoutDimension(filters, dimension) {
  const scoped = { ...(filters || {}) };
  delete scoped[dimension];
  return scoped;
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

function rankDimensionMetric(context, dimension, labels, metric) {
  const months = getMonthsForRange(context.timeRange);
  const scopedFilters = filtersWithoutDimension(context.filters, dimension);
  const rankings = labels
    .map((item) => {
      const filters = {
        ...scopedFilters,
        [dimension]: item.id
      };
      const totals = sumTotals(filterRecords(RECORDS, months, filters));
      const metricValue = metricValueFromTotals(totals, metric);

      return {
        id: item.id,
        label: item.label,
        metric,
        metricValue,
        formattedMetricValue: formatMetricValue(metric, metricValue),
        revenue: totals.revenue,
        orders: totals.orders,
        conversionRate: totals.conversionRate
      };
    })
    .sort((a, b) => b.metricValue - a.metricValue);

  return {
    dimension,
    metric,
    metricLabel: metricLabel(metric),
    rankings,
    queryPlan: buildRankingQueryPlan({
      context,
      dimension
    })
  };
}

function rankDimensionDrivers(context, dimension, labels) {
  const months = getMonthsForRange(context.timeRange);
  const previousMonths = getPreviousMonths(context.timeRange);
  const scopedFilters = filtersWithoutDimension(context.filters, dimension);

  const drivers = labels.map((item) => {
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

  const topDrivers = [...drivers].sort((a, b) => a.deltaRevenue - b.deltaRevenue);
  const relativeDeclines = [...drivers].sort((a, b) => a.deltaPercent - b.deltaPercent);

  return {
    dimension,
    topDrivers,
    relativeDeclines,
    totalDeltaRevenue: drivers.reduce((sum, item) => sum + item.deltaRevenue, 0),
    queryPlan: buildComparisonQueryPlan({
      context: {
        ...context,
        metric: "revenue"
      },
      dimension
    })
  };
}

function buildMonthlyTrend(filters) {
  return MONTHS.map((month) => {
    const records = filterRecords(RECORDS, [month.key], filters);
    const totals = sumTotals(records);
    return {
      month: month.key,
      label: month.label,
      revenue: totals.revenue,
      orders: totals.orders
    };
  });
}

function labelForTimeRange(range) {
  switch (range) {
    case "last_month":
      return "上个月";
    case "this_quarter":
      return "本季度";
    case "last_6_months":
      return "最近半年";
    case "ytd":
      return "年初至今";
    default:
      return "当前范围";
  }
}

function filterLabel(filters) {
  const labels = [];
  if (filters.region) {
    labels.push(REGIONS.find((region) => region.id === filters.region)?.label);
  }
  if (filters.channel) {
    labels.push(CHANNELS.find((channel) => channel.id === filters.channel)?.label);
  }
  if (filters.productLine) {
    labels.push(PRODUCT_LINES.find((product) => product.id === filters.productLine)?.label);
  }
  return labels.filter(Boolean);
}

function computeNarrative(intentType, context, totals, previousTotals, evidence) {
  const filters = filterLabel(context.filters);
  const scope = filters.length ? filters.join(" / ") : "整体销售";
  const delta =
    previousTotals.revenue === 0
      ? 0
      : (totals.revenue - previousTotals.revenue) / previousTotals.revenue;

  if (intentType === "anomaly_breakdown") {
    const topRegion = evidence?.regionRankings?.rankings?.[0];
    const topProduct = evidence?.productDrivers?.topDrivers?.[0];

    let narrative = `在 ${scope} 视角下，${labelForTimeRange(
      context.timeRange
    )} 收入为 ${formatCurrency(totals.revenue)}，环比 ${delta >= 0 ? "增长" : "下降"} ${Math.abs(
      delta * 100
    ).toFixed(1)}%。`;

    if (topRegion && topRegion.id !== "national") {
      narrative += `主要拖累来自 ${topRegion.label} 区域`;
      if (topProduct) {
        narrative += `的 ${topProduct.label} 产品线`;
      }
      narrative += `，贡献了 ${Math.abs(topRegion.deltaPercent * 100).toFixed(1)}% 的下降。`;
    }
    return narrative;
  }

  if (intentType === "channel_compare") {
    const topChannel = evidence?.channelEfficiency?.topChannel;
    const lowChannel = evidence?.channelEfficiency?.lowestConversion;
    let narrative = `Agent 已切到渠道对比视角。当前 ${scope} 中`;
    if (topChannel) {
      narrative += `，${topChannel.label}渠道承担更高成交效率`;
    }
    if (lowChannel) {
      narrative += `，${lowChannel.label}渠道贡献更高的大额单`;
    }
    narrative += `。你可以继续追问"哪个区域的线上转化更好"。`;
    return narrative;
  }

  if (intentType === "action_plan") {
    const topRegion = evidence?.regionRankings?.rankings?.[0];
    const topProduct = evidence?.productDrivers?.topDrivers?.[0];
    let narrative = `基于 ${scope} 的当前表现，Agent 已把 dashboard 切到执行建议模式`;
    if (topRegion) {
      narrative += `，优先推荐 ${topRegion.label}线索修复`;
    }
    if (topProduct) {
      narrative += `、${topProduct.label}打包促销`;
    }
    narrative += `。`;
    return narrative;
  }

  if (intentType === "product_driver_analysis") {
    const topDriver = evidence.productDrivers.topDrivers[0];
    const relativeDriver = evidence.productDrivers.relativeDeclines[0];
    return `${scope}视角下的产品线归因已完成：按收入绝对拖累看，${topDriver.label} 影响最大，环比变化 ${topDriver.formattedDelta}（${topDriver.formattedDeltaPercent}）；按相对降幅看，${relativeDriver.label} 下滑更明显。Agent 建议先看 ${relativeDriver.label} 的成交单量和线下承接效率。`;
  }

  if (intentType === "region_conversion_ranking") {
    const [topRegion, secondRegion] = evidence.regionRankings.rankings;
    const secondRegionText = secondRegion
      ? `；第二名是 ${secondRegion.label}，为 ${secondRegion.formattedMetricValue}`
      : "";
    return `${scope}视角下，${labelForTimeRange(context.timeRange)} ${topRegion.label} 的${evidence.regionRankings.metricLabel}最高，达到 ${topRegion.formattedMetricValue}${secondRegionText}。Agent 已自动放宽区域过滤器，并保留渠道等有效上下文来做横向排行。`;
  }

  return `当前 ${scope} 在 ${labelForTimeRange(context.timeRange)} 的收入为 ${formatCurrency(
    totals.revenue
  )}，转化率 ${formatPercent(totals.conversionRate)}。Agent 已自动生成区域、渠道和产品拆解，方便继续下钻。`;
}

function buildInsights(intentType, context, totals, previousTotals, regionBreakdown, channelBreakdown, evidence) {
  const delta =
    previousTotals.revenue === 0
      ? 0
      : (totals.revenue - previousTotals.revenue) / previousTotals.revenue;
  const topRegion = regionBreakdown[0];
  const topChannel = channelBreakdown[0];
  const insights = [];

  if (intentType === "anomaly_breakdown") {
    const topDriver = evidence?.productDrivers?.topDrivers?.[0];
    const lowChannel = evidence?.channelEfficiency?.lowestConversion;

    if (topRegion) {
      insights.push(
        `${topRegion.label} ${labelForTimeRange(context.timeRange)} 收入环比 ${Math.abs(delta * 100).toFixed(
          1
        )}% 下降`
      );
    }
    if (topDriver) {
      insights.push(
        `${topDriver.label} 产品线在${topRegion?.label || "该区域"}的成交单量下滑最明显，环比变化 ${topDriver.formattedDelta}`
      );
    }
    if (lowChannel) {
      insights.push(`${lowChannel.label}渠道转化率偏低，需关注线索承接效率`);
    }
    return insights;
  }

  if (intentType === "channel_compare") {
    insights.push(
      `${topChannel.label} 是当前贡献最高的渠道，收入达到 ${formatCurrency(topChannel.revenue)}。`
    );
    insights.push("线上渠道成交效率更高，适合承接短周期与中小客户；线下更适合高客单产品推进。");
    if (topRegion) {
      insights.push(`如果你要提升下个月收入，优先把新增预算投到线上渠道的${topRegion.label}。`);
    }
    return insights;
  }

  if (intentType === "action_plan") {
    const topDriver = evidence?.productDrivers?.topDrivers?.[0];
    const topChannel = evidence?.channelEfficiency?.topChannel;

    insights.push(`优先动作应聚焦修复${topRegion?.label || "当前区域"}线下 pipeline，而不是平均撒资源。`);
    if (topChannel) {
      insights.push(`${topChannel.label}渠道依然在增长，是最容易在下周形成新增订单的杠杆。`);
    }
    if (topDriver) {
      insights.push(`建议用产品打包提升 ${topDriver.label} 成交率，避免单独降价。`);
    }
    return insights;
  }

  if (intentType === "product_driver_analysis") {
    const [topDriver, secondDriver] = evidence.productDrivers.topDrivers;
    const relativeDriver = evidence.productDrivers.relativeDeclines[0];
    insights.push(
      `${topDriver.label} 是收入绝对拖累最大的产品线，环比变化 ${topDriver.formattedDelta}。`
    );
    insights.push(
      `${relativeDriver.label} 的相对降幅达到 ${relativeDriver.formattedDeltaPercent}，更像是成交效率问题。`
    );
    insights.push(
      `${secondDriver.label} 也在拖累整体表现，但影响强度低于 ${topDriver.label}。`
    );
    return insights;
  }

  if (intentType === "region_conversion_ranking") {
    const [topRegion, secondRegion, thirdRegion] = evidence.regionRankings.rankings;
    insights.push(
      `${topRegion.label} 当前${evidence.regionRankings.metricLabel}最高，达到 ${topRegion.formattedMetricValue}。`
    );
    insights.push(
      `${secondRegion.label} 和 ${thirdRegion.label} 紧随其后，适合作为预算加码的候选区域。`
    );
    insights.push(
      "本轮排行会忽略上一轮单一区域过滤器，避免把跨区域比较误缩小成局部分析。"
    );
    return insights;
  }

  insights.push(
    `${topRegion.label} 仍是最大收入来源，占比 ${formatPercent(topRegion.share)}。`
  );
  insights.push(
    `${topChannel.label} 当前贡献最高，说明渠道结构正在向更高效率的获客方式集中。`
  );
  insights.push("如果继续下钻，建议先看区域异常，再看渠道对比。");
  return insights;
}

function buildActions(intentType, context, evidence) {
  const scope = filterLabel(context.filters).join(" / ") || "销售总盘";
  const topRegion = evidence?.regionRankings?.rankings?.[0];
  const topProduct = evidence?.productDrivers?.topDrivers?.[0];
  const regionLabel = topRegion?.label || "当前区域";
  const productLabel = topProduct?.label || "主要产品线";

  if (intentType === "action_plan") {
    return [
      `针对 ${scope}，在下周一前复盘${regionLabel}线下 Top 10 机会单，并补齐负责人与下一步动作。`,
      "将新增投放预算向线上渠道倾斜 15%，优先获取高转化短周期线索。",
      `为 ${productLabel} 推出 Analytics Cloud 联合套餐，缓解单产品成交疲软。`
    ];
  }

  if (intentType === "anomaly_breakdown") {
    return [
      `本周内检查${regionLabel}线下线索流转时长，重点清理停滞超过 7 天的商机。`,
      `把${regionLabel}异常拆到产品线级别，再判断是需求不足还是推进效率问题。`,
      "复用线上高转化的内容和话术，补到区域销售团队。"
    ];
  }

  if (intentType === "channel_compare") {
    return [
      "下一步可继续对比不同区域的线上转化率，寻找预算增配点。",
      "对于线下渠道，建议保留高客单打法，不要简单和线上拼量。",
      "若要沉淀资产，可将当前视角保存为正式 dashboard。"
    ];
  }

  if (intentType === "product_driver_analysis") {
    return [
      "把拖累最大的产品线拆到渠道层，确认是价格、单量还是线索质量导致。",
      "对相对降幅最高的产品线复盘最近 30 天丢单原因，优先补救可挽回商机。",
      "将当前产品归因视角保存为 dashboard，作为下周经营会复盘入口。"
    ];
  }

  if (intentType === "region_conversion_ranking") {
    return [
      "把转化率最高的区域拆到产品线，复制高转化打法到第二梯队区域。",
      "检查低转化区域的流量来源和线索承接时长，优先修复可控流程问题。",
      "将当前区域排行视角保存为 dashboard，作为预算复盘入口。"
    ];
  }

  return [
    `优先查看${regionLabel}的异常明细，确认下滑是否集中在单一渠道。`,
    "对比线上和线下渠道效率，找到更值得追加预算的方向。",
    "将当前经营视角保存为正式 dashboard，便于团队复盘。"
  ];
}

function buildDashboard(intentType, context) {
  const months = getMonthsForRange(context.timeRange);
  const previousMonths = getPreviousMonths(context.timeRange);
  const records = filterRecords(RECORDS, months, context.filters);
  const previousRecords = filterRecords(RECORDS, previousMonths, context.filters);
  const totals = sumTotals(records);
  const previousTotals = sumTotals(previousRecords);
  const regionBreakdown = groupBy(records, "region", REGIONS);
  const channelBreakdown = groupBy(records, "channel", CHANNELS);
  const productBreakdown = groupBy(records, "productLine", PRODUCT_LINES);
  const monthlyTrend = buildMonthlyTrend(context.filters);
  const evidence = {
    productDrivers: rankDimensionDrivers(context, "productLine", PRODUCT_LINES),
    regionRankings: rankDimensionMetric(context, "region", REGIONS, context.metric)
  };
  const insights = buildInsights(
    intentType,
    context,
    totals,
    previousTotals,
    regionBreakdown,
    channelBreakdown,
    evidence
  );
  const actions = buildActions(intentType, context, evidence);
  const filters = [
    { label: "Time", value: labelForTimeRange(context.timeRange) },
    ...filterLabel(context.filters).map((value) => ({ label: "Scope", value }))
  ];

  let title = "Sales Command Center";
  let subtitle = "Classic BI structure, upgraded with Agent Mode";

  if (intentType === "anomaly_breakdown") {
    title = "Regional Anomaly Breakdown";
    subtitle = "Agent isolated the likely drivers behind the decline";
  } else if (intentType === "channel_compare") {
    title = "Channel Performance Comparison";
    subtitle = "Agent switched the dashboard into a channel benchmark view";
  } else if (intentType === "action_plan") {
    title = "Execution Playbook";
    subtitle = "Agent converted analysis into next-week actions";
  } else if (intentType === "product_driver_analysis") {
    title = "Product Driver Analysis";
    subtitle = "Agent ranked product-line contribution and relative decline";
  } else if (intentType === "region_conversion_ranking") {
    title = "Region Conversion Ranking";
    subtitle = "Agent ranked regions by the selected business metric";
  }

  const dashboard = buildOverviewDashboard({
    title,
    subtitle,
    timeLabel: labelForTimeRange(context.timeRange),
    filters,
    totals,
    previousTotals,
    monthlyTrend,
    regionBreakdown,
    channelBreakdown,
    productBreakdown,
    insights,
    actions
  });

  dashboard.badges = [
    "Superset-inspired layout",
    "Agent-generated dashboard",
    "Sales semantic layer"
  ];

  return {
    dashboard,
    totals,
    previousTotals,
    regionBreakdown,
    channelBreakdown,
    evidence
  };
}

function planForIntent(intentType) {
  switch (intentType) {
    case "save_request":
      return ["parse_intent", "resolve_current_dashboard", "handoff_to_save_dashboard_api"];
    case "product_driver_analysis":
      return [
        "parse_intent",
        "resolve_context",
        "filter_records",
        "rank_dimension_drivers",
        "render_dashboard_patch"
      ];
    case "region_conversion_ranking":
      return [
        "parse_intent",
        "resolve_context",
        "broaden_region_filter",
        "rank_dimension_metric",
        "render_dashboard_patch"
      ];
    case "anomaly_breakdown":
      return ["parse_intent", "resolve_context", "compare_periods", "explain_anomaly"];
    case "channel_compare":
      return ["parse_intent", "resolve_context", "remove_channel_filter", "compare_channels"];
    case "action_plan":
      return ["parse_intent", "resolve_context", "map_insights_to_actions"];
    case "unsupported":
      return ["parse_intent", "check_domain_boundary", "keep_current_dashboard"];
    default:
      return ["parse_intent", "resolve_context", "render_overview_dashboard"];
  }
}

function confidenceForIntent(intentType) {
  switch (intentType) {
    case "unsupported":
      return 0.45;
    case "overview":
      return 0.74;
    case "save_request":
      return 0.86;
    case "product_driver_analysis":
      return 0.82;
    case "region_conversion_ranking":
      return 0.84;
    default:
      return 0.78;
  }
}

function buildTrace(intentType, context, evidence) {
  const recognizedDimensions = Object.keys(context.filters);
  if (intentType === "product_driver_analysis" && !recognizedDimensions.includes("productLine")) {
    recognizedDimensions.push("productLine");
  }
  if (intentType === "region_conversion_ranking" && !recognizedDimensions.includes("region")) {
    recognizedDimensions.push("region");
  }
  const traceEvidence =
    intentType === "product_driver_analysis" && evidence?.productDrivers
      ? {
          ...evidence.productDrivers,
          productDrivers: evidence.productDrivers
        }
      : intentType === "region_conversion_ranking" && evidence?.regionRankings
        ? {
            ...evidence.regionRankings,
            regionRankings: evidence.regionRankings
          }
      : evidence || {};

  return {
    plan: planForIntent(intentType),
    confidence: confidenceForIntent(intentType),
    recognizedMetrics: [context.metric],
    recognizedDimensions,
    recognizedTimeRange: context.timeRange,
    appliedFilters: context.filters,
    selectedChart: context.selectedChartId || null,
    evidence: traceEvidence,
    reasoningSummary: `Intent ${intentType} was mapped to the sales semantic layer and rendered with native dashboard widgets.`
  };
}

function attachRuntimeSteps(trace, runtimeResult) {
  if (!runtimeResult || runtimeResult.status === "handoff") {
    return trace;
  }

  return {
    ...trace,
    runtimeSteps: runtimeResult.steps
  };
}

function suggestedQuestionsForIntent(intentType) {
  switch (intentType) {
    case "overview":
      return ["为什么华东下滑？", "对比线上和线下渠道", "给我三条下周可执行动作"];
    case "anomaly_breakdown":
      return ["对比线上和线下渠道", "华东哪个产品线影响最大？", "给我三条下周可执行动作"];
    case "channel_compare":
      return ["哪个区域线上转化更高？", "给我三条下周可执行动作", "保存当前 dashboard"];
    case "product_driver_analysis":
      return ["给我三条下周可执行动作", "回到销售总览", "保存当前 dashboard"];
    case "region_conversion_ranking":
      return ["给我三条下周可执行动作", "回到销售总览", "保存当前 dashboard"];
    case "save_request":
      return ["回到销售总览", "为什么华东下滑？", "对比线上和线下渠道"];
    default:
      return ["保存当前 dashboard", "回到销售总览", "对比线上和线下渠道"];
  }
}

function runAgent(input) {
  const payload = input || {};
  const conversation = getConversation(payload.conversation_id);
  const text = normalizeText(payload.message);
  const selectedChartId = payload.selected_chart_id || conversation.context.selectedChartId;
  const runtimeResult = RUNTIME.run({
    message: payload.message,
    selected_chart_id: selectedChartId
  });
  const intent = parseIntent(text, selectedChartId);

  if (runtimeResult.status === "needs_clarification") {
    const built = buildDashboard("overview", conversation.context);
    const trace = attachRuntimeSteps(
      {
        plan: ["observe", "clarify"],
        confidence: 0.52,
        recognizedMetrics: [],
        recognizedDimensions: [],
        recognizedTimeRange: conversation.context.timeRange,
        appliedFilters: conversation.context.filters,
        selectedChart: selectedChartId || null,
        evidence: {
          reason: "missing_sales_metric_or_dimension"
        },
        reasoningSummary: "Input was too ambiguous to safely map to a sales analysis task."
      },
      runtimeResult
    );

    return {
      conversation_id: conversation.id,
      reply: runtimeResult.reply,
      intent: "clarify",
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: [
        "上个月销售收入哪里异常？",
        "按区域看哪个转化更高？",
        "按产品线看哪个影响最大？"
      ],
      clarification_questions: runtimeResult.clarificationQuestions,
      trace
    };
  }

  if (!isSupportedDomain(text, selectedChartId)) {
    const built = buildDashboard("overview", conversation.context);
    return {
      conversation_id: conversation.id,
      reply:
        "当前 demo 只支持销售经营分析域。我已经保留当前 dashboard，并给你一组可继续点击的建议问题。",
      intent: "unsupported",
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: [
        "上个月销售表现怎么样？",
        "为什么华东下滑？",
        "对比线上和线下渠道"
      ],
      trace: attachRuntimeSteps(
        buildTrace("unsupported", conversation.context, {
          reason: "outside_supported_sales_domain"
        }),
        runtimeResult
      )
    };
  }

  if (intent.type === "save_request") {
    const currentFocus =
      conversation.context.focus && conversation.context.focus !== "save_request"
        ? conversation.context.focus
        : "overview";
    const built = buildDashboard(currentFocus, conversation.context);
    const reply =
      "我已识别为保存工作流：当前 dashboard 已保持不变，可以通过 Save As Dashboard 按钮或 POST /api/v1/agent/save-dashboard 固化为正式资产。";

    conversation.history.push({
      role: "user",
      content: payload.message
    });
    conversation.history.push({
      role: "assistant",
      content: reply
    });
    CONVERSATIONS.set(conversation.id, conversation);

    return {
      conversation_id: conversation.id,
      reply,
      intent: intent.type,
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: suggestedQuestionsForIntent(intent.type),
      trace: attachRuntimeSteps(
        buildTrace(intent.type, conversation.context, {
          saveTarget: {
            endpoint: "POST /api/v1/agent/save-dashboard",
            dashboardTitle: built.dashboard.title,
            widgetCount: built.dashboard.widgets.length
          }
        }),
        runtimeResult
      )
    };
  }

  const baseContext = shouldResetContext(text) ? createDefaultContext() : conversation.context;
  const nextContext = {
    ...baseContext,
    metric: detectMetric(text, baseContext.metric),
    timeRange: detectTimeRange(text, baseContext.timeRange),
    filters: detectFilters(text, baseContext.filters),
    focus: intent.type,
    selectedChartId: selectedChartId || null
  };

  if (intent.type === "channel_compare" && !nextContext.filters.region && conversation.context.filters.region) {
    nextContext.filters.region = conversation.context.filters.region;
  }

  if (intent.type === "channel_compare") {
    delete nextContext.filters.channel;
  }

  if (intent.type === "region_conversion_ranking") {
    delete nextContext.filters.region;
  }

  conversation.context = nextContext;
  conversation.history.push({
    role: "user",
    content: payload.message
  });

  const built = buildDashboard(intent.type, nextContext);
  const reply = computeNarrative(
    intent.type,
    nextContext,
    built.totals,
    built.previousTotals,
    built.evidence
  );

  conversation.history.push({
    role: "assistant",
    content: reply
  });

  CONVERSATIONS.set(conversation.id, conversation);

  return {
    conversation_id: conversation.id,
    reply,
    intent: intent.type,
    dashboard_patch: {
      operation: "replace",
      dashboard: built.dashboard
    },
    suggested_questions: suggestedQuestionsForIntent(intent.type),
    trace: attachRuntimeSteps(buildTrace(intent.type, nextContext, built.evidence), runtimeResult)
  };
}

function buildDefaultDashboard() {
  return buildDashboard("overview", createDefaultContext()).dashboard;
}

function shouldUseLLM(input) {
  return Boolean(
    input?.model_provider || process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY
  );
}

function runtimeStepsFromLLMPlan(llmPlan) {
  return [
    {
      type: "model",
      provider: llmPlan.model.provider,
      model: llmPlan.model.model,
      intent: llmPlan.intent,
      confidence: llmPlan.confidence
    },
    {
      type: "plan",
      intent: llmPlan.intent,
      reasoning: llmPlan.reasoning,
      tools: llmPlan.toolPlan.map((step) => step.tool)
    },
    ...llmPlan.toolPlan.map((step) => ({
      type: "tool",
      tool: step.tool,
      purpose: step.purpose
    })),
    {
      type: "validate",
      checks: ["allowed_intent", "allowed_tools", "semantic_context"],
      passed: true
    },
    {
      type: llmPlan.needsClarification ? "clarify" : "respond"
    }
  ];
}

function attachLLMTrace(trace, llmPlan) {
  return {
    ...trace,
    model: llmPlan.model,
    llmPlan: {
      intent: llmPlan.intent,
      confidence: llmPlan.confidence,
      context: llmPlan.context,
      toolPlan: llmPlan.toolPlan,
      needsClarification: llmPlan.needsClarification,
      clarificationQuestions: llmPlan.clarificationQuestions,
      repair: llmPlan.repair,
      reasoning: llmPlan.reasoning
    },
    runtimeSteps: runtimeStepsFromLLMPlan(llmPlan)
  };
}

function attachLLMFallbackTrace(response, modelProvider, error) {
  const reason = error?.message || "llm_planning_failed";
  const failedModelStep = {
    type: "model",
    provider: modelProvider.provider,
    model: modelProvider.model,
    status: "failed",
    error: reason
  };

  return {
    ...response,
    trace: {
      ...response.trace,
      model: {
        provider: modelProvider.provider,
        model: modelProvider.model
      },
      llmFallback: {
        applied: true,
        reason
      },
      runtimeSteps: [failedModelStep, ...(response.trace.runtimeSteps || [])]
    }
  };
}

function mergeLLMEvidence(localEvidence, executedEvidence) {
  if (!executedEvidence || !executedEvidence.source) {
    return localEvidence;
  }

  if (executedEvidence.regionRankings) {
    return {
      ...localEvidence,
      regionRankings: executedEvidence.regionRankings
    };
  }

  if (executedEvidence.productDrivers) {
    return {
      ...localEvidence,
      productDrivers: executedEvidence.productDrivers
    };
  }

  return localEvidence;
}

function attachToolExecutions(trace, toolExecutionResult) {
  if (!toolExecutionResult) {
    return trace;
  }

  return {
    ...trace,
    evidence: {
      ...trace.evidence,
      source: toolExecutionResult.evidence.source,
      queryPlan: toolExecutionResult.evidence.queryPlan || trace.evidence.queryPlan
    },
    toolExecutions: toolExecutionResult.executions
  };
}

async function runAgentAsync(input) {
  const payload = input || {};

  if (!shouldUseLLM(payload)) {
    return runAgent(payload);
  }

  const conversation = getConversation(payload.conversation_id);
  const selectedChartId = payload.selected_chart_id || conversation.context.selectedChartId;
  const modelProvider = payload.model_provider || createBestAvailableModelProvider();
  const planner = createLLMPlanner({
    modelProvider
  });
  let llmPlan;
  try {
    llmPlan = await planner.plan({
      message: payload.message,
      selectedChartId,
      conversationContext: conversation.context
    });
  } catch (error) {
    const fallback = runAgent({
      ...payload,
      conversation_id: conversation.id,
      selected_chart_id: selectedChartId
    });
    return attachLLMFallbackTrace(fallback, modelProvider, error);
  }

  if (llmPlan.needsClarification || llmPlan.intent === "clarify") {
    const built = buildDashboard("overview", conversation.context);
    const reply = `我需要先澄清：${llmPlan.clarificationQuestions.join("；")}`;
    const trace = attachLLMTrace(
      {
        plan: ["llm_plan", "clarify"],
        confidence: llmPlan.confidence,
        recognizedMetrics: [llmPlan.context.metric],
        recognizedDimensions: Object.keys(llmPlan.context.filters || {}),
        recognizedTimeRange: llmPlan.context.timeRange,
        appliedFilters: conversation.context.filters,
        selectedChart: selectedChartId || null,
        evidence: {
          reason: "llm_requested_clarification"
        },
        reasoningSummary: llmPlan.reasoning
      },
      llmPlan
    );

    return {
      conversation_id: conversation.id,
      reply,
      intent: "clarify",
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: [
        "上个月销售收入哪里异常？",
        "按区域看哪个转化更高？",
        "按产品线看哪个影响最大？"
      ],
      clarification_questions: llmPlan.clarificationQuestions,
      trace
    };
  }

  if (llmPlan.intent === "save_request") {
    const currentFocus =
      conversation.context.focus && conversation.context.focus !== "save_request"
        ? conversation.context.focus
        : "overview";
    const built = buildDashboard(currentFocus, conversation.context);
    const reply =
      "我已根据大模型计划识别为保存工作流：当前 dashboard 已保持不变，可以通过 Save As Dashboard 按钮或 POST /api/v1/agent/save-dashboard 固化为正式资产。";

    return {
      conversation_id: conversation.id,
      reply,
      intent: "save_request",
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: suggestedQuestionsForIntent("save_request"),
      trace: attachLLMTrace(
        buildTrace("save_request", conversation.context, {
          saveTarget: {
            endpoint: "POST /api/v1/agent/save-dashboard",
            dashboardTitle: built.dashboard.title,
            widgetCount: built.dashboard.widgets.length
          }
        }),
        llmPlan
      )
    };
  }

  if (llmPlan.intent === "unsupported") {
    const built = buildDashboard("overview", conversation.context);
    return {
      conversation_id: conversation.id,
      reply: "当前只支持销售经营分析域。我已保留当前 dashboard。",
      intent: "unsupported",
      dashboard_patch: {
        operation: "keep",
        dashboard: built.dashboard
      },
      suggested_questions: ["上个月销售表现怎么样？", "为什么华东下滑？", "对比线上和线下渠道"],
      trace: attachLLMTrace(
        buildTrace("unsupported", conversation.context, {
          reason: "llm_classified_outside_supported_domain"
        }),
        llmPlan
      )
    };
  }

  const nextContext = {
    ...conversation.context,
    metric: llmPlan.context.metric,
    timeRange: llmPlan.context.timeRange,
    filters: { ...(llmPlan.context.filters || {}) },
    focus: llmPlan.intent,
    selectedChartId: selectedChartId || null
  };

  if (llmPlan.intent === "region_conversion_ranking") {
    delete nextContext.filters.region;
  }
  if (llmPlan.intent === "channel_compare") {
    delete nextContext.filters.channel;
  }

  conversation.context = nextContext;
  conversation.history.push({
    role: "user",
    content: payload.message
  });

  const built = buildDashboard(llmPlan.intent, nextContext);
  const dataConnector = payload.data_connector || createBestAvailableDataConnector();
  const toolExecutionResult = llmPlan.toolPlan.length
    ? await executeAgentToolPlanAsync({
        intent: llmPlan.intent,
        context: nextContext,
        toolPlan: llmPlan.toolPlan,
        dataConnector
      })
    : null;
  const evidence = mergeLLMEvidence(built.evidence, toolExecutionResult?.evidence);
  const reply = computeNarrative(
    llmPlan.intent,
    nextContext,
    built.totals,
    built.previousTotals,
    evidence
  );

  conversation.history.push({
    role: "assistant",
    content: reply
  });
  CONVERSATIONS.set(conversation.id, conversation);

  return {
    conversation_id: conversation.id,
    reply,
    intent: llmPlan.intent,
    dashboard_patch: {
      operation: "replace",
      dashboard: built.dashboard
    },
    suggested_questions: suggestedQuestionsForIntent(llmPlan.intent),
    trace: attachToolExecutions(
      attachLLMTrace(buildTrace(llmPlan.intent, nextContext, evidence), llmPlan),
      toolExecutionResult
    )
  };
}

module.exports = {
  buildDefaultDashboard,
  getAgentCapabilities,
  runAgent,
  runAgentAsync
};
