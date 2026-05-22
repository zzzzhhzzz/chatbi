"use strict";

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const STATE_FILE = path.join(DATA_DIR, "state.json");

function ensureStateFile() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }

  if (!fs.existsSync(STATE_FILE)) {
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify({ dashboards: [] }, null, 2),
      "utf8"
    );
  }
}

function loadState() {
  ensureStateFile();
  const raw = fs.readFileSync(STATE_FILE, "utf8");
  return JSON.parse(raw);
}

function saveState(state) {
  ensureStateFile();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), "utf8");
}

function listDashboards() {
  return loadState().dashboards;
}

function createDashboard(input) {
  const state = loadState();
  const dashboard = {
    id: `dash-${Date.now()}`,
    title: input.title,
    savedAt: new Date().toISOString(),
    chartIds: input.chartIds,
    spec: input.spec
  };

  state.dashboards.unshift(dashboard);
  saveState(state);
  return dashboard;
}

function getDashboard(id) {
  return listDashboards().find((dashboard) => dashboard.id === id) || null;
}

module.exports = {
  createDashboard,
  getDashboard,
  listDashboards
};
