// Public copy for /docs (TJS-6963). The page and its TechArticle JSON-LD both
// read from this module. Each entry keeps the id of its row in the issue's
// claims ledger (docs-copy revision 5db9398a, claims-ledger revision faa93fbf),
// and every sentence must stay true of lib/og-tags.ts, lib/test-cases.ts,
// app/page.tsx, proxy.ts, next.config.ts and the /api routes. If a word changes here,
// change its ledger row too.
//
// Inline markup: `code` and [label](href). Example URLs are paths on the
// production origin; the page links each one with data-example so the docs
// journey (.claude/skills/verify-og-simulator/journeys/docs.mjs) can fetch
// every one of them.
import { SITE_URL } from './site-content'

export const SITE_ORIGIN = SITE_URL.replace(/\/$/, '')
export const DOCS_URL = `${SITE_ORIGIN}/docs`
export const DOCS_MODIFIED = '2026-12-13'

export const DOCS_TITLE = 'OG Simulator docs: test-URL parameters and how link-preview fetchers behave' // M1
export const DOCS_DESCRIPTION =
  'Every OG Simulator test-URL parameter with an example URL, five ready-to-run test URLs, and what Slack, Facebook and Apple Messages document about their link-preview fetchers.' // M2
export const DOCS_H1 = 'OG Simulator docs' // M3

/** A paragraph, as sentences with their ledger ids. */
export type Para = { id: string; text: string }[]

export const INTRO: Para[] = [
  [
    { id: 'I1', text: 'OG Simulator serves test pages with the Open Graph and Twitter Card tags, images and delays you put in the URL.' },
    { id: 'I2', text: 'Every setting is a query parameter, so a test URL needs no account and no saved state.' },
    { id: 'I3', text: 'Paste a test URL into a chat app, a social network or your own link-preview code to see what it does with those tags.' },
    { id: 'I4', text: 'OG Simulator does not fetch or check tags on your own site.' },
    { id: 'I5', text: 'This page lists every parameter, five ready-to-run test URLs, and what Slack, Facebook and Apple document about their own link-preview fetchers.' },
  ],
  [{ id: 'I6', text: `The form at [og-simulator.vercel.app](${SITE_URL}) builds these URLs for you.` }],
]

export const REFERENCE_INTRO: Para = [
  { id: 'R0', text: `Test URLs start at \`${SITE_URL}\`.` },
  { id: 'R0b', text: 'A parameter that is missing or empty uses its default.' },
  { id: 'R0c', text: 'OG Simulator ignores parameters it does not use.' },
  {
    id: 'R0d',
    text: 'A test URL can serve at most 32 KiB (32,768 bytes) of tags, counted as the tag HTML with each character at its largest escaped size on the page: `"` counts 10 bytes, `&` 9, `<` and `>` 8, `\'`, U+2028 and U+2029 6, `\\` 4, control characters 7, and any other character its UTF-8 length.',
  },
  {
    id: 'R0e',
    text: 'When a test URL exceeds that limit, `/` answers 414 with a plain-text reason instead of the page, and `/case/` answers the same 414 at its first hop.',
  },
  { id: 'R0f', text: 'That keeps every `/` response under 1 MiB.' },
]

export type ParamRow = { id: string; param: string; type: string; default?: string; values: string; does: string; example: string }

export const PAGE_TAG_PARAMS: ParamRow[] = [
  { id: 'P1', param: '`title`', type: 'text', default: '`OG Tag Simulator`', values: 'any text', does: '`<title>`, `og:title` and `twitter:title`', example: '/?title=Launch+day' },
  {
    id: 'P2',
    param: '`description`',
    type: 'text',
    default: '"Generate test URLs with custom Open Graph tags, images and load delays to test link previews."',
    values: 'any text',
    does: 'meta `description`, `og:description` and `twitter:description`',
    example: '/?title=Launch+day&description=Ships+Friday',
  },
  { id: 'P3', param: '`site_name`', type: 'text', default: '`OG Simulator`', values: 'any text', does: '`og:site_name`', example: '/?title=Launch+day&site_name=Example+Blog' },
  {
    id: 'P4',
    param: '`url`',
    type: 'URL',
    default: 'none (no `og:url`)',
    values: 'any URL; a value starting with `./` is not served',
    does: '`og:url`',
    example: '/?title=Launch+day&url=https://example.com/launch',
  },
  {
    id: 'P5',
    param: '`delay`',
    type: 'seconds',
    default: '`0`',
    values: 'a number; 0, a negative number or text means no delay; the form offers 0 to 10 in 0.5 steps',
    does: "the page's tags arrive after this many seconds (see [Delays and User-Agents](#delays))",
    example: '/?title=Slow+page&delay=2',
  },
]

