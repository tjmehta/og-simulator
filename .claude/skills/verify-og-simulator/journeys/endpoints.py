#!/usr/bin/env python3
"""Assert the image endpoints' contract against a running OG Simulator.

Covers TJS-6960 done items 1-4:
  1. /api/image-proxy refuses non-http(s) schemes, reserved addresses (also after
     redirects), non-raster content, oversize bodies and slow upstreams, and
     serves raster images with nosniff.
  2. /api/generate-image accepts integer width/height in 100-2000 and gives 400
     for anything else.
  3. Both routes clamp delay to 0-10 s and honor half seconds.
  4. Ordinary JPEG/PNG proxying and the three presets plus a custom size work.

Local mode (default) starts two stub HTTP servers on loopback:
  * the "allowed" stub, whose origin the app must trust through
    OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN (printed at startup), serving the
    HTML / SVG / oversize / slow / redirect cases;
  * the "blocked" stub, which the proxy must never reach.
Start `next start` with that env var set to the printed origin, or pass
--no-allowance when the app runs without it (then the allowed stub must be
refused too).

Deployed mode (--deployed) skips every stub case and only runs checks that
need no local server: schemes, reserved address literals, generator bounds,
delay clamping and --public-image.

Usage:
  endpoints.py --base http://127.0.0.1:3460 --stub-port 3461 [--no-allowance]
  endpoints.py --base https://<preview>.vercel.app --deployed \
      --public-image https://example.org/photo.jpg [--header 'x-vercel-protection-bypass: ...']

Exit 0 when every check passes, 1 otherwise. Stdlib only.
"""
import argparse
import http.client
import http.server
import json
import os
import socketserver
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
MAX_BYTES = 8 * 1024 * 1024
FETCH_TIMEOUT_S = 10
CLIENT_TIMEOUT_S = 30


# --------------------------------------------------------------------------
# Fixtures
# --------------------------------------------------------------------------

def make_fixtures(tmp: Path) -> dict:
    """Render a noisy 1200x630 JPEG and PNG with the project's own sharp."""
    script = """
const sharp = require('sharp');
const crypto = require('crypto');
const [w, h, out] = [1200, 630, process.argv[1]];
const raw = crypto.randomBytes(w * h * 3);
Promise.all([
  sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 82 }).toFile(out + '/photo.jpg'),
  sharp(raw, { raw: { width: w, height: h, channels: 3 } }).blur(4).png().toFile(out + '/photo.png'),
]).then(() => console.log('ok'), (e) => { console.error(e); process.exit(1); });
"""
    subprocess.run(["node", "-e", script, str(tmp)], cwd=REPO, check=True, capture_output=True)
    return {name: (tmp / name).read_bytes() for name in ("photo.jpg", "photo.png")}


# --------------------------------------------------------------------------
# Stub servers
# --------------------------------------------------------------------------

class ThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def stub_handler(fixtures: dict, blocked_port: int, hits: list):
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *args):
            pass

        def send(self, status, ctype, body, headers=None, length=True):
            self.send_response(status)
            if ctype:
                self.send_header("Content-Type", ctype)
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            if length:
                self.send_header("Content-Length", str(len(body)))
            self.send_header("Connection", "close")
            self.end_headers()
            try:
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def redirect(self, location):
            self.send(302, "text/plain", b"moved", {"Location": location})

        def do_GET(self):
            # Count only the proxy's own requests; other local processes may probe the port.
            if self.headers.get("User-Agent", "").startswith("OG-Simulator/"):
                hits.append(self.path)
            p = urllib.parse.urlparse(self.path).path
            if p == "/photo.jpg":
                self.send(200, "image/jpeg", fixtures["photo.jpg"])
            elif p == "/photo.png":
                self.send(200, "image/png", fixtures["photo.png"])
            elif p == "/photo-params.jpg":
                self.send(200, "image/jpeg; charset=binary", fixtures["photo.jpg"])
            elif p == "/page.html":
                self.send(200, "text/html; charset=utf-8", b"<!doctype html><script>alert(document.domain)</script>")
            elif p == "/image.svg":
                self.send(200, "image/svg+xml", b'<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
            elif p == "/no-ctype":
                self.send(200, None, fixtures["photo.jpg"])
            elif p == "/big.png":
                self.send(200, "image/png", b"\x89PNG" + b"\0" * (MAX_BYTES + 1024))
            elif p == "/big-chunked.png":
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Connection", "close")
                self.end_headers()
                chunk = b"\0" * 65536
                try:
                    for _ in range((MAX_BYTES // len(chunk)) + 8):
                        self.wfile.write(chunk)
                except (BrokenPipeError, ConnectionResetError):
                    pass
                self.close_connection = True
            elif p == "/slow-headers.png":
                time.sleep(FETCH_TIMEOUT_S + 5)
                self.send(200, "image/png", fixtures["photo.png"])
            elif p == "/slow-body.png":
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(fixtures["photo.png"])))
                self.send_header("Connection", "close")
                self.end_headers()
                try:
                    self.wfile.write(fixtures["photo.png"][:100])
                    self.wfile.flush()
                    time.sleep(FETCH_TIMEOUT_S + 5)
                    self.wfile.write(fixtures["photo.png"][100:])
                except (BrokenPipeError, ConnectionResetError):
                    pass
            elif p == "/missing.png":
                self.send(404, "text/plain", b"nope")
            elif p == "/redirect-ok":
                self.redirect("/photo.jpg")
            elif p == "/redirect-chain":
                self.redirect("/redirect-ok")
            elif p == "/redirect-loopback":
                self.redirect(f"http://127.0.0.1:{blocked_port}/photo.jpg")
            elif p == "/redirect-localhost":
                self.redirect(f"http://localhost:{blocked_port}/photo.jpg")
            elif p == "/redirect-metadata":
                self.redirect("http://169.254.169.254/latest/meta-data/")
            elif p == "/redirect-file":
                self.redirect("file:///etc/passwd")
            elif p == "/redirect-loop":
                self.redirect("/redirect-loop")
            else:
                self.send(404, "text/plain", b"unknown stub path")

    return Handler


def start_stub(port, handler):
    server = ThreadingServer(("127.0.0.1", port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


# --------------------------------------------------------------------------
# Client
# --------------------------------------------------------------------------

class Client:
    def __init__(self, base, headers):
        self.base = urllib.parse.urlparse(base.rstrip("/"))
        self.headers = headers

    def get(self, path, timeout=CLIENT_TIMEOUT_S):
        conn_cls = http.client.HTTPSConnection if self.base.scheme == "https" else http.client.HTTPConnection
        conn = conn_cls(self.base.netloc, timeout=timeout)
        start = time.monotonic()
        try:
            conn.request("GET", self.base.path + path, headers=self.headers)
            res = conn.getresponse()
            body = res.read()
            return res.status, {k.lower(): v for k, v in res.getheaders()}, body, time.monotonic() - start
        except Exception as e:  # timeouts and resets count as failures
            return None, {}, repr(e).encode(), time.monotonic() - start
        finally:
            conn.close()


def png_size(body):
    if body[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return struct.unpack(">II", body[16:24])


def proxy(url, delay="0"):
    return "/api/image-proxy?" + urllib.parse.urlencode({"url": url, "delay": delay})


def gen(**params):
    return "/api/generate-image?" + urllib.parse.urlencode(params)


# --------------------------------------------------------------------------
# Checks
# --------------------------------------------------------------------------

class Report:
    def __init__(self):
        self.results = []

    def check(self, name, ok, detail=""):
        self.results.append(ok)
        print(f"{'PASS' if ok else 'FAIL'} {name}" + (f"  [{detail}]" if detail else ""), flush=True)


def summarize(status, headers, body, elapsed):
    textual = status is None or (headers.get("content-type") or "").startswith("text/")
    snippet = body[:60].decode("utf-8", "replace").replace("\n", " ") if body and textual else ""
    return f"status={status} type={headers.get('content-type')} nosniff={headers.get('x-content-type-options')} bytes={len(body)} t={elapsed:.2f}s body={snippet!r}"


def expect_refusal(r, c, name, path, status, timeout=CLIENT_TIMEOUT_S, max_elapsed=None):
    st, h, body, t = c.get(path, timeout=timeout)
    ok = (
        (st in status if isinstance(status, tuple) else st == status)
        and len(body) <= 200
        and h.get("x-content-type-options") == "nosniff"
        and (h.get("content-type") or "").startswith("text/plain")
        and (max_elapsed is None or t <= max_elapsed)
    )
    r.check(name, ok, summarize(st, h, body, t))


def expect_image(r, c, name, path, ctype, expected_body=None, min_elapsed=0.0, max_elapsed=None):
    st, h, body, t = c.get(path)
    ok = (
        st == 200
        and h.get("content-type") == ctype
        and h.get("x-content-type-options") == "nosniff"
        and (expected_body is None or body == expected_body)
        and t >= min_elapsed
        and (max_elapsed is None or t <= max_elapsed)
    )
    r.check(name, ok, summarize(st, h, body, t))
    return st, h, body, t


def scheme_checks(r, c):
    expect_refusal(r, c, "proxy: missing url -> 400", "/api/image-proxy?delay=0", 400)
    expect_refusal(r, c, "proxy: unparseable url -> 400", proxy("not a url"), 400)
    for bad in [
        "ftp://example.com/a.png",
        "file:///etc/passwd",
        "data:image/png;base64,iVBORw0KGgo=",
        "javascript:alert(1)",
        "gopher://example.com/",
    ]:
        expect_refusal(r, c, f"proxy: scheme {bad.split(':')[0]} -> 400", proxy(bad), 400, max_elapsed=5)


def reserved_literal_checks(r, c, blocked_port):
    hosts = [
        f"127.0.0.1:{blocked_port}",
        f"localhost:{blocked_port}",
        f"127.1:{blocked_port}",
        f"2130706433:{blocked_port}",
        f"0x7f.0.0.1:{blocked_port}",
        f"[::1]:{blocked_port}",
        f"[::ffff:7f00:1]:{blocked_port}",
        "0.0.0.0",
        "10.0.0.1",
        "172.16.0.1",
        "192.168.1.1",
        "100.64.0.1",
        "169.254.169.254",
        "198.18.0.1",
        "224.0.0.1",
        "255.255.255.255",
        "[fe80::1]",
        "[fc00::1]",
        "[::]",
        "[64:ff9b::7f00:1]",
        "[2002:7f00:1::1]",
    ]
    for host in hosts:
        expect_refusal(r, c, f"proxy: reserved {host} -> 403", proxy(f"http://{host}/photo.jpg"), 403, max_elapsed=5)
    # Vercel's Node 22 runtime fails to parse the dotted IPv4-mapped spelling
    # (400) where local Node 24 parses it (403). Both refuse before connecting.
    expect_refusal(r, c, f"proxy: reserved [::ffff:127.0.0.1]:{blocked_port} -> 400 or 403",
                   proxy(f"http://[::ffff:127.0.0.1]:{blocked_port}/photo.jpg"), (400, 403), max_elapsed=5)


def stub_checks(r, c, allowed, blocked_port, fixtures, hits):
    expect_image(r, c, "proxy: stub JPEG -> 200 image/jpeg, same bytes", proxy(f"{allowed}/photo.jpg"), "image/jpeg", fixtures["photo.jpg"])
    expect_image(r, c, "proxy: stub PNG -> 200 image/png, same bytes", proxy(f"{allowed}/photo.png"), "image/png", fixtures["photo.png"])
    expect_image(r, c, "proxy: JPEG with content-type params -> image/jpeg", proxy(f"{allowed}/photo-params.jpg"), "image/jpeg", fixtures["photo.jpg"])
    expect_image(r, c, "proxy: relative redirect on allowed origin -> 200", proxy(f"{allowed}/redirect-ok"), "image/jpeg", fixtures["photo.jpg"])
    expect_image(r, c, "proxy: two-hop redirect -> 200", proxy(f"{allowed}/redirect-chain"), "image/jpeg", fixtures["photo.jpg"])

    before = len(hits["blocked"])
    expect_refusal(r, c, "proxy: redirect hop to 127.0.0.1 -> 403", proxy(f"{allowed}/redirect-loopback"), 403)
    expect_refusal(r, c, "proxy: redirect hop to localhost -> 403", proxy(f"{allowed}/redirect-localhost"), 403)
    expect_refusal(r, c, "proxy: redirect hop to 169.254.169.254 -> 403", proxy(f"{allowed}/redirect-metadata"), 403, max_elapsed=5)
    r.check("proxy: blocked stub never received a request", len(hits["blocked"]) == before, f"hits={hits['blocked'][before:]}")
    expect_refusal(r, c, "proxy: redirect hop to file: -> 400", proxy(f"{allowed}/redirect-file"), 400)
    expect_refusal(r, c, "proxy: redirect loop -> 404", proxy(f"{allowed}/redirect-loop"), 404)

    expect_refusal(r, c, "proxy: HTML -> 415", proxy(f"{allowed}/page.html"), 415)
    expect_refusal(r, c, "proxy: SVG -> 415 (refused)", proxy(f"{allowed}/image.svg"), 415)
    expect_refusal(r, c, "proxy: no content-type -> 415", proxy(f"{allowed}/no-ctype"), 415)
    expect_refusal(r, c, "proxy: upstream 404 -> 404", proxy(f"{allowed}/missing.png"), 404)
    expect_refusal(r, c, "proxy: Content-Length over 8 MiB -> 413", proxy(f"{allowed}/big.png"), 413)
    expect_refusal(r, c, "proxy: streamed body over 8 MiB -> 413", proxy(f"{allowed}/big-chunked.png"), 413)
    expect_refusal(r, c, "proxy: slow headers -> 404 within ~10 s", proxy(f"{allowed}/slow-headers.png"), 404, max_elapsed=FETCH_TIMEOUT_S + 3)
    expect_refusal(r, c, "proxy: slow body -> 404 within ~10 s", proxy(f"{allowed}/slow-body.png"), 404, max_elapsed=FETCH_TIMEOUT_S + 3)

    # Delay on the proxy: half seconds honored, out-of-range clamped.
    expect_image(r, c, "proxy: delay=0.5 waits >= 0.5 s", proxy(f"{allowed}/photo.jpg", "0.5"), "image/jpeg", min_elapsed=0.5, max_elapsed=3)
    expect_image(r, c, "proxy: delay=-5 clamps to 0", proxy(f"{allowed}/photo.jpg", "-5"), "image/jpeg", max_elapsed=3)
    expect_image(r, c, "proxy: delay=abc treated as 0", proxy(f"{allowed}/photo.jpg", "abc"), "image/jpeg", max_elapsed=3)
    expect_image(r, c, "proxy: delay=99 clamps to 10 s", proxy(f"{allowed}/photo.jpg", "99"), "image/jpeg", min_elapsed=10, max_elapsed=13)


def no_allowance_checks(r, c, allowed):
    expect_refusal(r, c, "proxy: stub origin refused when the test allowance is unset", proxy(f"{allowed}/photo.jpg"), 403, max_elapsed=5)
    expect_refusal(r, c, "proxy: stub redirect refused when the test allowance is unset", proxy(f"{allowed}/redirect-ok"), 403, max_elapsed=5)


def public_image_checks(r, c, url):
    st, h, body, t = c.get(proxy(url, "0.5"))
    ok = (
        st == 200
        and (h.get("content-type") or "") in ("image/jpeg", "image/png", "image/gif", "image/webp", "image/avif")
        and h.get("x-content-type-options") == "nosniff"
        and len(body) > 0
        and t >= 0.5
    )
    r.check(f"proxy: public image {url} with delay=0.5 -> 200", ok, summarize(st, h, body, t))


def generator_checks(r, c, slow):
    def expect_png(name, path, size, min_elapsed=0.0, max_elapsed=None):
        st, h, body, t = c.get(path)
        ok = (
            st == 200
            and h.get("content-type") == "image/png"
            and png_size(body) == size
            and t >= min_elapsed
            and (max_elapsed is None or t <= max_elapsed)
        )
        r.check(name, ok, f"status={st} size={png_size(body)} t={t:.2f}s")

    expect_png("generate: size=small -> 600x315", gen(size="small", delay="0"), (600, 315))
    expect_png("generate: size=medium -> 1200x630", gen(size="medium", delay="0"), (1200, 630))
    expect_png("generate: size=large -> 1920x1080", gen(size="large", delay="0"), (1920, 1080))
    expect_png("generate: no params -> 1200x630", gen(), (1200, 630))
    expect_png("generate: size=constructor falls back to width/height", gen(size="constructor", width="640", height="320"), (640, 320))
    expect_png("generate: custom 800x400", gen(width="800", height="400", delay="0"), (800, 400))
    expect_png("generate: custom 1200x631", gen(width="1200", height="631", delay="0"), (1200, 631))
    for w, h in [(100, 100), (2000, 2000), (100, 2000), (2000, 100), (1920, 1080)]:
        expect_png(f"generate: in range {w}x{h}", gen(width=str(w), height=str(h)), (w, h))
    for w, h in [("0", "630"), ("99", "630"), ("2001", "630"), ("12.5", "630"), ("1200abc", "630"),
                 ("-5", "630"), ("abc", "630"), ("1e3", "630"), ("99999999", "630"),
                 ("1200", "0"), ("1200", "2001"), ("1200", " 630")]:
        expect_refusal(r, c, f"generate: width={w!r} height={h!r} -> 400", gen(width=w, height=h), 400, max_elapsed=5)
    expect_png("generate: delay=0.5 waits >= 0.5 s", gen(size="medium", delay="0.5"), (1200, 630), min_elapsed=0.5, max_elapsed=4)
    expect_png("generate: delay=-1 clamps to 0", gen(size="small", delay="-1"), (600, 315), max_elapsed=4)
    if slow:
        expect_png("generate: delay=99 clamps to 10 s", gen(size="small", delay="99"), (600, 315), min_elapsed=10, max_elapsed=14)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", required=True, help="App origin, e.g. http://127.0.0.1:3460")
    ap.add_argument("--stub-port", type=int, default=3461, help="Allowed stub port; the blocked stub uses this +1")
    ap.add_argument("--no-allowance", action="store_true", help="The app runs without OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN")
    ap.add_argument("--deployed", action="store_true", help="Skip stub cases (remote deployment)")
    ap.add_argument("--public-image", action="append", default=[], help="Public JPEG/PNG URL to proxy (repeatable)")
    ap.add_argument("--header", action="append", default=[], help="Extra request header 'Name: value' (repeatable)")
    ap.add_argument("--skip-slow-generate", action="store_true", help="Skip the 10 s generator clamp check")
    args = ap.parse_args()

    headers = {"User-Agent": "og-simulator-verify/1.0"}
    for hv in args.header:
        k, _, v = hv.partition(":")
        headers[k.strip()] = v.strip()
    c = Client(args.base, headers)
    r = Report()

    allowed = f"http://127.0.0.1:{args.stub_port}"
    blocked_port = args.stub_port + 1
    hits = {"allowed": [], "blocked": []}

    if not args.deployed:
        with tempfile.TemporaryDirectory() as tmp:
            fixtures = make_fixtures(Path(tmp))
        start_stub(args.stub_port, stub_handler(fixtures, blocked_port, hits["allowed"]))
        start_stub(blocked_port, stub_handler(fixtures, blocked_port, hits["blocked"]))
        print(f"stubs: allowed {allowed} (set OG_SIMULATOR_TEST_PROXY_ALLOW_ORIGIN={allowed}), blocked http://127.0.0.1:{blocked_port}", flush=True)

    scheme_checks(r, c)
    reserved_literal_checks(r, c, blocked_port)
    if not args.deployed:
        if args.no_allowance:
            no_allowance_checks(r, c, allowed)
        else:
            stub_checks(r, c, allowed, blocked_port, fixtures, hits)
        r.check("proxy: blocked stub received no requests in the whole run", not hits["blocked"], f"hits={hits['blocked']}")
    for url in args.public_image:
        public_image_checks(r, c, url)
    generator_checks(r, c, slow=not args.skip_slow_generate)

    passed = sum(r.results)
    print(json.dumps({"passed": passed, "failed": len(r.results) - passed, "total": len(r.results)}))
    print("ALL PASS" if all(r.results) else "SOME FAIL")
    sys.exit(0 if all(r.results) else 1)


if __name__ == "__main__":
    main()
