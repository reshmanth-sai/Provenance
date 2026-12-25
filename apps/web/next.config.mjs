/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  output: "standalone",
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  async rewrites() {
    const backendUrl =
      process.env.API_INTERNAL_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:4000";

    if (backendUrl.startsWith("http")) {
      return [
        // The addresses inside every signed copy, so they must never move.
        {
          source: "/institutions/:id/:file(did\\.json|withdrawn\\.json|withdrawn\\.jwt|checkpoints\\.json)",
          destination: `${backendUrl.replace(/\/+$/, "")}/institutions/:id/:file`,
        },
        // Where the SD-JWT VC standard says to look for an institution's keys.
        {
          source: "/.well-known/jwt-vc-issuer/institutions/:id",
          destination: `${backendUrl.replace(/\/+$/, "")}/institutions/:id/issuer.json`,
        },
        {
          source: "/api/:path*",
          destination: `${backendUrl.replace(/\/+$/, "")}/:path*`,
        },
      ];
    }
    return [];
  },
};

export default nextConfig;
