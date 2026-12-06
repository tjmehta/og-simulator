import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { parseDelaySeconds, wait } from '../_lib/delay'

// Broken og:image targets for the form's two broken image types:
//   as=404  -> 404 text/plain
//   as=html -> 200, valid PNG bytes, but Content-Type: text/html
// The PNG is fixed and drawn here, never fetched or taken from a parameter.
let png: Promise<Buffer> | undefined
function fixedPng(): Promise<Buffer> {
  png ??= sharp({ create: { width: 1200, height: 630, channels: 3, background: { r: 217, g: 119, b: 6 } } })
    .png()
    .toBuffer()
  return png
}

const HEADERS = {
  'Cache-Control': 'no-store, no-transform',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Access-Control-Allow-Origin': '*',
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const as = searchParams.get('as')
  if (as !== '404' && as !== 'html') {
    return new NextResponse('as must be 404 or html', {
      status: 400,
      headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }

  const delay = parseDelaySeconds(searchParams.get('delay'))
  if (delay > 0) await wait(delay)

  if (as === '404') {
    return new NextResponse('Not found: OG Simulator broken image test (404)', {
      status: 404,
      headers: { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
  const body = await fixedPng()
  return new NextResponse(new Uint8Array(body), {
    status: 200,
    headers: { ...HEADERS, 'Content-Type': 'text/html', 'Content-Length': String(body.length) },
  })
}
