import type { MetadataRoute } from "next";
import { PWA_MANIFEST } from "@/lib/pwa-manifest";

// Served by Next.js at /manifest.webmanifest (application/manifest+json).
export default function manifest(): MetadataRoute.Manifest {
  return PWA_MANIFEST;
}
