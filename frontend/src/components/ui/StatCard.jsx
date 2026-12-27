function StatCard({ label, value = "—", source, error }) {
  return (
    <article className="stat-card">
      <p className="stat-label">{label}</p>
      <p className="stat-value">{value}</p>
      {error ? (
        <span className="stat-error message-error">{error}</span>
      ) : source ? (
        <span className="data-source">{source}</span>
      ) : null}
    </article>
  );
}

export default StatCard;
