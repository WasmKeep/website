#!/usr/bin/env python3
"""Checks a running site, local or public, with the standard library only.

    scripts/smoke.py http://127.0.0.1:8080
    scripts/smoke.py https://wasmkeep.dev --external

It reads every page of the sitemap, follows every link of the site, checks
the headers, presses two buttons once each, and follows the counts over a
WebSocket. `--external` also asks for every link to another site, and for
the anchors of the documentation. `--limits` presses until it is refused:
use it on a local site, it writes about twenty times.
"""
import argparse
import base64
import hashlib
import json
import os
import socket
import ssl
import struct
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.parse import unquote, urldefrag, urljoin, urlsplit

PUBLIC = "https://wasmkeep.dev"
AGENT = "wasmkeep-website-smoke/1"
PAGE_CACHE = "public, no-transform, max-age=300, stale-while-revalidate=600, stale-if-error=86400"
failures = 0


def check(what, ok, got=""):
    global failures
    if not ok:
        failures += 1
    print(f"{'ok  ' if ok else 'FAIL'} {what}" + ("" if ok else f": {got}"), flush=True)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_):
        return None


direct = urllib.request.build_opener(NoRedirect)


def ask(url, method="GET", headers=None, opener=direct):
    """The status, the headers and the body, whatever the status."""
    request = urllib.request.Request(url, method=method, headers={"User-Agent": AGENT, **(headers or {})})
    try:
        with opener.open(request, timeout=30) as answer:
            return answer.status, answer.headers, answer.read()
    except urllib.error.HTTPError as error:
        return error.code, error.headers, error.read()


class Page(HTMLParser):
    def __init__(self, body):
        super().__init__(convert_charrefs=True)
        self.ids, self.links, self.meta, self.canonical, self.inline = set(), [], {}, None, []
        self.feed(body.decode())

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "a" and a.get("name"):
            self.ids.add(a["name"])
        if tag == "link" and a.get("rel") == "canonical":
            self.canonical = a["href"]
        elif tag in ("a", "link") and a.get("href"):
            self.links.append(a["href"])
        if tag in ("script", "img") and a.get("src"):
            self.links.append(a["src"])
        if tag == "meta":
            self.meta[a.get("name") or a.get("property")] = a.get("content")
        if "style" in a or tag == "style" or (tag == "script" and not a.get("src")):
            self.inline.append(tag)


