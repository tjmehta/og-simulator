# OG Simulator

Generate test URLs with dynamic OG tags including images and simulating delays

Try it out - [OG Simulator](https://og-simulator.vercel.app)

## Search crawling and ownership

The canonical public URL is `https://og-simulator.vercel.app/`.
`app/sitemap.ts` publishes this URL and `https://og-simulator.vercel.app/docs` at
`/sitemap.xml`; simulator query parameters, user-supplied content, and image API
routes are not sitemap entries.
`app/robots.ts` publishes `/robots.txt`, allows the public page and `/case/`, disallows `/api/`,
and points to the absolute production sitemap URL.

`app/layout.tsx` owns the canonical link and the public Google Search Console
verification tag; `app/docs/page.tsx` overrides the canonical with its own URL. Keep these values tied to the existing production site, including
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

`app/docs/page.tsx` is a static, server-rendered reference: every test-URL
parameter with an example URL, the `/case/` pages, five recipes and a table of
what Slack, Facebook, Apple and ogp.me document about link-preview fetchers,
plus TechArticle JSON-LD. Its copy lives in `lib/docs-content.ts`, keyed by the
ids of the claims ledger on TJS-6963; keep every sentence true of the code, and
change the ledger row with the copy.
`.claude/skills/verify-og-simulator/journeys/docs.mjs` fetches every example URL
on the rendered page and asserts what the page says it returns.

## Served tags

`lib/og-tags.ts` turns a test URL's query parameters into the tags it serves.
`generateMetadata` in `app/page.tsx` serves that list, and the "HTML OG Tags
Preview" panel and Copy HTML print the same list, so the panel always shows
what the test URL serves. `.claude/skills/verify-og-simulator/journeys/tags.mjs`
checks this against a running build:
`node .claude/skills/verify-og-simulator/journeys/tags.mjs http://localhost:3000`.

## Failure-mode test cases

`lib/test-cases.ts` defines the cases (relative og:image, missing tags, late
tags, windows-1252, tags added by JavaScript, error status) and the redirect
hops, and builds each response's exact status, headers and bytes. The served
page and the form's "What a correct fetcher gets" card and HTML panel all read
that one builder. `/case/<slug>` is rewritten in `next.config.ts` to
`pages/api/case/[slug].ts`: a Pages Router API route, because Next 15.5 drops
`Content-Length` from App Router route handler responses. Case pages and 414s
also send `Content-Encoding: identity`: Vercel's CDN otherwise compresses
`text/html` for any client that sends `Accept-Encoding`, despite
`no-transform`, and drops `Content-Length`. Static files in
`public/case/` are served before the rewrite; `public/case/relative-image.png`
and `public/relative-image.png` are the relative og:image markers.

Each redirect's `Location` is a path built from the slug allow-list, never
from a parameter value. Unknown cases or values answer 400, at most 5 hops,
and every `/case/` response is at most 1 MiB. Every test URL, `/` included,
serves at most 10 images and 20 custom meta tags (`MAX_IMAGES` and
`MAX_META_TAGS` in `lib/og-tags.ts`), and the form stops adding either there.
Its tags can come to at most 32 KiB (`MAX_TAGS_BYTES`), counted by
`servedTagsBytes` as the tag panel's HTML with each character at the most bytes
it takes anywhere on `/`: `"` counts 10 (`&amp;quot;` in the panel), `&` 9, `<`
and `>` 8, `'` and U+2028 6, `\` 4 and a control character 7 (the RSC
`<script>` escapes it twice), any other character its UTF-8 length. `/` repeats every tag in `<head>`, in the RSC payload
and in the panel, and streams, so `proxy.ts` answers `/` with a plain-text 414
when a test URL asks for more; `/case/` answers the same 414 at its first hop,
and the builder also measures each case page's encoded body against 1 MiB.
With these limits no test URL up to 14 KB makes `/` larger than 1 MiB:
`.claude/skills/verify-og-simulator/journeys/size.mjs` searches for the largest
page they allow. `app/api/broken-image/route.ts` serves
the two broken image types. `.claude/skills/verify-og-simulator/journeys/scenarios.mjs`
checks every case by raw request and with two open-source unfurlers.
