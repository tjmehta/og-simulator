#!/usr/bin/env node
// Scenarios journey (TJS-6962): every failure-mode test case at /case/<slug>,
// the redirect hops and the two broken image types.
//
//   node .claude/skills/verify-og-simulator/journeys/scenarios.mjs http://127.0.0.1:3460
//
// For each case it makes the raw request (no redirect following, no
// decompression), asserts the status, headers and bytes, and runs two real
// open-source unfurlers against the same URL and against a normal test page
// with the same form values, to show the case changes what they return:
//   open-graph-scraper@6.13.0 and unfurl.js@6.4.0, installed outside the repo
//   in $OG_VERIFY_UNFURLERS (default $TMPDIR/og-verify-unfurlers).
//
// open-graph-scraper refuses non-public addresses. For a loopback base URL
// this script lets it reach exactly that one address and nothing else; the
// allowance lives only in this process. For a protected Vercel preview set
// $VERCEL_PROTECTION_BYPASS; it is sent only to the base URL and never printed.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import http from 'node:http'
import https from 'node:https'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node scenarios.mjs <base-url>')
  process.exit(2)
}
const baseHost = new URL(base).hostname

const UNFURLERS = ['open-graph-scraper@6.13.0', 'unfurl.js@6.4.0']
const toolsDir = process.env.OG_VERIFY_UNFURLERS || join(tmpdir(), 'og-verify-unfurlers')
if (!existsSync(join(toolsDir, 'node_modules', 'unfurl.js')) || !existsSync(join(toolsDir, 'node_modules', 'open-graph-scraper'))) {
  mkdirSync(toolsDir, { recursive: true })
  execFileSync('npm', ['install', '--prefix', toolsDir, '--no-audit', '--no-fund', '--ignore-scripts', ...UNFURLERS], { stdio: 'inherit' })
}
const requireTool = createRequire(join(toolsDir, 'package.json'))
const ogs = requireTool('open-graph-scraper')
const { unfurl } = requireTool('unfurl.js')
if (baseHost === '127.0.0.1') {
  const guard = requireTool(join(toolsDir, 'node_modules/open-graph-scraper/dist/cjs/lib/isPublicAddress.js'))
  const isPublic = guard.isPublicAddress
  const assertPublic = guard.assertPublicUrl
  guard.isPublicAddress = (address) => address === '127.0.0.1' || isPublic(address)
  guard.assertPublicUrl = async (url) => (new URL(url).hostname === '127.0.0.1' ? undefined : assertPublic(url))
}

// Slackbot's user agent on every request, so the normal page puts its tags in
// <head> (it is in Next's htmlLimitedBots) and nothing differs by agent.
const UA = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS || ''
const HEADERS = { 'user-agent': UA, ...(BYPASS && { 'x-vercel-protection-bypass': BYPASS }) }
const MAX_BYTES = 1024 * 1024
// Case pages are asked for the way browsers and Node's fetch ask, so a CDN
// that compresses them (and drops Content-Length) fails the checks below.
const caseHeaders = (path) => (/^\/(api\/)?case\//.test(path) ? { ...HEADERS, 'accept-encoding': 'gzip, deflate, br' } : HEADERS)

const F = 'title=Hello+Scenario&description=Scenario+description&meta_tag_name=og%3Asite_name&meta_tag_value=Scenario+Site&site_name=Scenario+Site&image=&image_type=generate&image_delay=0&image_size=medium&image_width=&image_height='

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` | ${detail}` : ''}`)
}

/** One raw request: no redirects followed, body bytes as sent. */
function raw(path, extraHeaders = {}) {
  const url = new URL(base + path)
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.get(url, { headers: { ...caseHeaders(path), ...extraHeaders } }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.setTimeout(20000, () => req.destroy(new Error('timeout')))
  })
}

async function runOgs(path, fetchOptions = {}) {
  try {
    const { result } = await ogs({ url: base + path, timeout: 20, fetchOptions: { headers: HEADERS, ...fetchOptions } })
    return { title: result.ogTitle, description: result.ogDescription, image: result.ogImage?.[0]?.url }
  } catch (error) {
    return { error: String(error.result?.error ?? error.message ?? error) }
  }
}

async function runUnfurl(path, opts = {}) {
  try {
    const result = await unfurl(base + path, { headers: HEADERS, ...opts })
    return { title: result.open_graph?.title ?? result.title, description: result.open_graph?.description ?? result.description, image: result.open_graph?.images?.[0]?.url }
  } catch (error) {
    return { error: `${error.name} ${error.message}`.slice(0, 120) }
  }
}

const show = (value) => JSON.stringify(value)
const metaContent = (html, key) => html.match(new RegExp(`<meta (?:property|name)="${key.replace(/[.:]/g, '\\$&')}" content="([^"]*)"`))?.[1]
// A Location stays on this site: a path that starts with one "/", never "//" or "/\".
const sameSitePath = (location) => typeof location === 'string' && /^\/(?![/\\])/.test(location)

