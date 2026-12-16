#!/usr/bin/env node
// Tags journey: for each test URL below, the tag panel ("HTML OG Tags
// Preview") must print exactly the <title> and <meta> tags the URL serves in
// <head>, in the same order, and the page must log no console errors.
//
//   node .claude/skills/verify-og-simulator/journeys/tags.mjs http://localhost:3000
//
// It fetches each URL with Slackbot's user agent (in Next's htmlLimitedBots,
// so tags land in <head>), renders the same URL in headless Chrome, and diffs
// the two tag lists. playwright-core is installed outside the repo, in
// $OG_VERIFY_TOOLS (default: $TMPDIR/og-verify-tools). Chrome comes from
// $CHROME_PATH (default /usr/bin/google-chrome). For a protected Vercel
// preview, set $VERCEL_PROTECTION_BYPASS to the project's automation bypass
// secret; it is sent only to the base URL and never printed.
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const base = (process.argv[2] || '').replace(/\/$/, '')
if (!/^https?:\/\//.test(base)) {
  console.error('usage: node tags.mjs <base-url>')
  process.exit(2)
}

const PLAYWRIGHT = 'playwright-core@1.56.1'
const toolsDir = process.env.OG_VERIFY_TOOLS || join(tmpdir(), 'og-verify-tools')
if (!existsSync(join(toolsDir, 'node_modules', 'playwright-core'))) {
  mkdirSync(toolsDir, { recursive: true })
  execFileSync('npm', ['install', '--prefix', toolsDir, '--no-audit', '--no-fund', '--no-save', PLAYWRIGHT], { stdio: 'inherit' })
}
const { chromium } = createRequire(join(toolsDir, 'package.json'))('playwright-core')

const SLACKBOT = 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)'
const BYPASS = process.env.VERCEL_PROTECTION_BYPASS || ''
// Tags the layout and Next add to every page, whatever the test URL says.
const SITE_TAGS = new Set(['charset', 'viewport', 'next-size-adjust', 'google-site-verification'])

