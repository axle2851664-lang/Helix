//! Listening for the portable assistant, over the same mesh as the phone.
//!
//! A sibling of `listen.rs` rather than a copy of it, and the difference is
//! worth stating because it is a security decision, not a convenience:
//!
//! **There is no shared key here.** `listen.rs` needs one because a command
//! from the phone is a bare sentence with no credential of its own — a TCP
//! connection has no From: header, so the key carries the whole weight. A link
//! envelope is different: every field of it is covered by an HMAC the sender
//! had to hold a secret to produce, and that signature is checked in the web
//! view by the same code the portable side signs with. Adding a second
//! plaintext key in front of it would add a secret to manage and would not
//! make a forged envelope any more detectable.
//!
//! **The peer range check stays**, and for the same reason it exists there: it
//! costs nothing, it happens before a byte of the request is read, and it
//! removes the entire class of "someone else on this network" before any
//! cryptography is involved. Defence in depth, not the main defence.
//!
//! **This file depends on nothing but `std`,** so it can be tested over a real
//! socket without starting the application. The part that needs Tauri is the
//! closure handed to `serve`, which is in `link_bridge.rs`.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Shutdown, TcpListener, TcpStream};
use std::sync::Arc;
use std::time::Duration;

/// Largest envelope accepted. One note or one conversation, not a library.
/// Matches `DEFAULT_MAX_BYTES` on the handler side.
pub const MAX_BODY: usize = 64 * 1024;

/// The path the handler answers on. Matches `LINK_PATH`.
pub const PATH: &str = "/link";

/// How long to wait for the web view to verify and store one envelope.
///
/// Storing is a local write, not a model call, so this is far shorter than the
/// phone listener's three minutes. Long enough for a slow disk; short enough
/// that a wedged web view does not hold the socket open all day.
pub const REPLY_TIMEOUT: Duration = Duration::from_secs(20);

/// One allowed range: an address and how many leading bits must match.
pub struct Cidr {
    base: IpAddr,
    bits: u32,
}

/// Parse "100.64.0.0/10" and friends. A bare address means an exact match.
pub fn parse_ranges(spec: &str) -> Vec<Cidr> {
    spec.split(',')
        .filter_map(|entry| {
            let entry = entry.trim();
            if entry.is_empty() {
                return None;
            }

            let (address, bits) = match entry.split_once('/') {
                Some((address, bits)) => (address, bits.trim().parse::<u32>().ok()?),
                None => (entry, if entry.contains(':') { 128 } else { 32 }),
            };

            let base: IpAddr = address.trim().parse().ok()?;
            let width = if base.is_ipv4() { 32 } else { 128 };
            if bits > width {
                return None;
            }

            Some(Cidr { base, bits })
        })
        .collect()
}

fn within(address: &IpAddr, range: &Cidr) -> bool {
    fn compare(address: &[u8], base: &[u8], bits: u32) -> bool {
        let whole = (bits / 8) as usize;
        if address[..whole] != base[..whole] {
            return false;
        }
        let remainder = bits % 8;
        if remainder == 0 {
            return true;
        }
        let mask = 0xffu8 << (8 - remainder);
        (address[whole] & mask) == (base[whole] & mask)
    }

    match (address, &range.base) {
        (IpAddr::V4(a), IpAddr::V4(b)) => compare(&a.octets(), &b.octets(), range.bits),
        (IpAddr::V6(a), IpAddr::V6(b)) => compare(&a.octets(), &b.octets(), range.bits),
        _ => false,
    }
}

/// May this peer reach the link at all?
///
/// Loopback always, so the machine can test itself. Otherwise only the ranges
/// configured. An empty or unparseable list means no peer qualifies, which is
/// the safe direction: a typo in a settings field is not consent to accept the
/// whole internet.
pub fn peer_allowed(address: &IpAddr, ranges: &[Cidr]) -> bool {
    if address.is_loopback() {
        return true;
    }
    ranges.iter().any(|range| within(address, range))
}

/// What the request line and headers told us.
pub struct Head {
    pub method: String,
    pub path: String,
    pub length: usize,
}

/// Read the request line and headers. `None` when it is not readable at all.
pub fn read_head(reader: &mut impl BufRead) -> Option<Head> {
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).ok()? == 0 {
        return None;
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next()?.to_string();
    let path = parts.next()?.to_string();

    let mut length = 0usize;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).ok()? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some(value) = line.to_lowercase().strip_prefix("content-length:") {
            length = value.trim().parse().unwrap_or(0);
        }
    }

    Some(Head { method, path, length })
}

/// The one-word refusal, as the protocol defines it.
pub const REFUSED: &str = "{\"ok\":false,\"answer\":\"refused\"}";

