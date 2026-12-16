---
name: verify-og-simulator
description: Build OG Simulator, run it with `next start` on an owned port, and prove the image endpoints' security and delay contract, the crawler-UA matrix (title/meta in <head>, FAQ, JSON-LD, llms.txt), the failure-mode test cases at /case/<slug>, the /docs page's example URLs, and that / stays under 1 MiB for any test URL. Use after any change to app/api/**, pages/api/**, app/page.tsx, the form, app/docs/**, lib/docs-content.ts, lib/og-tags.ts, lib/test-cases.ts, proxy.ts, next.config.ts, package.json or a Next/React/sharp upgrade, and against a Vercel preview before merge.
---

# Verify OG Simulator

Six journeys live in `journeys/`: two stdlib-only Python scripts and four Node scripts.

- `endpoints.py` checks `/api/image-proxy` and `/api/generate-image`: schemes,
  reserved addresses (also after each redirect hop), raster-only content, the
  8 MiB cap, the 10 s fetch timeout, nosniff, generator bounds (100-2000 px),
  and the 0-10 s delay clamp with half seconds honored. It starts two loopback
  stub servers for the HTML, SVG, oversize, slow and redirect cases.
- `crawlers.py` is the TJS-5714 crawler matrix: 8 user agents against `/`, a
  test URL and `/llms.txt` (24 rows), plus robots and sitemap. Then 8
  `htmlLimitedBots` rows request `/?delay=1`. That delay makes Next stream
  metadata into `<body>` for user agents outside the list, so Chrome must lose
  `<title>` from `<head>` and each AI crawler must keep `<title>` and
  `og:title` there. Googlebot runs JavaScript and is outside Next's default
  list, so it is reported but not asserted.
- `tags.mjs` (Node, with Chrome and an out-of-repo playwright-core) checks that the tag panel prints exactly the tags each test URL serves, for fixed rows, a form-driven edit and a seeded fuzz pass over random test URLs: `node .claude/skills/verify-og-simulator/journeys/tags.mjs http://127.0.0.1:3460`. `FUZZ_SEED` and `FUZZ_COUNT` (default 6961 and 40) replay or widen the fuzz pass.

- `scenarios.mjs` (Node) checks every failure-mode test case at `/case/<slug>`,
  the redirect hops and the broken image types. For each it makes the raw
  request and asserts status, headers and bytes: path-only `Location` on 301/302
  hops, open-redirect and slug probes, exact `Content-Length` and identity encoding at most 1 MiB, asked for with `Accept-Encoding: gzip, deflate, br`, adversarial size probes (up to 10
  images, a long `og:image:alt`, raw `"` and `<`) that get at most 1 MiB or a
  414 and the same bytes twice, the tag-limit 414 at the first hop, the 10-image cap, no
  compression, `Range` ignored, windows-1252 bytes, escaped inline JSON, 400 for
  anything outside the allow-list. It then runs two open-source unfurlers,
  open-graph-scraper@6.13.0 and unfurl.js@6.4.0, against the case and against a
  normal test page with the same values, and checks the case changes what they
  return. It installs them on first run with `--ignore-scripts` into
  `$OG_VERIFY_UNFURLERS` (default `$TMPDIR/og-verify-unfurlers`), outside the
  repo. For a loopback base it lets open-graph-scraper reach exactly 127.0.0.1,
  in that process only. Run: `node .claude/skills/verify-og-simulator/journeys/scenarios.mjs http://127.0.0.1:3460`.
  Against a protected preview, set `VERCEL_PROTECTION_BYPASS`; the script sends
  it only to the base URL and never prints it.

- `size.mjs` (Node, no dependencies) checks that `GET /` is at most 1 MiB or a
  414 for any test URL up to 14 KB (TJS-7130). It first sweeps every ASCII
  character and a few longer UTF-8 ones through `og:image:alt` on 10 images
  and adds the 4 that make the largest page to a fixed list (raw `"`, `'`,
  `<`, `%26`, `\`, `%01`, `%FF`, U+2028). For each field that repeats or
  echoes (title, description, og:title, og:description, twitter:title,
  site_name, a custom tag name, og:image:alt on 10 images, 10 external image
  URLs, 10 generated widths) and each of those characters it binary-searches the longest value that still gets 200,
  checks one more character gets the same 414 twice, fills the rest of the URL
  with 20 echoed but unserved rows, and measures that URL byte for byte in 9
  views (`/`, `/?delay`, every case editor with 5 redirects) as Chrome, Chrome
  with `Accept-Encoding`, Slackbot and an RSC request. It prints the largest
  response; after the TJS-7130 review fix that was 887,065 bytes (85% of 1 MiB). It also checks
  the security review's `'` repro (a 414 now) and the 20-row limit. Run: `node .claude/skills/verify-og-simulator/journeys/size.mjs http://127.0.0.1:3460`
  (about 6 minutes). Against a protected preview set `VERCEL_PROTECTION_BYPASS`.

- `docs.mjs` (Node, no dependencies) checks `/docs` (TJS-6963). The crawler
  matrix's 7 crawler user agents and Chrome must get 200, the `/docs` canonical,
  one `<h1>`, TechArticle JSON-LD and every sentence and table cell of
  `lib/docs-content.ts` in the server HTML with scripts stripped. Then the
  sitemap, `llms.txt` and the home page must link `/docs`. Then it fetches every
  link the page marks `data-example`, with the production origin swapped for the
  base URL, and asserts the tags, statuses, image sizes and delays the page states
  for it; a link with no expectation, or an expectation with no link, fails.
  It takes about 15 s (the slow-image recipe waits 5 s). Run:
  `node .claude/skills/verify-og-simulator/journeys/docs.mjs http://127.0.0.1:3460`.
  It refuses the production origin.

All exit 0 only on `ALL PASS`.

## The contract being checked

| Route | Input | Result |
| --- | --- | --- |
| image-proxy | missing/invalid URL, scheme other than http/https (also on a redirect hop) | 400 |
| image-proxy | loopback, private, CGNAT, link-local, multicast, reserved or non-global IPv6, as a literal or after DNS, on any hop | 403 |
| image-proxy | upstream content type not jpeg/png/gif/webp/avif (SVG, HTML, none) | 415 |
| image-proxy | body over 8 MiB (declared or streamed) | 413 |
| image-proxy | upstream non-2xx, unreachable, more than 5 redirects, or 10 s fetch deadline passed | 404 |
| image-proxy | raster image | 200, our own `Content-Type`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox` |
| generate-image | `size` small/medium/large | 600x315, 1200x630, 1920x1080 PNG |
| generate-image | `width`/`height` whole numbers 100-2000 (default 1200x630) | PNG of that size |
| generate-image | anything else for width/height | 400 |
| both | `delay` | clamped to 0-10 s; fractions kept; non-numeric or negative means 0 |
| `/case/<slug>` | slug or variant value outside `lib/test-cases.ts`, `redirects` not 0-5, status not 301/302, `normal` with 0 hops | 400 |
| `/case/<slug>` | `redirects` 1-5 | 301/302, `Location` = `/case/<slug>?…&redirects=N-1` (or `/?…` for `normal`), path only |
| `/case/<slug>` | tags over 32 KiB as `servedTagsBytes` counts them (`MAX_TAGS_BYTES`) | 414 at the first hop, `text/plain` with the size, `Content-Encoding: identity`, `Content-Length`, nosniff, `no-store, no-transform` |
| `/case/<slug>` | page body would exceed 1 MiB | the same 414 with the page size (unreachable within the tag limit; kept as a second guard) |
| `/case/<slug>` | otherwise | the case page, `Content-Encoding: identity` and `Content-Length` even when the client sends `Accept-Encoding`, nosniff, `no-store, no-transform`, at most 1 MiB |
| any test URL | more than 10 images | only the first 10 are served |
| any test URL | more than 20 meta tag rows (pairs, then `site_name`/`url`) | only the first 20 are served, and the form loads the same 20 |
| `/` | tags over 32 KiB as `servedTagsBytes` counts them | 414 `text/plain` from `proxy.ts`, nosniff, `no-store, no-transform` (Next sends it chunked, without `Content-Length`) |
| `/` | any test URL up to 14 KB | at most 1 MiB, with or without `Accept-Encoding` |
| broken-image | `as=404` / `as=html` | 404 `text/plain` / 200 PNG bytes as `text/html` with nosniff and sandbox CSP |

Every refusal is a short `text/plain` body with nosniff.

The 10 s fetch deadline is separate from the delay, so the worst case is
about 20 s per proxied image.

## Run locally

Use ports nobody else uses. Check with `ss -ltn` first. These steps use 3460
for the app, 3461 for the allowed stub and 3462 for the blocked stub.

```bash
npm ci
npm run build
OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN=http://127.0.0.1:3461 \
  npx next start -p 3460 -H 127.0.0.1 > /tmp/og-sim-server.log 2>&1 &
echo $! > /tmp/og-sim-server.pid
until curl -sf -o /dev/null http://127.0.0.1:3460/llms.txt; do sleep 1; done

python3 -I .claude/skills/verify-og-simulator/journeys/endpoints.py \
  --base http://127.0.0.1:3460 --stub-port 3461
python3 -I .claude/skills/verify-og-simulator/journeys/crawlers.py http://127.0.0.1:3460
node .claude/skills/verify-og-simulator/journeys/scenarios.mjs http://127.0.0.1:3460
node .claude/skills/verify-og-simulator/journeys/tags.mjs http://127.0.0.1:3460
node .claude/skills/verify-og-simulator/journeys/docs.mjs http://127.0.0.1:3460
node .claude/skills/verify-og-simulator/journeys/size.mjs http://127.0.0.1:3460
```

`OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN` is a test-only exact-origin allowance.
It lets the proxy reach the loopback stub so the content checks can run. The
proxy ignores it whenever `VERCEL` is set, so it is dead on every Vercel
deployment. Never set it anywhere else.

Then prove the stub itself is refused without the allowance. Restart the
server without the variable and run:

```bash
python3 -I .claude/skills/verify-og-simulator/journeys/endpoints.py \
  --base http://127.0.0.1:3460 --stub-port 3461 --no-allowance
```

Stop the server with `kill "$(cat /tmp/og-sim-server.pid)"` when done.

The endpoints run takes about a minute: the timeout and 10 s clamp checks wait
for real. Pass `--skip-slow-generate` to drop one of them while iterating.

## Run against a Vercel preview

Pushing the branch makes a preview. Previews sit behind Vercel SSO.
`vercel curl --deployment <url> /path` reaches them with the signed-in CLI.
For the Python journeys, send a protection-bypass header: pass
`--header 'x-vercel-protection-bypass: <secret>'` to `endpoints.py`, or set
`OG_VERIFY_HEADER` for `crawlers.py`. The secret belongs to the project's
deployment protection settings. Do not paste it into an issue.

```bash
python3 -I .claude/skills/verify-og-simulator/journeys/endpoints.py \
  --base https://<preview-host> --deployed \
  --public-image https://<a public 1200x630 JPEG> \
  --header 'x-vercel-protection-bypass: <secret>'
OG_VERIFY_HEADER='x-vercel-protection-bypass: <secret>' \
  python3 -I .claude/skills/verify-og-simulator/journeys/crawlers.py https://<preview-host>
```

`--deployed` skips the stub cases, which need a local server. The
`--public-image` check is the only one that proves real DNS and TLS work.

Also open the preview in a browser, press **Generate Sample**, and confirm
the preview card loads its image.

Production: after merge, at most one read-only check. Do not run these
journeys against og-simulator.vercel.app.

## After a Next upgrade

`next.config.ts` copies Next's default `htmlLimitedBots` list. Compare it
with `node_modules/next/dist/shared/lib/router/utils/html-bots.js` and update
both the list and the version named in the comment. Then rerun `crawlers.py`.
The `/?delay=1` rows prove the list still works. The matrix's `titleInHead`
column does not: without a delay Next puts `<title>` in `<head>` for Chrome too.