// [name, query string, check the console?, lines the served <head> must
// have]. External-image rows check tags only: whether a third-party image
// loads depends on the network and on the proxy's rules, not on the tag
// builder. After the rows, a form-driven step and a seeded fuzz pass check the
// same properties for form edits and for random test URLs.
const PICSUM = 'https%3A%2F%2Fpicsum.photos%2F800%2F400'
const SMALL = ['property og:image:width = 600', 'property og:image:height = 315']
const pairs = (count) => Array.from({ length: count }, (_, i) => `&meta_tag_name=m${i}&meta_tag_value=v`).join('')
const SETS = [
  ['generated-small', 'title=Small+card&description=Generated+600x315&image=&image_type=generate&image_delay=0&image_size=small&image_width=&image_height=&meta_tag_name=og%3Asite_name&meta_tag_value=Test+Site&site_name=Test+Site', true],
  ['generated-medium-delay', 'title=Medium&description=Generated+1200x630+after+1.5s&delay=0.5&image=&image_type=generate&image_delay=1.5&image_size=medium&image_width=&image_height=', true],
  ['generated-large', 'title=Large&description=Generated+1920x1080&image=&image_type=generate&image_delay=0&image_size=large&image_width=&image_height=', true],
  ['generated-custom', 'title=Custom&description=Generated+800x400&image=&image_type=generate&image_delay=0&image_size=&image_width=800&image_height=400', true],
  ['generated-default', 'title=Default+size&description=Generated+with+no+size&image=&image_type=generate&image_delay=0', true],
  ['external-no-delay', 'title=External&description=Own+image&image=https%3A%2F%2Fpicsum.photos%2F800%2F400&image_type=external&image_delay=0', false],
  ['external-delay', 'title=External+slow&description=Own+image+after+2s&image=https%3A%2F%2Fpicsum.photos%2F800%2F400&image_type=external&image_delay=2', false],
  ['custom-og', 'title=OG+overrides&description=Custom+og+tags&meta_tag_name=og%3Atype&meta_tag_value=article&meta_tag_name=og%3Aurl&meta_tag_value=https%3A%2F%2Fexample.com%2Fpost&meta_tag_name=og%3Alocale&meta_tag_value=en_US&meta_tag_name=og%3Atitle&meta_tag_value=Overridden+%22quoted%22+%26+title&meta_tag_name=og%3Aimage%3Aalt&meta_tag_value=A+purple+gradient&image=&image_type=generate&image_delay=0&image_size=medium&image_width=&image_height=', true],
  ['custom-twitter', 'title=Twitter&description=Custom+twitter+tags&meta_tag_name=twitter%3Acard&meta_tag_value=summary&meta_tag_name=twitter%3Asite&meta_tag_value=%40ogsimulator&meta_tag_name=twitter%3Acreator&meta_tag_value=%40tjmehta&meta_tag_name=twitter%3Atitle&meta_tag_value=Tweet+title', true],
  ['custom-plain', 'title=Plain&description=Plain+name+tags&meta_tag_name=article%3Aauthor&meta_tag_value=Jane+Doe&meta_tag_name=author&meta_tag_value=OG+Simulator&meta_tag_name=og%3Asite_name&meta_tag_value=Plain+Site&site_name=Plain+Site', true],
  ['legacy-site-name', 'title=Hello&description=Slow+image+test&site_name=Example&image=&image_type=generate&image_delay=3&image_size=medium', true],
  ['sparse', 'title=Hello', true],
  ['og-type-invalid', 'title=Bad+type&meta_tag_name=og%3Atype&meta_tag_value=foo', true],
  ['quote-in-name', 'title=Q&meta_tag_name=foo%22bar&meta_tag_value=v', true],
  // Older and hand-written test URLs: the form must load exactly what they serve.
  ['v1-size-no-type', 'title=Z&image_size=medium', true],
  ['v1-image-no-type', 'title=I&image=https%3A%2F%2Fpicsum.photos%2F800%2F400', true],
  ['url-param', 'title=U&url=https%3A%2F%2Fexample.com%2Fpost', true],
  // Sizes the generator does not take exactly get no og:image:width/height.
  // Whether the image itself loads depends on the generator, so tags only.
  ['generated-decimal', 'title=W&image=&image_type=generate&image_delay=0&image_size=&image_width=800.5&image_height=400', false],
  ['generated-out-of-range', 'title=Big&image=&image_type=generate&image_delay=0&image_size=&image_width=5000&image_height=400', false],
  // A generated image after an external one, with the six image arrays lined
  // up as the form now writes them: the second image keeps its own size.
  ['ext-then-small-aligned', `title=E&image=${PICSUM}&image=&image_type=external&image_type=generate&image_delay=0&image_delay=0&image_size=&image_size=small&image_width=&image_width=&image_height=&image_height=`, false, SMALL],
  ['ext-then-custom-aligned', `title=E&image=${PICSUM}&image=&image_type=external&image_type=generate&image_delay=0&image_delay=0&image_size=&image_size=&image_width=&image_width=800&image_height=&image_height=400`, false, ['property og:image:width = 800', 'property og:image:height = 400']],
  // The earlier form wrote these arrays out of line. Such URLs keep serving
  // what they served: here the generated image reads index 0's empty size.
  ['ext-then-small-out-of-line', `title=E&image=${PICSUM}&image_type=external&image_delay=0&image=&image_type=generate&image_delay=0&image_size=small&image_width=&image_height=`, false, ['property og:image:width = 1200', 'property og:image:height = 630']],
  // Names on Object.prototype are ordinary values. The generator draws an
  // unknown size at its 1200x630 default, and the tags say so.
  ['size-constructor', 'title=P&image_size=constructor', true, ['property og:image:width = 1200', 'property og:image:height = 630']],
  ['size-__proto__', 'title=P&image_size=__proto__', true, ['property og:image:width = 1200', 'property og:image:height = 630']],
  ['size-toString', 'title=P&image_size=toString', true, ['property og:image:width = 1200', 'property og:image:height = 630']],
  // Unknown parameters with those names are ignored, not a client crash.
  ['param-__proto__', 'title=P&__proto__=1&toString=1', true],
  // Next cannot render a tag named __proto__, so neither side shows it.
  ['proto-name', 'title=P&meta_tag_name=__proto__&meta_tag_value=v&meta_tag_name=constructor&meta_tag_value=c', true, ['name constructor = c']],
  // At most 20 meta tag rows (TJS-7130): pairs first, then site_name and url
  // when there is room. The form loads the same rows, so the panel and the
  // rewritten address match.
  ['meta-tag-limit', `title=Rows${pairs(21)}&site_name=S&url=https%3A%2F%2Fexample.com%2Fu`, true, ['name m19 = v', 'property og:site_name = OG Simulator']],
  ['meta-tag-limit-room', `title=Rows${pairs(18)}&site_name=S&url=https%3A%2F%2Fexample.com%2Fu`, true, ['name m17 = v', 'property og:site_name = S', 'property og:url = https://example.com/u']],
  // The limit counts rows before a repeated name merges: the 20th row sets d, the 21st does not.
  ['meta-tag-limit-duplicate', `title=Rows&meta_tag_name=d&meta_tag_value=1${pairs(18)}&meta_tag_name=d&meta_tag_value=2&meta_tag_name=d&meta_tag_value=3`, true, ['name d = 2']],
]

