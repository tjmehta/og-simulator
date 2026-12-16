// Failure-mode test cases: pages at /case/<slug> that serve the form's tags in
// one deliberately awkward way each. pages/api/case/[slug].ts serves the
// response this module builds, and the form's HTML panel and "What a correct
// fetcher gets" rows print the same response, so the two cannot differ.
//
// Every response is deterministic (same URL, same bytes) and at most
// MAX_CASE_BYTES. A test URL whose tags exceed MAX_TAGS_BYTES gets a 414 at
// its first hop, as / does. buildCaseResponse also measures the encoded body,
// and a page over MAX_CASE_BYTES gets a 414 too; within the tag limit the
// largest case page (512 KiB of padding plus the tags) stays well under it.
// Redirect Location headers are path-only and built from the slug allow-list,
// never from a parameter value, so a hop cannot leave this origin.
import { buildServedTags, DEFAULT_TITLE, MAX_TAGS_BYTES, servedTagsBytes, servedTagsToHtml, type ServedTag } from './og-tags'

export const MAX_REDIRECTS = 5
/** The largest body a case page serves: 1 MiB. */
export const MAX_CASE_BYTES = 1024 * 1024
export const REDIRECT_STATUSES = ['301', '302'] as const
export type RedirectStatus = (typeof REDIRECT_STATUSES)[number]
export const DEFAULT_REDIRECT_STATUS: RedirectStatus = '301'

type Option = { value: string; label: string }
type Variant = { param: string; label: string; options: Option[] }
type CaseDefinition = { label: string; summary: string; variants: Variant[] }

export const CASES = {
  'relative-image': {
    label: 'Relative og:image',
    summary: 'og:image is a relative URL. A correct fetcher resolves it against the page URL.',
    variants: [
      {
        param: 'relative',
        label: 'og:image is written as',
        options: [
          { value: 'path', label: 'relative-image.png' },
          { value: 'root', label: '/case/relative-image.png' },
          { value: 'protocol', label: '//host/case/relative-image.png' },
        ],
      },
    ],
  },
  'missing-tags': {
    label: 'Missing tags',
    summary: 'The page leaves out some or all of its tags.',
    variants: [
      {
        param: 'serve',
        label: 'The page serves',
        options: [
          { value: 'none', label: 'Nothing: no title or meta tags' },
          { value: 'html', label: '<title> and meta description only' },
          { value: 'og-title', label: 'og:title only' },
        ],
      },
    ],
  },
  'late-tags': {
    label: 'Tags late in the page',
    summary: 'The tags come after a block of padding, so a fetcher that reads only the start of the page misses them.',
    variants: [
      {
        param: 'prefix_kb',
        label: 'Padding before the tags',
        options: [
          { value: '16', label: '16 KiB' },
          { value: '64', label: '64 KiB' },
          { value: '256', label: '256 KiB' },
          { value: '512', label: '512 KiB' },
        ],
      },
      {
        param: 'in',
        label: 'Tags sit in',
        options: [
          { value: 'head', label: '<head>' },
          { value: 'body', label: '<body>, as Next.js streams them' },
        ],
      },
    ],
  },
  charset: {
    label: 'windows-1252 page',
    summary: 'The page is encoded as windows-1252, not UTF-8. A fetcher must decode it by the declared charset.',
    variants: [
      {
        param: 'declared',
        label: 'Charset declared in',
        options: [
          { value: 'header', label: 'Content-Type header and <meta charset>' },
          { value: 'meta', label: '<meta charset> only' },
        ],
      },
    ],
  },
  'client-js': {
    label: 'Tags added by JavaScript',
    summary: 'The HTML has no title or meta tags. A script adds them after the page loads.',
    variants: [],
  },
  'error-status': {
    label: 'Error status with tags',
    summary: 'The page carries the full tag set but answers with an error status.',
    variants: [
      {
        param: 'status',
        label: 'Page status',
        options: [
          { value: '404', label: '404 Not Found' },
          { value: '500', label: '500 Internal Server Error' },
        ],
      },
    ],
  },
} satisfies Record<string, CaseDefinition>

export type CaseSlug = keyof typeof CASES
export const CASE_SLUGS = Object.keys(CASES) as CaseSlug[]
// The slug for a normal page reached through redirects. Its last hop lands on
// the normal test page at /?…, so it needs at least one redirect.
export const NORMAL_SLUG = 'normal'
export type PathSlug = CaseSlug | typeof NORMAL_SLUG

