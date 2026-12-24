//! The embedded Zola site.

use crate::{header, text};
use wasmkeep_sdk::actors::Response;
use wasmkeep_sdk::http::IncomingRequest;

/// One file of `public/`, as `build.rs` embedded it.
pub struct Asset {
    /// `/how-it-works/index.html`
    pub path: &'static str,
    pub content_type: &'static str,
    /// A strong ETag, quoted.
    pub etag: &'static str,
    /// What Zola's `cachebust` puts in `?h=` for this file.
    pub fingerprint: &'static str,
    pub body: &'static [u8],
}

include!(concat!(env!("OUT_DIR"), "/site.rs"));

/// A year: for an asset asked for with its current fingerprint.
const IMMUTABLE: &str = "public, max-age=31536000, immutable";
/// Pages: fresh for five minutes, then checked again (cheaply, with the
/// ETag). A cache in front may show an old one for a day when no server
/// answers.
// `no-transform`: Cloudflare takes `sdks/go@v0.18.3` for an email address and
// rewrites it, which breaks the command, unless it is told to change nothing.
const PAGE: &str =
    "public, no-transform, max-age=300, stale-while-revalidate=600, stale-if-error=86400";
/// Other files without a fingerprint.
const FILE: &str = "public, max-age=3600";

fn find(path: &str) -> Option<&'static Asset> {
    ASSETS
        .binary_search_by(|a| a.path.cmp(path))
        .ok()
        .map(|i| &ASSETS[i])
}

pub fn get(request: &IncomingRequest, path: &str, query: &str) -> Response {
    // The site's own paths are plain ASCII: anything else is not one of them.
    let plain = path.starts_with('/')
        && !path.contains("..")
        && !path.contains("//")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/-_.".contains(&b));
    if !plain {
        return not_found();
    }
    let file = if path.ends_with('/') {
        format!("{path}index.html")
    } else {
        path.to_owned()
    };
    let Some(asset) = find(&file) else {
        // `/features` -> `/features/`
        if find(&format!("{path}/index.html")).is_some() {
            return text(308, "moved\n", &[("location", &format!("{path}/"))]);
        }
        return not_found();
    };
    let fingerprinted = query
        .split('&')
        .any(|pair| pair.strip_prefix("h=") == Some(asset.fingerprint));
    let cache = if fingerprinted {
        IMMUTABLE
    } else if query.split('&').any(|pair| pair.starts_with("h=")) {
        // A fingerprint of another version (a page from a node not yet
        // upgraded, or one already upgraded): never cache this answer
        // under that name.
        "no-store"
    } else if asset.content_type.starts_with("text/html") {
        PAGE
    } else {
        FILE
    };
    let headers = vec![
        ("content-type".to_owned(), asset.content_type.to_owned()),
        ("cache-control".to_owned(), cache.to_owned()),
        ("etag".to_owned(), asset.etag.to_owned()),
    ];
    if matches(header(request, "if-none-match").as_deref(), asset.etag) {
        return Response {
            status: 304,
            headers,
            body: Vec::new(),
        };
    }
    Response {
        status: 200,
        headers,
        body: asset.body.to_vec(),
    }
}

/// Whether an `If-None-Match` value names `etag` (weak comparison, as
/// RFC 9110 has it for `If-None-Match`).
fn matches(if_none_match: Option<&str>, etag: &str) -> bool {
    let Some(value) = if_none_match else {
        return false;
    };
    value
        .split(',')
        .map(|tag| tag.trim().trim_start_matches("W/"))
        .any(|tag| tag == "*" || tag == etag)
}

/// Zola's 404 page, with its status.
fn not_found() -> Response {
    match find("/404.html") {
        Some(page) => Response {
            status: 404,
            headers: vec![
                ("content-type".to_owned(), page.content_type.to_owned()),
                ("cache-control".to_owned(), "public, max-age=60".to_owned()),
            ],
            body: page.body.to_vec(),
        },
        None => text(404, "not found\n", &[]),
    }
}
