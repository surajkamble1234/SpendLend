import { useEffect, useRef, useState } from "react";
import { getProfile } from "../api/authApi.js";
import { getToken, clearAuth } from "../utils/authStorage.js";

function ProfilePage({ onLogout }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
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
      } catch {
        clearAuth();
        logoutRef.current();
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, []);

  if (loading) {
    return (
      <div>
        <h2>Profile</h2>
        <p>Loading profile...</p>
      </div>
    );
  }

  return (
    <div>
      <h2>Profile</h2>

      {user && (
        <div>
          <p>Name: {user.name}</p>
          <p>Email: {user.email}</p>
        </div>
      )}

      <button
        type="button"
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
