const API_BASE_URL = "http://localhost:5000/api";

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

export async function registerUser(name, email, password) {
  return callApi(`${API_BASE_URL}/user/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
}

export async function loginUser(email, password) {
  return callApi(`${API_BASE_URL}/user/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export async function getProfile(token) {
  if (!token) {
    throw new Error("Please log in first.");
  }

  return callApi(`${API_BASE_URL}/user/profile`, {
    method: "GET",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function updateProfile(token, name, email) {
  if (!token) {
    throw new Error("Please log in first.");
  }

  return callApi(`${API_BASE_URL}/user/profile`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name, email }),
  });
}
