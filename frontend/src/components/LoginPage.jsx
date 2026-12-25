import { useState } from "react";
import { loginUser } from "../api/authApi.js";
import { saveAuth } from "../utils/authStorage.js";

function LoginPage({ onSwitchToRegister, onLoginSuccess }) {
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

      if (onLoginSuccess) {
        onLoginSuccess();
      }
    } catch (error) {
      setMessage(error.message || "Login failed. Please try again.");
      setIsError(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">S</span>
          <span className="auth-brand-name">SpendLend</span>
        </div>

        <div className="auth-header">
          <p className="auth-eyebrow">Welcome back</p>
          <h2 className="auth-title">Login to your account</h2>
          <p className="auth-subtitle">Manage shared expenses and balances in one place.</p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="auth-field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter your password"
              autoComplete="current-password"
              required
            />
          </div>

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "Logging in..." : "Login"}
          </button>
        </form>

        {message && (
          <p className={`auth-message ${isError ? "auth-message-error" : "auth-message-success"}`} role="status">
            {message}
          </p>
        )}

        <div className="auth-divider">
          <span>New to SpendLend?</span>
        </div>

        <button type="button" className="auth-secondary" onClick={onSwitchToRegister}>
          Create Account
        </button>
      </div>
    </div>
  );
}

export default LoginPage;
