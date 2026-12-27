import Card from "./Card.jsx";

function PlaceholderPanel({ title, description }) {
  return (
    <Card title={title} source="Placeholder" className="placeholder-panel">
      <p className="placeholder-value">—</p>
      <p className="coming-soon">Coming soon</p>
      {description && <p className="placeholder-description">{description}</p>}
    </Card>
  );
}

export default PlaceholderPanel;
