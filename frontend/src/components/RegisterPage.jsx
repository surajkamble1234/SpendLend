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
    <div>
      <h2>Create Account</h2>

      <form onSubmit={handleSubmit}>
        <div>
          <label htmlFor="register-name">Name</label>
          <input
            id="register-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="register-email">Email</label>
          <input
            id="register-email"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </div>

        <div>
          <label htmlFor="register-password">Password</label>
          <input
            id="register-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>

        <button type="submit" disabled={loading}>
          {loading ? "Registering..." : "Register"}
        </button>
      </form>

      {message && (
        <p style={{ color: isError ? "red" : "green" }}>{message}</p>
      )}

      {message && !isError && (
        <button type="button" onClick={onSwitchToLogin}>
          Go to Login
        </button>
      )}
    </div>
  );
}

export default RegisterPage;
