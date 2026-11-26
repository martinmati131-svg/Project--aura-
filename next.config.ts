import path from "path";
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
  webpack: (config) => {
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      "@": path.resolve(process.cwd(), "."),
    };
    if (process.env.TERMUX_LOCAL_BUILD === "1") {
      config.cache = false;
      config.optimization = {
        ...config.optimization,
        minimize: false,
        minimizer: [],
      };
    }
    return config;
  },
};

export default nextConfig;
