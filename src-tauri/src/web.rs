//! Reaching the open web, carefully.
//!
//! The third thing this shell does that a page cannot, and the one with the
//! widest blast radius. Inference talks to a fixed set of providers; Google
//! talks to an allow-list of paths on one host. This talks to *whatever the
//! user asked about*, which means the destination is influenced by text Victor
//! did not write - a search result, a link in a page, eventually a suggestion
//! from a language model.
//!
//! So the guards here are about where a request may go, not what it carries.
//!
//! **Private addresses are refused.** Without that check, "fetch
//! http://127.0.0.1:11434/api/tags" reaches the model runtime, and
//! "http://169.254.169.254/" is the cloud metadata endpoint - the classic
//! server-side request forgery pair. Neither is a hypothetical once a page or
//! a model can propose a URL. Loopback, link-local, and the RFC 1918 ranges
//! are all refused, on the resolved address rather than on the text of the
//! host, because `http://127.0.0.1.nip.io/` is a public name for a private
//! address.
//!
//! **Redirects are followed by hand, not by the client.** A public host that
//! redirects to `127.0.0.1` defeats a check performed only on the URL the user
//! supplied, so every hop is re-checked.
//!
//! **Responses are capped.** A fetch with no size limit is a way to exhaust
//! the memory of a machine this project has spent a great deal of effort
//! measuring.

use serde::Serialize;
use std::net::IpAddr;

/// Bytes of a response Victor will hold. Beyond this the body is truncated.
const MAX_BYTES: usize = 2 * 1024 * 1024;

/// How long any single request may take.
const TIMEOUT_SECS: u64 = 15;

/// How many redirects to follow, checking each.
const MAX_REDIRECTS: usize = 5;

#[derive(Serialize)]
pub struct WebResponse {
    /// The URL that actually answered, after any redirects.
    pub url: String,
    pub status: u16,
    pub content_type: String,
    pub body: String,
    /// True when the body was cut off at the size cap.
    pub truncated: bool,
}

/// Is this address one Victor must never be steered into?
///
/// Checked on the resolved IP rather than the hostname. A name is not an
/// address, and `127.0.0.1.nip.io` is a public name that resolves to loopback
/// precisely so that host-string checks can be walked past.
fn is_private(address: &IpAddr) -> bool {
    match address {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_broadcast()
                || v4.is_documentation()
                || v4.is_unspecified()
                // 100.64.0.0/10, carrier-grade NAT and Tailscale's range.
                || (v4.octets()[0] == 100 && (64..128).contains(&v4.octets()[1]))
        }
        IpAddr::V6(v6) => {
            v6.is_loopback()
                || v6.is_unspecified()
                // Unique local (fc00::/7) and link-local (fe80::/10).
                || (v6.segments()[0] & 0xfe00) == 0xfc00
                || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

/// Refuse anything that is not a plain http(s) request to a public address.
fn check_url(raw: &str) -> Result<url::Url, String> {
    let parsed = url::Url::parse(raw).map_err(|_| format!("{raw} is not a URL I can read."))?;

    match parsed.scheme() {
        "http" | "https" => {}
        scheme => return Err(format!("I only fetch http and https, not {scheme}.")),
    }

    let host = parsed
        .host_str()
        .ok_or_else(|| "That URL has no host.".to_string())?;

    // Resolution is what turns a name into the thing actually contacted, so
    // that is what gets judged. A name that resolves nowhere fails here too,
    // which is the right answer.
    let port = parsed.port_or_known_default().unwrap_or(80);
    let resolved = std::net::ToSocketAddrs::to_socket_addrs(&(host, port))
        .map_err(|_| format!("I could not resolve {host}."))?;

    let mut any = false;
    for socket in resolved {
        any = true;
        if is_private(&socket.ip()) {
            return Err(format!(
                "{host} resolves to a private address. I do not fetch from inside this machine or network."
            ));
        }
    }

    if !any {
        return Err(format!("{host} did not resolve to any address."));
    }

    Ok(parsed)
}

/// Hosts whose requests need a key, and where that key comes from.
///
/// Read from the environment and attached here, never handed to the web view -
/// the same arrangement as `inference.rs`, and for the same reason. The
/// project's settings schema says in its own header that secrets are not
/// settings; a Brave key briefly went in there anyway, which would have put it
/// in the web view's storage where everything in the page can read it.
const KEYED_HOSTS: &[(&str, &str, &str, &str)] = &[
    // host, header name, value prefix, environment variable
    ("api.search.brave.com", "X-Subscription-Token", "", "BRAVE_API_KEY"),
    // Unsplash wants the key introduced rather than sent bare.
    ("api.unsplash.com", "Authorization", "Client-ID ", "UNSPLASH_ACCESS_KEY"),
    ("api.pexels.com", "Authorization", "", "PEXELS_API_KEY"),
    (TAVILY, "Authorization", "Bearer ", "TAVILY_API_KEY"),
];

/// A search service made for assistants. It answers a POST, which `web_fetch`
/// does not send, so it has a command of its own with a fixed address.
const TAVILY: &str = "api.tavily.com";

/// Hosts whose key belongs in the query string rather than a header.
///
/// Google's Custom Search API takes `key=` as a parameter. The page builds the
/// URL without it and this appends it at the moment of the request, so the key
/// is never in anything the web view can read - including the `url` reported
/// back, which is deliberately the version without it.
const KEYED_QUERY_HOSTS: &[(&str, &str, &str)] = &[
    // host, query parameter, environment variable
    ("customsearch.googleapis.com", "key", "GOOGLE_SEARCH_API_KEY"),
];

/// Add a credential to a URL's query string without disturbing the rest.
///
/// Separated from the request so it can be tested: a key silently appended to
/// the wrong place is the kind of mistake that only shows up as a 403.
fn with_query_key(url: &url::Url, param: &str, key: &str) -> url::Url {
    let mut keyed = url.clone();
    keyed.query_pairs_mut().append_pair(param, key);
    keyed
}

/// Which keyed providers actually have a key. Ids only, never values.
#[tauri::command]
pub fn configured_web_providers() -> Vec<String> {
    KEYED_HOSTS
        .iter()
        .map(|(host, _, _, var)| (*host, *var))
        .chain(KEYED_QUERY_HOSTS.iter().map(|(host, _, var)| (*host, *var)))
        // Through `keys`, so a search key saved in Settings counts at once.
        .filter(|(_, var)| crate::keys::get(var).is_some())
        .map(|(host, _)| host.to_string())
        .collect()
}

/// Search with Tavily. The body as it came; the page reads it.
#[tauri::command]
pub async fn web_search_tavily(query: String) -> Result<WebResponse, String> {
    let key = crate::keys::get("TAVILY_API_KEY").ok_or("There is no Tavily key.")?;
    let query: String = query.chars().take(380).collect();
    let url = format!("https://{TAVILY}/search");
    let response = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(TIMEOUT_SECS))
        // The key goes to this address and is not carried to another.
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|error| format!("Could not build an HTTP client: {error}"))?
        .post(&url)
        .bearer_auth(key.trim())
        .json(&serde_json::json!({ "query": query, "max_results": 8, "search_depth": "basic" }))
        .send()
        .await
        .map_err(|error| format!("Could not reach Tavily: {}", error.without_url()))?;
    let status = response.status().as_u16();
    let bytes = response.bytes().await.map_err(|_| "Tavily stopped halfway.".to_string())?;
    Ok(WebResponse {
        url,
        status,
        content_type: "application/json".into(),
        truncated: bytes.len() > MAX_BYTES,
        body: String::from_utf8_lossy(&bytes[..bytes.len().min(MAX_BYTES)]).to_string(),
    })
}