function assertPage(name, res, status) {
  check(`${name}: status ${status}`, res.status === status, `got ${res.status}`)
  check(`${name}: under 1 MB, sent as is (Content-Encoding identity), Content-Length matches the body`,
    res.body.length < MAX_BYTES && res.headers['content-encoding'] === 'identity' && Number(res.headers['content-length']) === res.body.length,
    `${res.body.length} bytes, Content-Length ${res.headers['content-length']}, encoding ${res.headers['content-encoding'] ?? 'none'}`)
  check(`${name}: nosniff, no-store`, res.headers['x-content-type-options'] === 'nosniff' && /no-store/.test(res.headers['cache-control'] ?? ''))
}

// ---- Baseline: the normal page with the same form values -----------------

const baselineOgs = await runOgs(`/?${F}`)
const baselineUnfurl = await runUnfurl(`/?${F}`)
check('baseline: ogs reads the normal page', baselineOgs.title === 'Hello Scenario' && /\/api\/generate-image\?/.test(baselineOgs.image ?? ''), show(baselineOgs))
check('baseline: unfurl.js reads the normal page', baselineUnfurl.title === 'Hello Scenario' && /\/api\/generate-image\?/.test(baselineUnfurl.image ?? ''), show(baselineUnfurl))

// ---- Redirect chain ------------------------------------------------------

{
  let path = `/case/normal?${F}&redirects=3&redirect_status=302`
  const hops = []
  for (let i = 0; i < 4; i++) {
    const res = await raw(path)
    hops.push([res.status, res.headers.location, res.headers['cache-control']])
    if (res.status !== 302) break
    path = res.headers.location
  }
  check('redirects=3: three 302 hops, then the normal page', hops.length === 4 && hops.slice(0, 3).every(([s]) => s === 302) && hops[3][0] === 200, show(hops.map(([s]) => s)))
  check('redirects=3: every Location is a same-site path, counting down, last one is /?…',
    hops.slice(0, 3).every(([, loc]) => sameSitePath(loc)) && /redirects=2/.test(hops[0][1]) && /redirects=1/.test(hops[1][1]) && hops[2][1] === `/?${F}`,
    show(hops.slice(0, 3).map(([, loc]) => loc.replace(F, 'F'))))
  check('redirects: hops are no-store', hops.slice(0, 3).every(([, , cc]) => /no-store/.test(cc ?? '')))
  const permanent = await raw(`/case/charset?${F}&redirects=1&redirect_status=301`)
  check('redirect_status=301 on a case: 301 to the case page', permanent.status === 301 && permanent.headers.location === `/case/charset?${F}&declared=header`, `${permanent.status} ${permanent.headers.location?.replace(F, 'F')}`)

  // Open-redirect probes: parameter values never become the Location target.
  const probes = [
    `/case/normal?redirects=1&title=%2F%2Fevil.example`,
    `/case/normal?redirects=1&url=https%3A%2F%2Fevil.example`,
    `/case/normal?redirects=1&meta_tag_name=og%3Aurl&meta_tag_value=%2F%5Cevil.example`,
    `/case/late-tags?redirects=2&redirect_status=302&image=https%3A%2F%2Fevil.example%2Fa.png&image_type=external`,
  ]
  for (const probe of probes) {
    const res = await raw(probe)
    check(`open-redirect probe stays on site: ${probe.slice(0, 60)}`, res.status >= 301 && res.status <= 302 && sameSitePath(res.headers.location) && /^\/(\?|case\/)/.test(res.headers.location), res.headers.location)
  }
  for (const probe of ['/case/%2F%2Fevil.example?redirects=1', '/case/%5Cevil.example?redirects=1', '/case/https%3A%2F%2Fevil.example?redirects=1']) {
    const res = await raw(probe)
    check(`slug probe refused: ${probe}`, res.status === 400 || res.status === 404, `${res.status} ${res.headers.location ?? ''}`)
  }

  const strictOgs = await runOgs(`/case/normal?${F}&redirects=3`, { redirect: 'error' })
  const followOgs = await runOgs(`/case/normal?${F}&redirects=3`)
  check('redirects=3 changes ogs with redirect: "error": it fails where the normal page works', Boolean(strictOgs.error) && !baselineOgs.error, show(strictOgs))
  check('redirects=3: ogs following redirects gets the normal page', followOgs.title === baselineOgs.title && followOgs.image === baselineOgs.image, show(followOgs))
  const capped = await runUnfurl(`/case/normal?${F}&redirects=3`, { follow: 2 })
  const enough = await runUnfurl(`/case/normal?${F}&redirects=2`, { follow: 2 })
  check('redirects=3 changes unfurl.js capped at 2 hops: it fails', /maximum redirect/.test(capped.error ?? ''), show(capped))
  check('redirects=2 with the same cap still unfurls', enough.title === baselineUnfurl.title, show(enough))
}

