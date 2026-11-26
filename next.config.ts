import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
<<<<<<< HEAD
  outputFileTracingRoot: path.join(__dirname),
=======
  reactStrictMode: true,
>>>>>>> a9df824 (feat(cloud): add AURA Cloud file API and explorer page)
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