const ENTITIES = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" }
const decode = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10)
      return String.fromCodePoint(code)
    }
    return ENTITIES[entity.toLowerCase()] ?? match
  })

// The <title> and <meta> tags in some HTML, as comparable lines.
function tagLines(html) {
  const lines = []
  for (const match of html.matchAll(/<title>([\s\S]*?)<\/title>|<meta\s([^>]*?)\/?>/gi)) {
    if (match[1] !== undefined) {
      lines.push(`title = ${decode(match[1])}`)
      continue
    }
    const attrs = {}
    for (const [, key, value] of match[2].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[key.toLowerCase()] = decode(value)
    const key = attrs.property ?? attrs.name ?? (attrs.charset !== undefined ? 'charset' : undefined)
    if (key === undefined || SITE_TAGS.has(key)) continue
    lines.push(`${attrs.property !== undefined ? 'property' : 'name'} ${key} = ${attrs.content ?? ''}`)
  }
  return lines
}

async function servedHead(url) {
  const headers = { 'user-agent': SLACKBOT, ...(BYPASS && { 'x-vercel-protection-bypass': BYPASS }) }
  const response = await fetch(url, { headers })
  const body = await response.text()
  const end = body.indexOf('</head>')
  return { status: response.status, head: end < 0 ? '' : body.slice(0, end) }
}

function diff(expected, actual) {
  const out = []
  for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
    if (expected[i] !== actual[i]) out.push(`    #${i} served: ${expected[i] ?? '(none)'}\n    #${i} panel:  ${actual[i] ?? '(none)'}`)
  }
  return out
}

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
let failures = 0
if (BYPASS) {
  // Sets the bypass cookie for the base URL only, before any checked page loads.
  // A failed navigation's error names the URL, so print it with the secret removed.
  const page = await context.newPage()
  try {
    await page.goto(`${base}/?x-vercel-protection-bypass=${encodeURIComponent(BYPASS)}&x-vercel-set-bypass-cookie=true`)
  } catch (error) {
    const message = String(error?.message ?? error).split('\n')[0]
    console.error(`bypass visit failed: ${message.split(BYPASS).join('<bypass>').split(encodeURIComponent(BYPASS)).join('<bypass>')}`)
    await browser.close()
    process.exit(1)
  }
  await page.close()
}

async function readPanel(page) {
  const panel = page.locator('xpath=//*[contains(text(),"HTML OG Tags Preview")]/ancestor::*[.//pre][1]//pre')
  return (await panel.count()) === 1 ? panel.innerText() : ''
}

async function openPage(url) {
  const page = await context.newPage()
  const errors = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().split('\n')[0]))
  page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]))
  const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 })
  return { page, errors, status: response?.status() }
}

// Ignored by the fuzz pass, whose random sizes and URLs the generator and
// proxy may reject: a failed image load is not a tag or hydration problem.
const RESOURCE_ERROR = /^Failed to load resource/

