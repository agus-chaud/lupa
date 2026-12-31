import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "web-tree-sitter",
    "@2h2d/tree-sitter-wasms",
    "parse-diff",
  ],
  outputFileTracingIncludes: {
    "/api/analyze": ["./samples/**/*"],
  },
  agentRules: false,
  allowedDevOrigins: ["127.0.0.1"],
};

export default nextConfig;