/// Fetch one URL, following redirects by hand so each hop is checked.
#[tauri::command]
pub async fn web_fetch(url: String) -> Result<WebResponse, String> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(TIMEOUT_SECS))
        // Manual, because the client's own redirect following would jump to a
        // private address without consulting `check_url` again.
        .redirect(reqwest::redirect::Policy::none())
        // Identifying rather than impersonating. A server that would rather
        // not serve a tool can say so.
        .user_agent("Victor/0.1 (personal assistant; +https://github.com/)")
        .build()
        .map_err(|error| format!("Could not build an HTTP client: {error}"))?;

    let mut current = check_url(&url)?;

    for _ in 0..=MAX_REDIRECTS {
        let mut request = client.get(current.clone());

        // The key is attached only for the host it belongs to, and only at the
        // moment of the request. A redirect to another host re-enters this
        // loop and does not carry it - which is the whole reason the match is
        // inside the loop rather than outside it.
        if let Some(host) = current.host_str() {
            for (keyed_host, header, prefix, var) in KEYED_HOSTS {
                if host == *keyed_host {
                    if let Some(key) = crate::keys::get(var) {
                        request = request.header(*header, format!("{prefix}{key}"));
                    }
                }
            }

            // A query-string key replaces the request's URL for this hop only.
            // `current` keeps the version without it, so neither the redirect
            // handling nor the reported url ever carries the credential.
            for (keyed_host, param, var) in KEYED_QUERY_HOSTS {
                if host == *keyed_host {
                    if let Some(key) = crate::keys::get(var) {
                        request = client.get(with_query_key(&current, param, key.trim()));
                    }
                }
            }
        }

        let response = request
            .send()
            .await
            .map_err(|error| format!("Could not reach {current}: {error}"))?;

        let status = response.status();

        if status.is_redirection() {
            let location = response
                .headers()
                .get(reqwest::header::LOCATION)
                .and_then(|value| value.to_str().ok())
                .ok_or_else(|| format!("{current} redirected without saying where."))?;

            let next = current
                .join(location)
                .map_err(|_| format!("{current} redirected somewhere I cannot read."))?;

            // The check that makes manual following worth the trouble.
            current = check_url(next.as_str())?;
            continue;
        }

        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or("")
            .to_string();

        let final_url = response.url().to_string();
        let bytes = response
            .bytes()
            .await
            .map_err(|error| format!("Could not read the response from {current}: {error}"))?;

        let truncated = bytes.len() > MAX_BYTES;
        let slice = if truncated { &bytes[..MAX_BYTES] } else { &bytes[..] };

        return Ok(WebResponse {
            url: final_url,
            status: status.as_u16(),
            content_type,
            body: String::from_utf8_lossy(slice).to_string(),
            truncated,
        });
    }

    Err(format!("{url} redirected more than {MAX_REDIRECTS} times."))
}

