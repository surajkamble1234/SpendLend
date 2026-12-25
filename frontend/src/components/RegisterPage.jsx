import { useState } from "react";
import { registerUser } from "../api/authApi.js";

function RegisterPage({ onSwitchToLogin }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");
    setIsError(false);

    if (!name || !email || !password) {
      setMessage("Please fill in all fields.");
      setIsError(true);
      return;
    }

    if (!email.includes("@")) {
      setMessage("Please enter a valid email address.");
      setIsError(true);
      return;
    }

    if (password.length < 6) {
      setMessage("Password must be at least 6 characters long.");
      setIsError(true);
      return;
    }

    try {
      setLoading(true);
      const result = await registerUser(name, email, password);
      setMessage(result.message || "Registration successful.");
      setIsError(false);
      setName("");
      setEmail("");
      setPassword("");
    } catch (error) {
      setMessage(error.message || "Registration failed. Please try again.");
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
          <p className="auth-eyebrow">Get started</p>
          <h2 className="auth-title">Create your account</h2>
          <p className="auth-subtitle">Join SpendLend to track shared expenses with clarity.</p>
        </div>

        <form className="auth-form" onSubmit={handleSubmit}>
          <div className="auth-field">
            <label htmlFor="register-name">Name</label>
            <input
              id="register-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Your full name"
              autoComplete="name"
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="register-email">Email</label>
            <input
              id="register-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              autoComplete="email"
              required
            />
          </div>

          <div className="auth-field">
            <label htmlFor="register-password">Password</label>
            <input
              id="register-password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
              required
            />
          </div>

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        {message && (
          <p className={`auth-message ${isError ? "auth-message-error" : "auth-message-success"}`} role="status">
            {message}
          </p>
        )}

        <div className="auth-divider">
          <span>{message && !isError ? "Ready to sign in?" : "Already have an account?"}</span>
        </div>

        <button type="button" className="auth-secondary" onClick={onSwitchToLogin}>
          {message && !isError ? "Go to Login" : "Back to Login"}
        </button>
      </div>
    </div>
  );
}

export default RegisterPage;
