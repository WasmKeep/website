# WasmKeep website

The website of [WasmKeep](https://github.com/WasmKeep/wasmkeep), served by
WasmKeep itself. It is a real WasmKeep app, and an example of one: a Rust
front that serves a static site and calls the app's actors.

- `content/`, `templates/`, `sass/`, `static/`, `config.toml`: the site,
  built with [Zola](https://www.getzola.org/) (0.23). One stylesheet with
  colour tokens and a dark scheme, IBM Plex from `static/fonts/`, inline SVG, and one small
  script for each thing that moves:
  - `static/cluster-model.js` and `static/cluster.js`: the living cluster on
    the home page. The first has the rules and no drawing
    (`node --test scripts/test-cluster.cjs` holds it to what WasmKeep
    promises), the second draws it. `static/cluster.png` stands in for it
    without JavaScript;
  - `static/scenes.js`: plays the small pictures. They are drawn in
    `templates/partials/scene.html` (eight behaviours) and `mini.html` (one a
    feature) from the pieces of `sprite.html`, and move by `sass/_scenes.scss`,
    all in the drawing language of the cluster (`sass/_cluster.scss`);
  - `static/wall.js`: the real counters on the home page;
  - `static/copy.js`: the copy buttons.
- `front/`: the app's front, a WebAssembly component in Rust
  ([`wasmkeep-sdk`](https://crates.io/crates/wasmkeep-sdk)). It embeds the
  Zola output at build time, serves it with ETags, caching and security
  headers, and answers the counters' API.
- `room/`: the actor `wall-room/main`, which tells every open page a new
  count over sockets the host holds, also while the actor sleeps.
- `wasmkeep.toml`: the [project file](https://docs.wasmkeep.dev/reference/project-file.html):
  the front, one `internal` class per language, the room, and the rate limits.
- `scripts/`: building the site, fetching the components, the checks.
- `social/social.html`: the source of `static/social.png`, the picture shown
  with a shared link.

The features are in `content/features.md`: a name, a sentence, a picture and the
page of the documentation that says so. The home page lists the same ones.

## What the site may say

Every figure names the version it was measured on and links to its source in
the WasmKeep repository. What is on `main` and in no release is not called
there. When a new WasmKeep is released: `WASMKEEP_VERSION`, `release` and
`tree` in `config.toml`, the SDK in both `Cargo.toml` files, then read the
pages against the
[current limits](https://docs.wasmkeep.dev/reference/limitations.html) and the
[roadmap](https://github.com/WasmKeep/wasmkeep/blob/main/ROADMAP.md).

## The counters

One counter per language on the home page. Each is the WasmKeep example
counter in that language, from the signed files of the release in
`WASMKEEP_VERSION`, as its own class with one actor named `wall`. Only the
front reaches them.

- `GET /api/wall`: the six counts, read with one `call_many`.
- `POST /api/wall/<lang>`: adds one. `<lang>` is checked against a fixed list,
  and nothing else a visitor sends is kept or shown.
- `GET /api/wall/live`: a WebSocket, handed to `wall-room/main`. The room
  takes 500 sockets, writes nothing to its database, and closes a socket that
  sends anything. Past 500, a page asks for the counts every 30 s instead.

Without JavaScript each button is a plain form, answered with the counts.

## Run it locally

You need Rust with the `wasm32-wasip2` target (`rust-toolchain.toml`
installs it with rustup), [Zola](https://www.getzola.org/documentation/getting-started/installation/)
or podman, and, to check signatures, cosign 3 or podman.

```bash
scripts/fetch-components.sh --cli   # components/ and .cache/bin/wasmkeep, verified
.cache/bin/wasmkeep dev             # or `wasmkeep dev` with your own CLI
```

Then open <http://127.0.0.1:8080>. Without Zola or cosign installed, run them
from their images with podman:

```bash
export ZOLA_IMAGE=ghcr.io/getzola/zola:v0.23.6
export COSIGN_IMAGE=ghcr.io/sigstore/cosign/cosign:v3.1.4
```

`scripts/smoke.sh` runs the app with `wasmkeep dev` and checks it; CI does the
same with the released CLI. `scripts/smoke.py URL` checks a running site, the
public one too:

```bash
scripts/smoke.py https://wasmkeep.dev --external
```

It reads every page and follows every link, checks the headers, presses two
buttons once each and follows the counts over a WebSocket.

## In production

The app needs no secret, no configuration and no environment variable.

```bash
scripts/fetch-components.sh          # the counters, verified
wasmkeep deploy --bucket s3://BUCKET/PREFIX
```

Its entry in the [node file](https://docs.wasmkeep.dev/reference/node-file.html)
of each node:

```toml
[[app]]
name = "wasmkeep/website"
node-id = "website-1"                # another one on each node
hostnames = ["wasmkeep.dev", "www.wasmkeep.dev"]
no-secrets = true
max-sockets = 1000
```

**The proxy must write `x-visitor`.** The nodes see the proxy's address, not
the visitor's. A press is limited per visitor by this header, so the proxy
replaces whatever the client sent. With HAProxy behind Cloudflare:

```haproxy
http-request set-header x-visitor %[req.hdr(cf-connecting-ip)] if { req.hdr(cf-connecting-ip) -m found }
http-request set-header x-visitor %[src] unless { req.hdr(cf-connecting-ip) -m found }
```

A press without it is refused with 400; the pages do not need it. The nodes
must be reachable only through the proxy.

**Limits** (`wasmkeep.toml`), each counted by each node: 30 presses a minute
for a visitor, one a second for each proxy address, and 200 requests a second
for each proxy address.

**Healthy** is `GET /_wasmkeep/ready` with `Host: wasmkeep.dev` answering 200 on
every node, `wasmkeep_app_up{tenant="wasmkeep",app="website"} 1` on the metrics
page, and `scripts/smoke.py https://wasmkeep.dev`.

**Caching.** The answers say how long they may be kept:

| Path | `Cache-Control` |
| --- | --- |
| Pages | 5 minutes, then checked with the ETag; a day when no server answers |
| CSS and scripts, by their fingerprint | a year |
| Other files | an hour |
| `/api/*` | never |

A CDN that follows them keeps the pages up when every server is down.
Cloudflare does not keep HTML unless a cache rule says so: make one that makes
everything but `/api/*` and `/actor/*` eligible, with the origin's times. Leave
"Always Online" off, since it makes Cloudflare ignore `stale-if-error`.

## License

Apache License 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
