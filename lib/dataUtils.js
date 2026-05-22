"use strict";

const { MONTHS } = require("./seedData");

// Shared utility functions to eliminate duplicate code across modules

function getMonthsForRange(range) {
  const keys = MONTHS.map((month) => month.key);
  const currentYear = new Date().getFullYear();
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

function filterRecords(records, months, filters = {}) {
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

module.exports = {
  getMonthsForRange,
  getPreviousMonths,
  filterRecords,
  sumTotals
};
