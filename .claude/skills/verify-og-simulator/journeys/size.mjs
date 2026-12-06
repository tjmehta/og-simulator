#!/usr/bin/env node
// Size journey (TJS-7130): GET / stays at most 1 MiB, or answers a 414, for
// any test URL up to 14 KB.
//
//   node .claude/skills/verify-og-simulator/journeys/size.mjs http://127.0.0.1:3460
//
// / repeats every tag in <head>, in the RSC payload and in the tag panel, and
// echoes each form value in the form, the test URL and (for a case with
// redirects) every hop's Location. A test URL whose tags exceed 32 KiB of
// HTML gets a 414 (proxy.ts), and the form loads at most 20 meta tag rows.
// This journey looks for the largest page those limits still allow:
//
//   1. For each field that repeats or echoes (title, description, og:title,
//      og:description, twitter:title, site_name, a custom tag name,
//      og:image:alt on 10 images, 10 external image URLs, 10 generated-image
//      widths) and each character
//      that escapes worst (raw " and <, \, %FF, U+2028), it binary-searches the
//      longest value that still gets 200, and checks one more character gets
//      the same 414 twice.
//   2. It spends the rest of the 14,336-byte URL on meta tag rows the page
//      echoes but does not serve (og:x), up to the 20-row limit.
//   3. It requests that URL in every view: plain /, /?delay, and the editor
//      for every test case with 5 redirects. Each is measured byte for byte
//      as Chrome, as Chrome with Accept-Encoding, as Slackbot (tags in <head>)
//      and as an RSC request.
//
// Paths go out exactly as written, so raw " and < reach the server unencoded.
// Against a protected preview set VERCEL_PROTECTION_BYPASS; it is sent only to
// the base URL and never printed. Exits 0 only on ALL PASS.
import http from 'node:http'
import https from 'node:https'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node size.mjs <base-url>')
  process.exit(2)
}

const MAX_BYTES = 1024 * 1024
const URL_LIMIT = 14 * 1024 // Vercel rejects longer URLs (URL_TOO_LONG).
const MAX_META_TAGS = 20
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const SLACKBOT = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS || ''

/** GET a path byte for byte; with statusOnly, close once the status arrives. */
function get(path, headers = {}, { statusOnly = false } = {}) {
  const url = new URL(base)
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.get(
      { hostname: url.hostname, port: url.port, path, agent: false, maxHeaderSize: 1 << 20, headers: { 'user-agent': CHROME, ...headers, ...(BYPASS && { 'x-vercel-protection-bypass': BYPASS }) } },
      (res) => {
        if (statusOnly) {
          resolve({ status: res.statusCode, headers: res.headers })
          res.destroy()
          return
        }
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
      },
    )
    req.on('error', reject)
    req.setTimeout(60000, () => req.destroy(new Error('timeout')))
  })
}

let failures = 0
function check(name, ok, detail) {
  failures += ok ? 0 : 1
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
}
const kb = (bytes) => `${(bytes / 1024).toFixed(0)} KiB`

const IMAGE = '&image=&image_type=generate&image_delay=0&image_size=medium&image_width=&image_height='
const row = (name, value) => `&meta_tag_name=${name}&meta_tag_value=${value}`
const split = (text, parts) => Array.from({ length: parts }, (_, i) => text.slice(Math.floor((i * text.length) / parts), Math.floor(((i + 1) * text.length) / parts)))

// Each steep field: how many meta tag rows it uses, and its query for a value.
const STEEP = {
  title: [0, (v) => `&title=${v}`],
  description: [0, (v) => `&description=${v}`],
  'og:title': [1, (v) => row('og:title', v)],
  'og:description': [1, (v) => row('og:description', v)],
  'twitter:title': [1, (v) => row('twitter:title', v)],
  site_name: [1, (v) => `&site_name=${v}`],
  'custom name': [1, (v) => row(v, 'x')],
  'og:image:alt x10': [1, (v) => IMAGE.repeat(10) + row('og:image:alt', v)],
  'external image URL x10': [0, (v) => split(v, 10).map((part) => `&image=${part}&image_type=external&image_delay=0&image_size=&image_width=&image_height=`).join('')],
  'generated width x10': [0, (v) => split(v, 10).map((part) => `&image=&image_type=generate&image_delay=0&image_size=&image_width=${part}&image_height=`).join('')],
}
const CHARS = ['"', '<', '\\', '%FF', '%E2%80%A8']

// The rest of the URL as rows the form loads but the page does not serve.
function filler(prefix, rowsUsed) {
  const rows = MAX_META_TAGS - rowsUsed
  const empty = row('og:x', '')
  const room = PATH_LIMIT - prefix.length - rows * empty.length
  if (rows <= 0 || room <= 0) return ''
  return split('"'.repeat(room), rows).map((value) => row('og:x', value)).join('')
}

