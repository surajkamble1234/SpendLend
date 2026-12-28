import { useState, useEffect } from "react";
import { getToken } from "../../utils/authStorage.js";
import { getMyGroups } from "../../api/groupApi.js";
import {
  getGroupExpenseReport,
  getPersonalFinanceReport,
  getAllGroupsExpenseSummary,
} from "../../api/reportsApi.js";
import Card from "../ui/Card.jsx";
import EmptyState from "../ui/EmptyState.jsx";
import {
  formatCurrencyFromRupees,
  getDecimalRupeeTone,
} from "../../utils/money.js";
import { getMonthlyBreakdownRows } from "../../utils/monthlyBreakdown.js";

const ReportsPage = () => {
  const token = getToken();

  const [section, setSection] = useState("group-expenses");
  const [reports, setReports] = useState({});
  const [loading, setLoading] = useState({});
  const [error, setError] = useState({});
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const [groupId, setGroupId] = useState(null);
  const [groups, setGroups] = useState([]);

  // Load groups for the group selector
  useEffect(() => {
    if (!getToken()) {
      return;
    }

    let active = true;

    async function loadGroups() {
      try {
        const result = await getMyGroups();

        if (!active) {
          return;
        }

        setGroups(Array.isArray(result.groups) ? result.groups : []);
      } catch {
        if (!active) {
          return;
        }

        setGroups([]);
      }
    }

    loadGroups();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!getToken()) {
      return;
    }

    if (section === "group-expenses" && !groupId) {
      return;
    }

    const key =
      section === "all-groups-summary"
        ? "allGroupsSummary"
        : section === "group-expenses"
          ? "groupExpenseReport"
          : "personalFinanceReport";

    let active = true;

    async function loadReport() {
      setLoading((prev) => ({ ...prev, [key]: true }));
      setError((prev) => ({ ...prev, [key]: null }));

      try {
        const result =
          section === "all-groups-summary"
            ? await getAllGroupsExpenseSummary()
            : section === "group-expenses"
              ? await getGroupExpenseReport(groupId)
              : await getPersonalFinanceReport({ month });

        if (!active) {
          return;
        }

        setReports((prev) => ({ ...prev, [key]: result }));
      } catch (err) {
        if (!active) {
          return;
        }

        setError((prev) => ({ ...prev, [key]: err.message }));
      } finally {
        if (active) {
          setLoading((prev) => ({ ...prev, [key]: false }));
        }
      }
    }

    loadReport();

    return () => {
      active = false;
    };
  }, [section, groupId, month]);

  if (!token) {
    return (
      <div className="auth-required">Please log in to view reports.</div>
    );
  }

  const fmt = formatCurrencyFromRupees;
  const fmtSigned = formatCurrencyFromRupees;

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
    <nav aria-label="Report sections">
      <ul className="nav nav-tabs" id="reportTabs" role="tablist">
        <li key="group-expenses" className={`nav-item${section === "group-expenses" ? " active" : ""}`}>
          {tabButton("group-expenses", "Group Expense Reports", section)}
        </li>
        <li key="personal-finance" className={`nav-item${section === "personal-finance" ? " active" : ""}`}>
          {tabButton("personal-finance", "Personal Finance Reports", section)}
        </li>
        <li key="all-groups-summary" className={`nav-item${section === "all-groups-summary" ? " active" : ""}`}>
          {tabButton("all-groups-summary", "All Groups Summary", section)}
        </li>
      </ul>
    </nav>
  );



  const monthlyBreakdownRows = getMonthlyBreakdownRows(
    reports.personalFinanceReport
  );

  // Render based on selected section
  switch (section) {
    case "group-expenses": {
      return (
        <div className="page reports-page">
          <div className="page-heading">
            <h2>Reports</h2>
            <p className="content-subtitle">
              A clear view of your group expenses.
            </p>
          </div>

          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">Group Expense Reports</h2>
          </div>

          {tabNavigation}

          {!groupId ? (
            <div className="report-card">
              <label className="form-field">
                <span>Select Group</span>
                <select
                  value={groupId || ""}
                  onChange={(event) => setGroupId(event.target.value || null)}
                  disabled={loading.groupExpenseReport}
                >
                  <option value="">Select a group</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="panel-note">Select a group to view its expense report.</p>
            </div>
          ) : loading.groupExpenseReport ? (
            <div className="report-card">
              <p className="panel-message">Loading group expense report...</p>
            </div>
          ) : error.groupExpenseReport ? (
            <div className="report-card">
              <p className="message-error">{error.groupExpenseReport}</p>
            </div>
          ) : reports.groupExpenseReport ? (
            <Card title="Group Expense Report" source="Live data">
              <div className="report-header">
                <strong>{reports.groupExpenseReport.group.name}</strong>
                {reports.groupExpenseReport.group.description && (
                  <p className="text-muted small">{reports.groupExpenseReport.group.description}</p>
                )}
              </div>
              <p className="panel-note">
                Total Expenses: <strong>{fmt(reports.groupExpenseReport.total_expenses)}</strong>
              </p>
              <h6>Expenses</h6>
              <ul className="dashboard-transaction-list">
                {reports.groupExpenseReport.expenses.map((exp) => (
                  <li key={exp.id} className="dashboard-transaction-list-item">
                    <div className="dashboard-transaction-info">
                      <strong>{exp.title}</strong>
                      <span className="dashboard-transaction-meta">
                        {exp.expense_date} • {exp.split_method} split
                      </span>
                    </div>
                    <span>{fmt(exp.amount)}</span>
                  </li>
                ))}
                {reports.groupExpenseReport.expenses.length === 0 && (
                  <p className="text-muted">No expenses found.</p>
                )}
              </ul>

              <h6>Member Breakdown</h6>
              <ul className="settlement-list">
                {reports.groupExpenseReport.member_breakdown.map(
                  (member) => (
                    <li key={member.user_id} className="settlement-item">
                      <span>{member.member_name}</span>
                      <span className="settlement-amount">{member.role}</span>
                    </li>
                  )
                )}
              </ul>
            </Card>
          ) : null}
        </div>
      );
    }

    case "personal-finance": {
      return (
        <div className="page reports-page">
          <div className="page-heading">
            <h2>Reports</h2>
            <p className="content-subtitle">
              A clear view of your personal income and expenses.
            </p>
          </div>

          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">Personal Finance Reports</h2>
            <div className="month-filter">
              <label className="form-field">
                <span>Month</span>
                <input
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  disabled={loading.personalFinanceReport}
                />
              </label>
            </div>
          </div>

          {tabNavigation}

          {loading.personalFinanceReport ? (
            <div className="report-card">
              <p className="panel-message">Loading personal finance report...</p>
            </div>
          ) : error.personalFinanceReport ? (
            <div className="report-card">
              <p className="message-error">{error.personalFinanceReport}</p>
            </div>
          ) : reports.personalFinanceReport ? (
            <Card title="Personal Finance Report" source="Live data">
              <section className="summary-grid personal-finance-summary-grid" aria-label="Monthly summary">
                <article className="stat-card">
                  <p className="stat-label">Total Income</p>
                  <p className="stat-value pf-amount-income">{fmt(reports.personalFinanceReport.summary.total_income)}</p>
                </article>
                <article className="stat-card">
                  <p className="stat-label">Total Expenses</p>
                  <p className="stat-value pf-amount-expense">{fmt(reports.personalFinanceReport.summary.total_expense)}</p>
                </article>
                <article className="stat-card">
                  <p className="stat-label">Net Balance</p>
                  <p className={`stat-value ${getDecimalRupeeTone(reports.personalFinanceReport.summary.net_balance) === "negative" ? "pf-amount-expense" : "pf-amount-income"}`}>
                    {fmtSigned(reports.personalFinanceReport.summary.net_balance)}
                  </p>
                </article>
              </section>

              <h5>Monthly Breakdown</h5>
              {monthlyBreakdownRows.length === 0 ? (
                <p className="panel-note">No monthly activity for this period.</p>
              ) : (
                <div className="table-responsive">
                  <table className="expenses-table">
                    <thead>
                      <tr>
                        <th>Month</th>
                        <th>Income</th>
                        <th>Expense</th>
                        <th>Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {monthlyBreakdownRows.map((monthData) => (
                        <tr key={monthData.monthKey}>
                          <td>{monthData.month}</td>
                          <td>{fmt(monthData.income)}</td>
                          <td>{fmt(monthData.expense)}</td>
                          <td>{fmt(monthData.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h5>Category Summary</h5>
              <div className="table-responsive">
                <table className="expenses-table">
                  <thead>
                    <tr>
                      <th>Category</th>
                      <th>Type</th>
                      <th>Total</th>
                      <th>Transactions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.personalFinanceReport.categories.map(
                      (cat) => (
                        <tr key={cat.id}>
                          <td>{cat.name}</td>
                          <td>
                            <span
                              className={`badge ${cat.type === "income" ? "badge-income" : "badge-expense"}`}
                            >
                              {cat.type}
                            </span>
                          </td>
                          <td>{fmt(cat.total_amount)}</td>
                          <td>{cat.transaction_count || 0}</td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : null}
        </div>
      );
    }

    case "all-groups-summary": {
      return (
        <div className="page reports-page">
          <div className="page-heading">
            <h2>Reports</h2>
            <p className="content-subtitle">
              A summary of all groups you are part of.
            </p>
          </div>

          <div className="d-flex justify-content-between align-items-center mb-3">
            <h2 className="card-title">All Groups Summary</h2>
          </div>

          {tabNavigation}

          {loading.allGroupsSummary ? (
            <div className="report-card">
              <p className="panel-message">Loading groups summary...</p>
            </div>
          ) : error.allGroupsSummary ? (
            <div className="report-card">
              <p className="message-error">{error.allGroupsSummary}</p>
            </div>
          ) : reports.allGroupsSummary ? (
            <Card title="All Groups Summary" source="Live data">
              <h5>Groups You're In</h5>
              {reports.allGroupsSummary.group_summaries.length === 0 ? (
                <EmptyState message="No groups found. Create a group to get started." />
              ) : (
                <ul className="settlement-list">
                  {reports.allGroupsSummary.group_summaries.map(
                    (gs) => (
                      <li key={gs.group_id} className="settlement-item">
                        <h6>{gs.group_name}</h6>
                        <p className="text-muted small">{fmt(gs.total_expenses)}</p>
                      </li>
                    )
                  )}
                </ul>
              )}
            </Card>
          ) : null}
        </div>
      );
    }
  }
};

export default ReportsPage;