// ---- Relative og:image ---------------------------------------------------

{
  const correct = await raw('/case/relative-image.png')
  const wrong = await raw('/relative-image.png')
  check('/case/relative-image.png: 200 image/png', correct.status === 200 && correct.headers['content-type'] === 'image/png' && correct.body.subarray(1, 4).toString() === 'PNG')
  check('/relative-image.png: 200 image/png, a different image', wrong.status === 200 && wrong.headers['content-type'] === 'image/png' && !wrong.body.equals(correct.body))
  const host = new URL(base).host
  for (const [variant, value] of [['path', 'relative-image.png'], ['root', '/case/relative-image.png'], ['protocol', `//${host}/case/relative-image.png`]]) {
    const path = `/case/relative-image?${F}&relative=${variant}`
    const res = await raw(path)
    assertPage(`relative=${variant}`, res, 200)
    const html = res.body.toString('utf8')
    check(`relative=${variant}: og:image and twitter:image are "${value}"`, metaContent(html, 'og:image') === value && metaContent(html, 'twitter:image') === value)
    const u = await runUnfurl(path)
    check(`relative=${variant}: unfurl.js resolves it to the ✓ marker`, u.image === `${base}/case/relative-image.png`, show(u.image))
    if (variant === 'path') {
      const o = await runOgs(path)
      check('relative=path changes ogs: it returns the unresolved "relative-image.png"', o.image === 'relative-image.png' && o.image !== baselineOgs.image, show(o.image))
    }
  }
}

// ---- Missing tags --------------------------------------------------------

{
  const none = await raw(`/case/missing-tags?${F}&serve=none`)
  assertPage('serve=none', none, 200)
  const noneHtml = none.body.toString('utf8')
  check('serve=none: no <title> and no <meta>', !/<title|<meta/i.test(noneHtml))
  const [o, u] = [await runOgs(`/case/missing-tags?${F}&serve=none`), await runUnfurl(`/case/missing-tags?${F}&serve=none`)]
  check('serve=none changes both unfurlers: no title, no image', !o.title && !o.image && !u.title && !u.image, `${show(o)} ${show(u)}`)

  const htmlOnly = await raw(`/case/missing-tags?${F}&serve=html`)
  const head = htmlOnly.body.toString('utf8').split('</head>')[0]
  check('serve=html: only <title> and meta description', /<title>Hello Scenario<\/title>/.test(head) && (head.match(/<meta /g) ?? []).length === 1 && metaContent(head, 'description') === 'Scenario description')
  const oh = await runOgs(`/case/missing-tags?${F}&serve=html`)
  check('serve=html changes ogs: falls back to <title>, no image', oh.title === 'Hello Scenario' && !oh.image, show(oh))

  const ogTitle = await raw(`/case/missing-tags?${F}&serve=og-title`)
  const head2 = ogTitle.body.toString('utf8').split('</head>')[0]
  check('serve=og-title: only og:title', !/<title/.test(head2) && (head2.match(/<meta /g) ?? []).length === 1 && metaContent(head2, 'og:title') === 'Hello Scenario')
  const ot = await runOgs(`/case/missing-tags?${F}&serve=og-title`)
  check('serve=og-title changes ogs: title only', ot.title === 'Hello Scenario' && !ot.description && !ot.image, show(ot))
}