export const PAGE_TAG_NOTES: Para = [
  { id: 'P6', text: 'Every test page also serves `og:type` (default `website`) and `twitter:card` (default `summary_large_image`).' },
  { id: 'P7', text: 'Change either one with a custom meta tag.' },
]

export const IMAGES_INTRO: Para = [
  { id: 'P8', text: 'A test URL can serve up to 10 images.' },
  { id: 'P9', text: 'The image parameters are lists: repeat each one once per image, and the first value of each belongs to the first image.' },
]

export const IMAGE_PARAMS: ParamRow[] = [
  {
    id: 'P10',
    param: '`image_type`',
    type: 'one per image',
    default: 'none',
    values: '`generate`, `external`, `broken-404`, `broken-html`',
    does: 'picks where the image comes from',
    example: '/?title=Generated&image_type=generate',
  },
  {
    id: 'P11',
    param: '`image`',
    type: 'URL, one per image',
    default: 'empty',
    values: 'an `http` or `https` image URL',
    does: "used only when that image's `image_type` is `external`",
    example: '/?title=My+image&image=https://example.com/cover.png&image_type=external',
  },
  {
    id: 'P12',
    param: '`image_delay`',
    type: 'seconds, one per image',
    default: '`0`',
    values: '0 to 10; larger values wait 10',
    does: 'the image URL waits this long before it answers',
    example: '/?title=Slow+image&image_type=generate&image_delay=3',
  },
  {
    id: 'P13',
    param: '`image_size`',
    type: 'one per image',
    default: '`1200×630`',
    values: '`small` (600×315), `medium` (1200×630), `large` (1920×1080), or empty or `custom` to use `image_width` and `image_height`',
    does: 'size of a generated image',
    example: '/?title=Large&image_type=generate&image_size=large',
  },
  {
    id: 'P14',
    param: '`image_width`, `image_height`',
    type: 'whole pixels, one per image',
    default: '`1200` and `630`',
    values: '100 to 2000',
    does: 'size of a generated image when `image_size` is empty or `custom`',
    example: '/?title=Square&image_type=generate&image_size=custom&image_width=800&image_height=800',
  },
]

export const IMAGE_TYPES: { type: string; sentences: Para }[] = [
  {
    type: 'generate',
    sentences: [
      { id: 'P15', text: 'OG Simulator draws a gradient PNG.' },
      { id: 'P16', text: 'The page serves `og:image`, `og:image:type` (`image/png`), `og:image:width`, `og:image:height` and `twitter:image`.' },
      { id: 'P17', text: 'A width or height outside 100 to 2000 still serves `og:image`, without `og:image:width` or `og:image:height`, and that image URL answers 400.' },
      { id: 'P18', text: 'An image with only `image_size`, `image_width` or `image_height` set is also generated.' },
    ],
  },
  {
    type: 'external',
    sentences: [
      { id: 'P19', text: 'OG Simulator fetches your image through its proxy, so the page serves a proxy URL as `og:image` and `twitter:image`.' },
      { id: 'P20', text: 'The proxy fetches only public `http` and `https` addresses, and only JPEG, PNG, GIF, WebP or AVIF images up to 8 MiB.' },
      { id: 'P21', text: 'Anything else gets an error status instead of an image.' },
      {
        id: 'P22',
        text: "An `image` URL is ignored unless that image's `image_type` is `external`; if no other valid `image_type` and none of `image_size`, `image_width` or `image_height` is set, no image is served.",
      },
    ],
  },
  { type: 'broken-404', sentences: [{ id: 'P23', text: 'the image URL answers 404 with a short text body.' }] },
  { type: 'broken-html', sentences: [{ id: 'P24', text: 'the image URL answers 200 with valid PNG bytes but `Content-Type: text/html`.' }] },
]

