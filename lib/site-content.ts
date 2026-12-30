// Public copy for the home page. The visible FAQ and the FAQPage JSON-LD both
// read from FAQ, so the two texts cannot drift apart. Every sentence must stay
// true of lib/og-tags.ts, lib/test-cases.ts, app/page.tsx and the /api routes.

export const SITE_URL = 'https://og-simulator.vercel.app/'

export const SITE_DESCRIPTION =
  'Generate test URLs with custom Open Graph tags, images and load delays to test link previews.'

export const FAQ: { question: string; answer: string }[] = [
  {
    question: 'How do I test my Open Graph tags?',
    answer:
      'Enter a title and description in OG Simulator, add images and meta tags such as og:type or og:locale, then copy the generated test URL. The page at that URL serves those values as Open Graph and Twitter Card meta tags, so you can paste it into a chat app, a social network or your own link-preview code and see what it reads. As you edit, the simulator also shows a generic preview card and the title and meta tags built from your values, exactly as the test URL serves them.',
  },
  {
    question: "What's the best tool to preview OG meta tags?",
    answer:
      'Build a link preview in OG Simulator and get a live test URL without deploying a page. Set the title, description and image, then paste the URL into the chat app or social network where you want to see the preview. No account is needed. To inspect the tags on a page that’s already live, use a validator that fetches that page.',
  },
  {
    question: 'How can I check how a link preview will look in Slack or iMessage?',
    answer:
      'Copy the test URL from OG Simulator and paste it into a Slack message or an iMessage conversation. The app fetches the URL and builds its preview from the tags the page serves, so you see that app’s own rendering. Changing any value changes the URL, which helps avoid a preview the app cached for an earlier version. The preview card inside OG Simulator is a generic approximation, not a copy of any one app’s design.',
  },
  {
    question: 'Is there a tool that generates test URLs with custom OG tags?',
    answer:
      'Yes. Add a custom tag like og:type or twitter:card in the form, copy the test URL and paste it into the app you’re testing. Edit a tag to get a new URL for your next try. The docs list the supported tags and size limits.',
  },
  {
    question: 'How can I test how a link preview behaves when the OG image loads slowly?',
    answer:
      'Add an image in OG Simulator and set its image load delay. The test URL’s og:image then points to an OG Simulator endpoint that waits that many seconds before returning the image: either a generated placeholder (600×315, 1200×630, 1920×1080 or a custom size) or your own image URL fetched through a proxy. A separate page load delay makes the page’s own meta tags arrive late. The form’s sliders set each delay from 0 to 10 seconds in half-second steps.',
  },
  {
    question: 'How can I test my link-preview code against redirects, missing tags or a bad charset?',
    answer:
      'Pick a test case at the top of the OG Simulator form. The test URL moves to /case/ and serves your tags with one thing changed: a relative og:image, missing tags, tags after 16 to 512 KiB of padding, a windows-1252 page, tags added only by JavaScript, or a 404 or 500 status. Any test URL can also start with up to 5 redirects (301 or 302), which only ever point to OG Simulator’s own pages. Image Type adds two broken images: one answers 404, the other sends PNG bytes labeled text/html. For each case the simulator shows what a correct fetcher gets, so you can compare your code’s result with it. Every /case/ response is at most 1 MiB.',
  },
]
