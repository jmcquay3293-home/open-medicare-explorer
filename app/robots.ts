import type { MetadataRoute } from "next";

/** Every search is a database query, so crawlers get the pages but not endless searches. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/?", "/calculator?", "/api/", "/providers/", "/providers?"] } };
}
