function Card({ title, source, children, className = "" }) {
  const cardClass = className ? `card ${className}` : "card";

  return (
    <section className={cardClass}>
      {(title || source) && (
        <div className="card-header">
          {title && <h3 className="card-title">{title}</h3>}
          {source && <span className="data-source">{source}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

export default Card;