export function isCaseSlug(slug: string): slug is CaseSlug {
  return Object.prototype.hasOwnProperty.call(CASES, slug)
}

export function caseVariants(slug: PathSlug): Variant[] {
  return slug === NORMAL_SLUG ? [] : CASES[slug].variants
}

/** Every parameter a case or a redirect adds on top of the form's own. */
export const CASE_PARAMS = [
  'case',
  'redirects',
  'redirect_status',
  ...new Set(CASE_SLUGS.flatMap((slug) => CASES[slug].variants.map((v) => v.param))),
]

export type CaseRequest = {
  slug: PathSlug
  redirects: number
  redirectStatus: RedirectStatus
  variant: Record<string, string>
  /** The form's own parameters, without any case or redirect parameter. */
  form: URLSearchParams
}

/** Reads a /case/<slug> request. Unknown slugs and values are errors (400). */
export function parseCaseRequest(slug: string, params: URLSearchParams): CaseRequest | { error: string } {
  if (slug !== NORMAL_SLUG && !isCaseSlug(slug)) return { error: `Unknown test case. Use one of: ${CASE_SLUGS.join(', ')}.` }

  const redirectsValue = params.get('redirects') ?? '0'
  if (!/^[0-5]$/.test(redirectsValue)) return { error: `redirects must be a whole number from 0 to ${MAX_REDIRECTS}.` }
  const redirects = Number(redirectsValue)
  if (slug === NORMAL_SLUG && redirects === 0) return { error: 'A normal page with no redirects is at /. Set redirects from 1 to 5.' }

  const statusValue = params.get('redirect_status') ?? DEFAULT_REDIRECT_STATUS
  if (!(REDIRECT_STATUSES as readonly string[]).includes(statusValue)) return { error: 'redirect_status must be 301 or 302.' }

  const variant: Record<string, string> = {}
  for (const { param, options } of caseVariants(slug)) {
    const value = params.get(param) ?? options[0].value
    if (!options.some((option) => option.value === value)) {
      return { error: `${param} must be one of: ${options.map((o) => o.value).join(', ')}.` }
    }
    variant[param] = value
  }

  const form = new URLSearchParams()
  for (const [key, value] of params) if (!CASE_PARAMS.includes(key)) form.append(key, value)
  return { slug, redirects, redirectStatus: statusValue as RedirectStatus, variant, form }
}

// The form's parameters with repeated keys grouped, each key at its first
// position and its values in order. The route sees its query this way (Next
// groups repeated keys in req.url), so the form's panel and the served
// Location and editor link use the same order. Values keep their order within
// each key, so the parallel image and meta tag arrays still line up.
function groupedForm(form: URLSearchParams): URLSearchParams {
  const params = new URLSearchParams()
  for (const key of new Set(form.keys())) for (const value of form.getAll(key)) params.append(key, value)
  return params
}

/** The query string a case request carries, in a stable order. */
function caseQuery(request: CaseRequest, redirects: number): string {
  const params = groupedForm(request.form)
  for (const [param, value] of Object.entries(request.variant)) params.set(param, value)
  if (redirects > 0) {
    params.set('redirects', String(redirects))
    params.set('redirect_status', request.redirectStatus)
  }
  return params.toString()
}

/** The path and query of a case request with the given number of hops left. */
export function casePath(request: CaseRequest, redirects = request.redirects): string {
  if (request.slug === NORMAL_SLUG && redirects === 0) {
    const query = groupedForm(request.form).toString()
    return query ? `/?${query}` : '/'
  }
  const query = caseQuery(request, redirects)
  return `/case/${request.slug}${query ? `?${query}` : ''}`
}

/** The editor URL that loads this case into the form. */
export function editorPath(request: CaseRequest): string {
  const params = groupedForm(request.form)
  if (request.slug !== NORMAL_SLUG) params.set('case', request.slug)
  for (const [param, value] of Object.entries(request.variant)) params.set(param, value)
  if (request.redirects > 0) {
    params.set('redirects', String(request.redirects))
    params.set('redirect_status', request.redirectStatus)
  }
  return `/?${params.toString()}`
}

// ---- windows-1252 --------------------------------------------------------

