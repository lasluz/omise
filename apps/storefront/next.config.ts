import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Don't auto-generate AGENTS.md/CLAUDE.md — repo docs are curated by hand.
  agentRules: false,
  images: {
    remotePatterns: [
      // Local Medusa file storage in dev
      { protocol: "http", hostname: "localhost" },
      // Medusa's demo-seed product images
      { protocol: "https", hostname: "medusa-public-images.s3.eu-west-1.amazonaws.com" },
    ],
  },
}

export default nextConfig
