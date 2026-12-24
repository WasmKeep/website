//! The counters on the home page: one actor per language, each of its own
//! class (`rust/wall`, `go/wall`, ...), deployed `internal` so only this
//! front reaches them.
//!
//! They are the WasmKeep example components (`GET` returns the value,
//! `POST` adds one and returns the new value, as text).

use crate::header;
use wasmkeep_sdk::actors::{self, Response};
use wasmkeep_sdk::front::{self, calls};
use wasmkeep_sdk::http::IncomingRequest;

/// The languages, in display order. Keep in step with `extra.wall` in
/// config.toml and the classes of wasmkeep.toml. A request for any other
/// is refused before any call, so a request never names a class or an
/// actor.
const LANGUAGES: &[&str] = &["rust", "typescript", "python", "go", "c", "zig"];

/// The one actor of each class.
const ACTOR: &str = "wall";

/// `GET /api/wall/live`: hands the visitor's WebSocket to the room. The
/// host marks real upgrades; WASI HTTP strips the Upgrade header.
pub fn live(request: &IncomingRequest) -> Response {
    if !front::is_websocket(request) {
        return json_error(426, "websocket upgrade required");
    }
    front::hand_off("wall-room", "main", "/live")
}

fn request(method: &str) -> actors::Request {
    actors::Request {
        method: method.into(),
        path: "/".into(),
        headers: Vec::new(),
        body: Vec::new(),
    }
}

/// The count in a counter's answer.
fn count(result: Result<Response, actors::CallError>, class: &str) -> Option<u64> {
    match result {
        Ok(r) if r.status == 200 => String::from_utf8_lossy(&r.body).trim().parse().ok(),
        Ok(r) => {
            eprintln!("{class}/{ACTOR}: status {}", r.status);
            None
        }
        Err(e) => {
            eprintln!("{class}/{ACTOR}: {e:?}");
            None
        }
    }
}

/// `GET /api/wall`: `{"wall":[{"lang":"rust","count":3},...]}`, read with
/// one `call_many`. A counter that did not answer has `null`.
pub fn list() -> Response {
    let entries: Vec<(String, actors::Request)> = LANGUAGES
        .iter()
        .map(|class| (format!("{class}/{ACTOR}"), request("GET")))
        .collect();
    let items: Vec<String> = LANGUAGES
        .iter()
        .zip(calls::call_many(&entries))
        .map(|(class, result)| {
            let n = count(result, class).map_or_else(|| "null".to_owned(), |n| n.to_string());
            format!("{{\"lang\":\"{class}\",\"count\":{n}}}")
        })
        .collect();
    json(200, format!("{{\"wall\":[{}]}}\n", items.join(",")))
}

/// `POST /api/wall/<lang>`: adds one. Answers `{"lang":"rust","count":4}`,
/// or, to a browser's form post (no JavaScript), a redirect to the counts.
pub fn add(request: &IncomingRequest, lang: &str) -> Response {
    let Some(class) = LANGUAGES.iter().find(|c| **c == lang) else {
        return json_error(404, "unknown language");
    };
    // A browser says where a request comes from: only this site adds one.
    if header(request, "sec-fetch-site").as_deref() == Some("cross-site") {
        return json_error(403, "cross-site requests are refused");
    }
    let Some(n) = count(
        actors::call(&format!("{class}/{ACTOR}"), &self::request("POST")),
        class,
    ) else {
        let mut response = json_error(503, "the counter did not answer");
        response.headers.push(("retry-after".into(), "1".into()));
        return response;
    };
    // Best effort: the count is written. A page that misses the broadcast
    // refreshes by itself.
    let notify = actors::Request {
        method: "POST".into(),
        path: "/notify".into(),
        headers: Vec::new(),
        body: format!("{class} {n}").into_bytes(),
    };
    match actors::call("wall-room/main", &notify) {
        Ok(r) if r.status == 204 => {}
        Ok(r) => eprintln!("wall-room/main notify: status {}", r.status),
        Err(e) => eprintln!("wall-room/main notify: {e:?}"),
    }
    let accept = header(request, "accept").unwrap_or_default();
    if accept.contains("text/html") && !accept.contains("application/json") {
        return Response {
            status: 303,
            headers: vec![
                ("location".into(), "/api/wall".into()),
                ("cache-control".into(), "no-store".into()),
            ],
            body: Vec::new(),
        };
    }
    json(200, format!("{{\"lang\":\"{class}\",\"count\":{n}}}\n"))
}

/// An error, as `{"error":"..."}`. `message` is one of this file's own.
pub fn json_error(status: u16, message: &str) -> Response {
    json(status, format!("{{\"error\":\"{message}\"}}\n"))
}

fn json(status: u16, body: String) -> Response {
    Response {
        status,
        headers: vec![
            ("content-type".into(), "application/json".into()),
            ("cache-control".into(), "no-store".into()),
        ],
        body: body.into_bytes(),
    }
}
