// Docker HEALTHCHECK probe: exits 0 only when GET /health answers 200
// (database reachable). The port comes from PORT (default 3000).
const port = process.env.PORT || '3000';
try {
  const res = await fetch(`http://127.0.0.1:${port}/health`);
  // Drain the body so the socket closes cleanly.
  await res.text();
  process.exit(res.ok ? 0 : 1);
} catch {
  process.exit(1);
}
