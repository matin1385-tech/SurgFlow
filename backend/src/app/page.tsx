export default function HomePage() {
  return (
    <main style={{ fontFamily: "monospace", padding: "2rem" }}>
      <h1>SurgFlow BFF API Gateway</h1>
      <p>Event-Driven Operating Room Scheduling &amp; Hospital Resource Optimization</p>
      <ul>
        <li>POST /api/scenarios/generate</li>
        <li>GET /api/scenarios/[scenarioId]</li>
        <li>POST /api/jobs/optimize</li>
        <li>POST /api/jobs/disrupt</li>
        <li>POST /api/jobs/simulate</li>
        <li>GET /api/jobs/[jobId]</li>
        <li>GET /api/jobs/[jobId]/events (SSE)</li>
        <li>POST /api/schedule/validate</li>
        <li>GET /api/health</li>
      </ul>
    </main>
  );
}
