"use strict";

function formatCurrency(value) {
  if (!Number.isFinite(value)) {
    return "¥0";
  }

  if (Math.abs(value) >= 1000000) {
    return `¥${(value / 1000000).toFixed(2)}M`;
  }

  if (Math.abs(value) >= 1000) {
    return `¥${(value / 1000).toFixed(1)}K`;
  }

  return `¥${Math.round(value)}`;
}

function formatCompactNumber(value) {
  if (!Number.isFinite(value)) {
    return "0";
  }

  if (Math.abs(value) >= 1000) {
    return `${(value / 1000).toFixed(1)}k`;
  }

  return `${Math.round(value)}`;
}

function formatPercent(value) {
  if (!Number.isFinite(value)) {
    return "0.0%";
  }

  return `${(value * 100).toFixed(1)}%`;
}

function formatDelta(delta) {
  const sign = delta >= 0 ? "+" : "";
  return `${sign}${(delta * 100).toFixed(1)}%`;
}

function createKpiWidget(id, title, value, delta, formatter, tone) {
  return {
    id,
    kind: "kpi",
    span: 3,
    title,
    value: formatter(value),
    delta: formatDelta(delta),
    tone: tone || (delta >= 0 ? "positive" : "negative")
  };
}

function buildOverviewDashboard(input) {
  const {
    title,
    subtitle,
    timeLabel,
    filters,
    totals,
    previousTotals,
    monthlyTrend,
    regionBreakdown,
    channelBreakdown,
    productBreakdown,
    insights,
    actions
  } = input;

  const revenueDelta =
    previousTotals.revenue === 0
      ? 0
      : (totals.revenue - previousTotals.revenue) / previousTotals.revenue;
  const ordersDelta =
    previousTotals.orders === 0
      ? 0
      : (totals.orders - previousTotals.orders) / previousTotals.orders;
  const aovDelta =
    previousTotals.orders === 0 || totals.orders === 0
      ? 0
      : totals.revenue / totals.orders / (previousTotals.revenue / previousTotals.orders) - 1;
  const conversionDelta =
    previousTotals.conversionRate === 0
      ? 0
      : totals.conversionRate / previousTotals.conversionRate - 1;

  return {
    title,
    subtitle,
    timeLabel,
    filters,
    widgets: [
      createKpiWidget(
        "kpi-revenue",
        "Revenue",
        totals.revenue,
        revenueDelta,
        formatCurrency
      ),
      createKpiWidget(
        "kpi-orders",
        "Orders",
        totals.orders,
        ordersDelta,
        formatCompactNumber
      ),
      createKpiWidget(
        "kpi-aov",
        "Avg Order Value",
        totals.orders === 0 ? 0 : totals.revenue / totals.orders,
        aovDelta,
        formatCurrency,
        "neutral"
      ),
      createKpiWidget(
        "kpi-conversion",
        "Conversion Rate",
        totals.conversionRate,
        conversionDelta,
        formatPercent
      ),
      {
        id: "chart-trend",
        kind: "chart",
        span: 8,
        chartType: "line",
        title: "Revenue Trend",
        subtitle: "Last 6 months",
        interactionHints: ["点击图表后追问，可带入当前视角"],
        data: monthlyTrend.map((item) => ({
          label: item.label,
          value: item.revenue
        }))
      },
      {
        id: "chart-region",
        kind: "chart",
        span: 4,
        chartType: "bar",
        title: "Revenue by Region",
        subtitle: timeLabel,
        data: regionBreakdown.map((item) => ({
          label: item.label,
          value: item.revenue,
          annotation: formatPercent(item.share)
        }))
      },
      {
        id: "chart-channel",
        kind: "chart",
        span: 6,
        chartType: "grouped-bar",
        title: "Channel Comparison",
        subtitle: timeLabel,
        data: {
          categories: channelBreakdown.map((item) => item.label),
          series: [
            {
              name: "Revenue",
              values: channelBreakdown.map((item) => item.revenue)
            },
            {
              name: "Orders",
              values: channelBreakdown.map((item) => item.orders * 1200)
            }
          ]
        }
      },
      {
        id: "chart-product",
        kind: "chart",
        span: 6,
        chartType: "bar",
        title: "Product Mix",
        subtitle: timeLabel,
        data: productBreakdown.map((item) => ({
          label: item.label,
          value: item.revenue,
          annotation: formatCompactNumber(item.orders)
        }))
      },
      {
        id: "insight-summary",
        kind: "insight",
        span: 6,
        title: "Agent Insight",
        items: insights
      },
      {
        id: "action-summary",
        kind: "action-list",
        span: 6,
        title: "Recommended Actions",
        items: actions
      }
    ]
  };
}

module.exports = {
  buildOverviewDashboard,
  formatCompactNumber,
  formatCurrency,
  formatDelta,
  formatPercent
};
