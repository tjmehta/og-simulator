import type { NextConfig } from "next";

// Next streams <title> and meta tags into <body> for user agents outside its
// htmlLimitedBots list. AI crawlers do not run JavaScript, so add them to get
// metadata in <head>. Setting this option replaces the default list, which is
// copied here from next@15.5.29 (dist/shared/lib/router/utils/html-bots.js).
const NEXT_DEFAULT_HTML_LIMITED_BOTS =
  "[\\w-]+-Google|Google-[\\w-]+|Chrome-Lighthouse|Slurp|DuckDuckBot|baiduspider|yandex|sogou|bitlybot|tumblr|vkShare|quora link preview|redditbot|ia_archiver|Bingbot|BingPreview|applebot|facebookexternalhit|facebookcatalog|Twitterbot|LinkedInBot|Slackbot|Discordbot|WhatsApp|SkypeUriPreview|Yeti|googleweblight";
const AI_CRAWLERS =
  "GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|ClaudeBot|Claude-User|Claude-SearchBot";

const nextConfig: NextConfig = {
  htmlLimitedBots: new RegExp(`${NEXT_DEFAULT_HTML_LIMITED_BOTS}|${AI_CRAWLERS}`, "i"),
  // Failure-mode test cases (lib/test-cases.ts). A rewrite keeps the public
  // URL at /case/<slug>; files in public/case/ are served before it.
  async rewrites() {
    return [{ source: "/case/:slug", destination: "/api/case/:slug" }];
  },
};

export default nextConfig;
