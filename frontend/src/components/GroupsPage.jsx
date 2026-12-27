import { useCallback, useEffect, useRef, useState } from "react";
import { createGroup, getMyGroups } from "../api/groupApi.js";
import { clearAuth, getToken } from "../utils/authStorage.js";

function isAuthError(error) {
  const message = error && error.message ? error.message : "";

  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

function GroupsPage({ onBackToProfile, onAuthExpired, onViewGroup, notice, onNoticeClear }) {
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);
  const authExpiredRef = useRef(onAuthExpired);

  useEffect(() => {
    authExpiredRef.current = onAuthExpired;
  }, [onAuthExpired]);

  const handleAuthFailure = useCallback(() => {
    clearAuth();

    if (authExpiredRef.current) {
      authExpiredRef.current();
    }
  }, []);

  const handleApiError = useCallback(
    (error) => {
      const message =
        error && error.message
          ? error.message
          : "Something went wrong. Please try again.";

      if (isAuthError(error)) {
        handleAuthFailure();
        return;
      }

      setError(message);
    },
    [handleAuthFailure]
  );

  const loadGroups = useCallback(async () => {
    try {
      const result = await getMyGroups();
      setGroups(Array.isArray(result.groups) ? result.groups : []);
    } catch (error) {
      handleApiError(error);
    } finally {
      setLoading(false);
    }
  }, [handleApiError]);

  useEffect(() => {
    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    let active = true;

    getMyGroups()
      .then((result) => {
        if (active) {
          setGroups(Array.isArray(result.groups) ? result.groups : []);
        }
      })
      .catch((error) => {
        if (active) {
          handleApiError(error);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [handleApiError, handleAuthFailure]);

  async function handleCreateGroup(event) {
    event.preventDefault();
    setError("");
    setSuccessMessage("");
    if (onNoticeClear) {
      onNoticeClear();
    }

    const trimmedName = name.trim();
    const trimmedDescription = description.trim();

    if (!trimmedName) {
      setError("Group name is required.");
      return;
    }

    if (trimmedName.length > 100) {
      setError("Group name must be at most 100 characters.");
      return;
    }

    if (trimmedDescription.length > 255) {
      setError("Description must be at most 255 characters.");
      return;
    }

    try {
      setCreating(true);
      await createGroup(trimmedName, trimmedDescription);
      setName("");
      setDescription("");
      setSuccessMessage("Group created successfully.");
      setLoading(true);
      await loadGroups();
    } catch (error) {
      handleApiError(error);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="page groups-page">
      <h2>My Groups</h2>

      <form className="card create-group-card" onSubmit={handleCreateGroup}>
        <div className="form-field">
          <label htmlFor="group-name">Group name</label>
          <input
            id="group-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            required
            disabled={creating}
          />
        </div>

        <div className="form-field">
          <label htmlFor="group-description">Description (optional)</label>
          <input
            id="group-description"
            type="text"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={255}
            disabled={creating}
          />
        </div>

        <button type="submit" disabled={creating}>
          {creating ? "Creating..." : "Create Group"}
        </button>
      </form>

      {notice && <p className="panel-message groups-notice">{notice}</p>}
      {error && <p className="message-error">{error}</p>}
      {successMessage && <p className="message-success">{successMessage}</p>}

      {loading ? (
        <p className="panel-message">Loading groups...</p>
      ) : groups.length === 0 ? (
        <p className="panel-message">
          No groups yet. Create your first group above.
        </p>
      ) : (
        <div className="groups-list">
          {groups.map((group) => (
            <div
              className="group-card group-card-clickable"
              key={group.id}
              role="button"
              tabIndex={0}
              onClick={() => {
                if (onNoticeClear) {
                  onNoticeClear();
                }
                if (onViewGroup) {
                  onViewGroup(group.id);
                }
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  if (onNoticeClear) {
                    onNoticeClear();
                  }
                  if (onViewGroup) {
                    onViewGroup(group.id);
                  }
                }
              }}
            >
              <strong>{group.name}</strong>
              {group.description && (
                <p className="group-description">{group.description}</p>
              )}
              <p className="group-role">Role: {group.role}</p>
              <p className="group-details-placeholder">Open group details</p>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="secondary-button"
        onClick={onBackToProfile}
      >
        Back to Profile
      </button>
    </div>
  );
}

export default GroupsPage;
