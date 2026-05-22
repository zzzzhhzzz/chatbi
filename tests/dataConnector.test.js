"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  createSupersetDatasetConnector,
  createBestAvailableDataConnector
} = require("../lib/dataConnector");

test("Superset dataset connector fetches dataset metadata and executes SQL", async () => {
  const requests = [];
  const fetchImpl = async (url, options = {}) => {
    requests.push({
      url,
      method: options.method || "GET",
      body: options.body ? JSON.parse(options.body) : null,
      authorization: options.headers?.Authorization || null
    });

    if (url === "http://superset.local/api/v1/dataset/42") {
      return {
        ok: true,
        async json() {
          return {
            result: {
              id: 42,
              table_name: "sales_records",
              schema: "public",
              database: {
                id: 7,
                database_name: "analytics"
              },
              columns: [{ name: "region", type: "VARCHAR" }],
              metrics: [{ metric_name: "revenue", expression: "SUM(revenue)" }]
            }
          };
        }
      };
    }

    if (url === "http://superset.local/api/v1/sqllab/execute/") {
      return {
        ok: true,
        async json() {
          return {
            data: [{ region: "south", revenue: 1200 }]
          };
        }
      };
    }

    throw new Error(`Unexpected URL: ${url}`);
  };

  const connector = createSupersetDatasetConnector({
    baseUrl: "http://superset.local/",
    datasetId: "42",
    accessToken: "token",
    fetchImpl
  });

  const metadata = await connector.getDatasetMetadata();
  const rows = await connector.executeSql("SELECT region, SUM(revenue) AS revenue FROM sales_records GROUP BY region");

  assert.equal(metadata.id, 42);
  assert.equal(metadata.databaseId, 7);
  assert.equal(metadata.tableName, "sales_records");
  assert.deepEqual(rows, [{ region: "south", revenue: 1200 }]);
  assert.equal(requests[0].authorization, "Bearer token");
  assert.equal(requests[1].method, "POST");
  assert.equal(requests[1].body.database_id, 7);
  assert.equal(requests[1].body.runAsync, false);
});

test("Superset dataset connector converts ranking SQL rows into agent evidence", async () => {
  const connector = createSupersetDatasetConnector({
    baseUrl: "http://superset.local",
    datasetId: "42",
    accessToken: "token",
    fetchImpl: async (url) => {
      if (url.endsWith("/api/v1/dataset/42")) {
        return {
          ok: true,
          async json() {
            return {
              result: {
                id: 42,
                table_name: "sales_records",
                database: { id: 7 }
              }
            };
          }
        };
      }

      return {
        ok: true,
        async json() {
          return {
            data: [
              { region: "south", conversion_rate: 0.0315 },
              { region: "west", conversion_rate: 0.0314 }
            ]
          };
        }
      };
    }
  });

  const result = await connector.rankDimensionMetric({
    dimension: "region",
    metric: "conversion_rate",
    queryPlan: {
      sql: "SELECT region AS region, conversion_rate FROM sales_records"
    }
  });

  assert.equal(result.source, "superset");
  assert.equal(result.rankings[0].label, "华南");
  assert.equal(result.rankings[0].formattedMetricValue, "3.15%");
  assert.equal(result.queryPlan.sql.includes("sales_records"), true);
});

test("best available data connector uses Superset only when dataset env is complete", () => {
  const missing = createBestAvailableDataConnector({
    env: {
      SUPERSET_BASE_URL: "http://superset.local"
    }
  });
  const connector = createBestAvailableDataConnector({
    env: {
      SUPERSET_BASE_URL: "http://superset.local",
      SUPERSET_DATASET_ID: "42",
      SUPERSET_ACCESS_TOKEN: "token"
    },
    fetchImpl: async () => ({ ok: true, async json() { return {}; } })
  });

  assert.equal(missing, null);
  assert.equal(connector.type, "superset");
});