const VIEWS = ['/?', '/?delay=0.5', ...['normal', 'relative-image', 'missing-tags', 'late-tags', 'charset', 'client-js', 'error-status'].map((slug) => `/?case=${slug}&redirects=5`)]
const VARIANTS = {
  chrome: {},
  'chrome+gzip': { 'accept-encoding': 'gzip, deflate, br' },
  slackbot: { 'user-agent': SLACKBOT },
  // Next answers RSC: 1 without _rsc with a 307 to the same URL plus _rsc.
  rsc: { rsc: '1' },
}
const RSC_SUFFIX = '&_rsc'
// Every path leaves room for RSC_SUFFIX, so the RSC request is within the limit too.
const PATH_LIMIT = URL_LIMIT - RSC_SUFFIX.length

// 1. The longest value of each steep field that still gets 200.
const worst = []
for (const [field, [rowsUsed, build]] of Object.entries(STEEP)) {
  for (const char of CHARS) {
    const path = (n) => `/?${build(char.repeat(n)).slice(1)}`
    let low = 0
    let high = Math.floor((PATH_LIMIT - path(0).length) / char.length)
    if ((await get(path(high), {}, { statusOnly: true })).status === 200) low = high
    while (high - low > 1) {
      const mid = (low + high) >> 1
      const { status } = await get(path(mid), {}, { statusOnly: true })
      if (status === 200) low = mid
      else if (status === 414) high = mid
      else throw new Error(`${field} ${char} x${mid}: HTTP ${status}`)
    }
    if (low < high) {
      const [a, b] = [await get(path(high)), await get(path(high))]
      check(`${field} ${char}: one character over the limit gets the same 414 twice`,
        a.status === 414 && b.status === 414 && a.body.equals(b.body) && /^text\/plain/.test(a.headers['content-type'] ?? '') && /32,768 bytes \(32 KiB\)/.test(a.body.toString()) && a.body.length < 1024,
        `${a.status}, ${a.body.length} bytes at ${high} characters`)
    }
    worst.push({ field, char, n: low, rowsUsed, build })
  }
}

// 2-3. Each at its limit, plus the echo-only rows, in every view and variant.
let largest = { bytes: 0 }
for (const { field, char, n, rowsUsed, build } of worst) {
  for (const view of VIEWS) {
    const steep = (count) => view + build(char.repeat(count)).replace(/^&/, view.endsWith('?') ? '' : '&')
    // A longer view prefix leaves less room, so the value may be shorter.
    const fit = Math.min(n, n - Math.ceil(Math.max(0, steep(n).length - PATH_LIMIT) / char.length))
    const prefix = steep(fit)
    const page = prefix + filler(prefix, rowsUsed)
    for (const [variant, headers] of Object.entries(VARIANTS)) {
      const path = variant === 'rsc' ? page + RSC_SUFFIX : page
      const res = await get(path, headers)
      const ok = path.length <= URL_LIMIT && (res.status === 200 || res.status === 414) && res.body.length <= MAX_BYTES
      if (res.body.length > largest.bytes) largest = { bytes: res.body.length, name: `${field} ${char} x${fit} ${view} ${variant}` }
      if (!ok) check(`${field} ${char} x${fit} ${view} ${variant} (${path.length} B URL)`, false, `${res.status}, ${res.body.length.toLocaleString('en-US')} bytes${res.headers.location ? `, Location ${res.headers.location.slice(0, 80)}…` : ''}`)
    }
  }
}
console.log(`largest response: ${largest.bytes.toLocaleString('en-US')} bytes (${((100 * largest.bytes) / MAX_BYTES).toFixed(0)}% of 1 MiB), ${largest.name}`)
check(`every steep field at its limit, in ${VIEWS.length} views x ${Object.keys(VARIANTS).length} request variants, is at most 1 MiB`, largest.bytes <= MAX_BYTES, kb(largest.bytes))

// The row limit: 25 distinct tags with short values serve the first 20.
{
  const path = '/?title=Rows' + Array.from({ length: 25 }, (_, i) => row(`m${i}`, 'v')).join('')
  const res = await get(path, { 'user-agent': SLACKBOT })
  const html = res.body.toString()
  const head = html.slice(0, html.indexOf('</head>'))
  check('row limit: 25 meta tag pairs serve the first 20 in <head>', res.status === 200 && head.includes('<meta name="m19" content="v"/>') && !head.includes('name="m20"'), `${res.status}`)
}
// The row limit counts before duplicates merge: 400 short rows render 20.
{
  const short = row('a"', '"')
  const path = '/?' + short.slice(1) + short.repeat(Math.floor((URL_LIMIT - 2 - short.length) / short.length))
  const res = await get(path)
  check('row limit: a URL of 14 KB of repeated short rows stays small', res.status === 200 && res.body.length <= 256 * 1024, `${res.status}, ${kb(res.body.length)} for a ${path.length} B URL`)
}
// The bare page is unchanged by the limits.
{
  const res = await get('/')
  check('bare / is 200', res.status === 200, kb(res.body.length))
}

console.log(failures ? `${failures} FAILED` : 'ALL PASS')
process.exit(failures ? 1 : 0)
