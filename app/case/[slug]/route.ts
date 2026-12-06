import { NextRequest, NextResponse } from 'next/server'
import { buildCaseResponse, parseCaseRequest } from '@/lib/test-cases'
import { parseDelaySeconds, wait } from '@/app/api/_lib/delay'

// The origin image URLs use, as app/page.tsx builds it for the normal page.
function baseUrl(request: NextRequest): string {
  const host = request.headers.get('host') || 'localhost:3000'
  const protocol = request.headers.get('x-forwarded-proto') || 'http'
  return `${protocol}://${host}`
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const parsed = parseCaseRequest(slug, request.nextUrl.searchParams)
  if ('error' in parsed) {
    return new NextResponse(parsed.error, {
      status: 400,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    })
  }

  const response = buildCaseResponse(parsed, baseUrl(request))
  if (response.kind === 'redirect') {
    return new NextResponse(null, { status: response.status, headers: response.headers })
  }

  // The page load delay applies to the page itself, not to redirect hops.
  const delay = parseDelaySeconds(parsed.form.get('delay'))
  if (delay > 0) await wait(delay)
  return new NextResponse(response.body, { status: response.status, headers: response.headers })
}
