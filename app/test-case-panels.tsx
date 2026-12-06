'use client'

import { Fragment, useId } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  CASES,
  CASE_SLUGS,
  MAX_REDIRECTS,
  REDIRECT_STATUSES,
  type CaseSlug,
  type ExpectedCard,
  type ExpectedRow,
  type RedirectStatus,
} from '@/lib/test-cases'

export type TestCaseChoice = CaseSlug | 'normal'

/**
 * Monospace text that wraps after / ? & =, the characters that separate a
 * URL's path and parameters; a token too long for its column also needs
 * overflow-wrap:anywhere on the parent. Characters inside a value (such as
 * %22 or -) get no break, so a long value adds no markup per character.
 */
export function Breakable({ text }: { text: string }) {
  const parts = text.split(/(?<=[/?&=])/)
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < parts.length - 1 && <wbr />}
        </Fragment>
      ))}
    </>
  )
}

type FieldsProps = {
  testCase: TestCaseChoice
  onTestCaseChange: (value: TestCaseChoice) => void
  variant: Record<string, string>
  onVariantChange: (param: string, value: string) => void
  redirects: number
  onRedirectsChange: (value: number) => void
  redirectStatus: RedirectStatus
  onRedirectStatusChange: (value: RedirectStatus) => void
}

/** The amber "Test case" block at the top of the form. */
export function TestCaseFields(props: FieldsProps) {
  const id = useId()
  const variants = props.testCase === 'normal' ? [] : CASES[props.testCase].variants
  return (
    <div className="space-y-4 rounded-lg border border-l-4 border-l-amber-500 p-4" data-testid="test-case-block">
      <div className="space-y-2">
        <Label htmlFor={`${id}-case`}>Test case</Label>
        <Select value={props.testCase} onValueChange={(value) => props.onTestCaseChange(value as TestCaseChoice)}>
          <SelectTrigger id={`${id}-case`} className="w-full" data-testid="test-case">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="normal">Normal page</SelectItem>
            {CASE_SLUGS.map((slug) => (
              <SelectItem key={slug} value={slug}>
                🧪 {CASES[slug].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {props.testCase !== 'normal' && (
          <p className="text-xs text-gray-600 dark:text-gray-400 text-pretty">{CASES[props.testCase].summary}</p>
        )}
      </div>

      {variants.map((variant) => (
        <div key={variant.param} className="space-y-2">
          <Label htmlFor={`${id}-variant-${variant.param}`}>{variant.label}</Label>
          <Select
            value={props.variant[variant.param] ?? variant.options[0].value}
            onValueChange={(value) => props.onVariantChange(variant.param, value)}
          >
            <SelectTrigger id={`${id}-variant-${variant.param}`} className="w-full" data-testid={`variant-${variant.param}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {variant.options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}

      <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium leading-none mb-2">Redirects first</legend>
          <div className="inline-flex rounded-md border shadow-xs">
            {Array.from({ length: MAX_REDIRECTS + 1 }, (_, hops) => (
              <label key={hops} className="relative">
                <input
                  type="radio"
                  name={`${id}-redirects`}
                  value={hops}
                  checked={props.redirects === hops}
                  onChange={() => props.onRedirectsChange(hops)}
                  className="peer sr-only"
                  data-testid={`redirects-${hops}`}
                />
                <span
                  className={`flex min-h-9 min-w-9 cursor-pointer items-center justify-center font-mono text-sm tabular-nums peer-not-checked:hover:bg-gray-100 dark:peer-not-checked:hover:bg-gray-800 peer-checked:bg-gray-900 peer-checked:text-white dark:peer-checked:bg-white dark:peer-checked:text-gray-900 peer-focus-visible:relative peer-focus-visible:ring-[3px] peer-focus-visible:ring-ring/50 pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${hops === 0 ? 'rounded-l-md' : 'border-l'} ${hops === MAX_REDIRECTS ? 'rounded-r-md' : ''}`}
                >
                  {hops}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {props.redirects > 0 && (
          <div className="space-y-2">
            <Label htmlFor={`${id}-redirect-status`}>Redirect status</Label>
            <Select value={props.redirectStatus} onValueChange={(value) => props.onRedirectStatusChange(value as RedirectStatus)}>
              <SelectTrigger id={`${id}-redirect-status`} className="w-32" data-testid="redirect-status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REDIRECT_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {status} {status === '301' ? 'Moved' : 'Found'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
    </div>
  )
}

/** A form section the chosen case does not serve, as one read-only row. */
export function CaseOwnedRow({ name, note }: { name: string; note: string }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2 rounded-lg border border-dashed px-3 py-2 text-sm text-gray-600 dark:text-gray-400">
      <span className="font-mono text-gray-900 dark:text-gray-100">{name}</span>
      <span aria-hidden="true">·</span>
      <span>{note}</span>
    </div>
  )
}

/** "What a correct fetcher gets": the expected card and one row per check. */
export function ExpectedResultCard({ card, rows, testUrl }: { card: ExpectedCard; rows: ExpectedRow[]; testUrl: string }) {
  return (
    <Card data-testid="expected-result">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <span aria-hidden="true">✅</span>
          What a correct fetcher gets
        </CardTitle>
        <CardDescription>Compare your link-preview code&apos;s result with this</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {card ? (
          <div className="border rounded-lg p-4 bg-white dark:bg-gray-800 space-y-3">
            {card.image && (
              <div className="w-full aspect-[1200/630] bg-gray-200 dark:bg-gray-700 rounded overflow-hidden">
                <img src={card.image} alt="The og:image a correct fetcher loads" className="w-full h-full object-contain" />
              </div>
            )}
            <div>
              {card.siteName && <div className="font-semibold text-blue-600 dark:text-blue-400 text-sm mb-1">{card.siteName}</div>}
              {card.title && <p className="font-bold text-lg text-gray-900 dark:text-white line-clamp-2 [overflow-wrap:anywhere]">{card.title}</p>}
              {card.description && <p className="text-gray-600 dark:text-gray-300 text-sm mt-1 line-clamp-2 [overflow-wrap:anywhere]">{card.description}</p>}
            </div>
          </div>
        ) : (
          <div className="border rounded-lg p-4 bg-white dark:bg-gray-800 space-y-1">
            <p className="text-sm font-medium text-gray-900 dark:text-white">No preview card: show the bare link</p>
            <p className="font-mono text-xs text-blue-600 dark:text-blue-400 line-clamp-2 [overflow-wrap:anywhere]">
              <Breakable text={testUrl} />
            </p>
          </div>
        )}

        <dl className="divide-y rounded-lg border text-sm">
          {rows.map((row) => (
            <div key={row.label} className="grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)] gap-x-3 px-3 py-2.5">
              <dt className="text-gray-600 dark:text-gray-400">{row.label}</dt>
              <dd className="space-y-1 min-w-0">
                <div className="font-mono text-gray-900 dark:text-gray-100 [overflow-wrap:anywhere]">
                  <Breakable text={row.value} />
                </div>
                {row.note && <div className="text-xs text-gray-600 dark:text-gray-400 text-pretty [overflow-wrap:anywhere]">{row.note}</div>}
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
