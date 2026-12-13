#!/usr/bin/env node
// Docs journey (TJS-6963): /docs against a running build.
//
//   node .claude/skills/verify-og-simulator/journeys/docs.mjs http://127.0.0.1:3460
//
// 1. Crawlers: 7 crawler user agents and Chrome get /docs with 200, <title> and
//    the /docs canonical in <head>, one <h1>, TechArticle JSON-LD and every
//    sentence and table cell of lib/docs-content.ts in the server HTML (scripts
//    stripped, so the RSC payload cannot satisfy it).
// 2. Search files: the sitemap lists /docs, llms.txt links it, / links to it.
// 3. Examples: every link the page marks data-example is fetched with its
//    production origin swapped for <base-url>, and asserted against the
//    expectation below for that exact path. A link with no expectation, or an
//    expectation with no link, fails. Requests are raw: no redirects followed,
//    no decompression, and a 404 is a result, not an error.
//
// Never point this at production. For a protected Vercel preview set
// $VERCEL_PROTECTION_BYPASS; it is sent only to <base-url> and never printed.
import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node docs.mjs <base-url>')
  process.exit(2)
}
const PROD = 'https://og-simulator.vercel.app'
if (new URL(base).host === new URL(PROD).host) {
  console.error('refusing to run against production')
  process.exit(2)
}

const BOT = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'
const GENERIC = 'curl/8.5.0'
// The crawler matrix's user agents (crawlers.py, TJS-5714).
const CRAWLERS = {
  GPTBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
  'OAI-SearchBot': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
  'ChatGPT-User': 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
  PerplexityBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
  ClaudeBot: 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
  'Google-Extended': 'Mozilla/5.0 (compatible; Google-Extended)',
  Googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  Chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
}
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS || ''

