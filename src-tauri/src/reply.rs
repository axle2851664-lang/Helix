//! A reply that comes a few words at a time, put together again.
//!
//! Services send it as events (`data: {...}`), each with the next few letters, or a piece
//! of something the model wants done. Here the words are handed on as they come, and at the
//! end the whole of it is given once more, in the same form as a reply that came all at once,
//! so that nothing after this has to know which of the two it was.

use serde_json::{json, Value};

/// Bytes as they come off the line, and every whole line in them. What is cut off in the
/// middle waits for the rest, a letter of two bytes too.
#[derive(Default)]
pub struct Lines { left: Vec<u8> }
impl Lines {
    pub fn take(&mut self, bytes: &[u8]) -> Vec<String> {
        self.left.extend_from_slice(bytes);
        let mut out = Vec::new();
        while let Some(end) = self.left.iter().position(|one| *one == b'\n') {
            let line: Vec<u8> = self.left.drain(..=end).collect();
            out.push(String::from_utf8_lossy(&line).trim().to_string());
        }
        out
    }
    /// What is left when the line goes quiet without a last return.
    pub fn rest(&mut self) -> String { let out = String::from_utf8_lossy(&self.left).trim().to_string(); self.left.clear(); out }
}

#[derive(Default, Clone)]
struct Call { id: String, name: String, arguments: String }
#[derive(Default)]
pub struct Reply { text: String, calls: Vec<Call>, finish: Option<String>, model: String, usage: Option<Value>, thought: bool, pub over: bool, pub failed: Option<String> }

/// The words in it. A model that thinks first sends what it thinks as pieces of their own,
/// which are not part of the answer.
fn words(content: &Value, thought: &mut bool) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(parts) => parts.iter().map(|part| match part {
            Value::String(text) => text.clone(),
            part if part.get("type").and_then(Value::as_str) == Some("text") => part.get("text").and_then(Value::as_str).unwrap_or_default().to_string(),
            part => { if part.get("type").and_then(Value::as_str) == Some("thinking") { *thought = true; } String::new() }
        }).collect(),
        _ => String::new(),
    }
}

impl Reply {
    /// One line of it. Gives back the words that are new, if there are any.
    pub fn line(&mut self, line: &str) -> Option<String> {
        let data = line.strip_prefix("data:")?.trim();
        if data == "[DONE]" { self.over = true; return None; }
        // One that cannot be read is passed over: the rest is usually fine.
        let event: Value = serde_json::from_str(data).ok()?;
        let wrong = event.get("error").filter(|one| !one.is_null()).or_else(|| (event.get("object").and_then(Value::as_str) == Some("error")).then_some(&event));
        if let Some(error) = wrong {
            let said = error.get("message").and_then(Value::as_str).or_else(|| error.as_str()).unwrap_or("it gave no reason");
            self.failed = Some(said.chars().take(400).collect());
            self.over = true;
            return None;
        }
        if let Some(model) = event.get("model").and_then(Value::as_str) { self.model = model.to_string(); }
        if let Some(usage) = event.get("usage").filter(|one| one.is_object()) { self.usage = Some(usage.clone()); }
        let choice = event.get("choices").and_then(|all| all.get(0))?;
        if let Some(why) = choice.get("finish_reason").and_then(Value::as_str) { self.finish = Some(why.to_string()); }
        let delta = choice.get("delta").or_else(|| choice.get("message"))?;
        for call in delta.get("tool_calls").and_then(Value::as_array).into_iter().flatten() { self.call(call); }
        let new = words(delta.get("content").unwrap_or(&Value::Null), &mut self.thought);
        if new.is_empty() { return None; }
        self.text.push_str(&new);
        Some(new)
    }
    /// Something it wants done. It may come whole, or its arguments in pieces that belong together by their number.
    fn call(&mut self, given: &Value) {
        let text = |value: Option<&Value>| value.and_then(Value::as_str).filter(|one| !one.is_empty() && *one != "null").map(str::to_string);
        let id = text(given.get("id"));
        let name = text(given.get("function").and_then(|one| one.get("name")));
        let arguments = match given.get("function").and_then(|one| one.get("arguments")) { Some(Value::String(part)) => part.clone(), Some(whole) if whole.is_object() => whole.to_string(), _ => String::new() };
        let number = given.get("index").and_then(Value::as_u64).map(|one| one as usize);
        let same = match (&id, number) {
            (Some(id), _) if self.calls.iter().any(|one| one.id == *id) => self.calls.iter().position(|one| one.id == *id),
            // The same number with another name and another id is another call, whatever the number says.
            (Some(_), Some(at)) if at < self.calls.len() && !self.calls[at].id.is_empty() => None,
            (_, Some(at)) if at < self.calls.len() => Some(at),
            (None, None) if name.is_none() => self.calls.len().checked_sub(1),
            _ => None,
        };
        let at = same.unwrap_or_else(|| { if self.calls.len() < 64 { self.calls.push(Call::default()); } self.calls.len() - 1 });
        let call = &mut self.calls[at];
        if let Some(id) = id { call.id = id; }
        if let Some(name) = name { call.name = name; }
        call.arguments.push_str(&arguments);
    }
    /// All of it, as if it had come at once.
    pub fn whole(&self) -> Value {
        let calls: Vec<Value> = self.calls.iter().filter(|one| !one.name.is_empty()).map(|one| json!({ "id": one.id, "type": "function", "function": { "name": one.name, "arguments": one.arguments } })).collect();
        // It thought and wrote nothing, which is not the same as having had nothing to say.
        let content = if self.text.is_empty() && self.thought { json!([{ "type": "thinking" }]) } else { json!(self.text) };
        json!({ "model": self.model, "usage": self.usage, "choices": [{ "finish_reason": self.finish, "message": { "role": "assistant", "content": content, "tool_calls": calls } }] })
    }
    /// Whether anything came at all.
    pub fn any(&self) -> bool { !self.text.is_empty() || !self.calls.is_empty() || self.finish.is_some() }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read(lines: &[&str]) -> (Reply, Vec<String>) { let mut reply = Reply::default(); let said = lines.iter().filter_map(|one| reply.line(one)).collect(); (reply, said) }

