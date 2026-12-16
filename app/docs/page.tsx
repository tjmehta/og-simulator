import type { Metadata } from 'next'
import Link from 'next/link'
import { Fragment, type ReactNode } from 'react'
import { SITE_URL } from '@/lib/site-content'
import {
  CASE_ROWS,
  CASE_RULES,
  CASES_INTRO,
  CUSTOM_TAG_PARAMS,
  CUSTOM_TAG_RULES,
  DELAYS,
  DOCS_DESCRIPTION,
  DOCS_H1,
  DOCS_MODIFIED,
  DOCS_TITLE,
  DOCS_URL,
  FETCHER_ROWS,
  FETCHERS_INTRO,
  FETCHERS_OUTRO,
  FOOTER,
  IMAGE_PARAMS,
  IMAGE_TYPES,
  IMAGES_INTRO,
  INTRO,
  PAGE_TAG_NOTES,
  PAGE_TAG_PARAMS,
  RECIPES,
  REFERENCE_INTRO,
  SITE_ORIGIN,
  type Para,
  type ParamRow,
} from '@/lib/docs-content'

// Static and server-rendered: every claim is in the HTML, with no client JS.
export const metadata: Metadata = {
  title: DOCS_TITLE,
  description: DOCS_DESCRIPTION,
  alternates: { canonical: DOCS_URL },
  openGraph: { title: DOCS_TITLE, description: DOCS_DESCRIPTION, url: DOCS_URL, siteName: 'OG Simulator', type: 'article' },
  twitter: { card: 'summary', title: DOCS_TITLE, description: DOCS_DESCRIPTION },
}

const structuredData = {
  '@context': 'https://schema.org',
  '@type': 'TechArticle',
  '@id': `${DOCS_URL}#article`,
  headline: DOCS_TITLE,
  description: DOCS_DESCRIPTION,
  url: DOCS_URL,
  mainEntityOfPage: DOCS_URL,
  inLanguage: 'en',
  datePublished: DOCS_MODIFIED,
  dateModified: DOCS_MODIFIED,
  about: { '@id': `${SITE_URL}#app` },
  isPartOf: { '@type': 'WebSite', name: 'OG Simulator', url: SITE_URL },
  citation: FETCHER_ROWS.map(({ source }) => ({ '@type': 'CreativeWork', name: source.label, url: source.href })),
}

// `code` and [label](href), the only markup lib/docs-content.ts uses.
function Rich({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\[[^\]]+\]\([^)]+\))/)
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('`') && part.endsWith('`')) return <code key={i}>{part.slice(1, -1)}</code>
        const link = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
        if (link) return <a key={i} href={link[2]}>{link[1]}</a>
        return <Fragment key={i}>{part}</Fragment>
      })}
    </>
  )
}

function Sentences({ para }: { para: Para }) {
  return para.map(({ id, text }, i) => (
    <Fragment key={id}>
      {i > 0 && ' '}
      <Rich text={text} />
    </Fragment>
  ))
}

/** An example test URL. The journey fetches every link marked data-example. */
function Example({ path, id, full = false }: { path: string; id: string; full?: boolean }) {
  return (
    <a href={SITE_ORIGIN + path} data-example={id} className="docs-url">
      <code>{full ? SITE_ORIGIN + path : path}</code>
    </a>
  )
}