// Characters windows-1252 puts at bytes 0x80-0x9F. Bytes 0xA0-0xFF match
// Unicode U+00A0-U+00FF, and 0x81, 0x8D, 0x8F, 0x90 and 0x9D are unassigned.
const CP1252_HIGH = new Map<number, number>(
  [0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0,
    0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178]
    .map((codePoint, i) => [codePoint, 0x80 + i] as [number, number])
    .filter(([codePoint]) => codePoint !== 0),
)

function windows1252Byte(codePoint: number): number | undefined {
  if (codePoint < 0x80 || (codePoint >= 0xa0 && codePoint <= 0xff)) return codePoint
  return CP1252_HIGH.get(codePoint)
}

/** The text with each character windows-1252 cannot encode replaced by "?". */
export function toWindows1252Text(text: string): string {
  let result = ''
  for (const char of text) result += windows1252Byte(char.codePointAt(0)!) === undefined ? '?' : char
  return result
}

export function encodeWindows1252(text: string): Uint8Array {
  const bytes: number[] = []
  for (const char of text) bytes.push(windows1252Byte(char.codePointAt(0)!) ?? 0x3f)
  return Uint8Array.from(bytes)
}

// ---- Responses ----------------------------------------------------------

export const CHARSET_SUFFIX = ' · Café – “naïve” 5 €'
// The tag-free page a correct fetcher would turn into a bare link.
const BARE_LINK = null

export type ExpectedRow = { label: string; value: string; note: string }
export type ExpectedCard = { siteName?: string; title?: string; description?: string; image?: string } | typeof BARE_LINK

export type CaseResponse =
  | { kind: 'redirect'; status: number; location: string; headers: [string, string][] }
  | {
      kind: 'page'
      status: number
      headers: [string, string][]
      /** The document as text; `body` is its bytes in `encoding`. */
      html: string
      body: Uint8Array
      encoding: 'utf-8' | 'windows-1252'
      /** Byte offset where the padding starts and its length, for late-tags. */
      padding?: { start: number; length: number }
    }
  | { kind: 'too-large'; status: 414; limit: 'tags' | 'page'; bytes: number; headers: [string, string][]; text: string; body: Uint8Array }

type TooLargeResponse = Extract<CaseResponse, { kind: 'too-large' }>

const NO_STORE = 'no-store, no-transform'
// Vercel's CDN gzips or Brotli-compresses text/html for any client that sends
// Accept-Encoding, ignores no-transform, and then drops Content-Length. It
// leaves a response alone when the function already names its encoding, so
// pages and 414s say identity and go out byte for byte with their length.
const IDENTITY: [string, string] = ['Content-Encoding', 'identity']

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** JSON safe to place inside an inline <script>. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

// Deterministic padding that compression cannot shrink much, so the tags stay
// late on the wire too. A fixed-seed generator over 64 ASCII characters.
const PAD_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+-'
function padding(bytes: number): string {
  const open = '<script>/*'
  const close = '*/</script>'
  let seed = 0x6962
  let fill = ''
  for (let i = 0; i < bytes - open.length - close.length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    fill += PAD_ALPHABET[seed >>> 26]
  }
  return open + fill + close
}

function caseTags(request: CaseRequest, baseUrl: string): ServedTag[] {
  const tags = buildServedTags(request.form, baseUrl)
  const withoutImages = () =>
    tags.filter((tag) => !(tag.kind === 'meta' && (tag.key.startsWith('og:image') || tag.key === 'twitter:image')))

  switch (request.slug) {
    case 'relative-image': {
      const host = new URL(baseUrl).host
      const image = { path: 'relative-image.png', root: '/case/relative-image.png', protocol: `//${host}/case/relative-image.png` }[
        request.variant.relative as 'path' | 'root' | 'protocol'
      ]
      const result = withoutImages()
      const typeIndex = result.findIndex((tag) => tag.kind === 'meta' && tag.key === 'og:type')
      result.splice(typeIndex, 0,
        { kind: 'meta', attr: 'property', key: 'og:image', content: image },
        { kind: 'meta', attr: 'property', key: 'og:image:width', content: '1200' },
        { kind: 'meta', attr: 'property', key: 'og:image:height', content: '630' },
        { kind: 'meta', attr: 'property', key: 'og:image:type', content: 'image/png' },
      )
      result.push({ kind: 'meta', attr: 'name', key: 'twitter:image', content: image })
      return result
    }
    case 'missing-tags':
      if (request.variant.serve === 'none') return []
      if (request.variant.serve === 'html') {
        return tags.filter((tag) => tag.kind === 'title' || (tag.kind === 'meta' && tag.key === 'description'))
      }
      return tags.filter((tag) => tag.kind === 'meta' && tag.key === 'og:title')
    case 'charset':
      return tags.map((tag) =>
        tag.kind === 'title' || (tag.kind === 'meta' && tag.key === 'og:title')
          ? { ...tag, content: toWindows1252Text(tag.content + CHARSET_SUFFIX) }
          : { ...tag, content: toWindows1252Text(tag.content) },
      )
    default:
      return tags
  }
}

