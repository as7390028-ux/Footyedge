import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Footyedge — Football Statistics",
    short_name: "Footyedge",
    description: "A private workspace for 2026/27 football scores, fixtures and team statistics.",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#080808",
    theme_color: "#080808",
    orientation: "any",
    categories: ["sports", "utilities"]
  };
}
