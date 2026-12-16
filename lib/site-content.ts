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
      'Enter a title and description in OG Simulator, add images and meta tags such as og:type or og:locale, then copy the generated test URL. The page at that URL serves those values as Open Graph and Twitter Card meta tags, so you can paste it into a chat app, a social network or your own link-preview code and see what it reads. As you edit, the simulator also shows a generic preview card and the title and meta tags built from your values, exactly as the test URL serves them. It does not fetch tags from your own site; it serves the test tags you choose.',
  },
  {
    question: "What's the best tool to preview OG meta tags?",
    answer:
      'It depends on what you are checking. A validator that fetches an existing page checks tags you have already deployed. OG Simulator is for building test pages instead: it shows a generic preview card and the meta tags built from the values you enter, exactly as its test URL serves them, and gives you that live test URL, without deploying anything. No account is needed.',
  },
  {
    question: 'How can I check how a link preview will look in Slack or iMessage?',
    answer:
      'Copy the test URL from OG Simulator and paste it into a Slack message or an iMessage conversation. The app fetches the URL and builds its preview from the tags the page serves, so you see that app’s own rendering. Changing any value changes the URL, which helps avoid a preview the app cached for an earlier version. The preview card inside OG Simulator is a generic approximation, not a copy of any one app’s design.',
  },
  {
    question: 'Is there a tool that generates test URLs with custom OG tags?',
    answer:
      'Yes. OG Simulator builds a test URL from its form: title, description, site name, images, a page delay and custom meta tags. Everything is encoded in the query string, so the link needs no account or saved state. Custom tags can set og:title, og:description, og:url, og:type, og:site_name, og:locale, og:image:alt, twitter:card, twitter:site, twitter:creator, twitter:title and twitter:description. og:type must be an Open Graph type such as website or article, and og:image:alt is added to each image. A test URL serves up to 10 images and 20 custom meta tags, and its tags can come to at most 32 KiB, with each character counted at its largest escaped size on the page (" counts 10 bytes, & 9, < and > 8, \' 6); a test URL with more answers 414 instead of the page. Tags whose names do not start with og: or twitter: are added as plain meta name tags. Other og: and twitter: names are not served. Generated images also get og:image:type, plus og:image:width and og:image:height when the size is a preset or a custom width and height in whole pixels from 100 to 2000.',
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
