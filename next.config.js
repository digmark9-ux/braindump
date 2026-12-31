/** @type {import('next').NextConfig} */
const nextConfig = {
  // Allow Arena's preview domain to access the dev server
  allowedDevOrigins: [
    "3000-isiwf8yvtkepjz09xp2uh.e2b.app",
  ],

  // For V0, we allow server-side execution of generated scripts
  experimental: {
    serverComponentsExternalPackages: ["googleapis"],
  },
};

module.exports = nextConfig;
