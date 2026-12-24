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
        // The address inside every signed copy, so it must never move.
        {
          source: "/institutions/:id/did.json",
          destination: `${backendUrl.replace(/\/+$/, "")}/institutions/:id/did.json`,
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