function pageBody(request: CaseRequest): string {
  const name = request.slug === NORMAL_SLUG ? 'Normal page' : CASES[request.slug].label
  const summary = request.slug === NORMAL_SLUG ? '' : CASES[request.slug].summary
  return (
    `<h1>OG Simulator test case: ${escapeHtml(name)}</h1>\n` +
    `<p>${escapeHtml(summary)}</p>\n` +
    `<p><a href="${escapeHtml(editorPath(request))}">Open in OG Simulator</a></p>\n`
  )
}

/**
 * The response /case/<slug> serves for a parsed request. Pure: the same
 * request and base URL always give the same status, headers and bytes.
 */
export function buildCaseResponse(request: CaseRequest, baseUrl: string): CaseResponse {
  const tagsBytes = servedTagsBytes(buildServedTags(request.form, baseUrl))
  if (tagsBytes > MAX_TAGS_BYTES) return tagsTooLargeResponse(tagsBytes, 'case')
  if (request.redirects > 0) {
    const location = casePath(request, request.redirects - 1)
    return {
      kind: 'redirect',
      status: Number(request.redirectStatus),
      location,
      headers: [
        ['Location', location],
        ['Cache-Control', NO_STORE],
      ],
    }
  }

  const tags = caseTags(request, baseUrl)
  const tagsHtml = tags.length ? servedTagsToHtml(tags) + '\n' : ''
  let status = 200
  let encoding: 'utf-8' | 'windows-1252' = 'utf-8'
  let contentType = 'text/html; charset=utf-8'
  let head = tagsHtml
  let bodyStart = ''
  let bodyEnd = ''
  let paddingHtml = ''

  switch (request.slug) {
    case 'late-tags': {
      paddingHtml = padding(Number(request.variant.prefix_kb) * 1024)
      if (request.variant.in === 'body') {
        head = ''
        bodyStart = tagsHtml
      }
      break
    }
    case 'charset':
      encoding = 'windows-1252'
      head = '<meta charset="windows-1252">\n' + tagsHtml
      contentType = request.variant.declared === 'header' ? 'text/html; charset=windows-1252' : 'text/html'
      break
    case 'client-js':
      head = ''
      bodyEnd = `<script>(function(){var tags=${scriptJson(buildServedTags(request.form, baseUrl))};` +
        'tags.forEach(function(t){if(t.kind==="title"){document.title=t.content;return}' +
        'var m=document.createElement("meta");m.setAttribute(t.attr,t.key);m.setAttribute("content",t.content);' +
        'document.head.appendChild(m)})})()</script>\n'
      break
    case 'error-status':
      status = Number(request.variant.status)
      break
  }

  const before = `<!doctype html>\n<html lang="en">\n<head>\n`
  const htmlBody = `${before}${paddingHtml}${paddingHtml ? '\n' : ''}${head}</head>\n<body>\n${bodyStart}${pageBody(request)}${bodyEnd}</body>\n</html>\n`
  const html = encoding === 'windows-1252' ? toWindows1252Text(htmlBody) : htmlBody
  const body = encoding === 'windows-1252' ? encodeWindows1252(html) : new TextEncoder().encode(html)
  if (body.length > MAX_CASE_BYTES) return tooLarge('page', body.length, pageTooLargeText(body.length))

  return {
    kind: 'page',
    status,
    html,
    body,
    encoding,
    ...(paddingHtml && { padding: { start: before.length, length: paddingHtml.length } }),
    headers: [
      ['Content-Type', contentType],
      ['Content-Length', String(body.length)],
      IDENTITY,
      ['Cache-Control', NO_STORE],
      ['X-Content-Type-Options', 'nosniff'],
    ],
  }
}

