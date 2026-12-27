import { useCallback, useEffect, useRef, useState } from "react";
import {
  addGroupMember,
  getGroupDetails,
  removeGroupMember,
} from "../api/groupApi.js";
import { clearAuth, getToken, getUser } from "../utils/authStorage.js";
import Card from "./ui/Card.jsx";
import EmptyState from "./ui/EmptyState.jsx";

function isAuthError(error) {
  const message = error && error.message ? error.message : "";

  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function formatDate(value) {
  if (!value) {
    return "";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleDateString();
}

function GroupDetailsPage({ groupId, onBackToGroups, onAuthExpired, onViewExpenses }) {
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [currentUserRole, setCurrentUserRole] = useState("");
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [email, setEmail] = useState("");
  const [adding, setAdding] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState(null);
  const authExpiredRef = useRef(onAuthExpired);
  const currentUser = getUser();
  const currentUserId = currentUser ? Number(currentUser.id) : null;
  const isOwner = currentUserRole === "owner";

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

  const loadDetails = useCallback(async () => {
    try {
      const result = await getGroupDetails(groupId);
      setGroup(result.group || null);
      setMembers(Array.isArray(result.members) ? result.members : []);
      setCurrentUserRole(result.currentUserRole || "");
      setError("");
    } catch (error) {
      handleApiError(error);
    } finally {
      setLoading(false);
    }
  }, [groupId, handleApiError]);

  useEffect(() => {
    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    let active = true;

    getGroupDetails(groupId)
      .then((result) => {
        if (active) {
          setError("");
          setGroup(result.group || null);
          setMembers(Array.isArray(result.members) ? result.members : []);
          setCurrentUserRole(result.currentUserRole || "");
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
  }, [groupId, handleApiError, handleAuthFailure]);

  async function handleAddMember(event) {
    event.preventDefault();
    setError("");
    setSuccessMessage("");

    const trimmedEmail = email.trim();

    if (!trimmedEmail) {
      setError("Email is required.");
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setError("Please enter a valid email address.");
      return;
    }

    try {
      setAdding(true);
      const result = await addGroupMember(groupId, trimmedEmail);
      setSuccessMessage(result.message || "Member added successfully.");
      setEmail("");
      setLoading(true);
      await loadDetails();
    } catch (error) {
      handleApiError(error);
    } finally {
      setAdding(false);
    }
  }

  async function handleRemoveMember(member) {
    if (member.id === undefined || member.id === null) {
      setError("Member id is required.");
      return;
    }

    const confirmed = window.confirm(
      `Remove ${member.name || "this member"} from this group?`
    );

    if (!confirmed) {
      return;
    }

    setError("");
    setSuccessMessage("");

    try {
      setRemovingMemberId(member.id);
      const result = await removeGroupMember(groupId, member.id);
      setSuccessMessage(result.message || "Member removed successfully.");
      setLoading(true);
      await loadDetails();
    } catch (error) {
      handleApiError(error);
    } finally {
      setRemovingMemberId(null);
    }
  }

  return (
    <div className="page group-details-page">
      <div className="page-heading">
        <h2>Group Details</h2>
        <p className="content-subtitle">
          View group information and manage members.
        </p>
      </div>

      {loading ? (
        <p className="panel-message">Loading group details...</p>
      ) : !group ? (
        <>
          {error && <p className="message-error">{error}</p>}
          <EmptyState message="Group details are not available." />
        </>
      ) : (
        <>
          <Card title={group.name || "Group"} source="Live data">
            <p className="group-description">
              {group.description || "No description provided."}
            </p>
            <p className="group-role">Your role: {currentUserRole || "member"}</p>
            <div className="group-details-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => onViewExpenses && onViewExpenses(groupId)}
              >
                View Expenses
              </button>
            </div>
          </Card>

          {isOwner && (
            <Card title="Add Member">
              <form onSubmit={handleAddMember}>
                <div className="form-field">
                  <label htmlFor="member-email">Registered user email</label>
                  <input
                    id="member-email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                    disabled={adding}
                  />
                </div>

                <button type="submit" disabled={adding}>
                  {adding ? "Adding..." : "Add Member"}
                </button>
              </form>
            </Card>
          )}

          <Card title="Members" source="Live data">
            {members.length === 0 ? (
              <EmptyState message="No members found for this group." />
            ) : (
              <div className="groups-list">
                {members.map((member) => {
                  const canRemove =
                    isOwner &&
                    member.role !== "owner" &&
                    currentUserId !== null &&
                    Number(member.id) !== currentUserId;

                  return (
                    <div className="group-card" key={member.id}>
                      <strong>{member.name || "Unnamed member"}</strong>
                      <p className="group-description">
                        {member.email || "No email available."}
                      </p>
                      <p className="group-role">Role: {member.role}</p>
                      {member.joined_at && (
                        <p className="group-details-placeholder">
                          Joined: {formatDate(member.joined_at)}
                        </p>
                      )}

                      {canRemove && (
                        <div className="member-actions">
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={removingMemberId !== null}
                            onClick={() => handleRemoveMember(member)}
                          >
                            {removingMemberId === member.id
                              ? "Removing..."
                              : "Remove"}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}

      {error && group && <p className="message-error">{error}</p>}
      {successMessage && <p className="message-success">{successMessage}</p>}

      <button
        type="button"
        className="secondary-button"
        onClick={onBackToGroups}
      >
        Back to My Groups
      </button>
    </div>
  );
}

export default GroupDetailsPage;