// Opens one test URL and checks that the panel equals its served <head>, that
// the address the page rewrites to serves the same tags, and (optionally) the
// console and some required served lines. Returns the problems found.
async function checkUrl(url, { checkConsole, required = [], ignoreErrors } = {}) {
  const served = await servedHead(url)
  const expected = tagLines(served.head)
  const { page, errors, status } = await openPage(url)
  const panelText = await readPanel(page)
  // The page rewrites the address bar to the form's test URL; that URL must
  // serve the same tags as the one we opened.
  const rewritten = await page.evaluate(() => location.href)
  await page.close()
  const actual = tagLines(panelText)
  const rewrittenLines = rewritten === url ? expected : tagLines((await servedHead(rewritten)).head)

  const problems = []
  if (served.status !== 200) problems.push(`  served status ${served.status}`)
  if (status !== 200) problems.push(`  browser status ${status}`)
  if (expected.length === 0) problems.push('  no tags in served <head>')
  if (!panelText) problems.push('  tag panel not found')
  const lines = diff(expected, actual)
  if (lines.length) problems.push(`  panel differs from served <head> on ${lines.length} line(s):`, ...lines)
  const rewriteLines = diff(expected, rewrittenLines)
  if (rewriteLines.length) problems.push(`  rewritten address serves different tags on ${rewriteLines.length} line(s):`, ...rewriteLines.map((line) => line.replace('panel: ', 'rewrite:')))
  const missing = required.filter((line) => !expected.includes(line))
  if (missing.length) problems.push(`  served <head> lacks: ${JSON.stringify(missing)}`)
  const counted = ignoreErrors ? errors.filter((error) => !ignoreErrors.test(error)) : errors
  if (checkConsole && counted.length) problems.push(`  console errors: ${JSON.stringify(counted)}`)
  return { problems, tags: expected.length, errors: counted.length }
}

function report(name, { problems, tags, errors }, checkConsole) {
  failures += problems.length ? 1 : 0
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${name} (${tags} served tags${checkConsole ? `, ${errors} console errors` : ''})`)
  for (const problem of problems) console.log(problem)
}

for (const [name, query, checkConsole, required] of SETS) {
  report(name, await checkUrl(`${base}/?${query}`, { checkConsole, required }), checkConsole)
}

// Form-driven: add two images, make the first an external URL and the second
// Small. The Test URL the form shows must serve 600x315, and the panel must
// print exactly what that URL serves.
{
  const problems = []
  const { page } = await openPage(`${base}/?title=F`)
  const addImage = page.getByRole('button', { name: /Add Image/ })
  await addImage.click()
  await addImage.click()
  await page.getByRole('combobox').filter({ hasText: 'Generate Placeholder' }).first().click()
  await page.getByRole('option', { name: /External URL/ }).click()
  await page.getByPlaceholder('https://example.com/image.jpg').fill('https://picsum.photos/800/400')
  await page.getByRole('combobox').filter({ hasText: 'Choose preset or custom dimensions' }).click()
  await page.getByRole('option', { name: /Small \(600×315\)/ }).click()
  const testUrl = (await page.locator('xpath=//label[normalize-space()="Test URL:"]/../following-sibling::div[1]').innerText()).trim()
  const panelText = await readPanel(page)
  await page.close()
  // Fetched from the base URL, so a bypass secret goes nowhere else.
  const served = await servedHead(`${base}/?${testUrl.split('?')[1] ?? ''}`)
  const expected = tagLines(served.head)
  if (served.status !== 200) problems.push(`  served status ${served.status}`)
  const missing = SMALL.filter((line) => !expected.includes(line))
  if (missing.length) problems.push(`  the Test URL's served <head> lacks: ${JSON.stringify(missing)}`, `  Test URL: ${testUrl}`)
  const lines = diff(expected, tagLines(panelText))
  if (lines.length) problems.push(`  panel differs from the Test URL's served <head> on ${lines.length} line(s):`, ...lines)
  report('form-external-then-small', { problems, tags: expected.length, errors: 0 }, false)
}

