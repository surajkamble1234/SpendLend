import { getToken } from "../utils/authStorage.js";
import { API_BASE_URL } from "./config.js";

function withStatus(data, status) {
  if (data && typeof data === "object") {
    Object.defineProperty(data, "status", {
      value: status,
      enumerable: false,
      configurable: true,
    });
    Object.defineProperty(data, "statusCode", {
      value: status,
      enumerable: false,
      configurable: true,
    });
  }

  return data;
}

function httpError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.statusCode = status;
  if (code) {
    error.code = code;
  }
  return error;
}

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
    throw httpError(message, response.status, data && data.code ? data.code : undefined);
  }

  return withStatus(data, response.status);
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

function buildPaymentPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Payment data is required.");
  }

  return {
    payerUserId: requireValue(payload.payerUserId, "Payer is required."),
    receiverUserId: requireValue(payload.receiverUserId, "Receiver is required."),
    amountPaise: requireValue(payload.amountPaise, "Amount is required."),
    paymentDate: requireValue(payload.paymentDate, "Payment date is required."),
    paymentMethod: requireValue(payload.paymentMethod, "Payment method is required."),
    note: payload.note === undefined || payload.note === null ? null : payload.note,
    clientReference: requireValue(payload.clientReference, "Client reference is required."),
  };
}

export async function getGroupPayments(groupId) {
  const token = requireToken();
  const safeGroupId = requireValue(groupId, "Group id is required.");

  return callApi(
    `${API_BASE_URL}/groups/${encodeURIComponent(safeGroupId)}/payments`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}

export async function recordGroupPayment(groupId, payload) {
  const token = requireToken();
  const safeGroupId = requireValue(groupId, "Group id is required.");
  const safePayload = buildPaymentPayload(payload);

  return callApi(
    `${API_BASE_URL}/groups/${encodeURIComponent(safeGroupId)}/payments`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(safePayload),
    }
  );
}
