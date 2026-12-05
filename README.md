# OG Simulator

Generate test URLs with dynamic OG tags including images and simulating delays

Try it out - [OG Simulator](https://og-simulator.vercel.app)

## Search crawling and ownership

The canonical public URL is `https://og-simulator.vercel.app/`.
`app/sitemap.ts` publishes only this URL at `/sitemap.xml`; simulator query
parameters, user-supplied content, and image API routes are not sitemap entries.
`app/robots.ts` publishes `/robots.txt`, allows the public page, disallows `/api/`,
and points to the absolute production sitemap URL.

`app/layout.tsx` owns the canonical link and the public Google Search Console
verification tag. Keep these values tied to the existing production site, including
on preview deployments. The Search Console account owner verifies the URL-prefix
property and submits the sitemap after the accepted change is live.

## Answer-engine content

`app/page.tsx` server-renders the heading, a short FAQ and WebApplication plus
FAQPage JSON-LD, so crawlers that do not run JavaScript read them in the raw
HTML. The visible FAQ and the JSON-LD both come from `lib/site-content.ts`; keep
every answer true of the shipping code. `public/llms.txt` describes the site for
language models. `next.config.ts` adds AI crawlers to Next's `htmlLimitedBots`
so their `<title>` and meta tags land in `<head>`; recheck its copied default
list when upgrading Next.

## Served tags

`lib/og-tags.ts` turns a test URL's query parameters into the tags it serves.
`generateMetadata` in `app/page.tsx` serves that list, and the "HTML OG Tags
Preview" panel and Copy HTML print the same list, so the panel always shows
what the test URL serves. `.claude/skills/verify-og-simulator/journeys/tags.mjs`
checks this against a running build:
`node .claude/skills/verify-og-simulator/journeys/tags.mjs http://localhost:3000`.
