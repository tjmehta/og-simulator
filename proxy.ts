// Answers / with a 414 when the test URL's tags exceed MAX_TAGS_BYTES. The
// page streams, so this is the last point that can still choose the status,
// and it keeps the response small: / repeats every tag in <head>, in the RSC
// payload and in the tag panel. /case/ applies the same limit itself.
import type { NextRequest } from 'next/server'
import { buildServedTags, MAX_TAGS_BYTES, servedTagsBytes } from '@/lib/og-tags'
import { tagsTooLargeResponse } from '@/lib/test-cases'

export function proxy(request: NextRequest) {
  // The origin app/page.tsx builds image URLs from, so the size matches the
  // tag panel's.
  const host = request.headers.get('host') || 'localhost:3000'
  const protocol = request.headers.get('x-forwarded-proto') || 'http'
  const bytes = servedTagsBytes(buildServedTags(request.nextUrl.searchParams, `${protocol}://${host}`))
  if (bytes <= MAX_TAGS_BYTES) return

  const response = tagsTooLargeResponse(bytes)
  // Next sends a proxy response chunked and drops Content-Length and
  // Content-Encoding, so only the other headers are passed on.
  const headers = response.headers.filter(([name]) => name !== 'Content-Length' && name !== 'Content-Encoding')
  return new Response(request.method === 'HEAD' ? null : Buffer.from(response.body), { status: response.status, headers })
}

export const config = { matcher: '/' }
