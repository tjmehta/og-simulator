import { NextRequest, NextResponse } from 'next/server'
import { parseDelaySeconds, wait } from '../_lib/delay'
import { fetchImage, parseImageUrl } from './fetch-image'

const NO_CACHE = {
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  Pragma: 'no-cache',
  Expires: '0',
}

function refusal(status: number, message: string) {
  return new NextResponse(message, {
    status,
    headers: {
      ...NO_CACHE,
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const url = parseImageUrl(searchParams.get('url'))
  if (!(url instanceof URL)) return refusal(url.status, url.message)

  const delay = parseDelaySeconds(searchParams.get('delay'))
  if (delay > 0) await wait(delay)

  const result = await fetchImage(url)
  if (!result.ok) return refusal(result.status, result.message)

  return new NextResponse(new Uint8Array(result.body), {
    status: 200,
    headers: {
      ...NO_CACHE,
      'Content-Type': result.contentType,
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Access-Control-Allow-Origin': '*',
    },
  })
}