/// Headers every answer carries.
///
/// The CORS three are here because the portable side may be a page rather
/// than a process, and a browser will not deliver a cross-origin response to
/// the script that asked without them — so a correctly signed envelope never
/// leaves the page, and the sender reports it as unreachable, which looks
/// exactly like this machine being switched off.
///
/// It costs no security. CORS governs whether a browser hands a response
/// back; it has never been what stops a request being made. Every envelope
/// still carries a MAC that a forger cannot produce, there is no cookie and
/// no session here to be ridden, and who may *connect* at all is already
/// answered above by the address check.
const CORS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: POST, OPTIONS\r\nAccess-Control-Allow-Headers: content-type\r\n";

fn write_response(stream: &mut TcpStream, status: &str, body: &str) {
    let _ = stream.write_all(
        format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nCache-Control: no-store\r\n{CORS}Content-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        )
        .as_bytes(),
    );
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Both);
}

/// The preflight a browser sends before the real request.
///
/// Carries no envelope and proves nothing, so it is answered without
/// reference to the protocol — and for any path, so that a preflight for a
/// path that does not exist fails as a 404 on the request itself rather than
/// as a CORS error, which is far harder to read.
fn write_preflight(stream: &mut TcpStream) {
    let _ = stream.write_all(
        format!("HTTP/1.1 204 No Content\r\n{CORS}Access-Control-Max-Age: 600\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            .as_bytes(),
    );
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Both);
}

/// Serve one connection.
///
/// `deliver` is handed the raw body and returns the JSON to answer with. It is
/// where the signature is checked and the item stored, which is all in the web
/// view — nothing here interprets an envelope, deliberately: this file should
/// never need to know what the protocol says.
pub fn handle<F>(mut stream: TcpStream, ranges: &[Cidr], deliver: &F)
where
    F: Fn(String) -> Option<String>,
{
    // Before anything is read. A refused peer never gets to send a request,
    // and is told nothing: an answer here would make this an oracle.
    let peer = stream.peer_addr().map(|address| address.ip()).ok();
    if !peer.map(|a| peer_allowed(&a, ranges)).unwrap_or(false) {
        if let Some(address) = peer {
            eprintln!("link: refused a connection from {address} - not in the allowed ranges");
        }
        let _ = stream.shutdown(Shutdown::Both);
        return;
    }

    let _ = stream.set_read_timeout(Some(Duration::from_secs(10)));
    let clone = match stream.try_clone() {
        Ok(clone) => clone,
        Err(_) => return,
    };
    let mut reader = BufReader::new(clone);

    let head = match read_head(&mut reader) {
        Some(head) => head,
        None => return,
    };

    if head.method == "OPTIONS" {
        write_preflight(&mut stream);
        return;
    }
    if head.method != "POST" {
        write_response(&mut stream, "405 Method Not Allowed", REFUSED);
        return;
    }
    if head.path != PATH {
        write_response(&mut stream, "404 Not Found", REFUSED);
        return;
    }
    if head.length == 0 || head.length > MAX_BODY {
        write_response(&mut stream, "413 Payload Too Large", REFUSED);
        return;
    }

    let mut raw = vec![0u8; head.length];
    if reader.read_exact(&mut raw).is_err() {
        return;
    }
    let body = match String::from_utf8(raw) {
        Ok(body) => body,
        // Not UTF-8, so not an envelope. The uniform answer, because that is
        // exactly what a forged or corrupted one looks like.
        Err(_) => {
            write_response(&mut stream, "200 OK", REFUSED);
            return;
        }
    };

    // The web view answers, or it does not. A timeout is a refusal, which
    // leaves the far side holding its copy — the safe direction, always.
    match deliver(body) {
        Some(answer) => write_response(&mut stream, "200 OK", &answer),
        None => write_response(&mut stream, "200 OK", REFUSED),
    }
}

