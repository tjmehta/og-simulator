# Crawler-UA matrix from TJS-5714 (check.py), reused unchanged apart from this
# header, the optional extra-header support and the htmlLimitedBots rows below,
# and one FAQ probe that TJS-6961 updated when it changed the custom-tag copy.
# Usage: crawlers.py <base-url>   e.g. crawlers.py http://127.0.0.1:3460
# Set OG_VERIFY_HEADER="Name: value" to send one extra header (a Vercel
# protection-bypass header for a preview behind SSO).
import sys, re, json, urllib.request, html
base = sys.argv[1].rstrip('/')
UAS = {
 'GPTBot':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
 'OAI-SearchBot':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot',
 'ChatGPT-User':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot',
 'PerplexityBot':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)',
 'ClaudeBot':'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)',
 'Google-Extended':'Mozilla/5.0 (compatible; Google-Extended)',
 'Googlebot':'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
 'Chrome':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
}
sys.path.insert(0, sys.argv[2]) if len(sys.argv)>2 else None
FAQ_Q = ["How do I test my Open Graph tags?","What&#x27;s the best tool to preview OG meta tags?","How can I check how a link preview will look in Slack or iMessage?","Is there a tool that generates test URLs with custom OG tags?","How can I test how a link preview behaves when the OG image loads slowly?","How can I test my link-preview code against redirects, missing tags or a bad charset?"]
PROBES = [
    "get a live test URL without deploying a page",
    "use a validator that fetches that page",
    "generic approximation",
    "The docs list the supported tags and size limits.",
    "waits that many seconds before returning the image",
    "only ever point to OG Simulator’s own pages",
]
paths = ['/', '/?title=Hello&description=Slow+image+test&site_name=Example&image=&image_type=generate&image_delay=3&image_size=medium']
import os
EXTRA = dict([tuple(x.strip() for x in os.environ['OG_VERIFY_HEADER'].split(':', 1))]) if os.environ.get('OG_VERIFY_HEADER') else {}
def get(path, ua):
    r = urllib.request.urlopen(urllib.request.Request(base+path, headers={'User-Agent':ua, **EXTRA}), timeout=60)
    return r.status, r.headers.get('content-type'), r.read().decode()
ok = True
for path in paths:
    for name, ua in UAS.items():
        st, ct, body = get(path, ua)
        ld = re.findall(r'<script type="application/ld\+json">(.*?)</script>', body, re.S)
        stripped = re.sub(r'<script(?![^>]*ld\+json)[^>]*>.*?</script>', '', body, flags=re.S)
        noscript = re.sub(r'<script[^>]*>.*?</script>', '', stripped, flags=re.S)  # visible markup only
        hidden_at = noscript.find('<div hidden id="S:')
        before = noscript if hidden_at < 0 else noscript[:hidden_at]
        sec = before.find('<section aria-labelledby="faq-heading"')
        cut = before[sec:] if sec >= 0 else ''
        head = body[:body.find('</head>')]
        title_in_head = '<title>' in head
        h1s = re.findall(r'<h1[^>]*>(.*?)</h1>', stripped, re.S)
        missing = [q for q in FAQ_Q+PROBES if q not in cut]
        text = re.sub(r'<[^>]+>', ' ', re.sub(r'<script.*?</script>|<style.*?</style>', '', stripped, flags=re.S))
        words = len(html.unescape(text).split())
        types = []
        for blk in ld:
            d = json.loads(blk); types += [g['@type'] for g in d.get('@graph', [d])]
        good = (title_in_head or name in ('Googlebot','Chrome')) and st == 200 and len(h1s) == 1 and h1s[0].strip() == 'OG Simulator' and not missing and set(types) >= {'WebApplication','FAQPage'}
        ok &= good
        print(f"{'PASS' if good else 'FAIL'} {name:16} {path[:40]:40} {st} h1={[h.strip() for h in h1s]} words={words} ld={types} missing={missing} titleInHead={title_in_head} ogTitle={re.findall(r'property="og:title" content="([^"]*)"', body)[:1]} ogImage={re.findall(r'property="og:image" content="([^"]*)"', body)[:1]}")
for name, ua in UAS.items():
    st, ct, body = get('/llms.txt', ua)
    g = st == 200 and ct.startswith('text/plain') and body.startswith('# OG Simulator') and 'og-simulator.vercel.app/' in body
    ok &= g
    print(f"{'PASS' if g else 'FAIL'} {name:16} /llms.txt {st} {ct} {len(body)}B")
# htmlLimitedBots check. When metadata resolves quickly, Next puts <title> in
# <head> for every user agent, so the matrix above cannot tell whether the list
# works. A 1 s page delay makes Next stream metadata into <body> for user
# agents outside htmlLimitedBots. Chrome must lose <title> from <head> (proves
# the probe is sensitive) and every other crawler must keep <title> and
# og:title there. Googlebot runs JavaScript and is outside Next's default list,
# so it is reported but not asserted.
for name, ua in UAS.items():
    st, ct, body = get('/?title=Delayed&delay=1', ua)
    head = body[:body.find('</head>')]
    in_head = '<title>' in head and 'property="og:title"' in head
    expected = {'Chrome': False, 'Googlebot': None}.get(name, True)
    g = st == 200 and (expected is None or in_head == expected)
    ok &= g
    print(f"{'PASS' if g else 'FAIL'} {name:16} /?delay=1 {st} titleAndOgInHead={in_head} expected={expected}")
for p in ['/robots.txt','/sitemap.xml']:
    st, ct, body = get(p, UAS['GPTBot']); print(p, st, ct); print(body)
print('ALL PASS' if ok else 'SOME FAIL')
