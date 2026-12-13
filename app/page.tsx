import { Metadata } from 'next'
import { Suspense } from 'react'
import { headers } from 'next/headers'
import Link from 'next/link'
import OGSimulatorClient from './og-simulator-client-new'
import { FAQ, SITE_DESCRIPTION, SITE_URL } from '@/lib/site-content'
import { buildServedTags, servedTagsToMetadata } from '@/lib/og-tags'

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>

function toURLSearchParams(params: Awaited<SearchParams>): URLSearchParams {
  const result = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) {
      result.append(key, item)
    }
  }
  return result
}

// The origin the test URL and its image URLs use. The tag panel gets the same
// value as a prop, so its URLs match the served ones on the server and in the
// browser.
async function getBaseUrl(): Promise<string> {
  const headersList = await headers()
  const host = headersList.get('host') || 'localhost:3000'
  const protocol = headersList.get('x-forwarded-proto') || 'http'
  return `${protocol}://${host}`
}

export async function generateMetadata({ searchParams }: { searchParams: SearchParams }): Promise<Metadata> {
  const params = toURLSearchParams(await searchParams)

  // Page load delay: the meta tags arrive late.
  const delay = parseFloat(params.get('delay') || '0')
  if (delay > 0) {
    await new Promise(resolve => setTimeout(resolve, delay * 1000))
  }

  return servedTagsToMetadata(buildServedTags(params, await getBaseUrl()))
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

export default async function OGSimulator() {
  const baseUrl = await getBaseUrl()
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
          <p className="mt-3 text-base">
            <Link href="/docs" className="font-medium text-blue-700 underline decoration-blue-700/40 underline-offset-4 hover:decoration-blue-700 dark:text-blue-300">
              Docs: every test-URL parameter and how link-preview fetchers behave
            </Link>
          </p>
        </header>

        <Suspense fallback={<p className="text-center text-gray-600 dark:text-gray-300 py-16">Loading the simulator…</p>}>
          <OGSimulatorClient baseUrl={baseUrl} />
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