class Socket:
    """Just enough of a WebSocket client."""

    def __init__(self, base, path):
        url = urlsplit(base)
        secure = url.scheme == "https"
        self.stream = socket.create_connection((url.hostname, url.port or (443 if secure else 80)), timeout=10)
        if secure:
            self.stream = ssl.create_default_context().wrap_socket(self.stream, server_hostname=url.hostname)
        key = base64.b64encode(os.urandom(16)).decode()
        self.stream.sendall((f"GET {path} HTTP/1.1\r\nHost: {url.netloc}\r\nUpgrade: websocket\r\n"
                             f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n"
                             f"User-Agent: {AGENT}\r\nOrigin: {base}\r\n\r\n").encode())
        head = b""
        while not head.endswith(b"\r\n\r\n"):
            head += self.exact(1)
        lines = head.decode().split("\r\n")
        if lines[0].split()[1] != "101":
            raise OSError(lines[0])
        want = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        if not any(line.lower() == f"sec-websocket-accept: {want.lower()}" for line in lines):
            raise OSError("wrong Sec-WebSocket-Accept")

    def exact(self, size):
        data = b""
        while len(data) < size:
            chunk = self.stream.recv(size - len(data))
            if not chunk:
                raise OSError("closed")
            data += chunk
        return data

    def send(self, opcode, data):
        mask = os.urandom(4)
        self.stream.sendall(bytes([0x80 | opcode, 0x80 | len(data)]) + mask
                            + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def receive(self, seconds):
        """The next text or close frame: (opcode, body)."""
        end = time.monotonic() + seconds
        while True:
            self.stream.settimeout(max(0.01, end - time.monotonic()))
            first, second = self.exact(2)
            size = second & 0x7F
            if size == 126:
                size = struct.unpack("!H", self.exact(2))[0]
            body = self.exact(size)
            if first & 0x0F == 9:
                self.send(10, body)
                continue
            return first & 0x0F, body


def pages(base):
    status, headers, body = ask(f"{base}/sitemap.xml")
    check("GET /sitemap.xml", status == 200, status)
    paths = [part.split("</loc>")[0].removeprefix(PUBLIC) for part in body.decode().split("<loc>")[1:]]
    check("the sitemap lists the pages", "/" in paths and len(paths) >= 5, paths)
    status, _, body = ask(f"{base}/robots.txt")
    check("GET /robots.txt names the sitemap", status == 200 and f"{PUBLIC}/sitemap.xml" in body.decode(), status)

    read, descriptions = {}, set()
    for path in paths:
        status, headers, body = ask(base + path)
        page = read[path] = Page(body)
        check(f"GET {path}", status == 200, status)
        check(f"  {path} headers", headers.get("cache-control") == PAGE_CACHE
              and "default-src 'self';" in headers.get("content-security-policy", "")
              and "frame-ancestors 'none'" in headers.get("content-security-policy", "")
              and headers.get("x-content-type-options") == "nosniff"
              and headers.get("set-cookie") is None, dict(headers))
        check(f"  {path} canonical, description, picture", page.canonical == PUBLIC + path
              and page.meta.get("description") and (page.meta.get("og:image") or "").startswith(f"{PUBLIC}/social.png"),
              (page.canonical, page.meta))
        check(f"  {path} has nothing inline", not page.inline, page.inline)
        descriptions.add(page.meta.get("description"))
    check("each page has its own description", len(descriptions) == len(paths), descriptions)

    status, headers, body = ask(f"{base}/no-such-page")
    read["/404.html"] = Page(body)
    check("a wrong address is a 404", status == 404 and b"There is no page here" in body, status)
    status, headers, _ = ask(f"{base}/how-it-works?a=1")
    check("a page without its slash is redirected", status == 308 and headers["location"].endswith("/how-it-works/"),
          (status, headers.get("location")))
    status, headers, _ = ask(f"{base}/compare/")
    etag = headers.get("etag", "")
    check("If-None-Match answers 304", ask(f"{base}/compare/", headers={"If-None-Match": etag})[0] == 304, etag)
    status, headers, body = ask(f"{base}/social.png")
    check("the social picture is 1200 by 630", status == 200 and headers["content-type"] == "image/png"
          and struct.unpack("!II", body[16:24]) == (1200, 630), status)
    return read


def links(base, read, external):
    inside, outside = {}, {}
    for path, page in read.items():
        for link in page.links:
            url, anchor = urldefrag(urljoin(PUBLIC + path, link))
            if url.startswith(PUBLIC):
                inside.setdefault(url.removeprefix(PUBLIC) or "/", set()).add((anchor, path))
            elif url.startswith("http"):
                outside.setdefault(url, set()).add((anchor, path))
    broken = []
    for target, uses in sorted(inside.items()):
        status, headers, _ = ask(base + target)
        if status != 200:
            broken.append((target, status))
        elif "?h=" in target and headers.get("cache-control") != "public, max-age=31536000, immutable":
            broken.append((target, headers.get("cache-control")))
        for anchor, path in uses:
            if anchor and target in read and anchor not in read[target].ids:
                broken.append((path, f"{target}#{anchor}"))
    check(f"{len(inside)} links inside the site", not broken, broken)
    if not external:
        return

    follow = urllib.request.build_opener()

    def visit(item):
        url, uses = item
        try:
            status, _, body = ask(url, opener=follow, headers={"Accept": "text/html"})
        except OSError as error:
            return [(url, str(error))]
        if status != 200:
            return [(url, status)]
        # GitHub adds its anchors with a script: only the docs site's are read.
        if "docs.wasmkeep.dev" not in url:
            return []
        ids = Page(body).ids
        return [(url, f"#{a}") for a, _ in uses if a and unquote(a) not in ids]

    with ThreadPoolExecutor(6) as pool:
        broken = [bad for found in pool.map(visit, sorted(outside.items())) for bad in found]
    check(f"{len(outside)} links to other sites", not broken, broken)


def counters(base, local, press):
    def read():
        status, headers, body = ask(f"{base}/api/wall")
        return status, headers, {e["lang"]: e["count"] for e in json.loads(body)["wall"]}

    status, headers, before = read()
    check("GET /api/wall has six counts", status == 200 and len(before) == 6
          and all(isinstance(n, int) for n in before.values()), before)
    check("the API is never cached", headers.get("cache-control") == "no-store"
          and headers.get("cf-cache-status") in (None, "DYNAMIC", "BYPASS"), dict(headers))

    sockets = [Socket(base, "/api/wall/live") for _ in range(2)]
    check("two WebSockets open", True)
    for lang in ("rust", "python"):
        started = time.monotonic()
        status, _, body = ask(f"{base}/api/wall/{lang}", "POST", {"Accept": "application/json", **press})
        n = json.loads(body).get("count")
        # On the public site other people press too.
        check(f"POST /api/wall/{lang} adds one", status == 200 and n is not None
              and (n == before[lang] + 1 if local else n > before[lang]), (status, body, before[lang]))
        for i, s in enumerate(sockets, 1):
            while True:
                opcode, message = s.receive(5)
                heard = json.loads(message)
                if heard["lang"] == lang and heard["count"] >= n:
                    break
            check(f"  socket {i} hears it, after {(time.monotonic() - started) * 1000:.0f} ms", opcode == 1, opcode)
    check("the counts add up", read()[2]["rust"] > before["rust"] and read()[2]["python"] > before["python"])
    sockets[0].send(1, b'{"lang":"rust","count":999999}')
    opcode, body = sockets[0].receive(5)
    check("a socket that talks is closed", opcode == 8 and body[:2] == struct.pack("!H", 1008), (opcode, body))
    check("and changes no count", read()[2]["rust"] < 999999)
    sockets[1].send(8, struct.pack("!H", 1000))

    for what, path, method, extra, want in [
        ("an unknown language is refused", "/api/wall/cobol", "POST", press, 404),
        ("a press from another site is refused", "/api/wall/rust", "POST", {"Sec-Fetch-Site": "cross-site", **press}, 403),
        ("the counters are not reachable directly", "/actor/rust/wall", "POST", {}, 403),
        ("nor is the room", "/actor/wall-room/main/notify", "POST", {}, 403),
        ("the live address wants a WebSocket", "/api/wall/live", "GET", {}, 426),
    ]:
        status = ask(base + path, method, extra)[0]
        check(what, status == want, status)
    status, headers, _ = ask(f"{base}/api/wall/rust", "POST", {"Accept": "text/html", **press})
    check("a press without JavaScript is sent to the counts",
          status == 303 and headers["location"].endswith("/api/wall"), status)


def limits(base, press):
    answers = [ask(f"{base}/api/wall/zig", "POST", press) for _ in range(16)]
    refused = [a for a in answers if a[0] == 429]
    check("one visitor is refused after about ten presses", 3 <= len(refused) <= 12, [a[0] for a in answers])
    check("  and told when to come back", refused and int(refused[0][1].get("retry-after", 0)) >= 1)
    other = {"x-visitor": "203.0.113.9"}
    check("another visitor still can", ask(f"{base}/api/wall/zig", "POST", other)[0] == 200)
    many = [ask(f"{base}/api/wall/zig", "POST", {"x-visitor": f"198.51.100.{i}"})[0] for i in range(40)]
    check("the whole site has a limit too", 429 in many, many)
    check("a press without the proxy's header is refused", ask(f"{base}/api/wall/zig", "POST")[0] == 400)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("url")
    parser.add_argument("--external", action="store_true")
    parser.add_argument("--limits", action="store_true")
    options = parser.parse_args()
    base = options.url.rstrip("/")
    local = urlsplit(base).hostname in ("127.0.0.1", "localhost", "::1")
    # In production the proxy writes this header; locally there is none.
    press = {"x-visitor": "smoke"} if local else {}
    if local:
        status, headers, _ = ask(f"{base}/compare/", headers={"Host": "www.wasmkeep.dev"})
    else:
        status, headers, _ = ask(f"https://www.{urlsplit(base).hostname}/compare/")
    check("www goes to the bare name", status in (301, 308) and headers.get("location") == f"{PUBLIC}/compare/",
          (status, headers.get("location")))
    read = pages(base)
    links(base, read, options.external)
    counters(base, local, press)
    if options.limits:
        limits(base, press)
    if failures:
        sys.exit(f"{failures} check(s) failed")
    print("smoke test passed")


if __name__ == "__main__":
    main()
