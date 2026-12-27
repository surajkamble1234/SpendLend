function AuthLayout({ variant = "login", children, onBackToHome }) {
  const isRegister = variant === "register";
  const showcaseTitle = isRegister
    ? "Start with clarity."
    : "Money, made clear.";
  const showcaseCopy = isRegister
    ? "Create your SpendLend account to manage shared expenses, settle balances, and keep your personal finances in view."
    : "A calm workspace for shared expenses, group balances, lending, and personal finance — all in one place.";

  return (
    <div className="auth-page">
      <div className="auth-shell">
        <aside className="auth-showcase">
          <div className="auth-brand">
            <span className="auth-brand-mark" aria-hidden="true">
              S
            </span>
            <span className="auth-brand-name">SpendLend</span>
          </div>

          <div className="auth-showcase-content">
            <p className="auth-showcase-kicker">Money, Made Clear</p>
            <p className="auth-showcase-title">{showcaseTitle}</p>
            <p className="auth-showcase-copy">{showcaseCopy}</p>

            <ul className="auth-highlights">
              <li>Track shared expenses and group balances</li>
              <li>Keep lending and borrowing organized</li>
              <li>See personal income and spending at a glance</li>
            </ul>
          </div>

          <p className="auth-showcase-foot">
            Spend less time sorting money. Spend more time feeling clear.
          </p>
        </aside>

        <section className="auth-panel" aria-label="SpendLend account access">
          <div className="auth-card">
            {onBackToHome && (
              <button type="button" className="auth-home-link" onClick={onBackToHome}>
                <svg className="auth-home-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
                  <path d="M19 12H5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  <path d="m11 6-6 6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Back to home</span>
              </button>
            )}
            {children}
          </div>
        </section>
      </div>
    </div>
  );
}

export default AuthLayout;