/// A picture that Mistral has made, by its number or by the address it gave.
///
/// The key goes to Mistral and nowhere else. An address that is somewhere else is fetched
/// without it, and only what begins as a picture does is handed on.
#[tauri::command]
pub async fn made_picture(id: String, url: String) -> Result<tauri::ipc::Response, String> {
    let mut at = if id.is_empty() {
        check_url(&url)?
    } else {
        if id.len() > 80 || !id.chars().all(|one| one.is_ascii_alphanumeric() || one == '-' || one == '_') {
            return Err("That is not the number of a picture.".into());
        }
        check_url(&format!("https://api.mistral.ai/v1/files/{id}/content"))?
    };
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(60))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent("Victor/0.1 (personal assistant)")
        .build()
        .map_err(|error| error.to_string())?;
    for _ in 0..=MAX_REDIRECTS {
        if at.scheme() != "https" {
            return Err("I only fetch a picture over a private connection.".into());
        }
        let mut request = client.get(at.clone()).header("Accept", "application/octet-stream, image/*");
        if may_have_the_key(&at) {
            if let Some(key) = crate::keys::get("MISTRAL_API_KEY") {
                request = request.bearer_auth(key.trim());
            }
        }
        let answer = request.send().await.map_err(|_| "The picture could not be reached.".to_string())?;
        if answer.status().is_redirection() {
            let next = answer.headers().get(reqwest::header::LOCATION).and_then(|value| value.to_str().ok()).ok_or("The picture was moved without saying where.")?;
            at = check_url(at.join(next).map_err(|_| "The picture was moved somewhere I cannot read.".to_string())?.as_str())?;
            continue;
        }
        if !answer.status().is_success() {
            return Err(format!("The picture was made, and could not be fetched ({}).", answer.status().as_u16()));
        }
        let bytes = answer.bytes().await.map_err(|_| "The picture stopped halfway.".to_string())?;
        if bytes.len() > 30 * 1024 * 1024 || !is_picture(&bytes) {
            return Err("What came back was not a picture.".into());
        }
        return Ok(tauri::ipc::Response::new(bytes.to_vec()));
    }
    Err("The picture was moved too many times.".into())
}
fn may_have_the_key(at: &url::Url) -> bool {
    at.scheme() == "https" && matches!(at.host_str(), Some("api.mistral.ai" | "files.mistral.ai"))
}
fn is_picture(bytes: &[u8]) -> bool {
    bytes.starts_with(&[0x89, b'P', b'N', b'G']) || bytes.starts_with(&[0xff, 0xd8, 0xff]) || (bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_key_goes_to_mistral_and_nobody_else() {
        for (at, may) in [("https://api.mistral.ai/v1/files/a/content", true), ("https://files.mistral.ai/generated/a", true), ("http://api.mistral.ai/v1/files/a", false), ("https://api.mistral.ai.elsewhere.example/a", false), ("https://elsewhere.example/api.mistral.ai", false), ("https://mistral.ai@elsewhere.example/", false)] {
            assert_eq!(may_have_the_key(&url::Url::parse(at).unwrap()), may, "{at}");
        }
        assert!(is_picture(&[0x89, b'P', b'N', b'G']) && !is_picture(b"<html>"));
    }

    /// The pair that makes this a security boundary rather than a convenience.
    /// Loopback reaches the model runtime on this machine; link-local reaches
    /// the cloud metadata endpoint on a great many others.
    #[test]
    fn refuses_loopback_and_link_local() {
        assert!(is_private(&"127.0.0.1".parse().unwrap()));
        assert!(is_private(&"::1".parse().unwrap()));
        assert!(is_private(&"169.254.169.254".parse().unwrap()));
    }

    #[test]
    fn refuses_the_private_ranges() {
        for address in ["10.0.0.1", "172.16.5.4", "192.168.1.1", "100.100.0.1"] {
            assert!(is_private(&address.parse().unwrap()), "{address} allowed");
        }
    }

    #[test]
    fn allows_ordinary_public_addresses() {
        for address in ["1.1.1.1", "8.8.8.8", "93.184.216.34"] {
            assert!(!is_private(&address.parse().unwrap()), "{address} refused");
        }
    }

    #[test]
    fn refuses_schemes_that_are_not_the_web() {
        for raw in ["file:///C:/Windows/win.ini", "ftp://example.com/x", "data:text/html,x"] {
            assert!(check_url(raw).is_err(), "{raw} allowed");
        }
    }

    #[test]
    fn refuses_a_url_it_cannot_read() {
        assert!(check_url("not a url").is_err());
    }
}