function pageTooLargeText(bytes: number): string {
  return (
    `This test URL asks for a ${bytes.toLocaleString('en-US')}-byte page. ` +
    `Test case pages are limited to ${MAX_CASE_BYTES.toLocaleString('en-US')} bytes (1 MiB). ` +
    'Use fewer images, shorter tag values or less padding.\n'
  )
}

/**
 * The 414 every test URL whose tags exceed MAX_TAGS_BYTES gets: on / (from
 * proxy.ts, where Next sends the response chunked without Content-Length or
 * Content-Encoding) and on /case/ (from pages/api/case/[slug].ts, which sends
 * both). The status and text depend only on the size, so the same URL always
 * gets the same bytes.
 */
export function tagsTooLargeResponse(bytes: number, route: 'root' | 'case'): TooLargeResponse {
  return tooLarge(
    'tags',
    bytes,
    `This test URL's tags count as ${bytes.toLocaleString('en-US')} bytes, with each character counted at its largest escaped size on the page. ` +
      `A test URL serves at most ${MAX_TAGS_BYTES.toLocaleString('en-US')} bytes (32 KiB) of tags. ` +
      'Use shorter values, fewer images or fewer meta tags.\n',
    route,
  )
}

// A 414 instead of the page. The status and text depend only on the size,
// so the same URL always gets the same bytes.
function tooLarge(limit: 'tags' | 'page', bytes: number, text: string, route: 'root' | 'case' = 'case'): TooLargeResponse {
  const body = new TextEncoder().encode(text)
  const headers: [string, string][] =
    route === 'root'
      ? [
          ['Content-Type', 'text/plain; charset=utf-8'],
          ['Cache-Control', NO_STORE],
          ['X-Content-Type-Options', 'nosniff'],
        ]
      : [
          ['Content-Type', 'text/plain; charset=utf-8'],
          ['Content-Length', String(body.length)],
          IDENTITY,
          ['Cache-Control', NO_STORE],
          ['X-Content-Type-Options', 'nosniff'],
        ]
  return {
    kind: 'too-large',
    status: 414,
    limit,
    bytes,
    text,
    body,
    headers,
  }
}

const STATUS_TEXT: Record<number, string> = { 200: 'OK', 301: 'Moved Permanently', 302: 'Found', 404: 'Not Found', 414: 'URI Too Long', 500: 'Internal Server Error' }

/** The response as the HTML panel prints it, with padding collapsed. */
export function caseResponseToText(response: CaseResponse): string {
  const statusLine = `HTTP/1.1 ${response.status} ${STATUS_TEXT[response.status] ?? ''}`.trim()
  const headers = response.headers.map(([name, value]) => `${name}: ${value}`).join('\n')
  if (response.kind === 'redirect') return `${statusLine}\n${headers}\n`
  if (response.kind === 'too-large') return `${statusLine}\n${headers}\n\n${response.text}`
  let html = response.html
  if (response.padding) {
    const { start, length } = response.padding
    html = `${html.slice(0, start)}<script>/* … ${length.toLocaleString('en-US')} bytes … */</script>${html.slice(start + length)}`
  }
  return `${statusLine}\n${headers}\n\n${html}`
}

function meta(tags: ServedTag[], key: string): string | undefined {
  return tags.find((tag) => tag.kind === 'meta' && tag.key === key)?.content
}

// A Location shortened for the rows: the path, then only the redirect count.
function shortPath(path: string): string {
  const [pathname, query = ''] = path.split('?')
  const hops = new URLSearchParams(query).get('redirects')
  return query ? `${pathname}?…${hops ? `&redirects=${hops}` : ''}` : pathname
}

function tooLargeNote(response: TooLargeResponse): string {
  const bytes = response.bytes.toLocaleString('en-US')
  return response.limit === 'tags'
    ? `The tags would count as ${bytes} bytes, over the 32 KiB limit. Use shorter values, fewer images or fewer meta tags.`
    : `The page would be ${bytes} bytes, over the 1 MiB limit. Use fewer images, shorter tag values or less padding.`
}

