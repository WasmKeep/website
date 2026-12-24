//! One internal actor, `wall-room/main`: tells every open page a new count.
//! The host holds its sockets across hibernation; the room keeps nothing in
//! its database, and closes a socket that says anything.

use wasmkeep_sdk::http::{self, IncomingRequest, Method, ResponseOutparam};
use wasmkeep_sdk::{Actor, Message, websockets};

struct WallRoom;

/// The most pages that follow the counts live. Past it a page still works:
/// it asks for the counts every 30 s instead.
const MAX_SOCKETS: usize = 500;

impl Actor for WallRoom {
    fn on_websocket_open(_conn: u64, path: String) -> Result<(), String> {
        if path != "/live" {
            return Err("no such socket path".into());
        }
        // This one is counted already.
        if websockets::connections().len() > MAX_SOCKETS {
            return Err("full".into());
        }
        Ok(())
    }

    fn on_websocket_message(conn: u64, _message: Message) {
        // The pages never write here.
        websockets::close(conn, 1008, "read only");
    }
}

/// Bound the input and validate before interpolating into JSON.
fn notification(body: &[u8]) -> Option<String> {
    if body.len() > 64 {
        return None;
    }
    let (lang, count) = std::str::from_utf8(body).ok()?.split_once(' ')?;
    if !matches!(lang, "rust" | "typescript" | "python" | "go" | "c" | "zig")
        || count.is_empty()
        || !count.bytes().all(|b| b.is_ascii_digit())
    {
        return None;
    }
    let count: u64 = count.parse().ok()?;
    Some(format!("{{\"lang\":\"{lang}\",\"count\":{count}}}"))
}

impl http::Guest for WallRoom {
    fn handle(request: IncomingRequest, out: ResponseOutparam) {
        if !matches!(request.method(), Method::Post)
            || request.path_with_query().as_deref() != Some("/notify")
        {
            return http::respond(out, 404, "text/plain", b"not found\n");
        }
        let Some(body) = http::read_body(&request, 64) else {
            return http::respond(out, 413, "text/plain", b"at most 64 bytes\n");
        };
        let Some(text) = notification(&body) else {
            return http::respond(out, 400, "text/plain", b"expected language and count\n");
        };
        let message = Message::Text(text);
        for conn in websockets::connections() {
            // A slow reader can miss a message; its page asks again later.
            let _ = websockets::send(conn, &message);
        }
        http::respond(out, 204, "text/plain", b"");
    }
}

wasmkeep_sdk::export!(WallRoom);
