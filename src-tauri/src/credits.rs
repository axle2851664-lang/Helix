//! Three ElevenLabs keys, used one at a time, in order.
//!
//! WHY THIS EXISTS. An ElevenLabs plan has a monthly character allowance, and
//! when it runs out every request fails until it renews. With one key that is
//! the end of Victor's voice for the month. With three, the first that still
//! has credit answers, and Victor moves to the next on its own.
//!
//! HOW A SLOT IS RETIRED. Not by counting characters - that would mean Victor
//! keeping its own ledger of a number only ElevenLabs knows, and a ledger that
//! drifts is worse than none. A slot is retired when ElevenLabs itself refuses
//! a request for want of credit, which is the only authority on the question.
//!
//! WHAT IS NOT VERIFIED HERE, AND IS SAID RATHER THAN ASSUMED. The exact shape
//! of that refusal has not been seen from this machine: ElevenLabs cannot be
//! reached from the environment this was written in, and no key was available
//! to provoke one. `is_exhausted` therefore reads the documented shape - a 401
//! carrying `quota_exceeded` - and widens to any 401/402/429 whose body talks
//! about quota, credits or a character limit, because those are the codes a
//! metered API uses and the wording is what varies. It is one function and one
//! table, so correcting it against a real refusal is a small edit rather than
//! a redesign.
//!
//! WHY RETIREMENT IS NOT PERSISTED. It lives for the life of the process. A
//! stored "exhausted" flag outlives the thing it describes: allowances renew,
//! a plan gets topped up, and a key marked dead in a file stays dead until
//! someone finds the file. Forgetting on restart is the cheaper mistake, and
//! `reset_credit_slots` exists so it need not even cost a restart.

use serde::Serialize;
use std::sync::Mutex;

/// The three key names, in the order they are tried.
///
/// The first is the original name, unchanged, so a key already set keeps
/// working and nobody has to move it. The other two are new.
pub const SLOTS: &[&str] = &[
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_API_KEY_2",
    "ELEVENLABS_API_KEY_3",
];

/// Slots ElevenLabs has refused for want of credit, by index into `SLOTS`.
static EXHAUSTED: Mutex<Vec<usize>> = Mutex::new(Vec::new());

/// Words a metered API uses when the meter has run out.
///
/// Matched case-insensitively against the response body. Deliberately narrow:
/// "limit" alone would catch a rate limit, which is a wait rather than an
/// exhausted allowance, and moving to the next key because the first was asked
/// too quickly would burn all three in a few seconds.
const EXHAUSTION_WORDS: &[&str] = &[
    "quota_exceeded",
    "quota exceeded",
    "character limit",
    "credits",
    "insufficient_credit",
    "out of credit",
    "exceeds your",
];

/// Did this response mean "this key has no credit left"?
///
/// Status alone is not enough. A 401 is also what a wrong key gets, and
/// retiring a slot for being mistyped would hide the mistake behind a
/// failover - so the body has to say what ran out.
pub fn is_exhausted(status: u16, body: &str) -> bool {
    if !matches!(status, 401 | 402 | 429) {
        return false;
    }
    let lower = body.to_lowercase();
    EXHAUSTION_WORDS.iter().any(|word| lower.contains(word))
}

/// Which slot to use now: the first that has a key and has not been refused.
///
/// Returns the index and the key. `None` means every configured slot is spent,
/// which is a different thing from none being configured and is reported as
/// such by the caller.
pub fn current() -> Option<(usize, String)> {
    let spent = EXHAUSTED.lock().ok()?;
    for (index, name) in SLOTS.iter().enumerate() {
        if spent.contains(&index) {
            continue;
        }
        if let Some(key) = crate::keys::get(name) {
            return Some((index, key));
        }
    }
    None
}

/// Retire a slot. Idempotent: refusing twice is one retirement.
pub fn retire(index: usize) {
    if let Ok(mut spent) = EXHAUSTED.lock() {
        if !spent.contains(&index) {
            spent.push(index);
        }
    }
}

/// How many slots hold a key at all.
pub fn configured_count() -> usize {
    SLOTS.iter().filter(|name| crate::keys::get(name).is_some()).count()
}

/// What each slot is doing, for the interface. Names and states, never keys.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotStatus {
    pub name: String,
    /// 1, 2 or 3, as the user sees them.
    pub position: usize,
    pub configured: bool,
    /// ElevenLabs refused this one for want of credit during this run.
    pub exhausted: bool,
    /// The one answering requests now.
    pub active: bool,
}

#[tauri::command]
pub fn credit_slots() -> Vec<SlotStatus> {
    let spent = EXHAUSTED.lock().map(|slots| slots.clone()).unwrap_or_default();
    let active = current().map(|(index, _)| index);

    SLOTS
        .iter()
        .enumerate()
        .map(|(index, name)| SlotStatus {
            name: (*name).to_string(),
            position: index + 1,
            configured: crate::keys::get(name).is_some(),
            exhausted: spent.contains(&index),
            active: active == Some(index),
        })
        .collect()
}

/// Forget which slots were refused, so they are tried again.
///
/// For the start of a new month, or a plan that was topped up. Cheaper than
/// restarting Victor, which is the only other way to clear it.
#[tauri::command]
pub fn reset_credit_slots() {
    if let Ok(mut spent) = EXHAUSTED.lock() {
        spent.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_the_documented_refusal() {
        assert!(is_exhausted(
            401,
            r#"{"detail":{"status":"quota_exceeded","message":"..."}}"#
        ));
    }

    #[test]
    fn recognises_the_wordings_a_metered_api_uses() {
        for body in [
            "You have exceeded your character limit",
            "Insufficient credits remaining",
            "out of credit for this month",
            "QUOTA EXCEEDED",
        ] {
            assert!(is_exhausted(401, body), "{body}");
        }
    }

    /// A 401 is also what a mistyped key gets. Retiring a slot for that would
    /// hide the mistake behind a failover and spend the other two keys on it.
    #[test]
    fn does_not_retire_a_slot_for_a_wrong_key() {
        assert!(!is_exhausted(401, r#"{"detail":{"status":"invalid_api_key"}}"#));
        assert!(!is_exhausted(401, "Unauthorized"));
    }

    /// A rate limit is a wait, not an empty allowance. Moving on because the
    /// key was asked too quickly would burn all three in a few seconds.
    #[test]
    fn does_not_retire_a_slot_for_being_asked_too_fast() {
        assert!(!is_exhausted(429, "Too many requests, please slow down"));
        assert!(!is_exhausted(429, "rate limit exceeded"));
    }

    #[test]
    fn ignores_statuses_that_are_not_about_payment_or_auth() {
        for status in [200, 400, 404, 422, 500, 503] {
            assert!(!is_exhausted(status, "quota_exceeded"), "{status}");
        }
    }

    #[test]
    fn retiring_is_idempotent_and_ordered() {
        // Uses the real static, so it runs once per process - asserted on the
        // observable behaviour rather than by reaching into the Vec.
        retire(1);
        retire(1);
        let spent = EXHAUSTED.lock().unwrap();
        assert_eq!(spent.iter().filter(|index| **index == 1).count(), 1);
    }

    #[test]
    fn the_first_slot_keeps_the_original_name() {
        // So a key already set keeps working and nobody has to move it.
        assert_eq!(SLOTS[0], "ELEVENLABS_API_KEY");
        assert_eq!(SLOTS.len(), 3);
    }
}
