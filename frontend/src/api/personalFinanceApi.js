import { getToken } from "../utils/authStorage.js";
import { API_BASE_URL } from "./config.js";

export { API_BASE_URL };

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

function requireToken() {
  const token = getToken();

  if (!token) {
    throw new Error("Please log in first.");
  }

  return token;
}

function requireValue(value, message) {
  if (value === undefined || value === null || value === "") {
    throw new Error(message);
  }

  return value;
}

export async function updatePersonalCategory(categoryId, payload) {
  const token = requireToken();
  const safeId = requireValue(categoryId, "Category id is required.");
  const name = requireValue(payload && payload.name, "Category name is required.");

  return callApi(`${API_BASE_URL}/personal/categories/${encodeURIComponent(safeId)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name }),
  });
}

export async function deletePersonalCategory(categoryId) {
  const token = requireToken();
  const safeId = requireValue(categoryId, "Category id is required.");

  return callApi(`${API_BASE_URL}/personal/categories/${encodeURIComponent(safeId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getPersonalCategories(type) {
  const token = requireToken();
  const params = new URLSearchParams();
  if (type) {
    params.set("type", type);
  }
  const query = params.toString();
  const url = `${API_BASE_URL}/personal/categories${query ? `?${query}` : ""}`;

  return callApi(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function createPersonalCategory(payload) {
  const token = requireToken();
  const name = requireValue(payload && payload.name, "Category name is required.");
  const type = requireValue(payload && payload.type, "Category type is required.");

  return callApi(`${API_BASE_URL}/personal/categories`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, type }),
  });
}

export async function getPersonalTransactions(filters = {}) {
  const token = requireToken();
  const params = new URLSearchParams();

  if (filters.type) params.set("type", filters.type);
  if (filters.month) params.set("month", filters.month);
  if (filters.categoryId) params.set("categoryId", String(filters.categoryId));
  if (filters.limit !== undefined && filters.limit !== null && filters.limit !== "") {
    params.set("limit", String(filters.limit));
  }
  if (filters.offset !== undefined && filters.offset !== null && filters.offset !== "") {
    params.set("offset", String(filters.offset));
  }

  const query = params.toString();
  const url = `${API_BASE_URL}/personal/transactions${query ? `?${query}` : ""}`;

  return callApi(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getPersonalTransaction(transactionId) {
  const token = requireToken();
  const safeId = requireValue(transactionId, "Transaction id is required.");

  return callApi(`${API_BASE_URL}/personal/transactions/${encodeURIComponent(safeId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function createPersonalTransaction(payload) {
  const token = requireToken();

  return callApi(`${API_BASE_URL}/personal/transactions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
}

export async function updatePersonalTransaction(transactionId, payload) {
  const token = requireToken();
  const safeId = requireValue(transactionId, "Transaction id is required.");

  return callApi(`${API_BASE_URL}/personal/transactions/${encodeURIComponent(safeId)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
}

export async function deletePersonalTransaction(transactionId) {
  const token = requireToken();
  const safeId = requireValue(transactionId, "Transaction id is required.");

  return callApi(`${API_BASE_URL}/personal/transactions/${encodeURIComponent(safeId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getPersonalSummary(month) {
  const token = requireToken();
  const safeMonth = requireValue(month, "Month is required.");
  const params = new URLSearchParams({ month: String(safeMonth) });

  return callApi(`${API_BASE_URL}/personal/summary?${params.toString()}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function confirmPersonalImport(transactions) {
  const token = requireToken();
  if (!Array.isArray(transactions)) {
    throw new Error("Transactions must be an array.");
  }

  return callApi(`${API_BASE_URL}/personal/import/confirm`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ transactions }),
  });
}
