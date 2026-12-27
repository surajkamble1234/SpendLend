import { useEffect, useState } from "react";

function ArrowRightIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="m13 6 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ArrowDownIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M12 5v14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="m6 13 6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MenuIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6.5A2.5 2.5 0 0 1 4 16.5v-9Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M4 9h16" stroke="currentColor" strokeWidth="1.7" />
      <path d="M16 13h2" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function UsersIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M16 19v-1.5a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4V19" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="9.5" cy="7.5" r="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M17 11a3 3 0 0 0 0-6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M21 19v-1.5a4 4 0 0 0-3-3.85" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ExchangeIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M4 8h15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m15 4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M20 16H5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m9 12-4 4 4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function InsightsIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="M4 20h16" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M7 16v-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M12 16V7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M17 16V4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function RecordIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <rect x="5" y="3" width="14" height="18" rx="3" stroke="currentColor" strokeWidth="1.7" />
      <path d="M9 8h6M9 12h6M9 16h3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function ShareIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="18" cy="5" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="6" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      <circle cx="18" cy="19" r="2.5" stroke="currentColor" strokeWidth="1.7" />
      <path d="m8.3 10.8 7.4-4.6M8.3 13.2l7.4 4.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function SettleIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path d="m8 12.5 2.7 2.5L16.5 9" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CompassIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.7" />
      <path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg className="landing-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
      <path d="m5 12.5 4.2 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LandingPage({ onLogin, onGetStarted }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const currentYear = new Date().getFullYear();

  useEffect(() => {
    if (!menuOpen) {
      return undefined;
    }

    const desktopQuery = window.matchMedia("(min-width: 901px)");

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }

    function handleViewportChange(event) {
      if (event.matches) {
        setMenuOpen(false);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    desktopQuery.addEventListener("change", handleViewportChange);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      desktopQuery.removeEventListener("change", handleViewportChange);
    };
  }, [menuOpen]);

  function closeMenu() {
    setMenuOpen(false);
  }

  function handleLogin() {
    closeMenu();
    if (onLogin) {
      onLogin();
    }
  }

  function handleGetStarted() {
    closeMenu();
    if (onGetStarted) {
      onGetStarted();
    }
  }

  return (
    <div className="landing-page" id="top">
      <a className="skip-link" href="#landing-main">
        Skip to main content
      </a>

      <header className="landing-header">
        <div className="landing-container landing-header-inner">
          <a className="landing-brand" href="#top" aria-label="SpendLend home" onClick={closeMenu}>
            <span className="landing-brand-mark" aria-hidden="true">
              S
            </span>
            <span className="landing-brand-name">SpendLend</span>
          </a>

          <button
            type="button"
            className="landing-menu-button"
            aria-expanded={menuOpen}
            aria-controls="landing-navigation"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? <CloseIcon /> : <MenuIcon />}
          </button>

          <nav
            id="landing-navigation"
            className={`landing-nav${menuOpen ? " is-open" : ""}`}
            aria-label="Primary navigation"
          >
            <div className="landing-nav-links">
              <a href="#features" onClick={closeMenu}>
                Features
              </a>
              <a href="#how-it-works" onClick={closeMenu}>
                How It Works
              </a>
            </div>

            <div className="landing-nav-actions">
              <button type="button" className="landing-login-link" onClick={handleLogin}>
                Login
              </button>
              <button
                type="button"
                className="landing-btn landing-btn--primary landing-btn--compact"
                onClick={handleGetStarted}
              >
                Get Started
              </button>
            </div>
          </nav>
        </div>
      </header>

      <main id="landing-main" className="landing-main" tabIndex={-1}>
        <section className="landing-hero" aria-labelledby="landing-hero-title">
          <div className="landing-hero-glow landing-hero-glow--blue" aria-hidden="true" />
          <div className="landing-hero-glow landing-hero-glow--mint" aria-hidden="true" />

          <div className="landing-container landing-hero-grid">
            <div className="landing-hero-copy">
              <p className="landing-eyebrow landing-eyebrow--light">Money, Made Clear</p>
              <h1 id="landing-hero-title" className="landing-hero-title">
                Your money.{" "}
                <br />
                Your groups.{" "}
                <br />
                <span className="landing-hero-highlight">One clear picture.</span>
              </h1>
              <p className="landing-hero-lead">
                Manage personal expenses, split group bills, and keep track of money lent and borrowed — all in one place.
              </p>

              <div className="landing-hero-actions">
                <button
                  type="button"
                  className="landing-btn landing-btn--light landing-btn--lg"
                  onClick={handleGetStarted}
                >
                  Get Started
                  <ArrowRightIcon />
                </button>
                <a className="landing-btn landing-btn--ghost-light landing-btn--lg" href="#features">
                  Explore Features
                  <ArrowDownIcon />
                </a>
              </div>

              <ul className="landing-hero-points" aria-label="What SpendLend covers">
                <li>Personal finance</li>
                <li>Shared groups</li>
                <li>Lending &amp; borrowing</li>
              </ul>
            </div>

            <div className="landing-hero-visual">
              <div
                className="landing-flow"
                role="img"
                aria-label="Abstract illustration of money flowing between personal finance, shared groups, lending, and reports around one clear SpendLend hub."
              >
                <div className="landing-flow-orbit landing-flow-orbit--one" />
                <div className="landing-flow-orbit landing-flow-orbit--two" />

                <svg className="landing-flow-svg" viewBox="0 0 560 520" aria-hidden="true" focusable="false">
                  <circle className="landing-flow-ring" cx="280" cy="260" r="176" />
                  <circle className="landing-flow-ring landing-flow-ring--inner" cx="280" cy="260" r="124" />
                  <path className="landing-flow-path landing-flow-path--blue" d="M106 132 C 170 132, 204 194, 242 226" />
                  <path className="landing-flow-path landing-flow-path--mint" d="M454 132 C 390 132, 356 194, 318 226" />
                  <path className="landing-flow-path landing-flow-path--amber" d="M106 388 C 170 388, 204 326, 242 294" />
                  <path className="landing-flow-path landing-flow-path--blue-soft" d="M454 388 C 390 388, 356 326, 318 294" />
                </svg>

                <div className="landing-flow-core">
                  <span className="landing-flow-core-mark" aria-hidden="true">
                    S
                  </span>
                  <span className="landing-flow-core-name">SpendLend</span>
                  <span className="landing-flow-core-caption">One clear picture</span>
                </div>

                <div className="landing-flow-node landing-flow-node--personal">
                  <span className="landing-flow-node-icon">
                    <WalletIcon />
                  </span>
                  <span className="landing-flow-node-copy">
                    <strong>Personal</strong>
                    <small>Income &amp; spending</small>
                  </span>
                </div>

                <div className="landing-flow-node landing-flow-node--groups">
                  <span className="landing-flow-node-icon">
                    <UsersIcon />
                  </span>
                  <span className="landing-flow-node-copy">
                    <strong>Groups</strong>
                    <small>Shared expenses</small>
                  </span>
                </div>

                <div className="landing-flow-node landing-flow-node--lending">
                  <span className="landing-flow-node-icon">
                    <ExchangeIcon />
                  </span>
                  <span className="landing-flow-node-copy">
                    <strong>Lending</strong>
                    <small>Lent &amp; borrowed</small>
                  </span>
                </div>

                <div className="landing-flow-node landing-flow-node--reports">
                  <span className="landing-flow-node-icon">
                    <InsightsIcon />
                  </span>
                  <span className="landing-flow-node-copy">
                    <strong>Reports</strong>
                    <small>Clear summaries</small>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="features"
          className="landing-section landing-difference"
          aria-labelledby="landing-difference-title"
        >
          <div className="landing-container">
            <div className="landing-section-heading landing-section-heading--center">
              <p className="landing-eyebrow">The SpendLend Difference</p>
              <h2 id="landing-difference-title">One workspace for every side of your money.</h2>
              <p className="landing-section-lead">
                Personal spending, group bills, and lending all live side by side — so nothing gets lost between them.
              </p>
            </div>

            <div className="landing-pillars">
              <article className="landing-pillar">
                <span className="landing-pillar-index" aria-hidden="true">
                  01
                </span>
                <span className="landing-icon-badge landing-icon-badge--blue">
                  <WalletIcon />
                </span>
                <h3>Personal Finance</h3>
                <p>Understand your income and spending.</p>
                <ul className="landing-pillar-tags" aria-label="Personal finance features">
                  <li>Income</li>
                  <li>Spending</li>
                  <li>Categories</li>
                </ul>
              </article>

              <article className="landing-pillar">
                <span className="landing-pillar-index" aria-hidden="true">
                  02
                </span>
                <span className="landing-icon-badge landing-icon-badge--mint">
                  <UsersIcon />
                </span>
                <h3>Group Expenses</h3>
                <p>Share expenses and calculate fair balances.</p>
                <ul className="landing-pillar-tags" aria-label="Group expense features">
                  <li>Shared bills</li>
                  <li>Fair balances</li>
                  <li>Group view</li>
                </ul>
              </article>

              <article className="landing-pillar">
                <span className="landing-pillar-index" aria-hidden="true">
                  03
                </span>
                <span className="landing-icon-badge landing-icon-badge--amber">
                  <ExchangeIcon />
                </span>
                <h3>Lending &amp; Borrowing</h3>
                <p>Track outstanding amounts and recorded settlements.</p>
                <ul className="landing-pillar-tags" aria-label="Lending and borrowing features">
                  <li>Lending</li>
                  <li>Borrowing</li>
                  <li>Settlements</li>
                </ul>
              </article>
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          className="landing-section landing-how"
          aria-labelledby="landing-how-title"
        >
          <div className="landing-container">
            <div className="landing-section-heading landing-section-heading--center">
              <p className="landing-eyebrow">How It Works</p>
              <h2 id="landing-how-title">From first record to full clarity.</h2>
              <p className="landing-section-lead">
                Four connected steps turn scattered money details into a view you can actually use.
              </p>
            </div>

            <ol className="landing-steps">
              <li className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-icon-badge landing-icon-badge--blue">
                    <RecordIcon />
                  </span>
                  <span className="landing-step-number" aria-hidden="true">
                    01
                  </span>
                </div>
                <h3>Record</h3>
                <p>Add personal income and expenses, or log shared bills in a group as they happen.</p>
              </li>

              <li className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-icon-badge landing-icon-badge--mint">
                    <ShareIcon />
                  </span>
                  <span className="landing-step-number" aria-hidden="true">
                    02
                  </span>
                </div>
                <h3>Share</h3>
                <p>Bring group members together and keep every shared expense in one clear place.</p>
              </li>

              <li className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-icon-badge landing-icon-badge--amber">
                    <SettleIcon />
                  </span>
                  <span className="landing-step-number" aria-hidden="true">
                    03
                  </span>
                </div>
                <h3>Settle</h3>
                <p>See who owes whom, record payments, and keep lending and borrowing up to date.</p>
              </li>

              <li className="landing-step">
                <div className="landing-step-top">
                  <span className="landing-icon-badge landing-icon-badge--navy">
                    <CompassIcon />
                  </span>
                  <span className="landing-step-number" aria-hidden="true">
                    04
                  </span>
                </div>
                <h3>Understand</h3>
                <p>Review clear summaries and reports for both your personal and group finances.</p>
              </li>
            </ol>
          </div>
        </section>

        <section
          id="product"
          className="landing-section landing-showcase"
          aria-labelledby="landing-showcase-title"
        >
          <div className="landing-container">
            <div className="landing-section-heading landing-section-heading--split">
              <div>
                <p className="landing-eyebrow">Product Showcase</p>
                <h2 id="landing-showcase-title">
                  See how clarity{" "}
                  <br />
                  takes shape.
                </h2>
              </div>
              <p className="landing-section-lead">
                A look at the SpendLend workspace through illustrative previews — each view connects to the next.
              </p>
            </div>

            <div className="landing-previews">
              <article className="landing-preview-card">
                <div
                  className="landing-preview-visual landing-preview-visual--blue"
                  role="img"
                  aria-label="Illustrative preview of the Personal Finance view, showing income and spending cards above a monthly bar chart."
                >
                  <span className="landing-preview-tag">Product preview</span>
                  <div className="landing-window" aria-hidden="true">
                    <div className="landing-window-bar">
                      <span className="landing-window-dots">
                        <span className="landing-window-dot landing-window-dot--blue" />
                        <span className="landing-window-dot landing-window-dot--mint" />
                        <span className="landing-window-dot landing-window-dot--amber" />
                      </span>
                      <span className="landing-window-title">Personal Finance</span>
                    </div>
                    <div className="landing-window-body landing-pf">
                      <div className="landing-pf-cards">
                        <div className="landing-mini-card">
                          <span className="landing-mini-label">Income</span>
                          <span className="landing-skeleton landing-skeleton--wide landing-skeleton--mint" />
                          <span className="landing-skeleton landing-skeleton--short" />
                        </div>
                        <div className="landing-mini-card">
                          <span className="landing-mini-label">Spending</span>
                          <span className="landing-skeleton landing-skeleton--wide landing-skeleton--blue" />
                          <span className="landing-skeleton landing-skeleton--short" />
                        </div>
                      </div>

                      <div className="landing-bar-chart">
                        <div className="landing-chart-head">
                          <span>Monthly view</span>
                          <span className="landing-chart-legend">
                            <span className="landing-chart-key landing-chart-key--blue" />
                            <span className="landing-chart-key landing-chart-key--mint" />
                          </span>
                        </div>
                        <div className="landing-bars">
                          <span />
                          <span />
                          <span />
                          <span />
                          <span />
                          <span />
                          <span />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="landing-preview-copy">
                  <p className="landing-preview-label">01 / Personal</p>
                  <h3>Personal Finance</h3>
                  <p>Keep income and spending organized in one calm personal workspace.</p>
                </div>
              </article>

              <article className="landing-preview-card">
                <div
                  className="landing-preview-visual landing-preview-visual--mint"
                  role="img"
                  aria-label="Illustrative preview of the Group Expense Sharing view, showing shared expense rows, split labels, and a fair balance indicator."
                >
                  <span className="landing-preview-tag">Product preview</span>
                  <div className="landing-window" aria-hidden="true">
                    <div className="landing-window-bar">
                      <span className="landing-window-dots">
                        <span className="landing-window-dot landing-window-dot--blue" />
                        <span className="landing-window-dot landing-window-dot--mint" />
                        <span className="landing-window-dot landing-window-dot--amber" />
                      </span>
                      <span className="landing-window-title">Shared Group</span>
                    </div>
                    <div className="landing-window-body landing-group">
                      <div className="landing-group-head">
                        <span className="landing-group-icon">
                          <UsersIcon />
                        </span>
                        <span className="landing-group-title">
                          <span>Shared expenses</span>
                          <span className="landing-members">
                            <span />
                            <span />
                            <span />
                            <span />
                          </span>
                        </span>
                        <span className="landing-chip">Fair split</span>
                      </div>

                      <div className="landing-expense-list">
                        <div className="landing-expense-row">
                          <span className="landing-expense-dot landing-expense-dot--blue" />
                          <span className="landing-expense-name">Dinner split</span>
                          <span className="landing-chip landing-chip--soft">Equal</span>
                        </div>
                        <div className="landing-expense-row">
                          <span className="landing-expense-dot landing-expense-dot--mint" />
                          <span className="landing-expense-name">Cab share</span>
                          <span className="landing-chip landing-chip--soft">Custom</span>
                        </div>
                        <div className="landing-expense-row">
                          <span className="landing-expense-dot landing-expense-dot--amber" />
                          <span className="landing-expense-name">Weekend groceries</span>
                          <span className="landing-chip landing-chip--soft">Shares</span>
                        </div>
                      </div>

                      <div className="landing-group-foot">
                        <span className="landing-skeleton landing-skeleton--short" />
                        <span className="landing-balance-badge">
                          <CheckIcon />
                          Balance clarity
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="landing-preview-copy">
                  <p className="landing-preview-label">02 / Shared groups</p>
                  <h3>Group Expense Sharing</h3>
                  <p>Log shared bills, see how they split, and understand where the group stands.</p>
                </div>
              </article>

              <article className="landing-preview-card">
                <div
                  className="landing-preview-visual landing-preview-visual--amber"
                  role="img"
                  aria-label="Illustrative preview of the Money Flow and Balances view, connecting you, a group, and settlement status."
                >
                  <span className="landing-preview-tag">Product preview</span>
                  <div className="landing-window" aria-hidden="true">
                    <div className="landing-window-bar">
                      <span className="landing-window-dots">
                        <span className="landing-window-dot landing-window-dot--blue" />
                        <span className="landing-window-dot landing-window-dot--mint" />
                        <span className="landing-window-dot landing-window-dot--amber" />
                      </span>
                      <span className="landing-window-title">Money Flow &amp; Balances</span>
                    </div>
                    <div className="landing-window-body landing-flow-preview">
                      <div className="landing-balance-flow">
                        <div className="landing-balance-node">
                          <span>You</span>
                          <span className="landing-skeleton landing-skeleton--balance" />
                        </div>
                        <span className="landing-balance-link" />
                        <div className="landing-balance-node landing-balance-node--accent">
                          <span>Group</span>
                          <span className="landing-skeleton landing-skeleton--balance" />
                        </div>
                        <span className="landing-balance-link" />
                        <div className="landing-balance-node">
                          <span>Settled</span>
                          <span className="landing-skeleton landing-skeleton--balance" />
                        </div>
                      </div>

                      <div className="landing-flow-rows">
                        <div className="landing-flow-row">
                          <span className="landing-expense-dot landing-expense-dot--blue" />
                          <span className="landing-flow-row-label">Lending tracked</span>
                          <span className="landing-chip landing-chip--soft">Open</span>
                        </div>
                        <div className="landing-flow-row">
                          <span className="landing-expense-dot landing-expense-dot--mint" />
                          <span className="landing-flow-row-label">Recorded settlements</span>
                          <span className="landing-chip landing-chip--mint">Logged</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="landing-preview-copy">
                  <p className="landing-preview-label">03 / Money flow</p>
                  <h3>Money Flow and Balances</h3>
                  <p>Follow the path from shared expenses to recorded settlements, without losing track.</p>
                </div>
              </article>

              <article className="landing-preview-card">
                <div
                  className="landing-preview-visual landing-preview-visual--navy"
                  role="img"
                  aria-label="Illustrative preview of the Reports and Analytics view, showing summary tabs, an abstract trend chart, and report rows."
                >
                  <span className="landing-preview-tag">Product preview</span>
                  <div className="landing-window" aria-hidden="true">
                    <div className="landing-window-bar">
                      <span className="landing-window-dots">
                        <span className="landing-window-dot landing-window-dot--blue" />
                        <span className="landing-window-dot landing-window-dot--mint" />
                        <span className="landing-window-dot landing-window-dot--amber" />
                      </span>
                      <span className="landing-window-title">Reports &amp; Analytics</span>
                    </div>
                    <div className="landing-window-body landing-reports">
                      <div className="landing-report-tabs">
                        <span className="landing-report-tab is-active">Summary</span>
                        <span className="landing-report-tab">Groups</span>
                        <span className="landing-report-tab">Personal</span>
                      </div>

                      <div className="landing-report-chart">
                        <svg viewBox="0 0 280 96" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                          <line className="landing-report-grid-line" x1="0" y1="24" x2="280" y2="24" />
                          <line className="landing-report-grid-line" x1="0" y1="56" x2="280" y2="56" />
                          <line className="landing-report-grid-line" x1="0" y1="88" x2="280" y2="88" />
                          <path
                            className="landing-report-area"
                            d="M0 76 C 24 68, 38 58, 60 62 C 84 66, 96 40, 122 46 C 148 52, 160 28, 186 34 C 212 40, 232 16, 280 22 L 280 96 L 0 96 Z"
                          />
                          <path
                            className="landing-report-line"
                            d="M0 76 C 24 68, 38 58, 60 62 C 84 66, 96 40, 122 46 C 148 52, 160 28, 186 34 C 212 40, 232 16, 280 22"
                            vectorEffect="non-scaling-stroke"
                          />
                          <circle className="landing-report-point" cx="60" cy="62" r="3.5" />
                          <circle className="landing-report-point landing-report-point--mint" cx="186" cy="34" r="3.5" />
                          <circle className="landing-report-point" cx="280" cy="22" r="4" />
                        </svg>
                      </div>

                      <div className="landing-report-rows">
                        <div className="landing-report-row">
                          <span className="landing-expense-dot landing-expense-dot--blue" />
                          <span className="landing-skeleton" />
                        </div>
                        <div className="landing-report-row">
                          <span className="landing-expense-dot landing-expense-dot--mint" />
                          <span className="landing-skeleton" />
                        </div>
                        <div className="landing-report-row">
                          <span className="landing-expense-dot landing-expense-dot--amber" />
                          <span className="landing-skeleton" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="landing-preview-copy">
                  <p className="landing-preview-label">04 / Reports</p>
                  <h3>Reports and Analytics</h3>
                  <p>Step back and see personal and group summaries in one readable view.</p>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="landing-section landing-final" aria-labelledby="landing-final-title">
          <div className="landing-container">
            <div className="landing-final-panel">
              <div className="landing-final-copy">
                <p className="landing-eyebrow landing-eyebrow--light">Start with clarity</p>
                <h2 id="landing-final-title">Bring all your money into focus.</h2>
                <p className="landing-final-lead">
                  One place for personal finance, shared groups, and lending &amp; borrowing.
                </p>

                <div className="landing-final-actions">
                  <button
                    type="button"
                    className="landing-btn landing-btn--light landing-btn--lg"
                    onClick={handleGetStarted}
                  >
                    Get Started
                    <ArrowRightIcon />
                  </button>
                  <button type="button" className="landing-final-login" onClick={handleLogin}>
                    Already have an account? <span>Login</span>
                  </button>
                </div>
              </div>

              <div className="landing-final-art" aria-hidden="true">
                <div className="landing-final-orbit landing-final-orbit--one" />
                <div className="landing-final-orbit landing-final-orbit--two" />
                <div className="landing-final-mark">S</div>
                <span className="landing-final-tag landing-final-tag--one">Personal</span>
                <span className="landing-final-tag landing-final-tag--two">Groups</span>
                <span className="landing-final-tag landing-final-tag--three">Lending</span>
                <span className="landing-final-tag landing-final-tag--four">Reports</span>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-container landing-footer-main">
          <div className="landing-footer-brand">
            <a className="landing-brand landing-brand--light" href="#top" aria-label="SpendLend home">
              <span className="landing-brand-mark" aria-hidden="true">
                S
              </span>
              <span className="landing-brand-name">SpendLend</span>
            </a>
            <p>
              SpendLend brings personal finance, shared group expenses, and lending &amp; borrowing into one clear
              workspace.
            </p>
          </div>

          <nav className="landing-footer-nav" aria-label="Footer navigation">
            <button type="button" className="landing-footer-link" onClick={handleLogin}>
              Login
            </button>
            <button type="button" className="landing-footer-link" onClick={handleGetStarted}>
              Create account
            </button>
          </nav>
        </div>

        <div className="landing-container landing-footer-bottom">
          <p>© {currentYear} SpendLend. Money, Made Clear.</p>
          <a className="landing-back-top" href="#top">
            Back to top
          </a>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
