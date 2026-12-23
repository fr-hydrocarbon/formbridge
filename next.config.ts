import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The stored answers for the sample forms are read from disk at run time.
  outputFileTracingIncludes: { "/api/*": ["./data/cache/**/*.json"] },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), browsing-topics=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
