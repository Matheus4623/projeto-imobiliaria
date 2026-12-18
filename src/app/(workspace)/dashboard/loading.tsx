export default function LoadingDashboard() {
  return (
    <div className="loading-dashboard" role="status">
      <span className="sr-only">Carregando visão financeira</span>
      <div className="skeleton skeleton-title" />
      <div className="dashboard-metrics">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="skeleton skeleton-metric" key={index} />
        ))}
      </div>
      <div className="dashboard-panels">
        <div className="skeleton skeleton-panel" />
        <div className="skeleton skeleton-panel" />
      </div>
    </div>
  );
}
