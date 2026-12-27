import { useCallback, useEffect, useRef, useState } from "react";
import { getGroupBalances } from "../api/balanceApi.js";
import { getMyGroups } from "../api/groupApi.js";
import {
  getPersonalSummary,
  getPersonalTransactions,
} from "../api/personalFinanceApi.js";
import { clearAuth, getToken, getUser } from "../utils/authStorage.js";
import {
  computeDashboardMetrics,
  formatCurrencyFromPaise,
  formatDashboardDate,
  formatSignedCurrencyFromPaise,
  getCurrentMonthValue,
} from "../utils/dashboardMetrics.js";
import Card from "./ui/Card.jsx";
import EmptyState from "./ui/EmptyState.jsx";
import StatCard from "./ui/StatCard.jsx";

const VISIBLE_GROUPS = 5;
const VISIBLE_TRANSACTIONS = 5;
const VISIBLE_SETTLEMENTS = 5;

function isAuthError(error) {
  const message = error && error.message ? error.message : "";

  return (
    message === "Please log in first." ||
    message.includes("Authorization token") ||
    message.includes("Invalid or expired token")
  );
}

function errorMessage(error, fallback) {
  return error && error.message ? error.message : fallback;
}

function DashboardPage({ onNavigate, onAuthExpired }) {
  const [groups, setGroups] = useState([]);
  const [summary, setSummary] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [groupBalances, setGroupBalances] = useState([]);
  const [loading, setLoading] = useState(() => Boolean(getToken()));
  const [groupsError, setGroupsError] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [transactionsError, setTransactionsError] = useState("");
  const [balancesError, setBalancesError] = useState("");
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
    const month = getCurrentMonthValue();

    async function loadDashboard() {
      try {
        const [groupsResult, summaryResult, transactionsResult] =
          await Promise.allSettled([
            getMyGroups(),
            getPersonalSummary(month),
            getPersonalTransactions({ limit: VISIBLE_TRANSACTIONS }),
          ]);

        if (!active) {
          return;
        }

        let loadedGroups = [];
        let authFailed = false;

        if (groupsResult.status === "fulfilled") {
          loadedGroups = Array.isArray(groupsResult.value.groups)
            ? groupsResult.value.groups
            : [];
          setGroups(loadedGroups);
          setGroupsError("");
        } else if (isAuthError(groupsResult.reason)) {
          authFailed = true;
        } else {
          setGroupsError(
            `Could not load groups: ${errorMessage(
              groupsResult.reason,
              "Something went wrong."
            )}`
          );
        }

        if (summaryResult.status === "fulfilled") {
          setSummary(summaryResult.value);
          setSummaryError("");
        } else if (isAuthError(summaryResult.reason)) {
          authFailed = true;
        } else {
          setSummary(null);
          setSummaryError(
            `Could not load monthly summary: ${errorMessage(
              summaryResult.reason,
              "Something went wrong."
            )}`
          );
        }

        if (transactionsResult.status === "fulfilled") {
          setTransactions(
            Array.isArray(transactionsResult.value.transactions)
              ? transactionsResult.value.transactions.slice(
                  0,
                  VISIBLE_TRANSACTIONS
                )
              : []
          );
          setTransactionsError("");
        } else if (isAuthError(transactionsResult.reason)) {
          authFailed = true;
        } else {
          setTransactions([]);
          setTransactionsError(
            `Could not load recent transactions: ${errorMessage(
              transactionsResult.reason,
              "Something went wrong."
            )}`
          );
        }

        if (authFailed) {
          handleAuthFailure();
          return;
        }

        if (loadedGroups.length === 0) {
          setGroupBalances([]);
          setBalancesError("");
          return;
        }

        const balanceResults = await Promise.allSettled(
          loadedGroups.map(async (group) => ({
            group,
            data: await getGroupBalances(group.id),
          }))
        );

        if (!active) {
          return;
        }

        const loadedBalances = [];
        let balanceAuthFailed = false;
        let failedBalanceCount = 0;

        for (const result of balanceResults) {
          if (result.status === "fulfilled") {
            loadedBalances.push(result.value);
          } else if (isAuthError(result.reason)) {
            balanceAuthFailed = true;
          } else {
            failedBalanceCount += 1;
          }
        }

        if (balanceAuthFailed) {
          handleAuthFailure();
          return;
        }

        setGroupBalances(loadedBalances);

        if (failedBalanceCount > 0) {
          setBalancesError(
            `Could not load balances for ${failedBalanceCount} group${
              failedBalanceCount === 1 ? "" : "s"
            }.`
          );
        } else {
          setBalancesError("");
        }
      } catch (error) {
        if (!active) {
          return;
        }

        if (isAuthError(error)) {
          handleAuthFailure();
          return;
        }

        setGroupsError(
          `Could not load dashboard: ${errorMessage(
            error,
            "Something went wrong."
          )}`
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [handleAuthFailure]);

  const currentUser = getUser();
  const currentUserId = currentUser ? Number(currentUser.id) : null;
  const metrics = computeDashboardMetrics({
    currentUserId,
    groupBalances,
  });
  const visibleGroups = groups.slice(0, VISIBLE_GROUPS);
  const visibleTransactions = transactions.slice(0, VISIBLE_TRANSACTIONS);
  const visibleSettlements = metrics.settlements.slice(
    0,
    VISIBLE_SETTLEMENTS
  );
  const summaryHasActivity =
    summary &&
    (Number(summary.transactionCount) > 0 ||
      Number(summary.totalIncomePaise) > 0 ||
      Number(summary.totalExpensePaise) > 0);

  return (
    <div className="page dashboard-page">
      <div className="page-heading">
        <h2>Overview</h2>
        <p className="content-subtitle">
          A clear view of your groups and finances.
        </p>
      </div>

      <section className="summary-grid" aria-label="Financial summary">
        <StatCard
          label="Total Income"
          value={
            loading
              ? "…"
              : summary
                ? formatCurrencyFromPaise(summary.totalIncomePaise)
                : "—"
          }
          source={
            !loading && !summaryError ? "This month · Personal" : undefined
          }
          error={!loading ? summaryError : undefined}
        />
        <StatCard
          label="Total Expenses"
          value={
            loading
              ? "…"
              : summary
                ? formatCurrencyFromPaise(summary.totalExpensePaise)
                : "—"
          }
          source={
            !loading && !summaryError ? "This month · Personal" : undefined
          }
          error={!loading ? summaryError : undefined}
        />
        <StatCard
          label="You Owe"
          value={
            loading
              ? "…"
              : metrics.hasUser
                ? formatCurrencyFromPaise(metrics.owePaise)
                : "—"
          }
          source={
            !loading && !balancesError ? "Across your groups" : undefined
          }
          error={!loading ? balancesError : undefined}
        />
        <StatCard
          label="You Are Owed"
          value={
            loading
              ? "…"
              : metrics.hasUser
                ? formatCurrencyFromPaise(metrics.owedPaise)
                : "—"
          }
          source={
            !loading && !balancesError ? "Across your groups" : undefined
          }
          error={!loading ? balancesError : undefined}
        />
      </section>

      <div className="dashboard-grid">
        <Card title="Recent Transactions" source="Live data">
          {loading ? (
            <p className="panel-message">Loading recent transactions...</p>
          ) : transactionsError ? (
            <p className="message-error">{transactionsError}</p>
          ) : visibleTransactions.length === 0 ? (
            <EmptyState
              message="No personal transactions yet. Add one or import a bank statement to see it here."
              actionLabel="Go to Personal Finance"
              onAction={() => onNavigate("personal-finance")}
            />
          ) : (
            <ul className="dashboard-transaction-list">
              {visibleTransactions.map((transaction) => (
                <li key={transaction.id}>
                  <div className="dashboard-transaction-info">
                    <strong>
                      {transaction.description ||
                        transaction.categoryName ||
                        "Transaction"}
                    </strong>
                    <span className="dashboard-transaction-meta">
                      {formatDashboardDate(transaction.transactionDate)} ·{" "}
                      {transaction.categoryName || "Uncategorized"}
                    </span>
                  </div>
                  <span
                    className={
                      transaction.type === "income"
                        ? "pf-amount-income"
                        : "pf-amount-expense"
                    }
                  >
                    {transaction.type === "income" ? "+" : "-"}
                    {formatCurrencyFromPaise(transaction.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="My Groups" source="Live data" className="groups-overview">
          {loading ? (
            <p className="panel-message">Loading groups...</p>
          ) : groupsError ? (
            <p className="message-error">{groupsError}</p>
          ) : groups.length === 0 ? (
            <EmptyState
              message="No groups yet. Create your first group to see it here."
              actionLabel="Go to My Groups"
              onAction={() => onNavigate("groups")}
            />
          ) : (
            <>
              <ul className="dashboard-group-list">
                {visibleGroups.map((group) => (
                  <li key={group.id}>
                    <strong>{group.name}</strong>
                    {group.description && (
                      <span className="group-description">
                        {group.description}
                      </span>
                    )}
                    <span className="group-role">Role: {group.role}</span>
                  </li>
                ))}
              </ul>

              {groups.length > visibleGroups.length && (
                <p className="panel-note">
                  Showing {visibleGroups.length} of {groups.length} groups.
                </p>
              )}
            </>
          )}

          <button
            type="button"
            className="secondary-button"
            onClick={() => onNavigate("groups")}
          >
            View all groups
          </button>
        </Card>

        <Card title="Pending Settlements" source="Live data">
          {loading ? (
            <p className="panel-message">Loading settlements...</p>
          ) : balancesError ? (
            <p className="message-error">{balancesError}</p>
          ) : visibleSettlements.length === 0 ? (
            <EmptyState
              message={
                groups.length === 0
                  ? "Create a group to see settlement suggestions."
                  : "No pending settlements. You are settled up."
              }
            />
          ) : (
            <>
              <ul className="settlement-list">
                {visibleSettlements.map((settlement, index) => (
                  <li
                    className="settlement-item"
                    key={`${settlement.groupId}-${settlement.fromUserId}-${settlement.toUserId}-${index}`}
                  >
                    <span className="settlement-from">
                      {metrics.nameById.get(settlement.fromUserId) ||
                        `User ${settlement.fromUserId}`}
                    </span>
                    <span className="settlement-arrow">owes</span>
                    <span className="settlement-to">
                      {metrics.nameById.get(settlement.toUserId) ||
                        `User ${settlement.toUserId}`}
                    </span>
                    <span className="settlement-amount">
                      {formatCurrencyFromPaise(settlement.amountPaise)}
                    </span>
                    <span className="dashboard-settlement-group">
                      {settlement.groupName}
                    </span>
                  </li>
                ))}
              </ul>
              {metrics.settlements.length > visibleSettlements.length && (
                <p className="panel-note">
                  Showing {visibleSettlements.length} of{" "}
                  {metrics.settlements.length} pending settlements.
                </p>
              )}
            </>
          )}
        </Card>

        <Card title="Monthly Expense Overview" source="This month · Personal">
          {loading ? (
            <p className="panel-message">Loading monthly overview...</p>
          ) : summaryError ? (
            <p className="message-error">{summaryError}</p>
          ) : !summaryHasActivity ? (
            <EmptyState
              message={`No personal transactions recorded for ${
                summary ? summary.month : "this month"
              }.`}
            />
          ) : (
            <>
              <div className="dashboard-breakdown">
                <div>
                  <span>Month</span>
                  <strong>{summary.month}</strong>
                </div>
                <div>
                  <span>Income</span>
                  <strong className="pf-amount-income">
                    {formatCurrencyFromPaise(summary.totalIncomePaise)}
                  </strong>
                </div>
                <div>
                  <span>Expenses</span>
                  <strong className="pf-amount-expense">
                    {formatCurrencyFromPaise(summary.totalExpensePaise)}
                  </strong>
                </div>
                <div>
                  <span>Net balance</span>
                  <strong>
                    {formatSignedCurrencyFromPaise(summary.balancePaise)}
                  </strong>
                </div>
                <div>
                  <span>Transactions</span>
                  <strong>{summary.transactionCount}</strong>
                </div>
              </div>
              <p className="panel-note">
                Based on your personal finance transactions for this month.
              </p>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default DashboardPage;
