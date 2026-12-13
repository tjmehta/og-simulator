import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://og-simulator.vercel.app/" },
    { url: "https://og-simulator.vercel.app/docs" },
  ];
}
