import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/reset-password", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }, { source: "/push-sw.js", headers: [
      // Service Worker immer frisch laden, damit Änderungen ohne Cache-Ablauf ankommen.
      { key: "Cache-Control", value: "no-cache" },
    ] }];
  },
};
export default nextConfig;