let failures = 0
function check(name, ok, detail = '') {
  if (!ok) failures++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` | ${detail}` : ''}`)
}

/** One raw request. ttfb is seconds until the status line and headers arrived. */
function raw(path, ua = BOT) {
  const url = new URL(base + path)
  const client = url.protocol === 'https:' ? https : http
  // Case pages are asked for with Accept-Encoding, as browsers ask, to prove
  // they still arrive uncompressed (C13/C14). Other pages are read as text.
  const encoding = path.startsWith('/case/') ? { 'accept-encoding': 'gzip, deflate, br' } : {}
  const headers = { 'user-agent': ua, ...encoding, ...(BYPASS && { 'x-vercel-protection-bypass': BYPASS }) }
  const start = performance.now()
  return new Promise((resolve, reject) => {
    const req = client.get(url, { headers }, (res) => {
      const ttfb = (performance.now() - start) / 1000
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks), ttfb }))
    })
    req.on('error', reject)
    req.setTimeout(30000, () => req.destroy(new Error('timeout')))
  })
}

const unescape = (s) =>
  s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** <title> and meta tags in document order, as [key, content]. */
function tagsIn(html) {
  const tags = []
  for (const m of html.matchAll(/<title>([^<]*)<\/title>|<meta (name|property)="([^"]+)" content="([^"]*)"\s*\/?>/g)) {
    tags.push(m[1] !== undefined ? ['title', unescape(m[1])] : [m[3], unescape(m[4])])
  }
  return tags
}
const headOf = (html) => html.slice(0, Math.max(0, html.indexOf('</head>')))
const one = (tags, key) => tags.filter(([k]) => k === key).map(([, v]) => v)
const gzipped = (res) => (res.headers['content-encoding'] || 'identity') !== 'identity'

function pngSize(buf) {
  if (buf.length < 24 || buf.toString('latin1', 1, 4) !== 'PNG') return null
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)]
}

/** Assert exact values for the given keys in <head>. */
function expectTags(name, tags, want) {
  for (const [key, value] of Object.entries(want)) {
    const got = one(tags, key)
    check(`${name} ${key}`, got.length === 1 && got[0] === value, `got ${JSON.stringify(got)} want ${JSON.stringify(value)}`)
  }
}

async function headTags(name, path, want, ua = BOT) {
  const res = await raw(path, ua)
  check(`${name} 200`, res.status === 200, `status ${res.status}`)
  const tags = tagsIn(headOf(res.body.toString('utf8')))
  expectTags(name, tags, want)
  return { res, tags }
}

async function image(name, url, { minSeconds = 0, size }) {
  const path = url.slice(base.length)
  check(`${name} image on this origin`, url.startsWith(base + '/api/'), url)
  const res = await raw(path)
  const dims = pngSize(res.body)
  check(`${name} image 200 image/png`, res.status === 200 && res.headers['content-type'] === 'image/png', `${res.status} ${res.headers['content-type']}`)
  if (size) check(`${name} image is ${size.join('×')}`, dims && dims[0] === size[0] && dims[1] === size[1], `got ${dims}`)
  if (minSeconds) check(`${name} image waits ≥${minSeconds}s`, res.ttfb >= minSeconds, `ttfb ${res.ttfb.toFixed(2)}s`)
}

/** /case/ page basics: status, identity encoding, exact Content-Length. */
async function casePage(name, path, status = 200) {
  const res = await raw(path)
  check(`${name} status ${status}`, res.status === status, `status ${res.status}`)
  check(
    `${name} identity and exact Content-Length`,
    !gzipped(res) && Number(res.headers['content-length']) === res.body.length,
    `encoding ${res.headers['content-encoding']} length ${res.headers['content-length']} body ${res.body.length}`,
  )
  return res
}

async function lateTags(name, path, kib, title) {
  const res = await casePage(name, path)
  const html = res.body.toString('latin1')
  const start = html.indexOf('<script>/*')
  const end = html.indexOf('*/</script>') + '*/</script>'.length
  check(`${name} padding is ${kib * 1024} bytes`, start > 0 && end - start === kib * 1024, `padding ${end - start}`)
  const at = html.indexOf(`property="og:title" content="${title}"`)
  check(`${name} og:title after the padding`, at > end, `og:title at ${at}, padding ends ${end}`)
}

async function clientJs(name, path, title) {
  const res = await casePage(name, path)
  const html = res.body.toString('utf8')
  check(`${name} no <title> or <meta> in the HTML`, !html.includes('<title') && !html.includes('<meta'))
  check(`${name} script adds the tags`, /<script>[^]*"content":"JS only"[^]*<\/script>/.test(html) && html.includes(`"content":"${title}"`))
}

const img = (q) => `${base}/api/generate-image?${q}`

// One entry per example path on the page, with what the page says it returns.
const EXPECT = {
  // Page tags
  '/?title=Launch+day': (n, p) => headTags(n, p, { title: 'Launch day', 'og:title': 'Launch day', 'twitter:title': 'Launch day' }),
  '/?title=Launch+day&description=Ships+Friday': (n, p) =>
    headTags(n, p, { description: 'Ships Friday', 'og:description': 'Ships Friday', 'twitter:description': 'Ships Friday' }),
  '/?title=Launch+day&site_name=Example+Blog': (n, p) => headTags(n, p, { 'og:site_name': 'Example Blog' }),
  '/?title=Launch+day&url=https://example.com/launch': (n, p) => headTags(n, p, { 'og:url': 'https://example.com/launch' }),
  // D2/D4: a bot waits and gets the tags in <head>; a generic client gets the
  // page at once and the tags in <body> once the delay ends.
  '/?title=Slow+page&delay=2': async (n, p) => {
    const { res } = await headTags(`${n} [bot]`, p, { 'og:title': 'Slow page' }, BOT)
    check(`${n} [bot] waits ≥2s`, res.ttfb >= 2, `ttfb ${res.ttfb.toFixed(2)}s`)
    const g = await raw(p, GENERIC)
    const html = g.body.toString('utf8')
    const head = headOf(html)
    check(`${n} [generic] 200 at once`, g.status === 200 && g.ttfb < 1.5, `status ${g.status} ttfb ${g.ttfb.toFixed(2)}s`)
    check(`${n} [generic] og:title not in <head>`, head.length > 0 && !head.includes('property="og:title"'))
    check(`${n} [generic] og:title in <body>`, html.indexOf('property="og:title" content="Slow page"') > html.indexOf('</head>'))
  },
  // Images
  '/?title=Generated&image_type=generate': async (n, p) => {
    const { tags } = await headTags(n, p, {
      'og:image': img('delay=0'),
      'og:image:type': 'image/png',
      'og:image:width': '1200',
      'og:image:height': '630',
      'twitter:image': img('delay=0'),
    })
    await image(n, one(tags, 'og:image')[0] || '', { size: [1200, 630] })
  },
  // The proxied example.com image does not exist; assert the tags only.
  '/?title=My+image&image=https://example.com/cover.png&image_type=external': async (n, p) => {
    const proxy = `${base}/api/image-proxy?url=https%3A%2F%2Fexample.com%2Fcover.png&delay=0`
    const { tags } = await headTags(n, p, { 'og:image': proxy, 'twitter:image': proxy })
    check(`${n} no og:image:width`, one(tags, 'og:image:width').length === 0)
  },
  '/?title=Slow+image&image_type=generate&image_delay=3': async (n, p) => {
    const { tags } = await headTags(n, p, { 'og:image': img('delay=3') })
    await image(n, one(tags, 'og:image')[0] || '', { minSeconds: 3, size: [1200, 630] })
  },
  '/?title=Large&image_type=generate&image_size=large': async (n, p) => {
    const { tags } = await headTags(n, p, { 'og:image': img('delay=0&size=large'), 'og:image:width': '1920', 'og:image:height': '1080' })
    await image(n, one(tags, 'og:image')[0] || '', { size: [1920, 1080] })
  },
  '/?title=Square&image_type=generate&image_size=custom&image_width=800&image_height=800': async (n, p) => {
    const { tags } = await headTags(n, p, { 'og:image': img('delay=0&width=800&height=800'), 'og:image:width': '800', 'og:image:height': '800' })
    await image(n, one(tags, 'og:image')[0] || '', { size: [800, 800] })
  },
  // Custom meta tags
  '/?title=Article&meta_tag_name=og:type&meta_tag_value=article': (n, p) => headTags(n, p, { 'og:type': 'article' }),
  // Failure-mode test pages
  '/case/relative-image?title=Relative&relative=path': async (n, p) => {
    const res = await casePage(n, p)
    expectTags(n, tagsIn(headOf(res.body.toString('utf8'))), { 'og:image': 'relative-image.png', 'og:title': 'Relative' })
  },
  '/case/missing-tags?title=Bare&serve=og-title': async (n, p) => {
    const res = await casePage(n, p)
    const tags = tagsIn(res.body.toString('utf8'))
    check(`${n} only og:title`, tags.length === 1 && tags[0][0] === 'og:title' && tags[0][1] === 'Bare', JSON.stringify(tags))
  },
  '/case/late-tags?title=Late+tags&prefix_kb=64': (n, p) => lateTags(n, p, 64, 'Late tags'),
  '/case/charset?title=Encoding&declared=meta': async (n, p) => {
    const res = await casePage(n, p)
    check(`${n} Content-Type names no charset`, res.headers['content-type'] === 'text/html', res.headers['content-type'])
    const html = new TextDecoder('windows-1252').decode(res.body)
    check(`${n} <meta charset="windows-1252">`, html.includes('<meta charset="windows-1252">'))
    expectTags(n, tagsIn(headOf(html)), { 'og:title': 'Encoding · Café – “naïve” 5 €' })
  },
  '/case/client-js?title=JS+only': (n, p) => clientJs(n, p, 'JS only'),
  '/case/error-status?title=Gone&status=404': async (n, p) => {
    const res = await casePage(n, p, 404)
    expectTags(n, tagsIn(headOf(res.body.toString('utf8'))), { 'og:title': 'Gone' })
  },
  '/case/normal?title=Hello&redirects=3&redirect_status=302': async (n, p) => {
    let path = p
    for (let hop = 1; hop <= 3; hop++) {
      const res = await raw(path)
      const location = res.headers.location || ''
      check(`${n} hop ${hop} is a 302 to a path`, res.status === 302 && location.startsWith('/') && !location.startsWith('//'), `${res.status} ${location}`)
      path = location
    }
    check(`${n} lands on the main test page`, path.startsWith('/?') && path.includes('title=Hello'), path)
    await headTags(`${n} landing`, path, { 'og:title': 'Hello' })
  },
  // Recipes
  '/?title=Slow+image&image_type=generate&image_size=medium&image_delay=5': async (n, p) => {
    const { res, tags } = await headTags(n, p, { 'og:image': img('delay=5&size=medium'), 'og:image:width': '1200', 'og:image:height': '630' })
    check(`${n} page answers at once`, res.ttfb < 2, `ttfb ${res.ttfb.toFixed(2)}s`)
    await image(n, one(tags, 'og:image')[0] || '', { minSeconds: 5, size: [1200, 630] })
  },
  '/?title=Launch+day&v=2': async (n, p) => {
    const a = tagsIn(headOf((await raw(p)).body.toString('utf8')))
    const b = tagsIn(headOf((await raw('/?title=Launch+day')).body.toString('utf8')))
    check(`${n} tags equal /?title=Launch+day`, a.length > 0 && JSON.stringify(a) === JSON.stringify(b), `${a.length} vs ${b.length} tags`)
  },
  '/?title=Card+test&meta_tag_name=twitter:card&meta_tag_value=summary&image_type=generate&image_size=small': (n, p) =>
    headTags(n, p, { 'twitter:card': 'summary', 'og:image:width': '600', 'og:image:height': '315' }),
}
// X4 and X5 repeat C5 and C3; both appear on the page once per section.
const REPEATS = { '/case/client-js?title=JS+only': 2, '/case/late-tags?title=Late+tags&prefix_kb=64': 2 }

// Every sentence and table cell in lib/docs-content.ts, as the page prints it.
function contentStrings() {
  const source = readFileSync(new URL('../../../../lib/docs-content.ts', import.meta.url), 'utf8')
  const strings = []
  const field = /\b(text|param|type|default|values|does|slug|params|serves|fetcher|title|label): (['"`])((?:\\.|(?!\2).)*)\2/g
  for (const m of source.matchAll(field)) {
    const value = m[3]
      .replace(/\$\{SITE_URL\}/g, `${PROD}/`)
      .replace(/\\(.)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
    strings.push(value)
  }
  for (const name of ['DOCS_TITLE', 'DOCS_DESCRIPTION', 'DOCS_H1']) {
    const m = source.match(new RegExp(`export const ${name} =\\s*(['"])((?:\\\\.|(?!\\1).)*)\\1`))
    if (m) strings.push(m[2].replace(/\\(.)/g, '$1'))
  }
  return strings
}

