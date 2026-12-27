import { getToken, getUser } from "../utils/authStorage.js";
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

function requireToken() {
  const token = getToken();

  if (!token) {
    throw new Error("Please log in first.");
  }

  return token;
}

async function fetchMyGroups() {
  return await getMyGroups();
}

function getCurrentUserId() {
  const user = getUser();
  const userId = user ? Number(user.id) : NaN;

  return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
}

async function fetchMyPayments() {
  const token = requireToken();
  const groupsResult = await fetchMyGroups();
  const groups = Array.isArray(groupsResult.groups) ? groupsResult.groups : [];
  const allPayments = [];

  for (const g of groups) {
    const groupId = g.id;
    try {
      const result = await callApi(`${API_BASE_URL}/groups/${groupId}/payments`, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (result.payments) {
        result.payments.forEach((pay) => {
          allPayments.push({
            ...pay,
            groupId: groupId,
            groupName: g.name,
          });
        });
      }
    } catch {
      // Skip groups that can't be fetched; continue with others
    }
  }

  return {
    payments: allPayments,
    totalGroups: groups.length,
    groups,
  };
}

export async function getMyLendingHistory() {
  const result = await fetchMyPayments();
  const currentUserId = getCurrentUserId();

  return {
    ...result,
    payments: result.payments.filter(
      (pay) => currentUserId !== null && Number(pay.receiverUserId) === currentUserId
    ),
  };
}

export async function getMyBorrowingHistory() {
  const result = await fetchMyPayments();
  const currentUserId = getCurrentUserId();

  return {
    ...result,
    payments: result.payments.filter(
      (pay) => currentUserId !== null && Number(pay.payerUserId) === currentUserId
    ),
  };
}

export async function getGroupLendingBorrowing(groupId) {
  const token = requireToken();
  return callApi(`${API_BASE_URL}/groups/${encodeURIComponent(groupId)}/payments`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getGroupBalances(groupId) {
  const token = requireToken();
  return callApi(`${API_BASE_URL}/groups/${encodeURIComponent(groupId)}/balances`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getMyGroupBalances() {
  const token = requireToken();
  const groupsResult = await fetchMyGroups();
  const groups = Array.isArray(groupsResult.groups) ? groupsResult.groups : [];

  const results = await Promise.all(
    groups.map(async (group) => {
      try {
        const data = await callApi(
          `${API_BASE_URL}/groups/${encodeURIComponent(group.id)}/balances`,
          {
            method: "GET",
            headers: { Authorization: `Bearer ${token}` },
          }
        );

        return { group, data };
      } catch {
        return null;
      }
    })
  );

  return {
    groups,
    groupBalances: results.filter(Boolean),
  };
}