// ---- Tags late in the page -----------------------------------------------

{
  for (const kb of [16, 64, 256, 512]) {
    const path = `/case/late-tags?${F}&prefix_kb=${kb}&in=head`
    const res = await raw(path)
    assertPage(`prefix_kb=${kb}`, res, 200)
    const html = res.body.toString('utf8')
    const at = html.indexOf('<meta property="og:title"')
    const padStart = html.indexOf('<script>/*')
    const padEnd = html.indexOf('*/</script>') + '*/</script>'.length
    check(`prefix_kb=${kb}: exactly ${kb} KiB of padding before the tags, sent uncompressed`,
      padEnd - padStart === kb * 1024 && at > kb * 1024 && res.headers['content-encoding'] === 'identity', `padding ${padEnd - padStart}, og:title at ${at}, encoding ${res.headers['content-encoding'] ?? 'none'}`)
  }
  const ranged = await raw(`/case/late-tags?${F}&prefix_kb=64`, { range: 'bytes=0-1023' })
  check('Range is ignored: 200 with the whole body', ranged.status === 200 && ranged.body.length > 64 * 1024, `${ranged.status} ${ranged.body.length}`)
  const inBody = (await raw(`/case/late-tags?${F}&prefix_kb=16&in=body`)).body.toString('utf8')
  check('in=body: <head> has no tags, they follow <body>', !/<meta|<title/.test(inBody.split('</head>')[0]) && inBody.indexOf('<meta property="og:title"') > inBody.indexOf('<body>'))

  // The normal page with these values is about 64 KiB, so cap at 128 KiB.
  const cap = { size: 128 * 1024 }
  const late = await runUnfurl(`/case/late-tags?${F}&prefix_kb=256`, cap)
  const normalCapped = await runUnfurl(`/?${F}`, cap)
  check('prefix_kb=256 changes unfurl.js capped at 128 KiB: it fails where the normal page works', /content size|max-size|over limit/i.test(late.error ?? '') && normalCapped.title === baselineUnfurl.title, `${show(late)} vs ${show(normalCapped.title)}`)
}

// ---- windows-1252 --------------------------------------------------------

{
  const suffix = ' · Café – “naïve” 5 €'
  for (const declared of ['header', 'meta']) {
    const path = `/case/charset?${F}&declared=${declared}`
    const res = await raw(path)
    assertPage(`declared=${declared}`, res, 200)
    const type = res.headers['content-type']
    check(`declared=${declared}: Content-Type ${declared === 'header' ? 'names windows-1252' : 'has no charset'}`, declared === 'header' ? type === 'text/html; charset=windows-1252' : type === 'text/html', type)
    const bytes = res.body
    const cp1252 = Buffer.from([0x43, 0x61, 0x66, 0xe9, 0x20, 0x96, 0x20, 0x93, 0x6e, 0x61, 0xef, 0x76, 0x65, 0x94, 0x20, 0x35, 0x20, 0x80])
    check(`declared=${declared}: bytes are windows-1252 (“Café – “naïve” 5 €” as 0xE9 0x96 0x93 … 0x80), with <meta charset="windows-1252">`,
      bytes.includes(cp1252) && !bytes.includes(Buffer.from('€', 'utf8')) && bytes.subarray(0, 1024).includes(Buffer.from('<meta charset="windows-1252">')))
    const o = await runOgs(path)
    const u = await runUnfurl(path)
    check(`declared=${declared}: ogs decodes it correctly`, o.title === `Hello Scenario${suffix}`, show(o.title))
    check(`declared=${declared} changes unfurl.js: it garbles the title (U+FFFD)`, (u.title ?? '').includes('\uFFFD') && u.title !== o.title, show(u.title))
  }
}

