import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Provenance",
    short_name: "Provenance",
    description: "Check a degree against the university’s own record.",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#FCFDFC",
    theme_color: "#FCFDFC",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [{ name: "Check a degree", url: "/verify" }, { name: "Add a degree", url: "/dashboard/upload" }],
  };
}
