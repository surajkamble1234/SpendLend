export function createSecurityHeaders({ isProduction = false } = {}) {
  return function securityHeaders(req, res, next) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
    );
    res.setHeader("Cache-Control", "no-store");

    if (isProduction) {
      res.setHeader("Strict-Transport-Security", "max-age=31536000");
    }

    return next();
  };
}
