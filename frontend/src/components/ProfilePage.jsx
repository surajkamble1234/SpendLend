import { useEffect, useRef, useState } from "react";
import { getProfile, updateProfile } from "../api/authApi.js";
import { getToken, clearAuth, saveAuth } from "../utils/authStorage.js";

function ProfilePage({ onLogout, onViewGroups }) {
  const [user, setUser] = useState(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [isError, setIsError] = useState(false);
  const logoutRef = useRef(onLogout);

  useEffect(() => {
    logoutRef.current = onLogout;
  }, [onLogout]);

  useEffect(() => {
    async function loadProfile() {
      const token = getToken();

      if (!token) {
        clearAuth();
        logoutRef.current();
        setLoading(false);
        return;
      }

      try {
        const result = await getProfile(token);
        setUser(result.user);
        setName(result.user?.name || "");
        setEmail(result.user?.email || "");
      } catch {
        clearAuth();
        logoutRef.current();
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, []);

  async function handleSave(event) {
    event.preventDefault();
    setMessage("");
    setIsError(false);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName || !trimmedEmail) {
      setMessage("Name and email are required.");
      setIsError(true);
      return;
    }
    if (!trimmedEmail.includes("@")) {
      setMessage("Please enter a valid email address.");
      setIsError(true);
      return;
    }

    const token = getToken();
    if (!token) {
      clearAuth();
      logoutRef.current();
      return;
    }

    try {
      setSaving(true);
      const result = await updateProfile(token, trimmedName, trimmedEmail);
      const updatedUser = result.user;
      setUser(updatedUser);
      setName(updatedUser.name);
      setEmail(updatedUser.email);
      saveAuth(token, updatedUser);
      setMessage(result.message || "Profile updated successfully.");
      setIsError(false);
    } catch (error) {
      const msg = error && error.message ? error.message : "Failed to update profile.";
      if (msg.includes("Authorization token") || msg.includes("Invalid or expired token") || msg === "Please log in first.") {
        clearAuth();
        logoutRef.current();
        return;
      }
      setMessage(msg);
      setIsError(true);
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="page profile-page">
        <h2>Profile</h2>
        <p className="panel-message">Loading profile...</p>
      </div>
    );
  }

  return (
    <div className="page profile-page">
      <h2>Profile</h2>

      {user && (
        <form className="profile-details card profile-edit-form" onSubmit={handleSave}>
          <div className="auth-field">
            <label htmlFor="profile-name">Name</label>
            <input
              id="profile-name"
              type="text"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={100}
              required
              disabled={saving}
            />
          </div>
          <div className="auth-field">
            <label htmlFor="profile-email">Email</label>
            <input
              id="profile-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={saving}
            />
          </div>
          <button type="submit" disabled={saving}>
            {saving ? "Saving..." : "Save Changes"}
          </button>
          {message && (
            <p className={isError ? "message-error" : "message-success"} role="status">
              {message}
            </p>
          )}
        </form>
      )}

      <button
        type="button"
        className="secondary-button"
        onClick={() => onViewGroups && onViewGroups()}
      >
        View My Groups
      </button>

      <button
        type="button"
        className="secondary-button"
        onClick={() => {
          clearAuth();
          onLogout();
        }}
      >
        Logout
      </button>
    </div>
  );
}

export default ProfilePage;
