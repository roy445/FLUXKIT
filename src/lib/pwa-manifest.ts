import type { MetadataRoute } from "next";

// FLUXKIT web app manifest data — shared so the route (src/app/manifest.ts)
// and the test (scripts/test-pwa.mts) read the same source of truth.
// Icons are rasterized from the brand mark in public/favicon.svg
// (see /tmp/qa-render/make-icons.mjs); the maskable icon keeps the "F"
// glyph inside the central 80% safe zone.
export const PWA_MANIFEST: MetadataRoute.Manifest = {
  name: "FLUXKIT",
  short_name: "FLUXKIT",
  description:
    "圖片、影片、文件與音訊，一個平台完成所有處理。ALL-IN-ONE FILE & MEDIA STUDIO",
  lang: "zh-Hant",
  start_url: "/",
  scope: "/",
  display: "standalone",
  orientation: "portrait",
  background_color: "#F8FAFC",
  theme_color: "#0284C7",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    {
      src: "/icons/icon-maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};