// Over the tag limit (TJS-7130): a title long enough that the tags pass 32 KiB.
// For both / (served by proxy.ts, without Content-Length or Content-Encoding)
// and /case/ (served by pages/api/case/[slug].ts, with both), the panel's
// status, app-controlled headers and body must match the HTTP response the
// Test URL actually gets.
{
  const APP_414_HEADERS = ['content-type', 'content-length', 'content-encoding', 'cache-control', 'x-content-type-options']
  const parseResponsePanel = (raw) => {
    const normalized = raw.replace(/\r\n/g, '\n')
    const sep = normalized.indexOf('\n\n')
    if (sep < 0) return { error: `panel has no header/body separator: ${JSON.stringify(raw.slice(0, 120))}` }
    const lines = normalized.slice(0, sep).split('\n')
    const statusMatch = /^HTTP\/1\.1 (\d{3})\b/.exec(lines[0] ?? '')
    if (!statusMatch) return { error: `unexpected status line: ${JSON.stringify(lines[0] ?? '')}` }
    const headers = new Map()
    for (const line of lines.slice(1)) {
      const colon = line.indexOf(':')
      if (colon <= 0) return { error: `malformed header line: ${JSON.stringify(line)}` }
      const name = line.slice(0, colon).trim().toLowerCase()
      const value = line.slice(colon + 1).trim()
      if (headers.has(name)) return { error: `duplicate header in panel: ${name}` }
      headers.set(name, value)
    }
    return { statusLine: lines[0], status: Number(statusMatch[1]), headers, body: normalized.slice(sep + 2) }
  }

  const OVER_LIMIT_CASES = [
    ['form-over-tag-limit-root', 'title=F', '/', false],
    ['form-over-tag-limit-case', 'case=late-tags&title=F', '/case/late-tags', true],
    ['form-over-tag-limit-normal-redirects', 'title=F&redirects=1', '/case/normal', true],
  ]

  for (const [name, query, expectedPath, expectLengthAndEncoding] of OVER_LIMIT_CASES) {
    const problems = []
    const { page } = await openPage(`${base}/?${query}`)
    await page.locator('#title').fill('x'.repeat(11_000))
    const note = await page.getByTestId('tags-too-large').innerText().catch(() => '')
    const responseEl = page.getByTestId('served-response')
    const responseVisible = await responseEl.isVisible().catch(() => false)
    const response = responseVisible ? (await responseEl.textContent()) ?? '' : ''
    const testUrl = (await page.locator('xpath=//label[normalize-space()="Test URL:"]/../following-sibling::div[1]').innerText()).trim()
    await page.close()

    if (!/32,768 bytes \(32 KiB\)/.test(note)) problems.push(`  limit note: ${JSON.stringify(note.slice(0, 120))}`)
    if (!responseVisible) problems.push('  served-response panel not visible')

    let target
    try {
      target = new URL(testUrl)
    } catch {
      problems.push(`  invalid Test URL: ${JSON.stringify(testUrl.slice(0, 120))}`)
    }
    if (target && target.pathname !== expectedPath) {
      problems.push(`  Test URL path: expected ${expectedPath}, got ${target.pathname}`)
    }

    if (target) {
      // Fetched from the base URL, so a bypass secret goes nowhere else.
      const served = await fetch(`${base}${target.pathname}${target.search}`, {
        redirect: 'manual',
        headers: {
          'user-agent': SLACKBOT,
          'accept-encoding': 'gzip, deflate, br',
          ...(BYPASS && { 'x-vercel-protection-bypass': BYPASS }),
        },
      })
      const text = await served.text()
      if (served.status !== 414) problems.push(`  HTTP status: expected 414, got ${served.status}`)

      const parsed = parseResponsePanel(response)
      if (parsed.error) {
        problems.push(`  ${parsed.error}`)
      } else {
        if (parsed.statusLine !== 'HTTP/1.1 414 URI Too Long') {
          problems.push(`  panel status line: ${JSON.stringify(parsed.statusLine)}`)
        }
        if (parsed.status !== served.status) {
          problems.push(`  status mismatch: panel=${parsed.status} served=${served.status}`)
        }
        if (parsed.body !== text) {
          problems.push(`  body mismatch:\n    panel:  ${JSON.stringify(parsed.body)}\n    served: ${JSON.stringify(text)}`)
        }
        for (const headerName of parsed.headers.keys()) {
          if (!APP_414_HEADERS.includes(headerName)) {
            problems.push(`  unexpected header in panel: ${headerName}`)
          }
        }
        for (const headerName of ['content-type', 'cache-control', 'x-content-type-options']) {
          if (!parsed.headers.has(headerName)) {
            problems.push(`  panel missing required header: ${headerName}`)
          }
        }
        for (const headerName of APP_414_HEADERS) {
          const panelVal = parsed.headers.get(headerName) ?? null
          const servedVal = served.headers.get(headerName)
          if (panelVal !== servedVal) {
            problems.push(`  header ${headerName}: panel=${JSON.stringify(panelVal)} served=${JSON.stringify(servedVal)}`)
          }
        }
        if (served.headers.get('location') !== null) {
          problems.push(`  unexpected Location header on 414: ${JSON.stringify(served.headers.get('location'))}`)
        }
        const expectedLen = expectLengthAndEncoding ? String(Buffer.byteLength(text, 'utf8')) : null
        const expectedEnc = expectLengthAndEncoding ? 'identity' : null
        if (served.headers.get('content-length') !== expectedLen) {
          problems.push(`  served content-length: expected ${JSON.stringify(expectedLen)}, got ${JSON.stringify(served.headers.get('content-length'))}`)
        }
        if (served.headers.get('content-encoding') !== expectedEnc) {
          problems.push(`  served content-encoding: expected ${JSON.stringify(expectedEnc)}, got ${JSON.stringify(served.headers.get('content-encoding'))}`)
        }
      }
    }
    report(name, { problems, tags: 0, errors: 0 }, false)
  }
}

