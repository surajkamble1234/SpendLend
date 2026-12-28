import { useCallback, useEffect, useRef, useState } from "react";
import { clearAuth, getToken, getUser } from "../../utils/authStorage.js";
import {
  getMyLendingHistory,
  getMyBorrowingHistory,
  getGroupBalances,
  getMyGroupBalances,
} from "../../api/lendingBorrowingApi.js";
import {
  computeDashboardMetrics,
  formatCurrencyFromPaise,
} from "../../utils/dashboardMetrics.js";
import {
  formatCurrencyFromRupees,
  getDecimalRupeeTone,
} from "../../utils/money.js";
import {
  buildBalanceNameMap,
  getBalanceDisplayName,
} from "../../utils/balanceDisplay.js";
import Card from "../ui/Card.jsx";
import EmptyState from "../ui/EmptyState.jsx";

function isAuthError(error) {
  const message = error && error.message ? error.message : "";

  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

const LendingBorrowingPage = ({ onNavigate, onAuthExpired }) => {
  const token = getToken();
  const [section, setSection] = useState("lending-history");
  const [data, setData] = useState({});
  const [loading, setLoading] = useState({});
  const [error, setError] = useState({});
  const [groupId, setGroupId] = useState(null);
  const [groups, setGroups] = useState([]);
  const [outstandingBalances, setOutstandingBalances] = useState([]);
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

  useEffect(() => {
    if (!getToken()) {
      handleAuthFailure();
      return;
    }

    let active = true;

    async function loadGroupsAndBalances() {
      try {
        const result = await getMyGroupBalances();

        if (!active) {
          return;
        }

        setGroups(Array.isArray(result.groups) ? result.groups : []);
        setOutstandingBalances(
          Array.isArray(result.groupBalances) ? result.groupBalances : []
        );
      } catch (err) {
        if (!active) {
          return;
        }

        if (isAuthError(err)) {
          handleAuthFailure();
          return;
        }

        setGroups([]);
        setOutstandingBalances([]);
      }
    }

    loadGroupsAndBalances();

    return () => {
      active = false;
    };
  }, [handleAuthFailure]);

  useEffect(() => {
    if (!getToken()) {
      return;
    }

    if (section === "group-balances" && !groupId) {
      return;
    }

    const key =
      section === "group-balances"
        ? "groupBalances"
        : section === "borrowing-history"
          ? "borrowingHistory"
          : "lendingHistory";

    let active = true;

    async function loadSectionData() {
      setLoading((prev) => ({ ...prev, [key]: true }));
      setError((prev) => ({ ...prev, [key]: null }));

      try {
        const result =
          section === "group-balances"
            ? await getGroupBalances(groupId)
            : section === "borrowing-history"
              ? await getMyBorrowingHistory()
              : await getMyLendingHistory();

        if (!active) {
          return;
        }

        setData((prev) => ({ ...prev, [key]: result }));
      } catch (err) {
        if (!active) {
          return;
        }

        if (isAuthError(err)) {
          handleAuthFailure();
          return;
        }

        setError((prev) => ({ ...prev, [key]: err.message }));
      } finally {
        if (active) {
          setLoading((prev) => ({ ...prev, [key]: false }));
        }
      }
    }

    loadSectionData();

    return () => {
      active = false;
    };
  }, [section, groupId, handleAuthFailure]);

  if (!token) {
    return (
      <div className="auth-required">Please log in to view lending & borrowing.</div>
    );
  }

  const currentUser = getUser();
  const currentUserId = currentUser ? Number(currentUser.id) : null;
  const metrics = computeDashboardMetrics({
    currentUserId,
    groupBalances: outstandingBalances,
  });

  const fmt = formatCurrencyFromRupees;

  // Tab button helper
  const tabButton = (key, label, active) => (
    <button
      type="button"
      className={`nav-link${active === key ? " active" : ""}`}
      role="tab"
      aria-selected={active === key}
      onClick={() => setSection(key)}
    >
      {label}
    </button>
  );

  const tabNavigation = (
    <nav aria-label="Lending & Borrowing sections">
      <ul className="nav nav-tabs" id="lendingTabs" role="tablist">
        <li key="lending-history" className={`nav-item${section === "lending-history" ? " active" : ""}`}>
          {tabButton("lending-history", "Lending History", section)}
        </li>
        <li key="borrowing-history" className={`nav-item${section === "borrowing-history" ? " active" : ""}`}>
          {tabButton("borrowing-history", "Borrowing History", section)}
        </li>
        <li key="group-balances" className={`nav-item${section === "group-balances" ? " active" : ""}`}>
          {tabButton("group-balances", "Group Balances", section)}
        </li>
      </ul>
    </nav>
  );

  const outstandingSummary = (
    <section
      className="summary-grid personal-finance-summary-grid"
      aria-label="Outstanding lending and borrowing"
    >
      <article className="stat-card">
        <p className="stat-label">Outstanding Lent</p>
        <p className="stat-value pf-amount-income">
          {metrics.hasUser ? formatCurrencyFromPaise(metrics.owedPaise) : "—"}
        </p>
      </article>
      <article className="stat-card">
        <p className="stat-label">Outstanding Borrowed</p>
        <p className="stat-value pf-amount-expense">
          {metrics.hasUser ? formatCurrencyFromPaise(metrics.owePaise) : "—"}
        </p>
      </article>
    </section>
  );

  // Render payment list item
  const renderPaymentItem = (pay, isLending) => {
    const counterparty = isLending ? pay.payerName : pay.receiverName;
    const amount = fmt(pay.amount);
    return (
      <li key={pay.id} className="dashboard-transaction-list-item">
        <div className="dashboard-transaction-info">
          <strong>{counterparty}</strong>
          <span className="dashboard-transaction-meta">
            {pay.groupName || `Group ${pay.groupId}`} • {pay.paymentDate} • {pay.paymentMethod || "cash"}
          </span>
        </div>
        <span className={isLending ? "pf-amount-income" : "pf-amount-expense"}>{amount}</span>
      </li>
    );
  };

  // Render based on selected section
  switch (section) {
    case "lending-history": {
      return (
        <Card title="Money I Lent" source="Live data">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">Money I Lent</h2>
            <span className="text-muted small">All time</span>
          </div>

          {outstandingSummary}

          {tabNavigation}

          {loading.lendingHistory ? (
            <div className="report-card">
              <p className="panel-message">Loading lending history...</p>
            </div>
          ) : error.lendingHistory ? (
            <div className="report-card">
              <p className="message-error">{error.lendingHistory}</p>
            </div>
          ) : data.lendingHistory ? (
            <div className="report-card">
              {data.lendingHistory.payments.length === 0 ? (
                <EmptyState
                  message="No lending transactions found."
                  actionLabel="Go to Groups"
                  onAction={() => onNavigate("groups")}
                />
              ) : (
                <ul className="dashboard-transaction-list">
                  {data.lendingHistory.payments.map((pay) => renderPaymentItem(pay, true))}
                </ul>
              )}
            </div>
          ) : null}
        </Card>
      );
    }

    case "borrowing-history": {
      return (
        <Card title="Money I Borrowed" source="Live data">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">Money I Borrowed</h2>
            <span className="text-muted small">All time</span>
          </div>

          {outstandingSummary}

          {tabNavigation}

          {loading.borrowingHistory ? (
            <div className="report-card">
              <p className="panel-message">Loading borrowing history...</p>
            </div>
          ) : error.borrowingHistory ? (
            <div className="report-card">
              <p className="message-error">{error.borrowingHistory}</p>
            </div>
          ) : data.borrowingHistory ? (
            <div className="report-card">
              {data.borrowingHistory.payments.length === 0 ? (
                <EmptyState
                  message="No borrowing transactions found."
                  actionLabel="Go to Groups"
                  onAction={() => onNavigate("groups")}
                />
              ) : (
                <ul className="dashboard-transaction-list">
                  {data.borrowingHistory.payments.map((pay) => renderPaymentItem(pay, false))}
                </ul>
              )}
            </div>
          ) : null}
        </Card>
      );
    }

    case "group-balances": {
      const balanceNameById = buildBalanceNameMap(data.groupBalances?.balances);
      return (
        <Card title="Group Balances" source="Live data">
          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">Group Balances</h2>
            <div className="group-selector">
              <label htmlFor="group-select" className="form-field">
                <span>Select Group</span>
                <select
                  id="group-select"
                  value={groupId || ""}
                  onChange={(event) => setGroupId(event.target.value || null)}
                  disabled={loading.groupBalances}
                >
                  <option value="">Select a group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {outstandingSummary}

          {tabNavigation}

          {groups.length === 0 ? (
            <div className="report-card">
              <EmptyState
                message="No groups found. Create a group to get started."
                actionLabel="Go to Groups"
                onAction={() => onNavigate("groups")}
              />
            </div>
          ) : !groupId ? (
            <div className="report-card">
              <p className="panel-note">Select a group to view balances.</p>
            </div>
          ) : loading.groupBalances ? (
            <div className="report-card">
              <p className="panel-message">Loading group balances...</p>
            </div>
          ) : error.groupBalances ? (
            <div className="report-card">
              <p className="message-error">{error.groupBalances}</p>
            </div>
          ) : data.groupBalances ? (
            <div className="report-card">
              <div className="balances-grid">
                <div>
                  <h5>Settlements</h5>
                  {data.groupBalances.settlements.length === 0 ? (
                    <p className="panel-note">No pending settlements.</p>
                  ) : (
                    <ul className="settlement-list">
                      {data.groupBalances.settlements.map((s) => (
                        <li key={`${s.fromUserId}-${s.toUserId}`} className="settlement-item">
                          <span className="settlement-from">
                            {getBalanceDisplayName(balanceNameById, s.fromUserId)}
                          </span>
                          <span className="settlement-arrow">→</span>
                          <span className="settlement-to">
                            {getBalanceDisplayName(balanceNameById, s.toUserId)}
                          </span>
                          <span className="settlement-amount">{fmt(s.amount)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h5>Member Balances</h5>
                  {data.groupBalances.balances.length === 0 ? (
                    <p className="panel-note">No members with balances.</p>
                  ) : (
                    <ul className="settlement-list">
                      {data.groupBalances.balances.map((b) => (
                        <li key={b.userId} className="settlement-item">
                          <span className="balance-member-name">{b.name}</span>
                          <span className={`balance-pill balance-${getDecimalRupeeTone(b.netBalance)}`}>
                            {fmt(b.netBalance)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      );
    }
  }
};

export default LendingBorrowingPage;
