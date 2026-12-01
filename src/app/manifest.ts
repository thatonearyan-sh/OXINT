import type { MetadataRoute } from "next";
import { BRAND } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name} — Intelligence & Verification Platform`,
    short_name: BRAND.name,
    description: BRAND.tagline,
    start_url: "/",
    display: "standalone",
    background_color: "#F5F1E8",
    theme_color: "#233440",
    icons: [
      {
        src: "/assets/brand/ocean-tool-favicon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ],
  };
}
