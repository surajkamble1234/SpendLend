import { getToken } from "../utils/authStorage.js";
import { API_BASE_URL } from "./config.js";
import { getMyGroups } from "./groupApi.js";

async function readJson(response) {
  let data;

  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message =
      data && data.message
        ? data.message
        : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data;
}

async function callApi(url, options) {
  let response;

  try {
    response = await fetch(url, options);
  } catch {
    throw new Error(
      "Cannot connect to the backend. Please check that the server is running."
    );
  }

  return readJson(response);
}

function requireToken(token) {
  const safeToken = token || getToken();
  if (!safeToken) {
    throw new Error("Please log in first.");
  }
  return safeToken;
}

function requireValue(value, message) {
  if (value === undefined || value === null || value === "") {
    throw new Error(message);
  }
  return value;
}

function normalizeSummaryFilters(filters = {}) {
  if (typeof filters === "string") {
    return { month: filters, from: "", to: "" };
  }
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    throw new Error("Filters must be an object.");
  }

  return {
    month: filters.month === undefined || filters.month === null || filters.month === "" ? "" : String(filters.month),
    from: filters.from === undefined || filters.from === null || filters.from === "" ? "" : String(filters.from),
    to: filters.to === undefined || filters.to === null || filters.to === "" ? "" : String(filters.to),
  };
}

export async function getGroupExpenseReport(groupId, token) {
  const safeToken = requireToken(token);
  const safeGroupId = requireValue(groupId, "Group id is required.");

  return callApi(`${API_BASE_URL}/reports/groups/${encodeURIComponent(safeGroupId)}/expenses`, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getPersonalFinanceReport(filters = {}, token) {
  const safeToken = requireToken(token);
  const safeFilters = normalizeSummaryFilters(filters);
  const params = new URLSearchParams();
  if (safeFilters.month) params.set("month", safeFilters.month);
  if (safeFilters.from) params.set("from", safeFilters.from);
  if (safeFilters.to) params.set("to", safeFilters.to);
  const query = params.toString();
  const url = `${API_BASE_URL}/reports/personal/finance${query ? `?${query}` : ""}`;

  return callApi(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getMonthlySummaryReport(filters = {}, token) {
  const safeToken = requireToken(token);
  const safeFilters = normalizeSummaryFilters(filters);
  const params = new URLSearchParams();
  if (safeFilters.from) params.set("from", safeFilters.from);
  if (safeFilters.to) params.set("to", safeFilters.to);
  const query = params.toString();
  const url = `${API_BASE_URL}/reports/personal/finance/monthly-summary${query ? `?${query}` : ""}`;

  return callApi(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getCategorySpendingReport(filters = {}, token) {
  const safeToken = requireToken(token);
  const safeFilters = normalizeSummaryFilters(filters);
  const params = new URLSearchParams();
  if (safeFilters.from) params.set("from", safeFilters.from);
  if (safeFilters.to) params.set("to", safeFilters.to);
  const query = params.toString();
  const url = `${API_BASE_URL}/reports/personal/categories/spending${query ? `?${query}` : ""}`;

  return callApi(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getGroupMemberExpenseReport(groupId, userId, token) {
  const safeToken = requireToken(token);
  const safeGroupId = requireValue(groupId, "Group id is required.");
  const safeUserId = requireValue(userId, "User id is required.");

  return callApi(`${API_BASE_URL}/reports/groups/${encodeURIComponent(safeGroupId)}/member-breakdown/${encodeURIComponent(safeUserId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getMyGroupSummaryReport(token) {
  const safeToken = requireToken(token);

  return callApi(`${API_BASE_URL}/reports/personal/groups/summary`, {
    method: "GET",
    headers: { Authorization: `Bearer ${safeToken}` },
  });
}

export async function getAllGroupsExpenseSummary(token) {
  const safeToken = requireToken(token);
  const groupsResult = await getMyGroups();
  const groups = Array.isArray(groupsResult.groups) ? groupsResult.groups : [];

  const summaries = await Promise.all(
    groups.map(async (group) => {
      try {
        const report = await getGroupExpenseReport(group.id, safeToken);
        return {
          group_id: group.id,
          group_name: group.name,
          total_expenses: report && report.total_expenses !== undefined ? report.total_expenses : 0,
        };
      } catch {
        return {
          group_id: group.id,
          group_name: group.name,
          total_expenses: 0,
        };
      }
    })
  );

  return { group_summaries: summaries };
}