    #[test]
    fn words_come_as_they_are_written_and_all_of_them_at_the_end() {
        let (reply, said) = read(&[
            r#"data: {"model":"m-1","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}"#,
            r#"data: {"model":"m-1","choices":[{"index":0,"delta":{"content":"Good "},"finish_reason":null}]}"#,
            "", ": keep-alive", "event: ping",
            r#"data: {"model":"m-1","choices":[{"index":0,"delta":{"content":"morning"},"finish_reason":"stop"}],"usage":{"prompt_tokens":5,"completion_tokens":2}}"#,
            "data: [DONE]",
        ]);
        assert_eq!(said, ["Good ", "morning"]);
        assert!(reply.over && reply.failed.is_none());
        let whole = reply.whole();
        assert_eq!(whole["choices"][0]["message"]["content"], "Good morning");
        assert_eq!(whole["choices"][0]["finish_reason"], "stop");
        assert_eq!((whole["usage"]["prompt_tokens"].as_u64(), whole["model"].as_str()), (Some(5), Some("m-1")));
    }
    #[test]
    fn what_it_thinks_is_not_what_it_says() {
        let (reply, said) = read(&[
            r#"data: {"choices":[{"delta":{"content":[{"type":"thinking","thinking":[{"type":"text","text":"Hmm."}]}]}}]}"#,
            r#"data: {"choices":[{"delta":{"content":[{"type":"thinking","thinking":[],"closed":true},{"type":"text","text":"It is "}]}}]}"#,
            r#"data: {"choices":[{"delta":{"content":"four."},"finish_reason":"stop"}]}"#,
        ]);
        assert_eq!(said, ["It is ", "four."]);
        assert_eq!(reply.whole()["choices"][0]["message"]["content"], "It is four.");
        let (only, said) = read(&[r#"data: {"choices":[{"delta":{"content":[{"type":"thinking","thinking":[]}]},"finish_reason":"length"}]}"#]);
        assert!(said.is_empty());
        assert_eq!(only.whole()["choices"][0]["message"]["content"][0]["type"], "thinking");
    }
    #[test]
    fn something_to_be_done_may_come_whole_or_in_pieces() {
        let (whole, _) = read(&[r#"data: {"choices":[{"delta":{"tool_calls":[{"id":"a1","index":0,"function":{"name":"web_search","arguments":"{\"query\":\"tea\"}"}},{"id":"a2","index":1,"function":{"name":"web_read","arguments":{"url":"https://x.y"}}}]},"finish_reason":"tool_calls"}]}"#]);
        let calls = whole.whole()["choices"][0]["message"]["tool_calls"].clone();
        assert_eq!(calls.as_array().unwrap().len(), 2);
        assert_eq!(calls[0]["function"]["arguments"], r#"{"query":"tea"}"#);
        assert_eq!(calls[1]["function"]["arguments"], r#"{"url":"https://x.y"}"#);
        let (pieces, _) = read(&[
            r#"data: {"choices":[{"delta":{"tool_calls":[{"id":"b1","index":0,"function":{"name":"web_search","arguments":""}}]}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\"que"}}]}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"null","function":{"name":"","arguments":"ry\":\"tea\"}"}}]}}]}"#,
        ]);
        let calls = pieces.whole()["choices"][0]["message"]["tool_calls"].clone();
        assert_eq!(calls.as_array().unwrap().len(), 1);
        assert_eq!((calls[0]["id"].as_str(), calls[0]["function"]["arguments"].as_str()), (Some("b1"), Some(r#"{"query":"tea"}"#)));
    }
    #[test]
    fn two_that_both_say_they_are_the_first_are_still_two() {
        let (reply, _) = read(&[
            r#"data: {"choices":[{"delta":{"tool_calls":[{"id":"c1","index":0,"function":{"name":"one","arguments":"{}"}}]}}]}"#,
            r#"data: {"choices":[{"delta":{"tool_calls":[{"id":"c2","index":0,"function":{"name":"two","arguments":"{}"}}]}}]}"#,
        ]);
        assert_eq!(reply.whole()["choices"][0]["message"]["tool_calls"].as_array().unwrap().len(), 2);
    }
    #[test]
    fn a_failure_in_the_middle_is_said() {
        let (reply, _) = read(&[r#"data: {"error":{"message":"Too many requests","code":429}}"#]);
        assert_eq!(reply.failed.as_deref(), Some("Too many requests"));
        let (other, _) = read(&[r#"data: {"object":"error","message":"Overloaded"}"#]);
        assert_eq!(other.failed.as_deref(), Some("Overloaded"));
        let (fine, _) = read(&["data: not json", r#"data: {"error":null,"choices":[{"delta":{"content":"a"}}]}"#]);
        assert!(fine.failed.is_none() && fine.any());
    }
    #[test]
    fn a_letter_that_is_cut_in_two_is_put_together() {
        let mut lines = Lines::default();
        let bytes = "data: caf\u{e9}\r\ndata: x".as_bytes();
        let cut = bytes.iter().position(|one| *one == 0xc3).unwrap() + 1;
        assert!(lines.take(&bytes[..cut]).is_empty());
        assert_eq!(lines.take(&bytes[cut..]), ["data: caf\u{e9}"]);
        assert_eq!(lines.rest(), "data: x");
        assert_eq!(lines.rest(), "");
    }
}
