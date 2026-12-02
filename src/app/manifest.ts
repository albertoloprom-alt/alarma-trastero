import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Alarma Trastero",
    short_name: "Alarma",
    description: "Alarma del trastero con cámara y sirena",
    lang: "es",
    id: "/inicio",
    start_url: "/inicio",
    scope: "/",
    display: "standalone",
    background_color: "#fbf3f2",
    theme_color: "#9f1239",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
