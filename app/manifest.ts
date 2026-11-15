import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Sethly",
    short_name: "Sethly",
    description: "Simple GST billing, stock, purchases and daily sales for Indian businesses.",
    id: "/",
    start_url: "/app/pos",
    scope: "/",
    display: "standalone",
    orientation: "any",
    lang: "en-IN",
    theme_color: "#191D3D",
    background_color: "#ffffff",
    categories: ["business", "finance", "productivity"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