/// Listen until the process ends. Blocking; call it on its own thread.
///
/// Takes a listener that is already bound, so a port that is in use is an
/// error the caller can report rather than one lost on a background thread.
/// Each connection gets its own thread: one that stalls must not stop the
/// next from being answered.
pub fn serve<F>(listener: TcpListener, ranges: Vec<Cidr>, deliver: F)
where
    F: Fn(String) -> Option<String> + Send + Sync + 'static,
{
    let ranges = Arc::new(ranges);
    let deliver = Arc::new(deliver);
    for stream in listener.incoming().flatten() {
        let ranges = Arc::clone(&ranges);
        let deliver = Arc::clone(&deliver);
        std::thread::spawn(move || handle(stream, &ranges, &*deliver));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    #[test]
    fn loopback_is_always_allowed() {
        let ranges = parse_ranges("100.64.0.0/10");
        assert!(peer_allowed(&"127.0.0.1".parse().unwrap(), &ranges));
        assert!(peer_allowed(&"::1".parse().unwrap(), &ranges));
    }

    #[test]
    fn only_the_configured_ranges_get_in() {
        let ranges = parse_ranges("100.64.0.0/10, fd7a:115c::/32");
        assert!(peer_allowed(&"100.101.102.103".parse().unwrap(), &ranges));
        assert!(peer_allowed(&"fd7a:115c::1".parse().unwrap(), &ranges));
        // The coffee shop.
        assert!(!peer_allowed(&"192.168.1.20".parse().unwrap(), &ranges));
        assert!(!peer_allowed(&"8.8.8.8".parse().unwrap(), &ranges));
    }

    /// A typo in a settings field is not consent to accept the whole internet.
    #[test]
    fn an_empty_or_broken_list_admits_nobody_but_this_machine() {
        for spec in ["", "   ", "not-an-address", "100.64.0.0/99"] {
            let ranges = parse_ranges(spec);
            assert!(!peer_allowed(&"100.101.102.103".parse().unwrap(), &ranges));
            assert!(!peer_allowed(&"8.8.8.8".parse().unwrap(), &ranges));
            assert!(peer_allowed(&"127.0.0.1".parse().unwrap(), &ranges));
        }
    }

    #[test]
    fn a_v4_peer_never_matches_a_v6_range() {
        let ranges = parse_ranges("fd7a:115c::/32");
        assert!(!peer_allowed(&"100.101.102.103".parse().unwrap(), &ranges));
    }

    #[test]
    fn reads_the_request_line_and_length() {
        let raw = "POST /link HTTP/1.1\r\nContent-Length: 42\r\nContent-Type: application/json\r\n\r\n";
        let head = read_head(&mut Cursor::new(raw)).expect("a head");
        assert_eq!(head.method, "POST");
        assert_eq!(head.path, "/link");
        assert_eq!(head.length, 42);
    }

    #[test]
    fn a_header_name_in_any_case_still_gives_the_length() {
        let raw = "POST /link HTTP/1.1\r\nCONTENT-LENGTH: 7\r\n\r\n";
        assert_eq!(read_head(&mut Cursor::new(raw)).unwrap().length, 7);
    }

    #[test]
    fn a_missing_length_reads_as_zero_and_is_refused_by_the_caller() {
        let raw = "POST /link HTTP/1.1\r\n\r\n";
        assert_eq!(read_head(&mut Cursor::new(raw)).unwrap().length, 0);
    }

    #[test]
    fn nothing_at_all_is_not_a_head() {
        assert!(read_head(&mut Cursor::new("")).is_none());
    }

    /// The refusal this file writes must be the one the protocol defines.
    #[test]
    fn the_refusal_is_the_protocols_own_words() {
        assert_eq!(REFUSED, r#"{"ok":false,"answer":"refused"}"#);
    }

    /// A page cannot deliver its envelope without these.
    #[test]
    fn the_cors_headers_say_what_a_browser_needs_to_hear() {
        assert!(CORS.contains("Access-Control-Allow-Origin: *"));
        assert!(CORS.contains("POST"));
        assert!(CORS.contains("content-type"));
        // Each header on its own line, terminated, or the response is malformed.
        assert!(CORS.ends_with("\r\n"));
        assert_eq!(CORS.matches("\r\n").count(), 3);
    }

    #[test]
    fn a_preflight_is_recognised_as_its_own_method() {
        let raw = "OPTIONS /link HTTP/1.1\r\nOrigin: http://localhost:4341\r\n\r\n";
        let head = read_head(&mut Cursor::new(raw)).expect("a head");
        assert_eq!(head.method, "OPTIONS");
    }

    fn post(port: u16, body: &str) -> String {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream
            .write_all(
                format!("POST {PATH} HTTP/1.1\r\nContent-Length: {}\r\n\r\n{body}", body.len())
                    .as_bytes(),
            )
            .unwrap();
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        answer
    }

    /// One connection that says nothing must not keep the next one waiting.
    #[test]
    fn a_stalled_connection_does_not_hold_up_the_next() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || serve(listener, Vec::new(), |body| Some(format!("got {body}"))));

        let _stalled = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let started = std::time::Instant::now();
        assert!(post(port, "hello").ends_with("got hello"));
        assert!(started.elapsed() < Duration::from_secs(2));
    }

    /// No answer from the web view is a refusal, so the sender keeps its copy.
    #[test]
    fn silence_from_the_web_view_is_a_refusal() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || serve(listener, Vec::new(), |_| None));
        assert!(post(port, "hello").ends_with(REFUSED));
    }
}
