import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Default is 1MB; practitioner photo upload allows up to 5MB files
      // (lib/appointments/practitioner-photo-validation.ts), so this needs
      // headroom for that plus multipart/form-data encoding overhead.
      bodySizeLimit: "6mb",
    },
  },
};

export default nextConfig;
