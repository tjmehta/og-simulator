// Image routes wait at most this long, matching the form's 0-10 s sliders and
// the public copy in lib/site-content.ts and public/llms.txt.
export const MAX_DELAY_SECONDS = 10

/** Parse a `delay` query value in seconds, keeping fractions, clamped to 0-10. */
export function parseDelaySeconds(value: string | null): number {
  const seconds = Number.parseFloat(value ?? '')
  if (!Number.isFinite(seconds) || seconds <= 0) return 0
  return Math.min(seconds, MAX_DELAY_SECONDS)
}

export function wait(seconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000))
}
