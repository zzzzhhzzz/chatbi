"use strict";

const MONTHS = [
  { key: "2025-10", label: "2025/10" },
  { key: "2025-11", label: "2025/11" },
  { key: "2025-12", label: "2025/12" },
  { key: "2026-01", label: "2026/01" },
  { key: "2026-02", label: "2026/02" },
  { key: "2026-03", label: "2026/03" }
];

const REGIONS = [
  { id: "east", label: "华东" },
  { id: "north", label: "华北" },
  { id: "south", label: "华南" },
  { id: "west", label: "西部" }
];

const CHANNELS = [
  { id: "online", label: "线上" },
  { id: "offline", label: "线下" }
];

const PRODUCT_LINES = [
  { id: "analytics-cloud", label: "Analytics Cloud" },
  { id: "bi-studio", label: "BI Studio" },
  { id: "data-apps", label: "Data Apps" }
];

const REGION_FACTORS = {
  east: 1.3,
  north: 1.08,
  south: 1,
  west: 0.82
};

const CHANNEL_FACTORS = {
  online: 1.14,
  offline: 0.94
};

const PRODUCT_FACTORS = {
  "analytics-cloud": 1.2,
  "bi-studio": 1,
  "data-apps": 0.83
};

const PRODUCT_PRICES = {
  "analytics-cloud": 14600,
  "bi-studio": 9800,
  "data-apps": 7200
};

const MONTH_FACTORS = {
  "2025-10": 0.92,
  "2025-11": 0.96,
  "2025-12": 1.06,
  "2026-01": 1.01,
  "2026-02": 1.08,
  "2026-03": 1.02
};

function generateSeedRecords() {
  const records = [];

  for (const month of MONTHS) {
    for (const region of REGIONS) {
      for (const channel of CHANNELS) {
        for (const product of PRODUCT_LINES) {
          const monthFactor = MONTH_FACTORS[month.key];
          const baseUnits =
            22 *
            monthFactor *
            REGION_FACTORS[region.id] *
            CHANNEL_FACTORS[channel.id] *
            PRODUCT_FACTORS[product.id];

          let orders = Math.round(baseUnits + 3);
          let sessions = Math.round(orders * (channel.id === "online" ? 32 : 26));
          let price = PRODUCT_PRICES[product.id];

          if (month.key === "2026-03" && region.id === "east") {
            orders = Math.round(orders * 0.81);
            sessions = Math.round(sessions * 0.87);
          }

          if (
            month.key === "2026-03" &&
            region.id === "east" &&
            channel.id === "offline"
          ) {
            orders = Math.round(orders * 0.86);
            sessions = Math.round(sessions * 0.9);
            price = Math.round(price * 0.95);
          }

          if (month.key === "2026-03" && channel.id === "online") {
            orders = Math.round(orders * 1.08);
            sessions = Math.round(sessions * 1.05);
          }

          if (month.key === "2026-03" && product.id === "bi-studio") {
            orders = Math.round(orders * 0.93);
          }

          if (month.key === "2026-02" && region.id === "east") {
            orders = Math.round(orders * 1.06);
            sessions = Math.round(sessions * 1.03);
          }

          const revenue = orders * price;
          const conversionRate = sessions === 0 ? 0 : orders / sessions;

          records.push({
            month: month.key,
            monthLabel: month.label,
            region: region.id,
            regionLabel: region.label,
            channel: channel.id,
            channelLabel: channel.label,
            productLine: product.id,
            productLineLabel: product.label,
            orders,
            sessions,
            revenue,
            conversionRate
          });
        }
      }
    }
  }

  return records;
}

const SAMPLE_QUESTIONS = [
  "上个月销售表现怎么样？",
  "为什么华东下滑？",
  "对比线上和线下渠道",
  "给我三条下周可执行动作"
];

module.exports = {
  CHANNELS,
  MONTHS,
  PRODUCT_LINES,
  REGIONS,
  SAMPLE_QUESTIONS,
  generateSeedRecords
};
