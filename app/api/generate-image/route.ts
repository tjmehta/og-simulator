import { NextRequest, NextResponse } from 'next/server'
import sharp from 'sharp'
import { parseDelaySeconds, wait } from '../_lib/delay'

// Custom sizes match the form's 100-2000 inputs and include 1920x1080.
const MIN_SIDE = 100
const MAX_SIDE = 2000

const PRESETS = new Map<string, [number, number]>([
  ['small', [600, 315]],
  ['medium', [1200, 630]],
  ['large', [1920, 1080]],
])

function parseSide(value: string | null, fallback: number): number | null {
  if (!value) return fallback
  if (!/^\d{1,4}$/.test(value)) return null
  const side = Number(value)
  return side >= MIN_SIDE && side <= MAX_SIDE ? side : null
}

function badRequest(message: string) {
  return new NextResponse(message, {
    status: 400,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    },
  })
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const delay = parseDelaySeconds(searchParams.get('delay'))
  const preset = PRESETS.get(searchParams.get('size') ?? '')

  let finalWidth: number
  let finalHeight: number
  if (preset) {
    ;[finalWidth, finalHeight] = preset
  } else {
    const width = parseSide(searchParams.get('width'), 1200)
    const height = parseSide(searchParams.get('height'), 630)
    if (width === null || height === null) {
      return badRequest(`width and height must be whole numbers from ${MIN_SIDE} to ${MAX_SIDE}`)
    }
    finalWidth = width
    finalHeight = height
  }

  try {
    if (delay > 0) await wait(delay)

    // Create gradient effect using multiple colored rectangles
    // This completely avoids SVG and fontconfig dependencies
    
    const gradientSteps = 10
    const stepHeight = Math.ceil(finalHeight / gradientSteps)
    
    // Create base image with solid color
    let baseImage = sharp({
      create: {
        width: finalWidth,
        height: finalHeight,
        channels: 3,
        background: { r: 102, g: 126, b: 234 } // Start color #667eea
      }
    })

    // Create gradient effect by overlaying rectangles with varying opacity
    const overlays = []
    for (let i = 0; i < gradientSteps; i++) {
      const progress = i / (gradientSteps - 1)
      // Interpolate between start color (102, 126, 234) and end color (118, 75, 162)
      const r = Math.round(102 + (118 - 102) * progress)
      const g = Math.round(126 + (75 - 126) * progress)
      const b = Math.round(234 + (162 - 234) * progress)
      
      const stepImage = await sharp({
        create: {
          width: finalWidth,
          height: stepHeight,
          channels: 3,
          background: { r, g, b }
        }
      }).png().toBuffer()

      overlays.push({
        input: stepImage,
        top: i * stepHeight,
        left: 0
      })
    }

    // Apply gradient overlays
    if (overlays.length > 0) {
      baseImage = baseImage.composite(overlays)
    }

    // Add simple geometric shapes to represent text areas
    const centerX = Math.round(finalWidth / 2)
    const titleY = Math.round(finalHeight * 0.4)
    const sizeY = Math.round(finalHeight * 0.55)
    const delayY = Math.round(finalHeight * 0.7)

    // Create text placeholder rectangles
    const titleRect = await sharp({
      create: {
        width: Math.min(Math.round(finalWidth * 0.6), 400),
        height: Math.round(finalHeight * 0.08),
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0.9 }
      }
    }).png().toBuffer()

    const sizeRect = await sharp({
      create: {
        width: Math.min(Math.round(finalWidth * 0.4), 250),
        height: Math.round(finalHeight * 0.06),
        channels: 4,
        background: { r: 255, g: 255, b: 255, alpha: 0.7 }
      }
    }).png().toBuffer()

    const compositeOps = [
      {
        input: titleRect,
        top: titleY,
        left: centerX - Math.round(Math.min(finalWidth * 0.6, 400) / 2)
      },
      {
        input: sizeRect,
        top: sizeY,
        left: centerX - Math.round(Math.min(finalWidth * 0.4, 250) / 2)
      }
    ]

    // Add delay indicator if specified
    if (delay > 0) {
      const delayRect = await sharp({
        create: {
          width: Math.min(Math.round(finalWidth * 0.3), 180),
          height: Math.round(finalHeight * 0.04),
          channels: 4,
          background: { r: 255, g: 255, b: 255, alpha: 0.5 }
        }
      }).png().toBuffer()

      compositeOps.push({
        input: delayRect,
        top: delayY,
        left: centerX - Math.round(Math.min(finalWidth * 0.3, 180) / 2)
      })
    }

    // Composite all elements
    const finalImage = await baseImage.composite(compositeOps).png().toBuffer()

    return new NextResponse(finalImage, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'Access-Control-Allow-Origin': '*',
      },
    })
  } catch (error) {
    console.error('Image generation error:', error)
    return new NextResponse('Error generating image', { status: 500 })
  }
}