export const CUSTOM_TAG_PARAMS: ParamRow[] = [
  {
    id: 'P25',
    param: '`meta_tag_name`, `meta_tag_value`',
    type: 'pairs; repeat both once per tag',
    values: 'a tag name and its content',
    does: 'adds or overrides one tag',
    example: '/?title=Article&meta_tag_name=og:type&meta_tag_value=article',
  },
]

export const CUSTOM_TAG_RULES: Para[] = [
  [{ id: 'P26', text: 'Open Graph names you can set: `og:title`, `og:description`, `og:url`, `og:type`, `og:site_name`, `og:locale`, `og:image:alt`.' }],
  [{ id: 'P27', text: 'Twitter Card names you can set: `twitter:card`, `twitter:site`, `twitter:creator`, `twitter:title`, `twitter:description`.' }],
  [{ id: 'P28', text: 'Other `og:` and `twitter:` names are not served.' }],
  [{ id: 'P29', text: 'A name that does not start with `og:` or `twitter:` is served as a plain `<meta name>` tag, for example `meta_tag_name=robots&meta_tag_value=noindex`.' }],
  [
    {
      id: 'P30',
      text: '`og:type` must be an Open Graph type: `website`, `article`, `book`, `profile`, `music.song`, `music.album`, `music.playlist`, `music.radio_station`, `video.movie`, `video.episode`, `video.tv_show` or `video.other`.',
    },
    { id: 'P31', text: 'Any other value is not served, and `og:type` stays `website`.' },
  ],
  [{ id: 'P32', text: 'For `twitter:card`, use `summary`, `summary_large_image` or `player`.' }],
  [{ id: 'P33', text: '`og:image:alt` is added to every image.' }],
  [
    { id: 'P34', text: 'A custom `og:title` also replaces `<title>`, and a custom `og:description` also replaces the meta description.' },
    { id: 'P35', text: '`twitter:title` and `twitter:description` still come from `title` and `description` unless you set them too.' },
  ],
  [
    { id: 'P36', text: 'If a name appears twice, the last value wins.' },
    { id: 'P37', text: 'A pair with an empty name or an empty value is skipped.' },
  ],
  [{ id: 'P38', text: 'A test URL serves up to 20 custom meta tags (pairs, then `site_name` and `url` if not already set); later ones are ignored.' }],
]

export const DELAYS: Para = [
  { id: 'D1', text: 'On the main test page, what a `delay` does depends on the User-Agent.' },
  {
    id: 'D2',
    text: 'Link-preview bots that Next.js recognizes, including Slackbot, facebookexternalhit, Twitterbot, LinkedInBot, Discordbot and WhatsApp, receive nothing until the delay ends, then the tags in `<head>`.',
  },
  { id: 'D3', text: 'OG Simulator adds GPTBot, OAI-SearchBot, ChatGPT-User, PerplexityBot, Perplexity-User, ClaudeBot, Claude-User and Claude-SearchBot to that list.' },
  { id: 'D4', text: 'Any other client, such as curl, python-requests or a browser, receives the start of the page at once and the tags inside `<body>` when the delay ends.' },
  { id: 'D5', text: 'If your own link-preview code reads only `<head>`, test it with a delayed page and a generic User-Agent.' },
  { id: 'D6', text: 'Failure-mode test pages under `/case/` hold the whole response for every User-Agent, and treat a `delay` above 10 as 10.' },
]

export const CASES_INTRO: Para = [
  { id: 'C0', text: 'A test URL at `/case/<case>` serves the same tags as the main page with one thing changed, so a wrong result in your fetcher points to one cause.' },
  { id: 'C0b', text: 'All the parameters above still apply.' },
]

export type CaseRow = { id: string; slug: string; params: string; serves: string; example: string }

