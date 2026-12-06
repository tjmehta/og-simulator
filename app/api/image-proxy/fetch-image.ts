import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'

// An ordinary 1200x630 photo is well under 1 MB; 8 MiB matches the largest
// og:image Facebook accepts and leaves room for big PNGs.
export const MAX_IMAGE_BYTES = 8 * 1024 * 1024
// One deadline for every hop, headers and body. Excludes the configured delay.
export const FETCH_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 5

// Raster types only. SVG is refused: it can carry script, and link preview
// crawlers do not render it as og:image anyway.
const RASTER_TYPES: Record<string, string> = {
  'image/jpeg': 'image/jpeg',
  'image/jpg': 'image/jpeg',
  'image/pjpeg': 'image/jpeg',
  'image/png': 'image/png',
  'image/gif': 'image/gif',
  'image/webp': 'image/webp',
  'image/avif': 'image/avif',
}

// IPv4 special-purpose ranges (IANA registry): this network, private,
// CGNAT, loopback, link-local, protocol assignments, documentation,
// benchmarking, 6to4 relay, multicast, reserved and broadcast.
const blocked = new net.BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.31.196.0', 24], ['192.52.193.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['192.175.48.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv4')
}
// IPv6 is allowed only inside global unicast 2000::/3, minus the protocol
// assignment, documentation and 6to4 blocks. Everything else (loopback,
// unspecified, IPv4-mapped, NAT64, ULA, link-local, multicast) fails here.
const globalUnicastV6 = new net.BlockList()
globalUnicastV6.addSubnet('2000::', 3, 'ipv6')
for (const [address, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) {
  blocked.addSubnet(address, prefix, 'ipv6')
}

export function isPublicAddress(address: string): boolean {
  if (net.isIPv4(address)) return !blocked.check(address, 'ipv4')
  if (net.isIPv6(address)) return globalUnicastV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
  return false
}

class BlockedAddressError extends Error {}

// Validates every address at connect time, so DNS rebinding between a check
// and the connection cannot reach a reserved address.
const publicOnlyLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { family: options.family, hints: options.hints, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0)
    if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new BlockedAddressError('Blocked address') as NodeJS.ErrnoException, '', 0)
    }
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, addresses)
    callback(null, addresses[0].address, addresses[0].family)
  })
}

// Test-only: lets the verify journey reach its loopback stub. Ignored on Vercel.
function isTrustedTestOrigin(url: URL): boolean {
  const origin = process.env.OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN
  return !process.env.VERCEL && !!origin && url.origin === origin
}

export type Refusal = { ok: false; status: 400 | 403 | 404 | 413 | 415; message: string }
export type FetchImageResult = { ok: true; body: Buffer; contentType: string } | Refusal

const refuse = (status: Refusal['status'], message: string): Refusal => ({ ok: false, status, message })

function request(url: URL, trusted: boolean, signal: AbortSignal): Promise<http.IncomingMessage> {
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve, reject) => {
    const req = client.request(url, {
      agent: false,
      lookup: trusted ? undefined : publicOnlyLookup,
      signal,
      headers: {
        'User-Agent': 'OG-Simulator/1.0',
        Accept: 'image/*',
        'Accept-Encoding': 'identity',
      },
    })
    req.on('response', resolve)
    req.on('error', reject)
    req.end()
  })
}

async function readCapped(res: http.IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of res) {
    total += chunk.length
    if (total > MAX_IMAGE_BYTES) {
      res.destroy()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** Parse and check a user-supplied image URL before any delay or network use. */
export function parseImageUrl(raw: string | null): URL | Refusal {
  if (!raw) return refuse(400, 'Missing image URL')
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return refuse(400, 'Invalid image URL')
  }
  return checkUrl(url) ?? url
}

function checkUrl(url: URL): Refusal | null {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return refuse(400, 'Only http and https image URLs are allowed')
  }
  if (isTrustedTestOrigin(url)) return null
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(host) && !isPublicAddress(host)) return refuse(403, 'Image host is not allowed')
  return null
}

/**
 * Fetch a public raster image, following up to five redirects by hand and
 * re-checking the scheme and resolved address on every hop.
 */
export async function fetchImage(start: URL): Promise<FetchImageResult> {
  const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS)
  let url = start
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const refusal = checkUrl(url)
      if (refusal) return refusal
      const res = await request(url, isTrustedTestOrigin(url), signal)
      const status = res.statusCode ?? 0

      if ([301, 302, 303, 307, 308].includes(status)) {
        res.destroy()
        const location = res.headers.location
        if (!location) return refuse(404, 'Image not available')
        try {
          url = new URL(location, url)
        } catch {
          return refuse(404, 'Image not available')
        }
        continue
      }
      if (status < 200 || status >= 300) {
        res.destroy()
        return refuse(404, 'Image not available')
      }

      const essence = (res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
      const contentType = RASTER_TYPES[essence]
      if (!contentType) {
        res.destroy()
        return refuse(415, 'URL is not a raster image')
      }
      const declared = Number(res.headers['content-length'])
      if (Number.isFinite(declared) && declared > MAX_IMAGE_BYTES) {
        res.destroy()
        return refuse(413, 'Image is larger than 8 MiB')
      }
      const body = await readCapped(res)
      if (!body) return refuse(413, 'Image is larger than 8 MiB')
      return { ok: true, body, contentType }
    }
    return refuse(404, 'Too many redirects')
  } catch (error) {
    if (error instanceof BlockedAddressError) return refuse(403, 'Image host is not allowed')
    if (signal.aborted) return refuse(404, 'Image fetch timed out')
    return refuse(404, 'Image not available')
  }
}
