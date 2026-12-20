import type { NextConfig } from "next";

// No `default-src`/`script-src`: a strict script policy needs a per-request nonce, which Next only
// supports under fully dynamic rendering — incompatible with this app's cacheComponents/partial
// prerendering (see SECURITY.md). We restrict every *non-script* resource to same-origin instead;
// scripts stay same-origin-by-default while XSS is held off by React escaping and lib/email esc().
const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value:
      "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; " +
      "img-src 'self' data: blob:; font-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'",
  },
  // Force HTTPS for two years incl. subdomains; `preload` opts into browser HSTS preload lists.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
