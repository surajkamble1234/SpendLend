const ICON_PATHS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </>
  ),
  groups: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  expenses: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
      <path d="M3 10h18" />
      <path d="M7 15h4" />
    </>
  ),
  "personal-finance": (
    <>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M22 20H2" />
    </>
  ),
  lending: (
    <>
      <path d="M7 7h11l-3-3" />
      <path d="M17 17H6l3 3" />
      <path d="M18 7v4" />
      <path d="M6 17v-4" />
    </>
  ),
  reports: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
      <path d="M8 17v-4" />
      <path d="M12 17v-6" />
      <path d="M16 17v-2" />
    </>
  ),
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </>
  ),
  logout: (
    <>
      <path d="M10 17l5-5-5-5" />
      <path d="M15 12H3" />
      <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
    </>
  ),
  close: (
    <>
      <path d="M6 6l12 12" />
      <path d="M18 6 6 18" />
    </>
  ),
};

const NAV_SECTIONS = [
  {
    label: "Overview",
    items: [{ key: "dashboard", label: "Dashboard", icon: "dashboard", available: true }],
  },
  {
    label: "Workspace",
    items: [
      { key: "groups", label: "My Groups", icon: "groups", available: true },
      { key: "expenses", label: "Expenses", icon: "expenses", available: true },
      {
        key: "personal-finance",
        label: "Personal Finance",
        icon: "personal-finance",
        available: true,
      },
    ],
  },
  {
    label: "Insights",
    items: [
      { key: "lending", label: "Lending & Borrowing", icon: "lending", available: true },
      { key: "reports", label: "Reports", icon: "reports", available: true },
      { key: "profile", label: "Profile", icon: "profile", available: true },
    ],
  },
];

const LOGOUT_ITEM = {
  key: "logout",
  label: "Logout",
  icon: "logout",
  available: true,
};

function NavIcon({ name }) {
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

function isItemActive(itemKey, activePage) {
  return (
    itemKey === activePage ||
    (itemKey === "groups" && activePage === "groupDetails")
  );
}

function Sidebar({ activePage, onNavigate, mobileOpen, onClose }) {
  function renderNavItem(item) {
    const active = isItemActive(item.key, activePage);
    const disabled = !item.available;

    return (
      <li key={item.key}>
        <button
          type="button"
          className={`nav-link${active ? " active" : ""}`}
          disabled={disabled}
          aria-current={active ? "page" : undefined}
          onClick={() => onNavigate(item.key)}
        >
          <NavIcon name={item.icon} />
          <span>{item.label}</span>
          {disabled && <span className="nav-badge">Coming soon</span>}
        </button>
      </li>
    );
  }

  return (
    <aside
      id="app-sidebar"
      className={`sidebar${mobileOpen ? " sidebar-open" : ""}`}
      aria-label="Sidebar"
    >
      <div className="sidebar-top">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            S
          </span>
          <span className="brand-copy">
            <span className="brand-name">SpendLend</span>
            <span className="brand-tagline">Money, made clear</span>
          </span>
        </div>

        <button
          type="button"
          className="sidebar-close"
          aria-label="Close navigation"
          onClick={onClose}
        >
          <NavIcon name="close" />
        </button>
      </div>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {NAV_SECTIONS.map((section) => (
          <div className="nav-section" key={section.label}>
            <p className="nav-section-label">{section.label}</p>
            <ul className="nav-list">{section.items.map(renderNavItem)}</ul>
          </div>
        ))}
      </nav>

      <div className="sidebar-footer">
        <ul className="nav-list">
          <li>
            <button
              type="button"
              className="nav-link nav-link--logout"
              onClick={() => onNavigate(LOGOUT_ITEM.key)}
            >
              <NavIcon name={LOGOUT_ITEM.icon} />
              <span>{LOGOUT_ITEM.label}</span>
            </button>
          </li>
        </ul>
      </div>
    </aside>
  );
}

export default Sidebar;
