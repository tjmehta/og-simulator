// The one place that turns test-URL query parameters into the meta tags the
// test URL serves. app/page.tsx serves the list through generateMetadata, and
// the tag panel and Copy HTML print the same list, so the two cannot differ.
// The list is in the order Next renders it into <head>.
import type { Metadata } from 'next'
import { SITE_DESCRIPTION } from './site-content'

export type ServedTag =
  | { kind: 'title'; content: string }
  | { kind: 'meta'; attr: 'name' | 'property'; key: string; content: string }

export const DEFAULT_TITLE = 'OG Tag Simulator'
export const DEFAULT_DESCRIPTION = SITE_DESCRIPTION
export const DEFAULT_SITE_NAME = 'OG Simulator'

// og: and twitter: names a custom meta tag can set. Next renders a fixed set
// of typed Open Graph and Twitter fields, so other og:/twitter: names are
// not served.
export const SERVED_OG_TAGS = [
  'og:title',
  'og:description',
  'og:url',
  'og:type',
  'og:site_name',
  'og:locale',
  'og:image:alt',
] as const
export const SERVED_TWITTER_TAGS = [
  'twitter:card',
  'twitter:site',
  'twitter:creator',
  'twitter:title',
  'twitter:description',
] as const

// The og:type values Next accepts. Any other value would fail the page, so it
// is not served and og:type stays "website".
export const OG_TYPES = [
  'website',
  'article',
  'book',
  'profile',
  'music.song',
  'music.album',
  'music.playlist',
  'music.radio_station',
  'video.movie',
  'video.episode',
  'video.tv_show',
  'video.other',
] as const

// A Map, like the generator's presets: a size such as "constructor" must not
// match anything inherited from Object.prototype.
const GENERATED_SIZES = new Map<string, [number, number]>([
  ['small', [600, 315]],
  ['medium', [1200, 630]],
  ['large', [1920, 1080]],
])
const DEFAULT_GENERATED_SIZE: [number, number] = [1200, 630]

export function isServedTagName(name: string): boolean {
  if (name.startsWith('og:')) return (SERVED_OG_TAGS as readonly string[]).includes(name)
  if (name.startsWith('twitter:')) return (SERVED_TWITTER_TAGS as readonly string[]).includes(name)
  // Next merges metadata.other with Object.assign, which turns a __proto__ key
  // into a prototype instead of a tag, so that name is never served.
  return name.length > 0 && name !== '__proto__'
}

type ImageTag = { url: string; width?: number; height?: number; type?: string; alt?: string }

function finiteDelay(value: string | undefined): number {
  const delay = parseFloat(value || '0')
  return Number.isFinite(delay) ? delay : 0
}

// The generator's custom sides: whole numbers from 100 to 2000, or its
// 1200x630 default when absent. The builder states a width and height only
// for values the generator accepts, so og:image:width/height are exact.
const MIN_SIDE = 100
const MAX_SIDE = 2000
function exactDimension(value: string, fallback: number): number | undefined {
  if (value === '') return fallback
  if (!/^\d{1,4}$/.test(value)) return undefined
  const side = Number(value)
  return side >= MIN_SIDE && side <= MAX_SIDE ? side : undefined
}

export const BROKEN_IMAGE_TYPES = ['broken-404', 'broken-html'] as const
export type BrokenImageType = (typeof BROKEN_IMAGE_TYPES)[number]

// The most images a test URL serves. Each image repeats its URLs and the
// og:image:alt value, so without a cap a 14 KB URL could ask for megabytes of
// tags. Images after the tenth are ignored, and the form stops adding them.
export const MAX_IMAGES = 10

// The most meta tag rows a test URL serves. Each row is a form row on /, so
// without a cap a 14 KB URL of short tags renders megabytes of form. Rows
// after the twentieth are ignored, and the form stops adding them.
export const MAX_META_TAGS = 20

// The most bytes of tags a test URL serves, counted by servedTagsBytes: the
// tag panel's HTML with each character at the most bytes it takes anywhere /
// writes it. / repeats each tag in <head>, in the RSC payload and in the
// panel, so this bounds the whole page. A test URL over it gets a 414 instead
// (proxy.ts for /, lib/test-cases.ts for /case/).
export const MAX_TAGS_BYTES = 32 * 1024

export type ImageParam =
  | { kind: 'external'; url: string; delay: number }
  | { kind: 'broken'; type: BrokenImageType; delay: number }
  | { kind: 'generate'; delay: number; size: string; width: string; height: string }

/**
 * The images a test URL asks for, in order, by the rules the served tags use,
 * up to MAX_IMAGES. The form loads a test URL through this too, so a URL from
 * any version of the form fills it with exactly the images that URL serves.
 */