/** What a fetcher that handles this case correctly ends up with. */
export function expectedResult(request: CaseRequest, baseUrl: string): { card: ExpectedCard; rows: ExpectedRow[] } {
  const rows: ExpectedRow[] = []
  const first = buildCaseResponse(request, baseUrl)
  if (first.kind === 'too-large' && first.limit === 'tags') {
    rows.push({ label: 'Response', value: '414 text/plain; charset=utf-8', note: tooLargeNote(first) })
    return { card: BARE_LINK, rows }
  }
  for (let left = request.redirects; left > 0; left--) {
    rows.push({
      label: `Hop ${request.redirects - left + 1}`,
      value: `${request.redirectStatus} → ${shortPath(casePath(request, left - 1))}`,
      note: left === request.redirects ? 'Follow every hop. Each stays on this site, and the last one serves the page.' : '',
    })
  }
  const final: CaseRequest = { ...request, redirects: 0 }
  const fullTags = buildServedTags(request.form, baseUrl)
  const fullCard: ExpectedCard = {
    siteName: meta(fullTags, 'og:site_name'),
    title: meta(fullTags, 'og:title'),
    description: meta(fullTags, 'og:description'),
    image: meta(fullTags, 'og:image'),
  }

  if (request.slug === NORMAL_SLUG) {
    rows.push({ label: 'Page', value: '200 text/html', note: 'The normal test page, with every tag the form sets.' })
    return { card: fullCard, rows }
  }

  const response = buildCaseResponse(final, baseUrl)
  const contentType = response.headers.find(([name]) => name === 'Content-Type')?.[1] ?? ''
  if (response.kind === 'too-large') {
    rows.push({
      label: 'Page',
      value: `${response.status} ${contentType}`,
      note: tooLargeNote(response),
    })
    return { card: BARE_LINK, rows }
  }
  rows.push({ label: 'Page', value: `${response.status} ${contentType}`, note: '' })

  switch (request.slug) {
    case 'relative-image': {
      const tags = caseTags(final, baseUrl)
      const value = meta(tags, 'og:image') ?? ''
      const resolved = new URL(value, `${baseUrl}${casePath(final)}`).href
      rows.push({ label: 'og:image', value, note: `Resolve it against the page URL: ${resolved}. The site root gives the wrong image.` })
      return { card: { ...fullCard, image: resolved }, rows }
    }
    case 'missing-tags': {
      const serve = request.variant.serve
      if (serve === 'none') {
        rows.push({ label: 'Tags', value: 'None', note: 'Show the bare link. Do not invent a title.' })
        return { card: BARE_LINK, rows }
      }
      if (serve === 'html') {
        rows.push({ label: 'og:title', value: 'Missing', note: 'Fall back to <title> and the meta description.' })
        return { card: { title: fullTags.find((t) => t.kind === 'title')?.content, description: meta(fullTags, 'description') }, rows }
      }
      rows.push({ label: 'og:description', value: 'Missing', note: 'Show the title alone. No description, image or site name.' })
      return { card: { title: meta(fullTags, 'og:title') }, rows }
    }
    case 'late-tags': {
      const start = response.kind === 'page' ? response.padding!.start + response.padding!.length : 0
      rows.push({
        label: 'Tags start at',
        value: `byte ${start.toLocaleString('en-US')}`,
        note: `Read past the padding. A fetcher that stops sooner finds no tags. The server ignores Range and sends all ${response.kind === 'page' ? response.body.length.toLocaleString('en-US') : ''} bytes.`,
      })
      return { card: fullCard, rows }
    }
    case 'charset': {
      const title = toWindows1252Text((meta(fullTags, 'og:title') ?? DEFAULT_TITLE) + CHARSET_SUFFIX)
      rows.push({
        label: 'Charset',
        value: request.variant.declared === 'header' ? 'Content-Type header and <meta charset>' : '<meta charset="windows-1252"> only',
        note: 'Decode the bytes as windows-1252.',
      })
      rows.push({
        label: 'og:title',
        value: title,
        note: `Read as UTF-8 it turns into “${new TextDecoder('utf-8').decode(encodeWindows1252(title))}”.`,
      })
      return { card: { ...fullCard, title, description: fullCard?.description && toWindows1252Text(fullCard.description), siteName: fullCard?.siteName && toWindows1252Text(fullCard.siteName) }, rows }
    }
    case 'client-js':
      rows.push({ label: 'Tags', value: 'Added by a script after load', note: 'A fetcher that does not run JavaScript sees none: show the bare link.' })
      return { card: BARE_LINK, rows }
    case 'error-status':
      rows.push({ label: 'Status', value: String(response.status), note: 'The tags are there, but the page failed. Show the bare link, not a card.' })
      return { card: BARE_LINK, rows }
  }
}