// ---- Tags added by JavaScript --------------------------------------------

{
  const path = `/case/client-js?${F}`
  const res = await raw(path)
  assertPage('client-js', res, 200)
  const html = res.body.toString('utf8')
  check('client-js: no <title> or <meta> in the HTML, a script carries the tags', !/<title|<meta/i.test(html) && /<script>\(function\(\)\{var tags=\[/.test(html))
  const escaped = (await raw('/case/client-js?title=%3C%2Fscript%3E%3Cscript%3Ealert(1)%3C%2Fscript%3E')).body.toString('utf8')
  check('client-js: a title cannot close the script', (escaped.match(/<\/script>/g) ?? []).length === 1 && escaped.includes('\\u003c/script\\u003e'))
  const [o, u] = [await runOgs(path), await runUnfurl(path)]
  check('client-js changes both unfurlers: no title, no image', !o.title && !o.image && !u.title && !u.image, `${show(o)} ${show(u)}`)
}

// ---- Error status with tags ----------------------------------------------

for (const status of [404, 500]) {
  const path = `/case/error-status?${F}&status=${status}`
  const res = await raw(path)
  assertPage(`status=${status}`, res, status)
  check(`status=${status}: the full tag set is there`, metaContent(res.body.toString('utf8'), 'og:title') === 'Hello Scenario' && /og:image/.test(res.body.toString('utf8')))
  const [o, u] = [await runOgs(path), await runUnfurl(path)]
  check(`status=${status} changes both unfurlers: they refuse the page`, Boolean(o.error) && Boolean(u.error), `${show(o)} ${show(u)}`)
}

// ---- Broken images -------------------------------------------------------

{
  const r404 = await raw('/api/broken-image?as=404')
  check('broken-404 image: 404 text/plain, nosniff', r404.status === 404 && /^text\/plain/.test(r404.headers['content-type']) && r404.headers['x-content-type-options'] === 'nosniff')
  const rHtml = await raw('/api/broken-image?as=html')
  check('broken-html image: 200, PNG bytes, Content-Type text/html, nosniff, sandbox CSP',
    rHtml.status === 200 && rHtml.headers['content-type'] === 'text/html' && rHtml.body.subarray(1, 4).toString() === 'PNG' && rHtml.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(rHtml.headers['content-security-policy'] ?? ''))
  check('broken image: unknown "as" is 400', (await raw('/api/broken-image?as=svg')).status === 400)
  for (const [type, expect] of [['broken-404', 404], ['broken-html', 200]]) {
    const path = `/?title=Broken&image=&image_type=${type}&image_delay=0&image_size=&image_width=&image_height=`
    const o = await runOgs(path)
    const image = o.image ?? ''
    // Unfurlers return the og:image URL and leave fetching it to the caller,
    // so fetch it here the way a client rendering the card would.
    const fetched = image.startsWith(base) ? await raw(image.slice(base.length)) : { status: 0, headers: {} }
    check(`${type} changes ogs: og:image is the broken URL, which answers ${expect}${expect === 200 ? ' text/html' : ''}`,
      image.includes(`/api/broken-image?as=${type.slice(7)}`) && image !== baselineOgs.image && fetched.status === expect && (expect === 404 || fetched.headers['content-type'] === 'text/html'), `${image} → ${fetched.status} ${fetched.headers['content-type'] ?? ''}`)
  }
}

// ---- Refusals ------------------------------------------------------------

for (const [path, why] of [
  ['/case/nope', 'unknown slug'],
  ['/case/__proto__', 'prototype name as slug'],
  ['/case/charset?declared=utf-16', 'unknown variant value'],
  ['/case/late-tags?prefix_kb=1024', 'padding over the allowed sizes'],
  ['/case/late-tags?redirects=6', 'more than 5 redirects'],
  ['/case/late-tags?redirects=1&redirect_status=307', 'redirect status other than 301/302'],
  ['/case/normal', 'normal page with no redirects'],
]) {
  const res = await raw(path)
  check(`400 for ${why}`, res.status === 400 && /^text\/plain/.test(res.headers['content-type'] ?? '') && !res.headers.location, `${res.status}`)
}

// ---- Size: any URL up to 14 KB gets at most 1 MiB, or a 414 ---------------
//
// Adversarial form input (security review F1): many images, a long
// og:image:alt repeated on each, and raw " and < that escape to six bytes.
// Since TJS-7130 most of these pass the 32 KiB tag limit and get its 414 at
// the first hop; the 1 MiB page limit stays as a second guard. size.mjs
// covers / and the largest pages the limits allow.
// Paths go out byte for byte (rawPath), not through new URL, which would
// percent-encode " and < and hide the worst case.

/** Like raw(), but sends the path exactly as given. */
function rawPath(path) {
  const url = new URL(base)
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.get({ hostname: url.hostname, port: url.port, path, headers: caseHeaders(path) }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.setTimeout(20000, () => req.destroy(new Error('timeout')))
  })
}

{
  const URL_LIMIT = 14 * 1024 // Vercel rejects longer URLs (URL_TOO_LONG).
  const fill = (prefix, unit, suffix) => prefix + unit.repeat(Math.floor((13900 - prefix.length - suffix.length) / unit.length)) + suffix
  const ALT = '&meta_tag_name=og%3Aimage%3Aalt&meta_tag_value='
  const images = (n) => '&image_type=generate'.repeat(n)
  const probes = [
    // The review's reproducer: 2,270 encoded quotes as the alt, 350 images.
    ['many images + long alt', (path) => `${path}${ALT}${'%22'.repeat(2270)}${images(350)}`],
    // The review's image-count reproducer: 1,000+ images, no alt.
    ['many images alone', (path) => fill(path, '&image_size=x', '')],
    // Ten images (the cap) and the rest of the URL as raw quotes in the alt.
    ['10 images + raw-quote alt', (path) => fill(`${path}${images(10)}${ALT}`, '"', '')],
    ['10 images + raw-< alt', (path) => fill(`${path}${images(10)}${ALT}`, '<', '')],
  ]
  const targets = [
    '/case/late-tags?prefix_kb=512&in=head',
    '/case/late-tags?prefix_kb=512&in=body',
    '/case/client-js?',
    '/case/error-status?status=500',
    '/case/charset?declared=header',
    '/case/missing-tags?serve=html',
    '/case/relative-image?relative=path',
  ]
  const outcomes = {}
  for (const [probe, build] of probes) {
    for (const target of targets) {
      const path = build(target)
      const name = `size: ${target.split('?')[0].slice(6)} ${target.split('?')[1] || ''} with ${probe} (${path.length} B URL)`
      const res = await rawPath(path)
      const again = await rawPath(path)
      const length = Number(res.headers['content-length'])
      const ok = path.length <= URL_LIMIT && res.body.length <= MAX_BYTES && length === res.body.length && res.headers['content-encoding'] === 'identity' &&
        (res.status === 414 ? /^text\/plain/.test(res.headers['content-type'] ?? '') && /1 MiB|32 KiB/.test(res.body.toString()) : res.status < 400 || target.includes('error-status'))
      check(name, ok && again.status === res.status && again.body.equals(res.body), `${res.status}, ${res.body.length.toLocaleString('en-US')} bytes, same on a second fetch: ${again.body.equals(res.body)}`)
      outcomes[res.status] = (outcomes[res.status] ?? 0) + 1
    }
  }
  console.log(`size probes by status: ${show(outcomes)}`)

  // The cap is in the shared tag builder: 10 og:image tags at most, on /case/* and on /.
  const many = fill('/case/error-status?status=404', '&image_size=x', '')
  const res = await rawPath(many)
  const count = (res.body.toString().match(/<meta property="og:image" /g) ?? []).length
  check('image cap: a case page serves at most 10 og:image tags', count === 10, `${count} og:image tags`)
  const normal = await rawPath(fill('/?', '&image_size=x', ''))
  const normalCount = (normal.body.toString().match(/<meta property="og:image" /g) ?? []).length
  check('image cap: the normal page serves at most 10 og:image tags', normal.status === 200 && normalCount === 10, `${normal.status}, ${normalCount} og:image tags, ${normal.body.length.toLocaleString('en-US')} bytes`)

  // Next groups repeated query keys before the route sees them, and the form
  // panel groups them the same way, so interleaved and grouped image arrays
  // serve the same bytes and the same Location.
  const one = (n) => `&image=&image_type=generate&image_delay=0&image_size=${n}&image_width=&image_height=`
  const interleaved = `/case/charset?title=Order${one('small')}${one('large')}`
  const grouped = '/case/charset?title=Order&image=&image=&image_type=generate&image_type=generate&image_delay=0&image_delay=0&image_size=small&image_size=large&image_width=&image_width=&image_height=&image_height='
  const [pi, pg] = [await rawPath(interleaved), await rawPath(grouped)]
  const [ri, rg] = [await rawPath(`${interleaved}&redirects=1`), await rawPath(`${grouped}&redirects=1`)]
  check('query order: interleaved and grouped image arrays serve the same bytes and Location',
    pi.status === 200 && pi.body.equals(pg.body) && ri.status === 301 && ri.headers.location === rg.headers.location && /image=&image=&image_type=generate&image_type=generate/.test(ri.headers.location ?? ''),
    `${pi.body.length} vs ${pg.body.length} bytes; ${ri.headers.location?.slice(0, 60)}…`)

  // The 414 is the same response the form's Served Response panel prints.
  // With redirects it comes at the first hop, not after following them.
  const over = await rawPath(fill(`/case/late-tags?prefix_kb=512${images(10)}${ALT}`, '"', ''))
  check('oversize tags: 414 with no tags and no padding', over.status === 414 && /32 KiB/.test(over.body.toString()) && !/og:|<script/.test(over.body.toString()), `${over.status} ${over.body.toString().trim()}`)
  const overHop = await rawPath(fill(`/case/late-tags?redirects=3&prefix_kb=512${images(10)}${ALT}`, '"', ''))
  check('oversize tags with redirects: 414 at the first hop, no Location', overHop.status === 414 && !overHop.headers.location && /32 KiB/.test(overHop.body.toString()), `${overHop.status} ${overHop.headers.location ?? ''}`)
}

// ---- The rewrite: /case/<slug> is served by /api/case/<slug> -------------

{
  // The path picks the case; a "slug" query parameter cannot override it.
  const viaQuery = await raw('/case/nope?slug=late-tags')
  check('?slug= cannot pick a case for an unknown path slug', viaQuery.status === 400, `${viaQuery.status}`)
  const plain = await raw('/case/late-tags?prefix_kb=16')
  const overridden = await raw('/case/late-tags?prefix_kb=16&slug=normal')
  check('?slug= cannot change the case the path names', overridden.status === 200 && overridden.body.equals(plain.body), `${overridden.status}, ${overridden.body.length} vs ${plain.body.length} bytes`)
  // The handler's own path serves the same allow-list, and its hops still point at /case/.
  const alias = await raw('/api/case/charset?redirects=2')
  check('/api/case/<slug> redirects to /case/ paths only', alias.status === 301 && /^\/case\/charset\?/.test(alias.headers.location ?? ''), `${alias.status} ${alias.headers.location}`)
  const aliasBad = await raw('/api/case/nope')
  check('/api/case/<slug> refuses unknown slugs', aliasBad.status === 400, `${aliasBad.status}`)
  const nested = await raw('/case/late-tags/x')
  check('a nested path under /case/ is not a case', nested.status === 404, `${nested.status}`)
  const marker = await raw('/case/relative-image.png')
  check('the static marker image wins over the rewrite', marker.status === 200 && marker.headers['content-type'] === 'image/png', `${marker.status} ${marker.headers['content-type']}`)
  const head = await new Promise((resolve, reject) => {
    const url = new URL(base + '/case/late-tags?prefix_kb=16')
    const req = (url.protocol === 'https:' ? https : http).request(url, { method: 'HEAD', headers: caseHeaders('/case/') }, (res) => { res.resume(); res.on('end', () => resolve(res)) })
    req.on('error', reject)
    req.end()
  })
  check('HEAD answers 200 with the GET body length', head.statusCode === 200 && Number(head.headers['content-length']) === plain.body.length, `${head.statusCode} ${head.headers['content-length']}`)
}

console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`)
process.exit(failures === 0 ? 0 : 1)