export function parseImageParams(params: URLSearchParams): ImageParam[] {
  const images = params.getAll('image')
  const types = params.getAll('image_type')
  const delays = params.getAll('image_delay')
  const widths = params.getAll('image_width')
  const heights = params.getAll('image_height')
  const sizes = params.getAll('image_size')
  const count = Math.max(images.length, types.length, delays.length, widths.length, heights.length, sizes.length)
  const result: ImageParam[] = []

  for (let i = 0; i < count && result.length < MAX_IMAGES; i++) {
    const url = images[i] || ''
    const type = types[i] || ''
    const delay = finiteDelay(delays[i])
    const width = widths[i] || ''
    const height = heights[i] || ''
    const size = sizes[i] || ''

    if (url && type === 'external') result.push({ kind: 'external', url, delay })
    else if ((BROKEN_IMAGE_TYPES as readonly string[]).includes(type)) result.push({ kind: 'broken', type: type as BrokenImageType, delay })
    else if (type === 'generate' || size || width || height) result.push({ kind: 'generate', delay, size, width, height })
    // Anything else, such as an image URL with no image_type, serves no image.
  }
  return result
}

export type MetaTagParam = { name: string; value: string }

/**
 * The meta tag rows a test URL asks for, in order, up to MAX_META_TAGS: each
 * meta_tag_name/meta_tag_value pair with both set, then site_name and url as
 * og:site_name and og:url when no row sets those and there is room. The form
 * loads a test URL through this too, so it shows exactly the rows it serves.
 */
export function parseMetaTagParams(params: URLSearchParams): MetaTagParam[] {
  const names = params.getAll('meta_tag_name')
  const values = params.getAll('meta_tag_value')
  const rows: MetaTagParam[] = []
  for (let i = 0; i < Math.max(names.length, values.length) && rows.length < MAX_META_TAGS; i++) {
    const name = names[i] || ''
    const value = values[i] || ''
    if (name && value) rows.push({ name, value })
  }
  for (const [param, name] of [['site_name', 'og:site_name'], ['url', 'og:url']] as const) {
    const value = params.get(param)
    if (value && rows.length < MAX_META_TAGS && !rows.some((row) => row.name === name)) rows.push({ name, value })
  }
  return rows
}

function buildImages(params: URLSearchParams, baseUrl: string, alt: string | undefined): ImageTag[] {
  return parseImageParams(params).map((image) => {
    if (image.kind === 'external') {
      const proxy = `${baseUrl}/api/image-proxy?url=${encodeURIComponent(image.url)}&delay=${image.delay}`
      return { url: new URL(proxy).href, ...(alt && { alt }) }
    }
    if (image.kind === 'broken') {
      const as = image.type === 'broken-404' ? '404' : 'html'
      return { url: new URL(`${baseUrl}/api/broken-image?as=${as}&delay=${image.delay}`).href, ...(alt && { alt }) }
    }
    const { delay, size, width, height } = image
    const query = new URLSearchParams()
    query.set('delay', delay.toString())
    let dimensions: [number | undefined, number | undefined]
    if (size && size !== 'custom') {
      query.set('size', size)
      dimensions = GENERATED_SIZES.get(size) ?? DEFAULT_GENERATED_SIZE
    } else {
      if (width) query.set('width', width)
      if (height) query.set('height', height)
      dimensions = [exactDimension(width, DEFAULT_GENERATED_SIZE[0]), exactDimension(height, DEFAULT_GENERATED_SIZE[1])]
    }
    const [w, h] = dimensions
    return {
      url: new URL(`${baseUrl}/api/generate-image?${query.toString()}`).href,
      ...(w !== undefined && h !== undefined && { width: w, height: h }),
      type: 'image/png',
      ...(alt && { alt }),
    }
  })
}

/**
 * Maps test-URL query parameters to the tags the test URL serves, in the
 * order they appear in <head>. Pure: the same params and base URL always give
 * the same list, on the server and in the browser.
 */
