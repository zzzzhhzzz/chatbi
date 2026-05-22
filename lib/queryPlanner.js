"use strict";

const { MONTHS } = require("./seedData");
const { getSemanticLayer } = require("./semanticLayer");

// Whitelist validation for SQL injection prevention
const VALID_DIMENSIONS = new Set(["region", "channel", "productLine", "month"]);
const VALID_METRICS = new Set(["revenue", "orders", "margin", "conversionRate", "conversion_rate", "aov"]);

function validateIdentifier(name, validSet, type) {
  if (!validSet.has(name)) {
    throw new Error(`Invalid ${type}: ${name}`);
  }
  return name;
}

function getMonthsForRange(range) {
  const keys = MONTHS.map((month) => month.key);
  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  switch (range) {
    case "last_month":
      return [keys[keys.length - 1]];
    case "this_quarter":
      return keys.slice(-3);
    case "last_6_months":
      return keys.slice(-6);
    case "ytd":
      return keys.filter((key) => key.startsWith(`${currentYear}-`));
    default:
      return [keys[keys.length - 1]];
  }
}

function getPreviousMonths(range) {
  const keys = MONTHS.map((month) => month.key);
  const currentYear = new Date().getFullYear();
  const previousYear = currentYear - 1;
  switch (range) {
    case "last_month":
      return [keys[keys.length - 2]];
    case "this_quarter":
      return keys.slice(-6, -3);
    case "last_6_months":
      return keys.slice(0, 0);
    case "ytd":
      return keys.filter((key) => key.startsWith(`${previousYear}-`)).slice(-3);
    default:
      return [keys[keys.length - 2]];
  }
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function filtersWithoutDimension(filters, dimension) {
  const scoped = { ...(filters || {}) };
  delete scoped[dimension];
  return scoped;
}

function dimensionColumn(semanticLayer, dimension) {
  validateIdentifier(dimension, VALID_DIMENSIONS, "dimension");
  const definition = semanticLayer.dimensions[dimension];
  if (!definition) {
    throw new Error(`Unknown semantic dimension: ${dimension}`);
  }
  return definition.column;
}

function metricSql(semanticLayer, metric) {
  validateIdentifier(metric, VALID_METRICS, "metric");
  const definition = semanticLayer.metrics[metric];
  if (!definition) {
    throw new Error(`Unknown semantic metric: ${metric}`);
  }
  return definition.sql;
}

function buildWhereClause(semanticLayer, months, filters) {
  const predicates = [];
  const timeColumn = semanticLayer.dataset.timeColumn;

  if (months.length) {
    predicates.push(`${timeColumn} IN (${months.map(sqlString).join(", ")})`);
  }

  for (const dimension of ["region", "channel", "productLine"]) {
    if (filters?.[dimension]) {
      predicates.push(
        `${dimensionColumn(semanticLayer, dimension)} = ${sqlString(filters[dimension])}`
      );
    }
  }

  return predicates.length ? `WHERE ${predicates.join(" AND ")}` : "";
}

function compileGroupedSql({ groupBy, metric, months, filters, orderDirection }) {
  const semanticLayer = getSemanticLayer();
  const groupColumn = dimensionColumn(semanticLayer, groupBy);
  const metricExpression = metricSql(semanticLayer, metric);
  const whereClause = buildWhereClause(semanticLayer, months, filters);

  return [
    `SELECT ${groupColumn} AS ${groupBy}, ${metricExpression} AS ${metric}`,
    `FROM ${semanticLayer.dataset.table}`,
    whereClause,
    `GROUP BY ${groupColumn}`,
    orderDirection ? `ORDER BY ${metric} ${orderDirection}` : ""
  ]
    .filter(Boolean)
    .join("\n");
}

function buildRankingQueryPlan({ context, dimension }) {
  const metric = context.metric || "revenue";
  const filters = filtersWithoutDimension(context.filters, dimension);

  return {
    type: "ranking",
    dataset: getSemanticLayer().dataset.id,
    metric,
    groupBy: dimension,
    timeRange: context.timeRange,
    months: getMonthsForRange(context.timeRange),
    filters,
    sql: compileGroupedSql({
      groupBy: dimension,
      metric,
      months: getMonthsForRange(context.timeRange),
      filters,
      orderDirection: "DESC"
    })
  };
}

function buildComparisonQueryPlan({ context, dimension }) {
  const metric = context.metric || "revenue";
  const filters = filtersWithoutDimension(context.filters, dimension);
  const currentMonths = getMonthsForRange(context.timeRange);
  const previousMonths = getPreviousMonths(context.timeRange);

  return {
    type: "comparison",
    dataset: getSemanticLayer().dataset.id,
    metric,
    dimension,
    timeRange: context.timeRange,
    filters,
    current: {
      months: currentMonths,
      sql: compileGroupedSql({
        groupBy: dimension,
        metric,
        months: currentMonths,
        filters,
        orderDirection: null
      })
    },
    previous: {
      months: previousMonths,
      sql: compileGroupedSql({
        groupBy: dimension,
        metric,
        months: previousMonths,
        filters,
        orderDirection: null
      })
    }
  };
}

module.exports = {
  buildComparisonQueryPlan,
  buildRankingQueryPlan
};
