const TOKEN_KEY = "spendlend_token";
const USER_KEY = "spendlend_user";

export function saveAuth(token, user) {
  if (!token || !user) {
    throw new Error("Token and user are required.");
  }

  const safeUser = {
    id: user.id,
    name: user.name,
    email: user.email,
  };

  sessionStorage.setItem(TOKEN_KEY, token);
  sessionStorage.setItem(USER_KEY, JSON.stringify(safeUser));
}

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  const userText = sessionStorage.getItem(USER_KEY);

  if (!userText) {
    return null;
  }

  try {
    return JSON.parse(userText);
  } catch {
    return null;
  }
}

export function clearAuth() {
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
}