export const CASE_ROWS: CaseRow[] = [
  {
    id: 'C1',
    slug: '`relative-image`',
    params: '`relative`: `path`, `root`, `protocol`',
    serves: '`og:image` as a relative URL: `relative-image.png`, `/case/relative-image.png` or `//host/case/relative-image.png`',
    example: '/case/relative-image?title=Relative&relative=path',
  },
  {
    id: 'C2',
    slug: '`missing-tags`',
    params: '`serve`: `none`, `html`, `og-title`',
    serves: 'no title or meta tags; only `<title>` and meta description; or only `og:title`',
    example: '/case/missing-tags?title=Bare&serve=og-title',
  },
  {
    id: 'C3',
    slug: '`late-tags`',
    params: '`prefix_kb`: `16`, `64`, `256`, `512`; `in`: `head`, `body`',
    serves: 'exactly that many KiB of inline-script padding before the tags, with the tags in `<head>` or `<body>`',
    example: '/case/late-tags?title=Late+tags&prefix_kb=64',
  },
  {
    id: 'C4',
    slug: '`charset`',
    params: '`declared`: `header`, `meta`',
    serves:
      'a windows-1252 page, declared in the `Content-Type` header and `<meta charset>`, or in `<meta charset>` only; `og:title` ends in " · Café – “naïve” 5 €"',
    example: '/case/charset?title=Encoding&declared=meta',
  },
  {
    id: 'C5',
    slug: '`client-js`',
    params: 'none',
    serves: 'no title or meta tags in the HTML; a script at the end of `<body>` adds them when a browser runs it',
    example: '/case/client-js?title=JS+only',
  },
  {
    id: 'C6',
    slug: '`error-status`',
    params: '`status`: `404`, `500`',
    serves: 'the full tag set with a 404 or 500 status',
    example: '/case/error-status?title=Gone&status=404',
  },
  {
    id: 'C7',
    slug: '`normal`',
    params: 'needs `redirects` from 1 to 5',
    serves: 'redirects, then lands on the main test page',
    example: '/case/normal?title=Hello&redirects=3&redirect_status=302',
  },
]

export const CASE_RULES: Para[] = [
  [
    { id: 'C8', text: 'Any `/case/` URL can start with 1 to 5 redirects: `redirects=1` to `5`, and `redirect_status=301` (default) or `302`.' },
    { id: 'C9', text: 'Each `Location` is a path on OG Simulator itself, never a URL taken from the query string.' },
  ],
  [{ id: 'C10', text: 'An unknown case or value answers 400 with a plain-text reason.' }],
  [
    { id: 'C11', text: 'A `/case/` response is never larger than 1 MiB.' },
    { id: 'C12', text: 'A test URL that would make a bigger page answers 414 with a plain-text reason.' },
  ],
  [
    { id: 'C13', text: '`/case/` pages ignore `Range` and are never compressed.' },
    { id: 'C14', text: 'They send `Content-Encoding: identity` and an exact `Content-Length`, so the bytes you count are the bytes your fetcher receives.' },
  ],
]

export type Recipe = { id: string; title: string; example: string; body: Para }

export const RECIPES: Recipe[] = [
  {
    id: 'X1',
    title: 'A slow `og:image`',
    example: '/?title=Slow+image&image_type=generate&image_size=medium&image_delay=5',
    body: [
      { id: 'X1a', text: 'The page answers at once.' },
      { id: 'X1b', text: 'Its `og:image` URL waits 5 seconds, then returns a 1200×630 PNG.' },
      { id: 'X1c', text: 'Paste it into an app to see whether the preview waits for the image, shows the card without it, or drops it.' },
    ],
  },
  {
    id: 'X2',
    title: 'A new URL for a cached preview',
    example: '/?title=Launch+day&v=2',
    body: [
      { id: 'X2a', text: 'Slack caches what it fetches for a URL for around 30 minutes, and Facebook caches images by URL ([sources below](#fetchers)).' },
      { id: 'X2b', text: 'OG Simulator ignores parameters it does not use, so adding or changing `v=2` gives you a new URL with the same tags.' },
    ],
  },
  {
    id: 'X3',
    title: 'A custom `twitter:card`',
    example: '/?title=Card+test&meta_tag_name=twitter:card&meta_tag_value=summary&image_type=generate&image_size=small',
    body: [
      { id: 'X3a', text: 'The page serves `twitter:card` `summary` instead of `summary_large_image`, with a 600×315 generated image.' },
      { id: 'X3b', text: 'Use it to compare how an app lays out the small card and the large one.' },
    ],
  },
  {
    id: 'X4',
    title: 'Tags added only by JavaScript',
    example: '/case/client-js?title=JS+only',
    body: [
      { id: 'X4a', text: 'The HTML has no title or meta tags.' },
      { id: 'X4b', text: 'A script adds them when a browser runs it.' },
      { id: 'X4c', text: 'A fetcher that does not run JavaScript should show a bare link.' },
    ],
  },
  {
    id: 'X5',
    title: 'Tags after 64 KiB of padding',
    example: '/case/late-tags?title=Late+tags&prefix_kb=64',
    body: [
      { id: 'X5a', text: 'The tags start after exactly 65,536 bytes of inline-script padding.' },
      { id: 'X5b', text: 'A fetcher that reads only the first part of a page finds no tags.' },
      { id: 'X5c', text: 'Change `prefix_kb` to 16, 256 or 512 to find where your fetcher stops reading.' },
    ],
  },
]