function visibleText(html) {
  const body = html.slice(html.indexOf('<body'))
  return unescape(body.replace(/<script[^>]*>[^]*?<\/script>/g, ' ').replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
}

async function main() {
  // 1. Crawlers
  const strings = contentStrings()
  check('content strings found in lib/docs-content.ts', strings.length > 150, `${strings.length}`)
  let docsHtml = ''
  for (const [name, ua] of Object.entries(CRAWLERS)) {
    const res = await raw('/docs', ua)
    const html = res.body.toString('utf8')
    if (name === 'GPTBot') docsHtml = html
    const head = headOf(html)
    const text = visibleText(html)
    const h1s = [...html.matchAll(/<h1[^>]*>([^]*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim())
    const ld = [...html.matchAll(/<script type="application\/ld\+json">([^]*?)<\/script>/g)].map((m) => JSON.parse(m[1]))
    const missing = strings.filter((s) => !text.includes(s.replace(/\s+/g, ' ')) && !head.includes(s))
    const good =
      res.status === 200 &&
      head.includes('<title>OG Simulator docs: test-URL parameters') &&
      (head.match(/<link rel="canonical"[^>]*>/g) || []).join() === `<link rel="canonical" href="${PROD}/docs"/>` &&
      h1s.length === 1 &&
      h1s[0] === 'OG Simulator docs' &&
      ld.some((d) => d['@type'] === 'TechArticle' && d.url === `${PROD}/docs`) &&
      missing.length === 0
    check(`crawler ${name} /docs`, good, `status ${res.status} h1=${JSON.stringify(h1s)} ld=${ld.map((d) => d['@type'])} missing=${JSON.stringify(missing.slice(0, 3))}`)
  }
  for (const href of [
    'https://api.slack.com/robots',
    'https://developers.facebook.com/docs/sharing/webmasters/images',
    'https://developers.facebook.com/documentation/sharing/webmasters/web-crawlers',
    'https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages',
    'https://ogp.me/',
  ]) {
    check(`source link ${href} is an <a href>`, docsHtml.includes(`<a href="${href}">`))
  }

  // 2. Search files
  const sitemap = (await raw('/sitemap.xml')).body.toString('utf8')
  check('sitemap lists /docs', sitemap.includes(`<loc>${PROD}/docs</loc>`) && sitemap.includes(`<loc>${PROD}/</loc>`))
  const llms = (await raw('/llms.txt')).body.toString('utf8')
  check('llms.txt links /docs', llms.includes(`](${PROD}/docs)`))
  const home = (await raw('/', CRAWLERS.GPTBot)).body.toString('utf8')
  check('home page links /docs', home.includes('href="/docs"'))
  check('home canonical is still /', home.includes(`<link rel="canonical" href="${PROD}/"/>`))

  // 3. Examples
  const links = [...docsHtml.matchAll(/<a href="([^"]+)" data-example="([^"]+)"/g)].map((m) => ({ href: unescape(m[1]), id: m[2] }))
  check('every data-example link parsed', links.length === (docsHtml.match(/data-example=/g) || []).length && links.length > 0, `${links.length} links`)
  const counts = {}
  for (const { href } of links) counts[href] = (counts[href] || 0) + 1
  for (const path of Object.keys(EXPECT)) {
    const want = REPEATS[path] || 1
    check(`page has ${want} link(s) to ${path}`, counts[PROD + path] === want, `found ${counts[PROD + path] || 0}`)
  }
  for (const { href, id } of links) {
    if (!href.startsWith(PROD + '/')) {
      check(`${id} uses the production origin`, false, href)
      continue
    }
    const path = href.slice(PROD.length)
    if (!EXPECT[path]) {
      check(`${id} has an expectation`, false, path)
      continue
    }
    await EXPECT[path](`${id} ${path}`, path)
  }

  // D6: /case/ holds the whole response for every user agent.
  const held = await raw('/case/error-status?title=Gone&status=404&delay=2', GENERIC)
  check('D6 /case/ delay holds a generic client too', held.status === 404 && held.ttfb >= 2, `status ${held.status} ttfb ${held.ttfb.toFixed(2)}s`)

  // P22: image URL without image_type=external is ignored; serves no image only
  // when no other valid image_type and none of image_size/width/height is set.
  {
    const bare = await raw('/?title=t&image=https://example.com/a.png')
    const bareTags = tagsIn(headOf(bare.body.toString('utf8')))
    check('P22 bare image URL serves no og:image', bare.status === 200 && one(bareTags, 'og:image').length === 0, JSON.stringify(one(bareTags, 'og:image')))
    const withDelay = await raw('/?title=t&image=https://example.com/a.png&image_delay=2')
    const delayTags = tagsIn(headOf(withDelay.body.toString('utf8')))
    check('P22 image URL + image_delay serves no og:image', withDelay.status === 200 && one(delayTags, 'og:image').length === 0, JSON.stringify(one(delayTags, 'og:image')))
    await headTags('P22 image URL + image_type=generate', '/?title=t&image=https://example.com/a.png&image_type=generate', {
      'og:image': img('delay=0'),
      'twitter:image': img('delay=0'),
    })
    await headTags('P22 image URL + image_size=small', '/?title=t&image=https://example.com/a.png&image_size=small', {
      'og:image': img('delay=0&size=small'),
      'og:image:width': '600',
      'og:image:height': '315',
    })
    await headTags('P22 image URL + image_type=broken-404', '/?title=t&image=https://example.com/a.png&image_type=broken-404', {
      'og:image': `${base}/api/broken-image?as=404&delay=0`,
    })
  }

  console.log(failures ? `SOME FAIL (${failures})` : 'ALL PASS')
  process.exit(failures ? 1 : 0)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