export function buildServedTags(params: URLSearchParams, baseUrl: string): ServedTag[] {
  const custom = new Map<string, string>()
  for (const { name, value } of parseMetaTagParams(params)) {
    custom.delete(name) // a repeated name keeps its last value, in its last position
    custom.set(name, value)
  }

  const title = params.get('title') || DEFAULT_TITLE
  const description = params.get('description') || DEFAULT_DESCRIPTION
  const ogTitle = custom.get('og:title') || title
  const ogDescription = custom.get('og:description') || description
  // Next resolves an og:url that starts with ./ against the page path; the
  // simulator does not serve those.
  const requestedUrl = custom.get('og:url') || ''
  const ogUrl = requestedUrl.startsWith('./') ? '' : requestedUrl
  const siteName = custom.get('og:site_name') || DEFAULT_SITE_NAME
  const requestedType = custom.get('og:type')
  const ogType = requestedType && (OG_TYPES as readonly string[]).includes(requestedType) ? requestedType : 'website'
  const images = buildImages(params, baseUrl, custom.get('og:image:alt'))

  const tags: ServedTag[] = []
  const name = (key: string, content: string | undefined) => {
    if (content) tags.push({ kind: 'meta', attr: 'name', key, content })
  }
  const property = (key: string, content: string | number | undefined) => {
    if (content !== undefined && content !== '') tags.push({ kind: 'meta', attr: 'property', key, content: String(content) })
  }

  tags.push({ kind: 'title', content: ogTitle })
  name('description', ogDescription)
  for (const [key, value] of custom) {
    if (!key.startsWith('og:') && !key.startsWith('twitter:') && isServedTagName(key)) name(key, value)
  }

  property('og:title', ogTitle)
  property('og:description', ogDescription)
  property('og:url', ogUrl)
  property('og:site_name', siteName)
  property('og:locale', custom.get('og:locale'))
  for (const image of images) {
    property('og:image', image.url)
    property('og:image:type', image.type)
    property('og:image:width', image.width)
    property('og:image:height', image.height)
    property('og:image:alt', image.alt)
  }
  property('og:type', ogType)

  name('twitter:card', custom.get('twitter:card') || 'summary_large_image')
  name('twitter:site', custom.get('twitter:site'))
  name('twitter:creator', custom.get('twitter:creator'))
  name('twitter:title', custom.get('twitter:title') || title)
  name('twitter:description', custom.get('twitter:description') || description)
  for (const image of images) name('twitter:image', image.url)

  return tags
}

/** The Next metadata that renders exactly the given tags. */
export function servedTagsToMetadata(tags: ServedTag[]): Metadata {
  const other: Record<string, string> = {}
  const openGraph: Record<string, unknown> = {}
  const twitter: Record<string, unknown> = {}
  const ogImages: Record<string, string | number>[] = []
  const twitterImages: string[] = []
  let title: string | undefined
  let description: string | undefined

  for (const tag of tags) {
    if (tag.kind === 'title') {
      title = tag.content
      continue
    }
    const { key, content } = tag
    if (key === 'description' && description === undefined) description = content
    else if (key === 'og:image') ogImages.push({ url: content })
    else if (key.startsWith('og:image:')) ogImages[ogImages.length - 1][key.slice('og:image:'.length)] = content
    else if (key === 'og:site_name') openGraph.siteName = content
    else if (key.startsWith('og:')) openGraph[key.slice(3)] = content
    else if (key === 'twitter:image') twitterImages.push(content)
    else if (key.startsWith('twitter:')) twitter[key.slice(8)] = content
    else other[key] = content
  }
  if (ogImages.length > 0) openGraph.images = ogImages
  if (twitterImages.length > 0) twitter.images = twitterImages

  return {
    title,
    description,
    openGraph: openGraph as Metadata['openGraph'],
    twitter: twitter as Metadata['twitter'],
    other,
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** The tags as HTML, one per line, for the tag panel and Copy HTML. */
export function servedTagsToHtml(tags: ServedTag[]): string {
  return tags
    .map((tag) =>
      tag.kind === 'title'
        ? `<title>${escapeHtml(tag.content)}</title>`
        : `<meta ${tag.attr}="${escapeHtml(tag.key)}" content="${escapeHtml(tag.content)}" />`,
    )
    .join('\n')
}

// The most bytes one character of a tag name or value takes in any single
// place / writes it, measured on the served page (TJS-7130). The tag panel
// prints the HTML as text, so React escapes it a second time (" is
// &amp;quot;), and the RSC payload's <script> JSON-escapes it twice (a
// control character is \\u0001).
function escapedCharBytes(char: string): number {
  switch (char) {
    case '"':
      return 10 // &amp;quot; in the panel
    case '&':
      return 9 // &amp;amp; in the panel
    case '<':
    case '>':
      return 8 // &amp;lt; in the panel
    case "'":
    case '\u2028':
    case '\u2029':
      return 6 // &#x27; in the page, \u2028 in the RSC <script>
    case '\\':
      return 4 // \\\\ in the RSC <script>
  }
  const code = char.codePointAt(0)!
  if (code < 0x20 || (code >= 0xd800 && code <= 0xdfff)) return 7 // \\u0001 in the RSC <script>
  return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4
}

function escapedBytes(value: string): number {
  let bytes = 0
  for (const char of value) bytes += escapedCharBytes(char)
  return bytes
}

/**
 * The size MAX_TAGS_BYTES limits: the tags' HTML as servedTagsToHtml prints
 * it, with each character of a name or value counted at its largest escaped
 * size on the page, so no character makes the page grow faster than this.
 */
export function servedTagsBytes(tags: ServedTag[]): number {
  let bytes = Math.max(0, tags.length - 1) // the newlines between tags
  for (const tag of tags) {
    bytes +=
      tag.kind === 'title'
        ? '<title></title>'.length + escapedBytes(tag.content)
        : `<meta ${tag.attr}="" content="" />`.length + escapedBytes(tag.key) + escapedBytes(tag.content)
  }
  return bytes
}
