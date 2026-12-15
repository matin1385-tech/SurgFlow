import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["mongoose", "amqplib", "minio"],
};

export default nextConfig;