export const FETCHERS_INTRO: Para = [{ id: 'F0', text: "Each row comes from the vendor's own documentation, checked on 2026-12-13." }]

export type FetcherRow = { fetcher: string; says: Para; source: { label: string; href: string } }

export const FETCHER_ROWS: FetcherRow[] = [
  {
    fetcher: 'Slack (`Slackbot-LinkExpanding 1.0`)',
    says: [
      { id: 'F1', text: 'Fetches as little of the page as it can, using HTTP `Range` headers, to read oEmbed, Twitter Card and Open Graph tags.' },
      { id: 'F2', text: 'If the tags point to an image, video or audio file, it fetches that file too to check it.' },
      { id: 'F3', text: 'It caches responses globally for around 30 minutes.' },
      { id: 'F4', text: 'It does not honor `robots.txt`.' },
    ],
    source: { label: 'Slack Robots', href: 'https://api.slack.com/robots' },
  },
  {
    fetcher: 'Facebook: images',
    says: [
      { id: 'F5', text: 'The minimum image size is 200×200 pixels, and the file must not exceed 8 MB.' },
      { id: 'F6', text: 'Use at least 1200×630 for the best display on high-resolution devices, and at least 600×315 for the larger link layout.' },
      { id: 'F7', text: 'Keep images close to 1.91:1.' },
      { id: 'F8', text: 'Images are cached by URL, so a replaced image needs a new URL.' },
      {
        id: 'F9',
        text: 'The crawler has to see an image once before it can show it, so the first share of a new URL can appear without one; `og:image:width` and `og:image:height` let it render the image immediately.',
      },
    ],
    source: { label: 'Images in Link Shares', href: 'https://developers.facebook.com/docs/sharing/webmasters/images' },
  },
  {
    fetcher: 'Facebook crawler (`facebookexternalhit/1.1`)',
    says: [
      { id: 'F10', text: 'Open Graph properties must be within the first 1 MB of the page, or they are cut off.' },
      { id: 'F11', text: 'The page must be crawlable "within a few seconds".' },
      { id: 'F12', text: 'A server should either answer the `Range` header it sends with all required properties in those bytes, or ignore `Range`.' },
    ],
    source: { label: 'Meta Web Crawlers', href: 'https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers' },
  },
  {
    fetcher: 'Apple Messages',
    says: [
      { id: 'F13', text: 'Link previews do not follow `meta` redirects or run JavaScript; server-side redirects are followed.' },
      { id: 'F14', text: 'The linked page is limited to 1 MB, and its images, icons and videos to 10 MB in total.' },
      { id: 'F15', text: 'Images should be at least 900 pixels wide, and images under 150 pixels wide may be ignored or shown as icons.' },
      { id: 'F16', text: 'Apple calls these guidelines that may change.' },
    ],
    source: { label: 'TN3156: Create rich previews for Messages', href: 'https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages' },
  },
  {
    fetcher: 'Open Graph protocol',
    says: [
      { id: 'F17', text: '`og:title`, `og:type`, `og:image` and `og:url` are the four required properties.' },
      { id: 'F18', text: '`og:image` can carry `og:image:type`, `og:image:width`, `og:image:height` and `og:image:alt`.' },
      { id: 'F19', text: 'A tag can repeat, and the first one wins in a conflict.' },
    ],
    source: { label: 'ogp.me', href: 'https://ogp.me/' },
  },
]

export const FETCHERS_OUTRO: Para = [
  { id: 'F20', text: "This table lists only behavior the fetcher's own vendor documents." },
  {
    id: 'F21',
    text: 'It covers Slack, Facebook, Apple Messages and the Open Graph protocol; other fetchers and third-party timeout estimates are left out.',
  },
]

export const FOOTER: Para = [{ id: 'Z1', text: 'Source code: [github.com/tjmehta/og-simulator](https://github.com/tjmehta/og-simulator).' }]
