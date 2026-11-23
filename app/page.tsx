import { Metadata } from 'next'
import { Suspense } from 'react'
import { headers } from 'next/headers'
import OGSimulatorClient from './og-simulator-client-new'
import { FAQ, SITE_DESCRIPTION, SITE_URL } from '@/lib/site-content'

export async function generateMetadata({ searchParams }: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}): Promise<Metadata> {
  const params = await searchParams
  const title = params.title as string || 'OG Tag Simulator'
  const description = params.description as string || SITE_DESCRIPTION
  const url = params.url as string || ''
  const siteName = params.site_name as string || 'OG Simulator'
  const delay = parseFloat(params.delay as string || '0')

  // Handle meta tags from arrays
  const metaTagNames = Array.isArray(params.meta_tag_name) ? params.meta_tag_name : (params.meta_tag_name ? [params.meta_tag_name] : [])
  const metaTagValues = Array.isArray(params.meta_tag_value) ? params.meta_tag_value : (params.meta_tag_value ? [params.meta_tag_value] : [])

  // Build meta tags object
  const customMetaTags: { [key: string]: string } = {}
  for (let i = 0; i < Math.max(metaTagNames.length, metaTagValues.length); i++) {
    const name = metaTagNames[i] as string || ''
    const value = metaTagValues[i] as string || ''
    if (name && value) {
      customMetaTags[name] = value
    }
  }

  // Override siteName with custom meta tag if present
  const finalSiteName = customMetaTags['og:site_name'] || siteName

  // Add page delay if specified
  if (delay > 0) {
    await new Promise(resolve => setTimeout(resolve, delay * 1000))
  }

  // Get the current host for absolute URLs
  const headersList = await headers()
  const host = headersList.get('host') || 'localhost:3000'
  const protocol = headersList.get('x-forwarded-proto') || 'http'
  const baseUrl = `${protocol}://${host}`

  // Handle multiple images using array-based query parameters
  const imageUrls: string[] = []

  // Get arrays of image parameters
  const images = Array.isArray(params.image) ? params.image : (params.image ? [params.image] : [])
  const imageTypes = Array.isArray(params.image_type) ? params.image_type : (params.image_type ? [params.image_type] : [])
  const imageDelays = Array.isArray(params.image_delay) ? params.image_delay : (params.image_delay ? [params.image_delay] : [])
  const imageWidths = Array.isArray(params.image_width) ? params.image_width : (params.image_width ? [params.image_width] : [])
  const imageHeights = Array.isArray(params.image_height) ? params.image_height : (params.image_height ? [params.image_height] : [])
  const imageSizes = Array.isArray(params.image_size) ? params.image_size : (params.image_size ? [params.image_size] : [])

  // Find the maximum length to process all images
  const maxLength = Math.max(
    images.length,
    imageTypes.length,
    imageDelays.length,
    imageWidths.length,
    imageHeights.length,
    imageSizes.length
  )

  for (let i = 0; i < maxLength; i++) {
    const imageUrl = images[i] as string || ''
    const imageType = imageTypes[i] as string || ''
    const imageDelay = imageDelays[i] as string || '0'
    const imageWidth = imageWidths[i] as string || ''
    const imageHeight = imageHeights[i] as string || ''
    const imageSize = imageSizes[i] as string || ''

    // Skip if no relevant parameters
    if (!imageUrl && !imageType && !imageWidth && !imageHeight && !imageSize) {
      continue
    }

    let finalImageUrl: string | undefined = undefined

    if (imageUrl && imageType === 'external') {
      // External image with proxy
      finalImageUrl = `${baseUrl}/api/image-proxy?url=${encodeURIComponent(imageUrl)}&delay=${parseFloat(imageDelay)}`
    } else if (imageType === 'generate' || imageSize || imageWidth || imageHeight) {
      // Generated image
      const imgParams = new URLSearchParams()
      imgParams.set('delay', parseFloat(imageDelay).toString())
      if (imageSize && imageSize !== 'custom') {
        imgParams.set('size', imageSize)
      } else {
        if (imageWidth) imgParams.set('width', imageWidth)
        if (imageHeight) imgParams.set('height', imageHeight)
      }
      finalImageUrl = `${baseUrl}/api/generate-image?${imgParams.toString()}`
    }

    if (finalImageUrl) {
      imageUrls.push(finalImageUrl)
    }
  }

  // Build openGraph object with custom meta tags
  const openGraphData: any = {
    title: customMetaTags['og:title'] || title,
    description: customMetaTags['og:description'] || description,
    url: customMetaTags['og:url'] || url,
    siteName: finalSiteName,
    type: customMetaTags['og:type'] || 'website',
    ...(imageUrls.length > 0 && { images: imageUrls.map(url => ({ url })) }),
  }

  // Add locale if specified
  if (customMetaTags['og:locale']) {
    openGraphData.locale = customMetaTags['og:locale']
  }

  // Build twitter card data with custom meta tags
  const twitterData: any = {
    card: customMetaTags['twitter:card'] || 'summary_large_image',
    title: customMetaTags['twitter:title'] || title,
    description: customMetaTags['twitter:description'] || description,
    ...(imageUrls.length > 0 && { images: imageUrls }),
  }

  // Build other meta tags
  const otherMetaTags: any = {}
  Object.entries(customMetaTags).forEach(([name, value]) => {
    // Skip meta tags that are already handled by openGraph and twitter
    if (!name.startsWith('og:') && !name.startsWith('twitter:')) {
      otherMetaTags[name] = value
    }
  })

  return {
    title: customMetaTags['og:title'] || title,
    description: customMetaTags['og:description'] || description,
    openGraph: openGraphData,
    twitter: twitterData,
    other: otherMetaTags,
  }
}

const structuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'WebApplication',
      '@id': `${SITE_URL}#app`,
      name: 'OG Simulator',
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      applicationCategory: 'DeveloperApplication',
      operatingSystem: 'Any',
      browserRequirements: 'Requires JavaScript',
    },
    {
      '@type': 'FAQPage',
      '@id': `${SITE_URL}#faq`,
      mainEntity: FAQ.map(({ question, answer }) => ({
        '@type': 'Question',
        name: question,
        acceptedAnswer: { '@type': 'Answer', text: answer },
      })),
    },
  ],
}

export default function OGSimulator() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
      <div className="container mx-auto max-w-6xl">
        <header className="text-center mb-8 pt-8">
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2 text-balance">
            OG Simulator
          </h1>
          <p className="text-lg text-gray-600 dark:text-gray-300 text-pretty">
            Generate test URLs with custom Open Graph tags, images and load delays, then paste them anywhere that shows link previews
          </p>
        </header>

        <Suspense fallback={<p className="text-center text-gray-600 dark:text-gray-300 py-16">Loading the simulator…</p>}>
          <OGSimulatorClient />
        </Suspense>

        <section aria-labelledby="faq-heading" className="max-w-3xl mx-auto mt-16 mb-12">
          <h2 id="faq-heading" className="text-2xl font-bold text-gray-900 dark:text-white mb-6 text-balance">
            Frequently asked questions
          </h2>
          <div className="space-y-6">
            {FAQ.map(({ question, answer }) => (
              <div key={question}>
                <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2 text-balance">
                  {question}
                </h3>
                <p className="text-gray-700 dark:text-gray-300 leading-relaxed text-pretty">{answer}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
