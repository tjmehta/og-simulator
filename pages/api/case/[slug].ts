// Serves /case/<slug> (next.config.ts rewrites it here). This is a Pages
// Router API route rather than an App Router route handler because Next
// 15.5.29 drops Content-Length from every route handler response, and the
// late-tags case must send an exact Content-Length.
import type { NextApiRequest, NextApiResponse } from 'next'
import { buildCaseResponse, parseCaseRequest } from '@/lib/test-cases'
import { parseDelaySeconds, wait } from '@/app/api/_lib/delay'

// The origin image URLs use, as app/page.tsx builds it for the normal page.
function baseUrl(req: NextApiRequest): string {
  const host = req.headers.host || 'localhost:3000'
  const forwarded = req.headers['x-forwarded-proto']
  const protocol = (Array.isArray(forwarded) ? forwarded[0] : forwarded) || 'http'
  return `${protocol}://${host}`
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    res.status(405).end()
    return
  }
  const slug = typeof req.query.slug === 'string' ? req.query.slug : ''
  // The query string exactly as sent, so repeated parameters keep their order.
  const params = new URL(req.url ?? '/', 'http://localhost').searchParams
  params.delete('slug')

  const parsed = parseCaseRequest(slug, params)
  if ('error' in parsed) {
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    res.status(400).end(parsed.error)
    return
  }

  const response = buildCaseResponse(parsed, baseUrl(req))
  if (response.kind === 'page') {
    // The page load delay applies to the page itself, not to redirect hops.
    const delay = parseDelaySeconds(parsed.form.get('delay'))
    if (delay > 0) await wait(delay)
  }
  for (const [name, value] of response.headers) res.setHeader(name, value)
  res.statusCode = response.status
  res.end(response.kind !== 'redirect' && req.method === 'GET' ? Buffer.from(response.body) : undefined)
}
