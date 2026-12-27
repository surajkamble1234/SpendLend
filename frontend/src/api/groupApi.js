import { getToken } from "../utils/authStorage.js";
import { API_BASE_URL } from "./config.js";

async function readJson(response) {
  let data;

  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (!response.ok) {
    const message = data && data.message ? data.message : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return data;
}

async function callApi(url, options) {
  let response;

  try {
    response = await fetch(url, options);
  } catch {
    throw new Error("Cannot connect to the backend. Please check that the server is running.");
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

export async function createGroup(name, description) {
  const token = requireToken();

  return callApi(`${API_BASE_URL}/groups`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, description }),
  });
}

export async function getMyGroups() {
  const token = requireToken();

  return callApi(`${API_BASE_URL}/groups`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getGroupDetails(groupId) {
  const token = requireToken();
  const safeGroupId = requireValue(groupId, "Group id is required.");

  return callApi(`${API_BASE_URL}/groups/${encodeURIComponent(safeGroupId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function addGroupMember(groupId, email) {
  const token = requireToken();
  const safeGroupId = requireValue(groupId, "Group id is required.");
  const safeEmail = requireValue(email, "Email is required.");

  return callApi(
    `${API_BASE_URL}/groups/${encodeURIComponent(safeGroupId)}/members`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ email: safeEmail }),
    }
  );
}

export async function removeGroupMember(groupId, userId) {
  const token = requireToken();
  const safeGroupId = requireValue(groupId, "Group id is required.");
  const safeUserId = requireValue(userId, "User id is required.");

  return callApi(
    `${API_BASE_URL}/groups/${encodeURIComponent(safeGroupId)}/members/${encodeURIComponent(safeUserId)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    }
  );
}
