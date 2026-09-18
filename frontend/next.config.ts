import type { NextConfig } from "next";

export default {
  devIndicators: false,
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }] }];
  },
} satisfies NextConfig;
