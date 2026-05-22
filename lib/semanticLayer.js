"use strict";

const { CHANNELS, PRODUCT_LINES, REGIONS } = require("./seedData");

const CHART_CONTEXT = {
  "chart-region": "region",
  "chart-channel": "channel",
  "chart-product": "productLine",
  "chart-trend": "time"
};

const SEMANTIC_LAYER = {
  domain: "sales_operations",
  dataset: {
    id: "sales_records",
    table: "sales_records",
    timeColumn: "month"
  },
  metrics: {
    revenue: {
      label: "收入",
      sql: "SUM(revenue)",
      formatter: "currency"
    },
    orders: {
      label: "订单数",
      sql: "SUM(orders)",
      formatter: "integer"
    },
    aov: {
      label: "客单价",
      sql: "SUM(revenue) * 1.0 / NULLIF(SUM(orders), 0)",
      formatter: "currency"
    },
    conversion_rate: {
      label: "转化率",
      sql: "SUM(orders) * 1.0 / NULLIF(SUM(sessions), 0)",
      formatter: "percent"
    }
  },
  dimensions: {
    time: {
      label: "月份",
      column: "month"
    },
    region: {
      label: "区域",
      column: "region",
      members: REGIONS
    },
    channel: {
      label: "渠道",
      column: "channel",
      members: CHANNELS
    },
    productLine: {
      label: "产品线",
      column: "product_line",
      recordKey: "productLine",
      members: PRODUCT_LINES
    }
  },
  chartContext: CHART_CONTEXT
};

const SEMANTIC_LAYER_FROZEN = Object.freeze(SEMANTIC_LAYER);

function getSemanticLayer() {
  return SEMANTIC_LAYER_FROZEN;
}

function getChartContext() {
  return { ...CHART_CONTEXT };
}

module.exports = {
  getChartContext,
  getSemanticLayer
};
