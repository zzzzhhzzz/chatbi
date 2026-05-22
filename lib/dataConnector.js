"use strict";

const { CHANNELS, PRODUCT_LINES, REGIONS } = require("./seedData");
const { formatCurrency } = require("./dashboardBuilder");

const DIMENSION_LABELS = {
  region: REGIONS,
  channel: CHANNELS,
  productLine: PRODUCT_LINES
};

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || "").replace(/\/+$/, "");
}

function labelForDimensionValue(dimension, value) {
  return DIMENSION_LABELS[dimension]?.find((item) => item.id === value)?.label || value;
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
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

function rowValue(row, dimension) {
  if (row[dimension] !== undefined) {
    return row[dimension];
  }
  if (dimension === "productLine" && row.product_line !== undefined) {
    return row.product_line;
  }
  return row[`${dimension}_id`] ?? row[`${dimension}_name`];
}

function extractRows(payload) {
  if (Array.isArray(payload.data)) {
    return payload.data;
  }
  if (Array.isArray(payload.result?.data)) {
    return payload.result.data;
  }
  if (Array.isArray(payload.query?.data)) {
    return payload.query.data;
  }
  return [];
}

async function readJsonResponse(response, label) {
  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new Error(`${label} returned non-JSON response`);
  }

  if (!response.ok) {
    throw new Error(payload.message || payload.error?.message || `${label} failed`);
  }

  return payload;
}

function normalizeDatasetMetadata(payload, fallbackDatasetId) {
  const result = payload.result || payload;
  const database = result.database || result.database_id || {};

  return {
    id: result.id ?? Number(fallbackDatasetId),
    tableName: result.table_name || result.tableName || result.table,
    schema: result.schema || null,
    databaseId:
      typeof database === "object"
        ? database.id ?? result.database_id
        : database,
    databaseName:
      typeof database === "object"
        ? database.database_name || database.name || null
        : null,
    columns: result.columns || [],
    metrics: result.metrics || []
  };
}

function createSupersetDatasetConnector(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl || options.env?.SUPERSET_BASE_URL);
  const datasetId = options.datasetId || options.env?.SUPERSET_DATASET_ID;
  const accessToken = options.accessToken || options.env?.SUPERSET_ACCESS_TOKEN;
  const databaseId = options.databaseId || options.env?.SUPERSET_DATABASE_ID;
  const fetchImpl = options.fetchImpl || fetch;
  const METADATA_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
  let metadataCache = null;
  let metadataCacheTime = 0;

  function headers(extra = {}) {
    return {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...extra
    };
  }

  function getDatasetMetadata() {
    if (metadataCache && (Date.now() - metadataCacheTime) < METADATA_CACHE_TTL) {
      return metadataCache;
    }
    return null;
  }

  async function fetchAndCacheMetadata() {
    const response = await fetchImpl(`${baseUrl}/api/v1/dataset/${datasetId}`, {
      headers: headers()
    });
    metadataCache = normalizeDatasetMetadata(
      await readJsonResponse(response, "Superset dataset metadata"),
      datasetId
    );
    metadataCacheTime = Date.now();
    return metadataCache;
  }

  async function getDatasetMetadataAsync() {
    const cached = getDatasetMetadata();
    if (cached) {
      return cached;
    }
    return fetchAndCacheMetadata();
  }

  function invalidateMetadataCache() {
    metadataCache = null;
    metadataCacheTime = 0;
  }

  async function executeSql(sql) {
    const metadata = await getDatasetMetadataAsync();
    const resolvedDatabaseId = Number(databaseId || metadata.databaseId);

    if (!resolvedDatabaseId) {
      throw new Error("SUPERSET_DATABASE_ID or dataset database id is required for SQL execution");
    }

    const response = await fetchImpl(`${baseUrl}/api/v1/sqllab/execute/`, {
      method: "POST",
      headers: headers({
        "Content-Type": "application/json"
      }),
      body: JSON.stringify({
        database_id: resolvedDatabaseId,
        schema: metadata.schema,
        sql,
        json: true,
        runAsync: false
      })
    });

    return extractRows(await readJsonResponse(response, "Superset SQL execution"));
  }

  async function rankDimensionMetric({ dimension, metric, queryPlan }) {
    const rows = await executeSql(queryPlan.sql);
    const rankings = rows
      .map((row) => {
        const id = rowValue(row, dimension);
        const metricValue = toNumber(row[metric]);

        return {
          id,
          label: labelForDimensionValue(dimension, id),
          metric,
          metricValue,
          formattedMetricValue: formatMetricValue(metric, metricValue)
        };
      })
      .sort((a, b) => b.metricValue - a.metricValue);

    return {
      source: "superset",
      dimension,
      metric,
      metricLabel: metricLabel(metric),
      rankings,
      queryPlan
    };
  }

  async function rankDimensionDrivers({ dimension, queryPlan }) {
    const metric = queryPlan.metric || "revenue";
    const currentRows = await executeSql(queryPlan.current.sql);
    const previousRows = await executeSql(queryPlan.previous.sql);
    const previousById = new Map(previousRows.map((row) => [rowValue(row, dimension), row]));
    const drivers = currentRows.map((row) => {
      const id = rowValue(row, dimension);
      const revenue = toNumber(row[metric]);
      const previousRevenue = toNumber(previousById.get(id)?.[metric]);
      const deltaRevenue = revenue - previousRevenue;
      const deltaPercent = previousRevenue === 0 ? 0 : deltaRevenue / previousRevenue;

      return {
        id,
        label: labelForDimensionValue(dimension, id),
        revenue,
        previousRevenue,
        deltaRevenue,
        deltaPercent,
        formattedDelta: formatCurrency(deltaRevenue),
        formattedDeltaPercent: `${(deltaPercent * 100).toFixed(1)}%`
      };
    });

    return {
      source: "superset",
      dimension,
      topDrivers: [...drivers].sort((a, b) => a.deltaRevenue - b.deltaRevenue),
      relativeDeclines: [...drivers].sort((a, b) => a.deltaPercent - b.deltaPercent),
      totalDeltaRevenue: drivers.reduce((sum, item) => sum + item.deltaRevenue, 0),
      queryPlan
    };
  }

  return {
    type: "superset",
    getDatasetMetadata: getDatasetMetadataAsync,
    executeSql,
    rankDimensionMetric,
    rankDimensionDrivers,
    invalidateMetadataCache
  };
}

function createBestAvailableDataConnector(options = {}) {
  const env = options.env || process.env;

  if (env.SUPERSET_BASE_URL && env.SUPERSET_DATASET_ID) {
    return createSupersetDatasetConnector({
      env,
      fetchImpl: options.fetchImpl
    });
  }

  return null;
}

module.exports = {
  createBestAvailableDataConnector,
  createSupersetDatasetConnector
};
