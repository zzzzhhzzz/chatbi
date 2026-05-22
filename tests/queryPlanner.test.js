"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildComparisonQueryPlan, buildRankingQueryPlan } = require("../lib/queryPlanner");
const { getSemanticLayer } = require("../lib/semanticLayer");

test("semantic layer exposes stable metrics, dimensions, and chart context", () => {
  const semanticLayer = getSemanticLayer();

  assert.equal(semanticLayer.dataset.table, "sales_records");
  assert.equal(semanticLayer.metrics.revenue.sql, "SUM(revenue)");
  assert.equal(
    semanticLayer.metrics.conversion_rate.sql,
    "SUM(orders) * 1.0 / NULLIF(SUM(sessions), 0)"
  );
  assert.equal(semanticLayer.dimensions.productLine.column, "product_line");
  assert.equal(semanticLayer.chartContext["chart-product"], "productLine");
});

test("ranking query plan compiles grouped metric SQL", () => {
  const plan = buildRankingQueryPlan({
    context: {
      metric: "conversion_rate",
      timeRange: "last_month",
      filters: {
        channel: "online"
      }
    },
    dimension: "region"
  });

  assert.equal(plan.type, "ranking");
  assert.equal(plan.metric, "conversion_rate");
  assert.equal(plan.groupBy, "region");
  assert.deepEqual(plan.filters, { channel: "online" });
  assert.ok(plan.sql.includes("SELECT region AS region"));
  assert.ok(plan.sql.includes("SUM(orders) * 1.0 / NULLIF(SUM(sessions), 0) AS conversion_rate"));
  assert.ok(plan.sql.includes("channel = 'online'"));
  assert.ok(plan.sql.includes("GROUP BY region"));
  assert.ok(plan.sql.includes("ORDER BY conversion_rate DESC"));
});

test("comparison query plan compiles current and previous grouped SQL", () => {
  const plan = buildComparisonQueryPlan({
    context: {
      metric: "revenue",
      timeRange: "last_month",
      filters: {
        region: "east"
      }
    },
    dimension: "productLine"
  });

  assert.equal(plan.type, "comparison");
  assert.equal(plan.dimension, "productLine");
  assert.ok(plan.current.sql.includes("month IN ('2026-03')"));
  assert.ok(plan.previous.sql.includes("month IN ('2026-02')"));
  assert.ok(plan.current.sql.includes("region = 'east'"));
  assert.ok(plan.current.sql.includes("GROUP BY product_line"));
});