/** A table that scrolls on its own on wide screens and stacks its rows on narrow ones. */
function DocsTable({ labelledBy, head, children }: { labelledBy: string; head: string[]; children: ReactNode }) {
  return (
    <div className="docs-table-wrap" role="region" aria-labelledby={labelledBy} tabIndex={0}>
      <table className="docs-table">
        <thead>
          <tr>
            {head.map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function ParamTable({ labelledBy, rows, withDefault = true }: { labelledBy: string; rows: ParamRow[]; withDefault?: boolean }) {
  const head = ['Parameter', 'Type', ...(withDefault ? ['Default'] : []), 'Values', 'What it does', 'Example']
  return (
    <DocsTable labelledBy={labelledBy} head={head}>
      {rows.map((row) => (
        <tr key={row.id}>
          <th scope="row">
            <Rich text={row.param} />
          </th>
          <td data-label="Type">{row.type}</td>
          {withDefault && (
            <td data-label="Default">
              <Rich text={row.default ?? ''} />
            </td>
          )}
          <td data-label="Values">
            <Rich text={row.values} />
          </td>
          <td data-label="What it does">
            <Rich text={row.does} />
          </td>
          <td data-label="Example">
            <Example path={row.example} id={row.id} />
          </td>
        </tr>
      ))}
    </DocsTable>
  )
}

const TOC = [
  ['parameters', 'Parameter reference'],
  ['cases', 'Failure-mode test pages'],
  ['recipes', 'Five test URLs to start with'],
  ['fetchers', 'How real link-preview fetchers behave'],
] as const

export default function DocsPage() {
  return (
    <main className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 px-4 pb-16">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData).replace(/</g, '\\u003c') }}
      />
      <article className="docs mx-auto max-w-5xl">
        <nav aria-label="Breadcrumb" className="docs-breadcrumb pt-6 text-sm">
          <Link href="/">OG Simulator</Link>
        </nav>
        <header className="mt-2 mb-8">
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white text-balance">{DOCS_H1}</h1>
          {INTRO.map((para) => (
            <p key={para[0].id} className="mt-4 text-lg">
              <Sentences para={para} />
            </p>
          ))}
        </header>

        <nav aria-labelledby="toc-heading" className="docs-toc">
          <h2 id="toc-heading">On this page</h2>
          <ul>
            {TOC.map(([id, label]) => (
              <li key={id}>
                <a href={`#${id}`}>{label}</a>
              </li>
            ))}
          </ul>
        </nav>

        <section aria-labelledby="parameters">
          <h2 id="parameters">Parameter reference</h2>
          <p>
            <Sentences para={REFERENCE_INTRO} />
          </p>

          <h3 id="page-tags">Page tags</h3>
          <ParamTable labelledBy="page-tags" rows={PAGE_TAG_PARAMS} />
          <p>
            <Sentences para={PAGE_TAG_NOTES} />
          </p>

          <h3 id="images">Images</h3>
          <p>
            <Sentences para={IMAGES_INTRO} />
          </p>
          <ParamTable labelledBy="images" rows={IMAGE_PARAMS} />
          <p>
            What each <code>image_type</code> serves:
          </p>
          <ul>
            {IMAGE_TYPES.map(({ type, sentences }) => (
              <li key={type}>
                <code>{type}</code>: <Sentences para={sentences} />
              </li>
            ))}
          </ul>

          <h3 id="custom-meta-tags">Custom meta tags</h3>
          <ParamTable labelledBy="custom-meta-tags" rows={CUSTOM_TAG_PARAMS} withDefault={false} />
          <ul>
            {CUSTOM_TAG_RULES.map((para) => (
              <li key={para[0].id}>
                <Sentences para={para} />
              </li>
            ))}
          </ul>

          <h3 id="delays">Delays and User-Agents</h3>
          <p>
            <Sentences para={DELAYS} />
          </p>
        </section>

        <section aria-labelledby="cases">
          <h2 id="cases">
            Failure-mode test pages (<code>/case/</code>)
          </h2>
          <p>
            <Sentences para={CASES_INTRO} />
          </p>
          <DocsTable labelledBy="cases" head={['Case', 'Parameter and values (first is the default)', 'What it serves', 'Example']}>
            {CASE_ROWS.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  <Rich text={row.slug} />
                </th>
                <td data-label="Parameter and values (first is the default)">
                  <Rich text={row.params} />
                </td>
                <td data-label="What it serves">
                  <Rich text={row.serves} />
                </td>
                <td data-label="Example">
                  <Example path={row.example} id={row.id} />
                </td>
              </tr>
            ))}
          </DocsTable>
          <ul>
            {CASE_RULES.map((para) => (
              <li key={para[0].id}>
                <Sentences para={para} />
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="recipes">
          <h2 id="recipes">Five test URLs to start with</h2>
          {RECIPES.map((recipe, i) => (
            <Fragment key={recipe.id}>
              <h3 id={`recipe-${i + 1}`}>
                {i + 1}. <Rich text={recipe.title} />
              </h3>
              <p className="docs-recipe-url">
                <Example path={recipe.example} id={recipe.id} full />
              </p>
              <p>
                <Sentences para={recipe.body} />
              </p>
            </Fragment>
          ))}
        </section>

        <section aria-labelledby="fetchers">
          <h2 id="fetchers">How real link-preview fetchers behave</h2>
          <p>
            <Sentences para={FETCHERS_INTRO} />
          </p>
          <DocsTable labelledBy="fetchers" head={['Fetcher', 'What its own documentation says', 'Source']}>
            {FETCHER_ROWS.map((row) => (
              <tr key={row.source.href}>
                <th scope="row">
                  <Rich text={row.fetcher} />
                </th>
                <td data-label="What its own documentation says">
                  <Sentences para={row.says} />
                </td>
                <td data-label="Source">
                  <a href={row.source.href}>{row.source.label}</a>
                </td>
              </tr>
            ))}
          </DocsTable>
          <p>
            <Sentences para={FETCHERS_OUTRO} />
          </p>
        </section>

        <footer className="mt-12 border-t border-gray-300/70 pt-6 text-sm">
          <p>
            <Sentences para={FOOTER} />
          </p>
        </footer>
      </article>
    </main>
  )
}