// Fuzz: random test URLs over every parameter the simulator reads, with image
// arrays both lined up and of independent lengths. Each must pass checkUrl:
// served with HTTP 200, the panel equals the served <head>, and loading the
// URL into the form and writing it back out (the rewritten address) serves
// the same tags. Seeded so a failure replays; FUZZ_SEED and FUZZ_COUNT
// override the defaults.
{
  const seed = Number(process.env.FUZZ_SEED ?? 6961)
  const count = Number(process.env.FUZZ_COUNT ?? 40)
  let state = seed >>> 0
  const random = () => {
    // mulberry32
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const pick = (list) => list[Math.floor(random() * list.length)]
  const upTo = (max) => Math.floor(random() * (max + 1))
  const SINGLE = {
    title: [undefined, '', 'T', 'A "q" & <b>'],
    description: [undefined, '', 'D'],
    delay: [undefined, '0', 'abc', '0.2'],
    site_name: [undefined, '', 'S'],
    url: [undefined, '', 'https://example.com/u', './x'],
  }
  const NAMES = ['og:title', 'og:description', 'og:url', 'og:site_name', 'og:locale', 'og:type', 'og:image', 'og:image:alt', 'og:foo',
    'twitter:card', 'twitter:site', 'twitter:creator', 'twitter:title', 'twitter:description', 'twitter:image',
    'author', 'article:author', 'description', 'keywords', '__proto__', 'constructor', 'a"b<c>', '']
  const VALUES = ['v', 'Q "q" & <b>', 'article', 'foo', 'https://example.com/p', './rel', 'en_US', 'summary', '@x', '']
  const IMAGE = {
    image: ['', '', 'https://picsum.photos/200/100'],
    image_type: ['generate', 'external', '', 'bogus'],
    image_delay: ['0', '', 'abc', '0.3', '-1'],
    image_size: ['', '', 'small', 'medium', 'large', 'custom', 'huge', 'constructor', '__proto__'],
    image_width: ['', '', '800', '0800', '99', '2001', '800.5', 'abc'],
    image_height: ['', '', '400', '630', '100', '2000', '1e3'],
  }
  const failed = []
  for (let n = 0; n < count; n++) {
    const params = new URLSearchParams()
    for (const [key, values] of Object.entries(SINGLE)) {
      const value = pick(values)
      if (value !== undefined) params.append(key, value)
    }
    for (let i = upTo(3); i > 0; i--) {
      params.append('meta_tag_name', pick(NAMES))
      params.append('meta_tag_value', pick(VALUES))
    }
    if (random() < 0.2) params.append(pick(['meta_tag_name', 'meta_tag_value']), pick(VALUES))
    if (random() < 0.5) {
      // Lined up, as the form writes them.
      for (let i = upTo(3); i > 0; i--) for (const [key, values] of Object.entries(IMAGE)) params.append(key, pick(values))
    } else {
      for (const [key, values] of Object.entries(IMAGE)) for (let i = upTo(3); i > 0; i--) params.append(key, pick(values))
    }
    const query = params.toString()
    const result = await checkUrl(`${base}/?${query}`, { checkConsole: true, ignoreErrors: RESOURCE_ERROR })
    if (result.problems.length) failed.push([query, result])
  }
  for (const [query, result] of failed) report(`fuzz /?${query}`, result, true)
  if (!failed.length) console.log(`PASS fuzz: ${count} random test URLs (seed ${seed})`)
  else console.log(`FAIL fuzz: ${failed.length} of ${count} random test URLs (seed ${seed})`)
}

// A bare visit: no console errors.
{
  const { page, errors } = await openPage(`${base}/`)
  await page.close()
  failures += errors.length ? 1 : 0
  console.log(`${errors.length ? 'FAIL' : 'PASS'} bare / (${errors.length} console errors)${errors.length ? ` ${JSON.stringify(errors)}` : ''}`)
}

await browser.close()
console.log(failures ? `${failures} FAILED` : 'ALL PASS')
process.exit(failures ? 1 : 0)
