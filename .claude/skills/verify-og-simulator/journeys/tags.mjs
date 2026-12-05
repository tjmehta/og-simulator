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

// [name, query string, check the console?]. External-image rows check tags
// only: whether a third-party image loads depends on the network and on the
// proxy's rules, not on the tag builder.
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

async function openPage(url) {
  const page = await context.newPage()
  const errors = []
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text().split('\n')[0]))
  page.on('pageerror', (error) => errors.push(error.message.split('\n')[0]))
  const response = await page.goto(url, { waitUntil: 'networkidle', timeout: 60_000 })
  return { page, errors, status: response?.status() }
}

for (const [name, query, checkConsole] of SETS) {
  const url = `${base}/?${query}`
  const served = await servedHead(url)
  const expected = tagLines(served.head)
  const { page, errors, status } = await openPage(url)
  const panel = page.locator('xpath=//*[contains(text(),"HTML OG Tags Preview")]/ancestor::*[.//pre][1]//pre')
  const panelText = (await panel.count()) === 1 ? await panel.innerText() : ''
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
  if (checkConsole && errors.length) problems.push(`  console errors: ${JSON.stringify(errors)}`)
  failures += problems.length ? 1 : 0
  console.log(`${problems.length ? 'FAIL' : 'PASS'} ${name} (${expected.length} served tags${checkConsole ? `, ${errors.length} console errors` : ''})`)
  for (const problem of problems) console.log(problem)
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
