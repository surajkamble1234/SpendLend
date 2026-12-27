const PAGE_TITLES = {
  dashboard: "Dashboard",
  groups: "My Groups",
  groupDetails: "Group Details",
  expenses: "Expenses",
  "personal-finance": "Personal Finance",
  reports: "Reports",
  lending: "Lending & Borrowing",
  profile: "Profile",
};

function getInitials(user) {
  if (!user || !user.name) {
    return "SL";
  }

  const parts = user.name.trim().split(/\s+/);
  const first = parts[0] ? parts[0][0] : "";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";

  return `${first}${last}`.toUpperCase() || "SL";
}

function Topbar({ page, user, mobileOpen = false, onMenuClick }) {
  const title = PAGE_TITLES[page] || "Dashboard";
  const name = user && user.name ? user.name : "User";
  const email = user && user.email ? user.email : "";

  return (
    <header className="topbar">
      <div className="topbar-leading">
        <button
          type="button"
          className="menu-button"
          aria-label="Open navigation"
          aria-controls="app-sidebar"
          aria-expanded={mobileOpen}
          onClick={onMenuClick}
        >
          <svg
            className="nav-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M4 7h16" />
            <path d="M4 12h16" />
            <path d="M4 17h16" />
          </svg>
        </button>

        <div className="topbar-heading">
          <p className="topbar-welcome">Welcome, {name}</p>
          <h1 className="topbar-title">{title}</h1>
        </div>
      </div>

      <div className="topbar-user">
        <span className="avatar" aria-hidden="true">
          {getInitials(user)}
        </span>

        <div className="topbar-user-text">
          <span className="user-name">{name}</span>
          {email && <span className="user-email">{email}</span>}
        </div>
      </div>
    </header>
  );
}

export default Topbar;
