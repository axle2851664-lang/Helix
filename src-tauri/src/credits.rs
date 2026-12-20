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
    pick(SLOTS, &spent, crate::keys::get)
}

/// Which slot to use, given the slots, the spent ones and a way to read a key.
///
/// Separated from `current` so the sequence can be driven in a test: recognise
/// a refusal, retire that slot, and check the *next* request uses the next
/// key. The detector being right about the wording and the rotation actually
/// moving are two different claims, and only the first was covered - a
/// detector that never fired would have passed every test there was.
///
/// Skips a spent slot and a slot with no key alike, so an empty middle slot
/// does not stop the third being reached.
fn pick(
    slots: &[&str],
    spent: &[usize],
    key_for: impl Fn(&str) -> Option<String>,
) -> Option<(usize, String)> {
    for (index, name) in slots.iter().enumerate() {
        if spent.contains(&index) {
            continue;
        }
        if let Some(key) = key_for(name) {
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

    /// The claim test 2 on the real machine could not make.
    ///
    /// A wrong key leaving the slot in place proves the detector is not firing
    /// wrongly; it does not prove it fires at all, because a detector that
    /// never fired would pass that test too. This drives the whole sequence
    /// instead: refusal recognised, slot retired, next request on the next
    /// key.
    #[test]
    fn a_refusal_moves_the_next_request_to_the_next_key() {
        let slots = &["ONE", "TWO", "THREE"];
        let keys = |name: &str| Some(format!("key-for-{name}"));
        let mut spent: Vec<usize> = Vec::new();

        // First request: slot 1.
        let (first, key) = pick(slots, &spent, keys).expect("a slot");
        assert_eq!((first, key.as_str()), (0, "key-for-ONE"));

        // ElevenLabs refuses it for credit, so it is retired.
        assert!(is_exhausted(401, r#"{"detail":{"status":"quota_exceeded"}}"#));
        spent.push(first);

        // Second request: slot 2, not slot 1 again.
        let (second, key) = pick(slots, &spent, keys).expect("a slot");
        assert_eq!((second, key.as_str()), (1, "key-for-TWO"));

        // And again, to the third.
        spent.push(second);
        assert_eq!(pick(slots, &spent, keys).map(|(index, _)| index), Some(2));

        // When the last one goes, there is nothing left - which is a different
        // answer from "none configured" and is reported as one.
        spent.push(2);
        assert!(pick(slots, &spent, keys).is_none());
    }

    /// What the real machine did: the slot must survive a refusal that is not
    /// about credit.
    #[test]
    fn a_wrong_key_leaves_the_slot_in_use() {
        let slots = &["ONE", "TWO"];
        let keys = |name: &str| Some(format!("key-for-{name}"));
        let spent: Vec<usize> = Vec::new();

        // The 401 a mistyped key gets.
        assert!(!is_exhausted(401, r#"{"detail":{"status":"invalid_api_key"}}"#));
        // Nothing is retired, so the next request is the same slot.
        assert_eq!(pick(slots, &spent, keys).map(|(index, _)| index), Some(0));
    }

    /// An empty slot in the middle must not stop the third being reached.
    #[test]
    fn an_empty_slot_is_stepped_over_rather_than_ending_the_search() {
        let slots = &["ONE", "TWO", "THREE"];
        let only_third = |name: &str| (name == "THREE").then(|| "key".to_string());

        assert_eq!(pick(slots, &[], only_third).map(|(index, _)| index), Some(2));
    }

    #[test]
    fn no_keys_at_all_is_not_the_same_as_all_spent() {
        let slots = &["ONE", "TWO"];
        // Nothing configured.
        assert!(pick(slots, &[], |_| None).is_none());
        // Configured but every one retired.
        assert!(pick(slots, &[0, 1], |_| Some("key".to_string())).is_none());
        // The caller tells these apart by `configured_count`, which is what
        // decides between "add a key" and "they are all spent".
    }

    #[test]
    fn the_first_slot_keeps_the_original_name() {
        // So a key already set keeps working and nobody has to move it.
        assert_eq!(SLOTS[0], "ELEVENLABS_API_KEY");
        assert_eq!(SLOTS.len(), 3);
    }
}
