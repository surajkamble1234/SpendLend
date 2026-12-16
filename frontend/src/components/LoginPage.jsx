import { useState } from "react";
import { loginUser } from "../api/authApi.js";
import { saveAuth } from "../utils/authStorage.js";

function LoginPage({ onSwitchToRegister }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");
    setIsError(false);

    if (!email || !password) {
      setMessage("Please enter both email and password.");
      setIsError(true);
      return;
    }

    if (!email.includes("@")) {
      setMessage("Please enter a valid email address.");
      setIsError(true);
      return;
    }

    try {
      setLoading(true);
      const result = await loginUser(email, password);

      if (!result.token || !result.user) {
        throw new Error("Login response was incomplete. Please try again.");
      }

      saveAuth(result.token, result.user);
      setMessage(result.message || "Login successful.");
      setIsError(false);
      setPassword("");
    } catch (error) {
      setMessage(error.message || "Login failed. Please try again.");
      setIsError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h2>Login</h2>

      <form onSubmit={handleSubmit}>
        <div>
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>

        <button type="submit" disabled={loading}>
          {loading ? "Logging in..." : "Login"}
        </button>
      </form>

      {message && (
        <p style={{ color: isError ? "red" : "green" }}>{message}</p>
      )}

      <button type="button" onClick={onSwitchToRegister}>
        Create Account
      </button>
    </div>
  );
}

export default LoginPage;
